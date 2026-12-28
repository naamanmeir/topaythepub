#include <WiFi.h>
#include <WebSocketsClient.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <Preferences.h>
#include <esp_system.h>
#include <esp_ota_ops.h>
#include <base64.h>
#include <Adafruit_NeoPixel.h>
#include <new>
#include <time.h>
#ifdef CUSTOM_HARDWARE_CONFIG
#include "config.h"
#else
#include "config.example.h"
#endif
#include "publicCaBundle.h"
#include "wifiCredentials.h"

WebSocketsClient socketClient;
Preferences wifiStore;
DeviceConfiguration deviceConfig = {};
DeviceConfiguration pendingConfig = {};
bool hasDeviceConfig = false;
const IPAddress setupAddress(192, 168, 4, 1);
WebServer setupServer(setupAddress, 80);
DNSServer setupDns;
String deviceHeaders;
String setupToken;
bool socketStarted = false;
bool setupMode = false;
bool setupRunning = false;
bool setupRoutesReady = false;
volatile bool setupRequested = false;
enum class OutputKind { Digital, AnalogRgb, AddressableRgb };
struct OutputSequence {
    bool active = false;
    bool persistent = false;
    bool on = false;
    uint32_t id = 0;
    uint32_t pin = 0;
    uint32_t activeLevel = 0;
    uint32_t duration = 0;
    uint32_t pause = 0;
    uint32_t remaining = 0;
    OutputKind kind = OutputKind::Digital;
    uint32_t greenPin = 0;
    uint32_t bluePin = 0;
    uint32_t red = 0;
    uint32_t green = 0;
    uint32_t blue = 0;
    uint32_t fade = 0;
    uint8_t pwmBase = 0;
    int lastBrightness = -1;
    Adafruit_NeoPixel *strip = nullptr;
    unsigned long changedAt = 0;
};
OutputSequence outputSequences[40];
int8_t latchedLevels[34] = {};
unsigned long lastWifiAttempt = 0;
unsigned long lastTimeNotice = 0;
unsigned long lastSetupAttempt = 0;
unsigned long attemptStarted = 0;
unsigned long savedAt = 0;

enum class SetupState { Ready, Disconnecting, Connecting, Failed, Saved };
SetupState setupState = SetupState::Ready;
const char *setupMessage = "";

struct SetupDefaults {
    char magic[8];
    char ssid[33];
    char password[65];
    char host[263];
    char port[6];
    char id[33];
    char token[65];
};
static_assert(sizeof(SetupDefaults) == 473, "Unexpected setup defaults layout");
SetupDefaults setupDefaults = {};
bool setupDefaultsError = false;

const esp_partition_t *defaultsPartition() {
    const esp_partition_t *partition = esp_ota_get_running_partition();
    if (!partition || partition->address != 0x10000 ||
        (partition->size != 0x140000 && partition->size != 0x330000)) return nullptr;
    return partition;
}

void loadSetupDefaults() {
    memset(&setupDefaults, 0, sizeof(setupDefaults));
    const esp_partition_t *partition = defaultsPartition();
    if (!partition || esp_partition_read(partition, partition->size - 0x1000,
            &setupDefaults, sizeof(setupDefaults)) != ESP_OK) {
        setupDefaultsError = true;
        Serial.println("Unable to read first-setup defaults");
        return;
    }
    if (memcmp(setupDefaults.magic, "TPSET01", 8) != 0) {
        memset(&setupDefaults, 0, sizeof(setupDefaults));
        return;
    }
    if (!memchr(setupDefaults.ssid, 0, sizeof(setupDefaults.ssid)) ||
        !memchr(setupDefaults.password, 0, sizeof(setupDefaults.password)) ||
        !memchr(setupDefaults.host, 0, sizeof(setupDefaults.host)) ||
        !memchr(setupDefaults.port, 0, sizeof(setupDefaults.port)) ||
        !memchr(setupDefaults.id, 0, sizeof(setupDefaults.id)) ||
        !memchr(setupDefaults.token, 0, sizeof(setupDefaults.token))) {
        memset(&setupDefaults, 0, sizeof(setupDefaults));
        setupDefaultsError = true;
        Serial.println("Invalid first-setup defaults");
        return;
    }
}

void clearSetupDefaults() {
    memset(&setupDefaults, 0, sizeof(setupDefaults));
}

void appendHtmlValue(String &page, const char *value) {
    for (const unsigned char *p = reinterpret_cast<const unsigned char *>(value); *p; p++) {
        switch (*p) {
            case '&': page += F("&amp;"); break;
            case '<': page += F("&lt;"); break;
            case '>': page += F("&gt;"); break;
            case '\'': page += F("&#39;"); break;
            case '"': page += F("&quot;"); break;
            default: page += static_cast<char>(*p); break;
        }
    }
}

bool allowedOutputPin(uint32_t pin) {
#if defined(CONFIG_IDF_TARGET_ESP32S3)
    return pin == 4 || pin == 5 || pin == 6 || pin == 7 || pin == 15 || pin == 16 || pin == 17 || pin == 18;
#else
    return pin == 18 || pin == 19 || pin == 21 || pin == 22 || pin == 23 || pin == 25 ||
        pin == 26 || pin == 27 || pin == 32 || pin == 33;
#endif
}

void outputAck(uint32_t id, const char *result) {
    char buffer[48];
    snprintf(buffer, sizeof(buffer), "A1:%lu:%s", static_cast<unsigned long>(id), result);
    String message(buffer);
    if (!socketClient.sendTXT(message)) Serial.println("Unable to acknowledge hardware output");
}

OutputSequence *freeOutput() {
    for (auto &output : outputSequences) if (!output.active) return &output;
    return nullptr;
}

bool pinInUse(uint32_t pin) {
    for (const auto &output : outputSequences) {
        if (output.active && (output.pin == pin ||
            (output.kind == OutputKind::AnalogRgb && (output.greenPin == pin || output.bluePin == pin)))) return true;
    }
    return false;
}

bool outputIdInUse(uint32_t id) {
    for (const auto &output : outputSequences) if (output.active && output.id == id) return true;
    return false;
}

int freePwmBase() {
    for (int base = 0; base <= 3; base += 3) {
        bool used = false;
        for (const auto &output : outputSequences) {
            if (output.active && output.kind == OutputKind::AnalogRgb && output.pwmBase == base) used = true;
        }
        if (!used) return base;
    }
    return -1;
}

void applyBrightness(OutputSequence &output, uint32_t brightness) {
    if (!output.active) return;
    if (output.kind == OutputKind::Digital) {
        digitalWrite(output.pin, brightness ? output.activeLevel : !output.activeLevel);
    } else if (output.lastBrightness != static_cast<int>(brightness)) {
        const uint32_t red = output.red * brightness / 255;
        const uint32_t green = output.green * brightness / 255;
        const uint32_t blue = output.blue * brightness / 255;
        if (output.kind == OutputKind::AnalogRgb) {
            ledcWrite(output.pwmBase, output.activeLevel ? red : 255 - red);
            ledcWrite(output.pwmBase + 1, output.activeLevel ? green : 255 - green);
            ledcWrite(output.pwmBase + 2, output.activeLevel ? blue : 255 - blue);
        } else {
            output.strip->fill(output.strip->Color(red, green, blue));
            output.strip->show();
        }
        output.lastBrightness = static_cast<int>(brightness);
    }
}

void stopActiveOutput(OutputSequence &output) {
    if (!output.active) return;
    applyBrightness(output, 0);
    if (output.kind == OutputKind::AnalogRgb) {
        const uint32_t pins[] = {output.pin, output.greenPin, output.bluePin};
        for (uint32_t pin : pins) {
            ledcDetachPin(pin);
            digitalWrite(pin, output.activeLevel ? LOW : HIGH);
        }
    } else if (output.kind == OutputKind::AddressableRgb) {
        delete output.strip;
        output.strip = nullptr;
    }
    output.active = false;
    output.on = false;
}

void stopOutput() {
    for (auto &output : outputSequences) stopActiveOutput(output);
    for (uint32_t pin = 0; pin < sizeof(latchedLevels); pin++) {
        if (latchedLevels[pin]) {
            digitalWrite(pin, latchedLevels[pin] == 2 ? LOW : HIGH);
            latchedLevels[pin] = 0;
        }
    }
}

void stopDisconnectedOutputs() {
    for (auto &output : outputSequences) if (!output.persistent) stopActiveOutput(output);
    for (uint32_t pin = 0; pin < sizeof(latchedLevels); pin++) {
        if (latchedLevels[pin]) {
            digitalWrite(pin, latchedLevels[pin] == 2 ? LOW : HIGH);
            latchedLevels[pin] = 0;
        }
    }
}

void updateOutput() {
    for (auto &output : outputSequences) {
        if (!output.active || output.persistent) continue;
        const unsigned long elapsed = millis() - output.changedAt;
        if (output.on && elapsed >= output.duration) {
            applyBrightness(output, 0);
            output.on = false;
            output.changedAt = millis();
            if (--output.remaining == 0) {
                const uint32_t id = output.id;
                stopActiveOutput(output);
                outputAck(id, "done");
            }
        } else if (!output.on && elapsed >= output.pause) {
            output.on = true;
            output.changedAt = millis();
            applyBrightness(output, output.fade ? 0 : 255);
        } else if (output.on && output.fade) {
            uint32_t brightness = 255;
            if (elapsed < output.fade) brightness = static_cast<uint32_t>(elapsed * 255 / output.fade);
            else if (elapsed > output.duration - output.fade) {
                brightness = static_cast<uint32_t>((output.duration - elapsed) * 255 / output.fade);
            }
            applyBrightness(output, brightness);
        }
    }
}

bool readOutputNumber(const char *&cursor, uint32_t &value, char delimiter) {
    if (*cursor < '0' || *cursor > '9') return false;
    uint32_t result = 0;
    while (*cursor >= '0' && *cursor <= '9') {
        const uint32_t digit = static_cast<uint32_t>(*cursor++ - '0');
        if (result > (UINT32_MAX - digit) / 10) return false;
        result = result * 10 + digit;
    }
    if (*cursor != delimiter) return false;
    if (delimiter) cursor++;
    value = result;
    return true;
}

void startOutput(const uint8_t *payload, size_t length) {
    if (length < 4 || length >= 96 || memcmp(payload, "P1:", 3) != 0 || memchr(payload, '\0', length)) return;
    char buffer[96];
    memcpy(buffer, payload, length);
    buffer[length] = '\0';
    const char *cursor = buffer + 3;
    uint32_t id, pin, level, duration, repeats, pause;
    if (!readOutputNumber(cursor, id, ':') || !readOutputNumber(cursor, pin, ':') ||
        !readOutputNumber(cursor, level, ':') || !readOutputNumber(cursor, duration, ':') ||
        !readOutputNumber(cursor, repeats, ':') || !readOutputNumber(cursor, pause, '\0')) return;
    OutputSequence *output = freeOutput();
    if (id == 0 || !allowedOutputPin(pin) || pin == static_cast<uint32_t>(SETUP_BUTTON_PIN) ||
        level > 1 || duration < 100 || duration > 60000 || repeats < 1 || repeats > 50 ||
        pause > 60000 || static_cast<uint64_t>(duration) * repeats +
            static_cast<uint64_t>(pause) * (repeats - 1) > 300000 || !output || pinInUse(pin) || outputIdInUse(id)) {
        outputAck(id, "rejected");
        return;
    }
    if (latchedLevels[pin]) {
        outputAck(id, "rejected");
        return;
    }
    digitalWrite(pin, level ? LOW : HIGH);
    pinMode(pin, OUTPUT);
    output->id = id;
    output->pin = pin;
    output->activeLevel = level;
    output->duration = duration;
    output->pause = pause;
    output->remaining = repeats;
    output->kind = OutputKind::Digital;
    output->fade = 0;
    output->lastBrightness = -1;
    output->active = true;
    output->persistent = false;
    output->on = true;
    output->changedAt = millis();
    digitalWrite(pin, level ? HIGH : LOW);
    outputAck(id, "started");
}

bool readCommandValues(const uint8_t *payload, size_t length, uint32_t *values, size_t count) {
    if (length < 4 || length >= 160 || memchr(payload, '\0', length)) return false;
    char buffer[160];
    memcpy(buffer, payload, length);
    buffer[length] = '\0';
    const char *cursor = buffer + 3;
    for (size_t i = 0; i < count; i++) {
        if (!readOutputNumber(cursor, values[i], i + 1 == count ? '\0' : ':')) return false;
    }
    return true;
}

bool validSequenceTiming(uint32_t duration, uint32_t repeats, uint32_t pause, uint32_t fade) {
    return duration >= 100 && duration <= 60000 && repeats >= 1 && repeats <= 50 &&
        pause <= 60000 && fade <= duration / 2 &&
        static_cast<uint64_t>(duration) * repeats + static_cast<uint64_t>(pause) * (repeats - 1) <= 300000;
}

bool usablePin(uint32_t pin) {
    return allowedOutputPin(pin) && pin != static_cast<uint32_t>(SETUP_BUTTON_PIN) && !latchedLevels[pin] && !pinInUse(pin);
}

void startRgb(const uint8_t *payload, size_t length, bool addressable, bool persistent) {
    uint32_t v[12] = {};
    if (!readCommandValues(payload, length, v, persistent ? (addressable ? 6 : 8) : (addressable ? 10 : 12))) return;
    const uint32_t id = v[0];
    const uint32_t pin = v[1];
    const uint32_t colorOffset = addressable ? 3 : 5;
    const uint32_t timeOffset = addressable ? 6 : 8;
    const uint32_t duration = v[timeOffset], repeats = v[timeOffset + 1], pause = v[timeOffset + 2], fade = v[timeOffset + 3];
    if (persistent && id && !outputIdInUse(id)) {
        for (auto &existing : outputSequences) {
            if (!existing.active || !existing.persistent || existing.pin != pin) continue;
            const bool compatible = addressable ?
                existing.kind == OutputKind::AddressableRgb && existing.strip && existing.strip->numPixels() == v[2] :
                existing.kind == OutputKind::AnalogRgb && existing.greenPin == v[2] &&
                    existing.bluePin == v[3] && existing.activeLevel == v[4];
            if (!compatible || v[colorOffset] > 255 || v[colorOffset + 1] > 255 || v[colorOffset + 2] > 255) {
                outputAck(id, "rejected");
                return;
            }
            existing.red = v[colorOffset];
            existing.green = v[colorOffset + 1];
            existing.blue = v[colorOffset + 2];
            existing.lastBrightness = -1;
            applyBrightness(existing, 255);
            outputAck(id, "started");
            outputAck(id, "done");
            return;
        }
    }
    OutputSequence *output = freeOutput();
    const int pwmBase = addressable ? 0 : freePwmBase();
    if (!id || outputIdInUse(id) || !output || pwmBase < 0 || !usablePin(pin) ||
        v[colorOffset] > 255 || v[colorOffset + 1] > 255 || v[colorOffset + 2] > 255 ||
        (!persistent && !validSequenceTiming(duration, repeats, pause, fade)) ||
        (addressable && (v[2] < 1 || v[2] > 120)) ||
        (!addressable && (!usablePin(v[2]) || !usablePin(v[3]) ||
            pin == v[2] || pin == v[3] || v[2] == v[3] || v[4] > 1))) {
        outputAck(id, "rejected");
        return;
    }
    Adafruit_NeoPixel *strip = nullptr;
    if (addressable) {
        strip = new (std::nothrow) Adafruit_NeoPixel(v[2], pin, NEO_GRB + NEO_KHZ800);
        if (!strip || !strip->getPixels()) {
            delete strip;
            outputAck(id, "rejected");
            return;
        }
        strip->begin();
    } else {
        for (uint8_t channel = 0; channel < 3; channel++) {
            if (!ledcSetup(pwmBase + channel, 5000, 8)) {
                outputAck(id, "rejected");
                return;
            }
        }
        const uint32_t rgbPins[] = {pin, v[2], v[3]};
        for (uint8_t channel = 0; channel < 3; channel++) {
            digitalWrite(rgbPins[channel], v[4] ? LOW : HIGH);
            pinMode(rgbPins[channel], OUTPUT);
            ledcWrite(pwmBase + channel, v[4] ? 0 : 255);
            ledcAttachPin(rgbPins[channel], pwmBase + channel);
        }
    }
    output->id = id;
    output->pin = pin;
    output->greenPin = addressable ? 0 : v[2];
    output->bluePin = addressable ? 0 : v[3];
    output->activeLevel = addressable ? 1 : v[4];
    output->red = v[colorOffset];
    output->green = v[colorOffset + 1];
    output->blue = v[colorOffset + 2];
    output->duration = duration;
    output->remaining = repeats;
    output->pause = pause;
    output->fade = fade;
    output->kind = addressable ? OutputKind::AddressableRgb : OutputKind::AnalogRgb;
    output->strip = strip;
    output->pwmBase = pwmBase;
    output->lastBrightness = -1;
    output->active = true;
    output->persistent = persistent;
    output->on = true;
    output->changedAt = millis();
    applyBrightness(*output, fade ? 0 : 255);
    outputAck(id, "started");
    if (persistent) outputAck(id, "done");
}

void setRelay(const uint8_t *payload, size_t length) {
    uint32_t v[4] = {};
    if (!readCommandValues(payload, length, v, 4)) return;
    const uint32_t id = v[0], pin = v[1], level = v[2], state = v[3];
    if (!id || !allowedOutputPin(pin) || pin == static_cast<uint32_t>(SETUP_BUTTON_PIN) ||
        level > 1 || state > 1 || pinInUse(pin) || outputIdInUse(id) ||
        (latchedLevels[pin] && latchedLevels[pin] != static_cast<int8_t>(level + 1))) {
        outputAck(id, "rejected");
        return;
    }
    if (!latchedLevels[pin]) {
        digitalWrite(pin, level ? LOW : HIGH);
        pinMode(pin, OUTPUT);
    }
    outputAck(id, "started");
    digitalWrite(pin, state ? level : !level);
    latchedLevels[pin] = state ? static_cast<int8_t>(level + 1) : 0;
    outputAck(id, "done");
}

void handleStop(const uint8_t *payload, size_t length) {
    if (length < 4 || length >= 32 || memcmp(payload, "S1:", 3) != 0 || memchr(payload, '\0', length)) return;
    char buffer[32];
    memcpy(buffer, payload, length);
    buffer[length] = '\0';
    const char *cursor = buffer + 3;
    uint32_t id;
    if (!readOutputNumber(cursor, id, '\0') || id == 0) return;
    stopOutput();
    outputAck(id, "stopped");
}

void releaseRgb(const uint8_t *payload, size_t length) {
    uint32_t v[2] = {};
    if (!readCommandValues(payload, length, v, 2) || !v[0] || outputIdInUse(v[0])) {
        if (v[0]) outputAck(v[0], "rejected");
        return;
    }
    for (auto &output : outputSequences) {
        if (output.active && output.persistent && output.pin == v[1]) {
            stopActiveOutput(output);
            outputAck(v[0], "started");
            outputAck(v[0], "done");
            return;
        }
    }
    outputAck(v[0], "started");
    outputAck(v[0], "done");
}

void onSocketEvent(WStype_t type, uint8_t *payload, size_t length) {
    if (type == WStype_CONNECTED) {
        Serial.println("Connected to hardware server");
#if defined(CONFIG_IDF_TARGET_ESP32S3)
        String version("V2:1.4.0:ESP32S3:63");
#else
        String version("V2:1.4.0:ESP32:63");
#endif
        if (!socketClient.sendTXT(version)) Serial.println("Unable to report firmware version");
    } else if (type == WStype_DISCONNECTED) {
        stopDisconnectedOutputs();
        Serial.println("Hardware server disconnected");
    } else if (type == WStype_TEXT) {
        if (length >= 3 && memcmp(payload, "S1:", 3) == 0) handleStop(payload, length);
        else if (length >= 3 && memcmp(payload, "R1:", 3) == 0) startRgb(payload, length, false, false);
        else if (length >= 3 && memcmp(payload, "N1:", 3) == 0) startRgb(payload, length, true, false);
        else if (length >= 3 && memcmp(payload, "C1:", 3) == 0) startRgb(payload, length, false, true);
        else if (length >= 3 && memcmp(payload, "W1:", 3) == 0) startRgb(payload, length, true, true);
        else if (length >= 3 && memcmp(payload, "X1:", 3) == 0) releaseRgb(payload, length);
        else if (length >= 3 && memcmp(payload, "L1:", 3) == 0) setRelay(payload, length);
        else startOutput(payload, length);
    } else if (type == WStype_ERROR) {
        stopDisconnectedOutputs();
        Serial.println("Hardware connection error");
    }
}

void watchSetupButton(void *) {
    SetupButton button;
    for (;;) {
        if (button.update(digitalRead(SETUP_BUTTON_PIN) == LOW, millis())) setupRequested = true;
        vTaskDelay(pdMS_TO_TICKS(25));
    }
}

void sendSetupPage(int status = 200) {
    const bool waiting = setupState == SetupState::Disconnecting || setupState == SetupState::Connecting;
    String page = F("<!doctype html><html lang='he' dir='rtl'><head><meta charset='utf-8'>"
        "<meta name='viewport' content='width=device-width,initial-scale=1'>");
    if (waiting) page += F("<meta http-equiv='refresh' content='3'>");
    page += F(R"HTML(<title>ToPay | הגדרת יחידה</title><style>
        *{box-sizing:border-box}body{margin:0;background:#f3f5f8;color:#182438;
        font-family:Arial,sans-serif;line-height:1.55}.wrap{max-width:640px;margin:auto;padding:24px 16px 40px}
        header{margin:0 0 20px}.brand{font-weight:bold;letter-spacing:.08em;color:#315bb5}
        h1{font-size:1.65rem;margin:5px 0}h2{font-size:1.15rem;margin:0 0 10px}
        .card{background:white;border:1px solid #dfe5ee;border-radius:16px;padding:20px;
        margin:14px 0;box-shadow:0 4px 18px #172a4210}.notice{background:#edf4ff;border-right:4px solid #315bb5}
        .message{font-weight:bold}
        label{display:block;font-weight:bold;margin:16px 0 5px}input,select,button{font:inherit}
        input,select{width:100%;border:1px solid #aebbd0;border-radius:8px;padding:11px;background:white;color:#182438}
        input:focus,select:focus,button:focus-visible{outline:3px solid #90b4ff;outline-offset:2px}
        button{cursor:pointer;border:0;border-radius:8px;padding:11px 16px;font-weight:bold}
        .primary{background:#244fa8;color:white;width:100%;margin-top:20px}.secondary{background:#e8eefb;color:#173c83;margin-top:8px}
        .passwordToggle{display:flex;align-items:center;gap:8px;font-weight:normal;margin:8px 0}
        .passwordToggle[hidden]{display:none}.passwordToggle input{width:auto;margin:0}
        button:disabled{opacity:.6;cursor:wait}.hint{color:#485972;font-size:.92rem;margin:7px 0}
        .steps{font-size:.92rem;color:#485972;margin:0}.server{border-top:1px solid #dfe5ee;margin-top:24px;padding-top:20px}
        @media(max-width:400px){.wrap{padding:16px 10px 28px}.card{padding:16px}h1{font-size:1.4rem}}
        </style></head><body><main class='wrap'><header><div class='brand' dir='ltr'>TOPAY • HARDWARE</div>
        <h1>הגדרת יחידה / Device setup</h1><p class='steps'>1. רשת / Wi-Fi &nbsp; 2. שרת / Server &nbsp; 3. חיבור / Connect</p></header>
        <section class='card notice' role='status' aria-live='polite'><p class='message'>)HTML");
    page += setupMessage;
    page += F("</p></section>");
    if (setupState == SetupState::Ready || setupState == SetupState::Failed) {
        page += F("<form class='card' method='post' action='/save'><input type='hidden' name='token' value='");
        page += setupToken;
        page += F("'><h2>1. רשת אלחוטית / Wi-Fi network</h2>"
            "<p class='hint'>בחרו רשת 2.4GHz. / Select a 2.4 GHz network.</p>"
            "<label for='network'>רשתות זמינות / Available networks</label>"
            "<select id='network' name='network' disabled><option value=''>מחפש רשתות... / Scanning...</option></select>"
            "<p id='scanStatus' class='hint' role='status' aria-live='polite'>מחפש רשתות... / Scanning...</p>"
            "<button id='rescan' class='secondary' type='button'>סריקה מחדש / Scan again</button>"
            "<label for='ssid'>או הזינו שם רשת ידנית / Or enter a network name</label>"
            "<input id='ssid' name='ssid' maxlength='32' autocomplete='off' dir='auto' value='");
        appendHtmlValue(page, setupDefaults.ssid);
        page += F("'>"
            "<label for='password'>סיסמת הרשת / Wi-Fi password</label>"
            "<input id='password' name='password' type='password' maxlength='64' autocomplete='new-password' dir='auto' value='");
        appendHtmlValue(page, setupDefaults.password);
        page += F("'>"
            "<label class='passwordToggle' id='wifiPasswordToggleLabel' hidden><input id='showWifiPassword' type='checkbox' aria-controls='password'>הצגת סיסמת הרשת / Show Wi-Fi password</label>"
            "<p class='hint'>לרשת פתוחה השאירו את הסיסמה ריקה. / Leave blank for an open network.</p>"
            "<div class='server'><h2>2. פרטי שרת / Server details</h2>");
        if (hasDeviceConfig) {
            page += F("<p class='hint'>כדי לשמור את הגדרות השרת השאירו את כל שדות השרת ריקים. "
                "/ To keep current server settings, leave all server fields blank.</p>");
        }
        page += F("<label for='host'>כתובת השרת / Server hostname or HTTPS address</label>"
            "<input id='host' name='host' maxlength='262' placeholder='https://pub.example.com' autocomplete='off' dir='ltr' value='");
        appendHtmlValue(page, setupDefaults.host);
        page += F("'>"
            "<label for='port'>פורט / Server port (usually 443)</label>"
            "<input id='port' name='port' inputmode='numeric' maxlength='5' placeholder='443' dir='ltr' value='");
        appendHtmlValue(page, setupDefaults.port);
        page += F("'>"
            "<label for='id'>שם משתמש היחידה / Device username</label>"
            "<input id='id' name='id' maxlength='32' autocomplete='off' dir='ltr' value='");
        appendHtmlValue(page, setupDefaults.id);
        page += F("'>"
            "<label for='deviceToken'>סיסמת היחידה / Device password</label>"
            "<input id='deviceToken' name='deviceToken' type='password' maxlength='64' autocomplete='new-password' dir='ltr' value='");
        appendHtmlValue(page, setupDefaults.token);
        page += F("'>"
            "<label class='passwordToggle' id='devicePasswordToggleLabel' hidden><input id='showDevicePassword' type='checkbox' aria-controls='deviceToken'>הצגת סיסמת היחידה / Show device password</label>"
            "<p class='hint'>צרו את המשתמש והסיסמה בדף החומרה במערכת הניהול. / Create the username and password on the manager hardware page.</p></div>"
            "<button class='primary' type='submit'>התחברות ושמירה / Connect and save</button></form>"
            "<noscript><p>ללא JavaScript, הזינו שם רשת ידנית. / Without JavaScript, enter the network name manually.</p></noscript>");
        page += F(R"HTML(<script>
        (() => {
            const select = document.getElementById('network');
            const ssid = document.getElementById('ssid');
            const status = document.getElementById('scanStatus');
            const rescan = document.getElementById('rescan');
            const token = document.querySelector("input[name='token']").value;
            for (const [fieldId, toggleId, labelId] of [
                ['password', 'showWifiPassword', 'wifiPasswordToggleLabel'],
                ['deviceToken', 'showDevicePassword', 'devicePasswordToggleLabel']
            ]) {
                const field = document.getElementById(fieldId);
                const toggle = document.getElementById(toggleId);
                document.getElementById(labelId).hidden = false;
                toggle.addEventListener('change', () => {
                    field.type = toggle.checked ? 'text' : 'password';
                });
            }
            let timer;
            let failures = 0;
            select.addEventListener('change', () => {
                if (select.value) ssid.value = select.value;
            });
            async function poll() {
                try {
                    const response = await fetch('/networks', {cache:'no-store'});
                    if (!response.ok) throw new Error('scan unavailable');
                    const data = await response.json();
                    if (data.status !== 'scanning' && data.status !== 'ready') throw new Error('scan failed');
                    failures = 0;
                    if (data.status === 'scanning') {
                        status.textContent = 'מחפש רשתות... / Scanning...';
                        timer = setTimeout(poll, 1500);
                        return;
                    }
                    rescan.disabled = false;
                    const previous = select.value;
                    select.replaceChildren(new Option('בחרו רשת / Select a network', ''));
                    for (const network of data.networks) {
                        const strength = network.rssi >= -60 ? '●●●' : network.rssi >= -75 ? '●●○' : '●○○';
                        const label = network.ssid + ' — ' + strength + (network.open ? ' — פתוחה / Open' : '');
                        select.add(new Option(label, network.ssid));
                    }
                    if (previous && data.networks.some(network => network.ssid === previous)) select.value = previous;
                    select.disabled = !data.networks.length;
                    status.textContent = data.networks.length
                        ? 'בחרו רשת או הזינו שם ידנית. / Select a network or enter its name.'
                        : 'לא נמצאו רשתות. נסו שוב או הזינו שם ידנית. / No networks found. Retry or enter the name.';
                } catch (error) {
                    rescan.disabled = false;
                    if (++failures <= 3) {
                        status.textContent = 'מנסה להתחבר מחדש... / Reconnecting to setup Wi-Fi...';
                        timer = setTimeout(poll, 2000);
                    } else {
                        status.textContent = 'הסריקה לא זמינה. התחברו שוב לרשת ההגדרה או הזינו שם ידנית. / Scan unavailable. Reconnect to setup Wi-Fi or enter the name.';
                    }
                }
            }
            rescan.addEventListener('click', async () => {
                clearTimeout(timer);
                failures = 0;
                rescan.disabled = true;
                status.textContent = 'מחפש רשתות... / Scanning...';
                try {
                    const body = new URLSearchParams({token});
                    const response = await fetch('/scan', {method:'POST', body, cache:'no-store'});
                    if (!response.ok) throw new Error('scan failed');
                    await poll();
                } catch (error) {
                    rescan.disabled = false;
                    status.textContent = 'לא ניתן לסרוק. נסו שוב או הזינו שם ידנית. / Unable to scan. Retry or enter the name.';
                }
            });
            rescan.disabled = true;
            poll();
        })();
        </script>)HTML");
    }
    page += F("</main></body></html>");
    setupServer.sendHeader("Cache-Control", "no-store");
    setupServer.sendHeader("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; connect-src 'self'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
    setupServer.sendHeader("X-Content-Type-Options", "nosniff");
    setupServer.send(status, "text/html; charset=utf-8", page);
}

void failSetup(const char *message) {
    WiFi.disconnect(false, false);
    memset(&pendingConfig, 0, sizeof(pendingConfig));
    setupState = SetupState::Failed;
    setupMessage = message;
    Serial.println("Wi-Fi setup failed");
}

bool isSetupHost() {
    const String host = setupServer.hostHeader();
    return host == "192.168.4.1" || host == "192.168.4.1:80";
}

bool validSetupPost() {
    const String origin = setupServer.header("Origin");
    return isSetupHost() && (!origin.length() || origin == "http://192.168.4.1") &&
        setupServer.arg("token") == setupToken;
}

bool startNetworkScan() {
    const int16_t result = WiFi.scanNetworks(true, false);
    if (result == WIFI_SCAN_FAILED) {
        Serial.println("Unable to start Wi-Fi scan");
        return false;
    }
    return true;
}

void appendJsonString(String &json, const String &value) {
    json += '"';
    for (size_t i = 0; i < value.length(); i++) {
        const unsigned char c = static_cast<unsigned char>(value[i]);
        if (c == '"' || c == '\\') {
            json += '\\';
            json += static_cast<char>(c);
        } else if (c < 0x20) {
            char escaped[7];
            snprintf(escaped, sizeof(escaped), "\\u%04x", c);
            json += escaped;
        } else {
            json += static_cast<char>(c);
        }
    }
    json += '"';
}

void showNetworks() {
    if (!isSetupHost()) {
        setupServer.send(403, "text/plain", "Invalid request");
        return;
    }
    setupServer.sendHeader("Cache-Control", "no-store");
    setupServer.sendHeader("X-Content-Type-Options", "nosniff");
    if (setupState != SetupState::Ready && setupState != SetupState::Failed) {
        setupServer.send(409, "application/json", "{\"status\":\"busy\"}");
        return;
    }
    const int16_t count = WiFi.scanComplete();
    if (count < 0) {
        setupServer.send(200, "application/json",
            count == WIFI_SCAN_RUNNING ? "{\"status\":\"scanning\"}" : "{\"status\":\"error\"}");
        return;
    }
    String json = "{\"status\":\"ready\",\"networks\":[";
    String seen[32];
    size_t added = 0;
    for (int16_t i = 0; i < count && i < 256 && added < 32; i++) {
        const String ssid = WiFi.SSID(static_cast<uint8_t>(i));
        if (!ssid.length() || ssid.length() > 32 || ssid.length() != strlen(ssid.c_str())) continue;
        bool duplicate = false;
        for (size_t j = 0; j < added; j++) if (seen[j] == ssid) duplicate = true;
        if (duplicate) continue;
        seen[added] = ssid;
        if (added++) json += ',';
        json += "{\"ssid\":";
        appendJsonString(json, ssid);
        char signal[20];
        snprintf(signal, sizeof(signal), ",\"rssi\":%ld", static_cast<long>(WiFi.RSSI(static_cast<uint8_t>(i))));
        json += signal;
        json += WiFi.encryptionType(static_cast<uint8_t>(i)) == WIFI_AUTH_OPEN
            ? ",\"open\":true}" : ",\"open\":false}";
    }
    json += "]}";
    setupServer.send(200, "application/json; charset=utf-8", json);
}

void rescanNetworks() {
    if (!validSetupPost()) {
        setupServer.send(403, "text/plain", "Invalid request");
        return;
    }
    if (setupState != SetupState::Ready && setupState != SetupState::Failed) {
        setupServer.send(409, "text/plain", "Setup is already in progress");
        return;
    }
    setupServer.sendHeader("Cache-Control", "no-store");
    if (!startNetworkScan()) {
        setupServer.send(503, "text/plain", "Unable to start scan");
        return;
    }
    setupServer.send(202, "text/plain", "Scanning");
}

void redirectToSetup() {
    setupServer.sendHeader("Cache-Control", "no-store");
    setupServer.sendHeader("Location", "http://192.168.4.1/");
    setupServer.send(302, "text/plain", "Open Wi-Fi setup");
}

void showSetup() {
    if (!isSetupHost()) return redirectToSetup();
    sendSetupPage();
}

void saveSetupRequest() {
    if (!validSetupPost()) {
        setupServer.send(403, "text/plain", "Invalid request");
        return;
    }
    if (setupState == SetupState::Disconnecting || setupState == SetupState::Connecting ||
        setupState == SetupState::Saved) {
        setupServer.send(409, "text/plain", "Setup is already in progress");
        return;
    }
    const String manualSsid = setupServer.arg("ssid");
    const String ssid = manualSsid.length() ? manualSsid : setupServer.arg("network");
    const String password = setupServer.arg("password");
    const String host = setupServer.arg("host");
    const String port = setupServer.arg("port");
    const String id = setupServer.arg("id");
    const String deviceToken = setupServer.arg("deviceToken");
    if ((!setupServer.hasArg("ssid") && !setupServer.hasArg("network")) || !setupServer.hasArg("password") ||
        ssid.length() != strlen(ssid.c_str()) || password.length() != strlen(password.c_str()) ||
        !validWifiCredentials(ssid.c_str(), password.c_str())) {
        setupState = SetupState::Failed;
        setupMessage = "שם הרשת או הסיסמה אינם תקינים. / Invalid network name or password.";
        sendSetupPage(400);
        return;
    }
    DeviceConfiguration candidate = {};
    if (hasDeviceConfig && !host.length() && !port.length() && !id.length() && !deviceToken.length()) {
        candidate = deviceConfig;
    } else {
        const char *hostname = host.c_str();
        size_t hostnameLength = host.length();
        if (hostnameLength >= 8 && strncmp(hostname, "https://", 8) == 0) {
            hostname += 8;
            hostnameLength -= 8;
            if (hostnameLength && hostname[hostnameLength - 1] == '/') hostnameLength--;
        }
        unsigned long parsedPort = 0;
        bool validPort = port.length() <= 5;
        for (size_t i = 0; i < port.length(); i++) {
            if (port[i] < '0' || port[i] > '9') { validPort = false; break; }
            parsedPort = parsedPort * 10 + (port[i] - '0');
        }
        if (!port.length()) parsedPort = 443;
        if (!validPort || parsedPort == 0 || parsedPort > 65535 ||
            host.length() != strlen(host.c_str()) || id.length() != strlen(id.c_str()) ||
            deviceToken.length() != strlen(deviceToken.c_str()) ||
            hostnameLength >= sizeof(candidate.host) || id.length() >= sizeof(candidate.id) ||
            deviceToken.length() >= sizeof(candidate.token)) {
            setupState = SetupState::Failed;
            setupMessage = "פרטי השרת אינם תקינים. / Invalid server settings.";
            sendSetupPage(400);
            return;
        }
        memcpy(candidate.host, hostname, hostnameLength);
        candidate.port = static_cast<uint16_t>(parsedPort);
        memcpy(candidate.id, id.c_str(), id.length());
        memcpy(candidate.token, deviceToken.c_str(), deviceToken.length());
    }
    candidate.version = 1;
    memset(&candidate.wifi, 0, sizeof(candidate.wifi));
    candidate.wifi.version = 1;
    memcpy(candidate.wifi.ssid, ssid.c_str(), ssid.length());
    memcpy(candidate.wifi.password, password.c_str(), password.length());
    if (!validDeviceConfiguration(candidate)) {
        setupState = SetupState::Failed;
        setupMessage = "פרטי השרת אינם תקינים. / Invalid server settings.";
        sendSetupPage(400);
        return;
    }
    pendingConfig = candidate;
    setupState = SetupState::Disconnecting;
    setupMessage = "מתחבר לרשת, נא להמתין... / Connecting, please wait...";
    attemptStarted = millis();
    setupServer.sendHeader("Cache-Control", "no-store");
    setupServer.sendHeader("Location", "/");
    setupServer.send(303, "text/plain", "Connecting");
    WiFi.disconnect(false, false);
}

bool startSetupPortal() {
    if (socketStarted) {
        socketClient.disconnect();
        socketStarted = false;
    }
    WiFi.disconnect(false, false);
    if (!WiFi.mode(WIFI_AP_STA) ||
        !WiFi.softAPConfig(setupAddress, setupAddress, IPAddress(255, 255, 255, 0))) {
        Serial.println("Unable to configure Wi-Fi setup access point");
        return false;
    }
    WiFi.setAutoReconnect(false);
    char apName[24];
    const uint64_t mac = ESP.getEfuseMac();
    snprintf(apName, sizeof(apName), "ToPay-%06lX%06lX",
        (unsigned long)((mac >> 24) & 0xFFFFFF), (unsigned long)(mac & 0xFFFFFF));
    if (!WiFi.softAP(apName, SETUP_AP_PASSWORD)) {
        Serial.println("Unable to start Wi-Fi setup access point; check the setup password");
        return false;
    }
    setupToken = String(esp_random(), HEX) + String(esp_random(), HEX) +
        String(esp_random(), HEX) + String(esp_random(), HEX);
    if (!setupRoutesReady) {
        const char *headers[] = { "Origin" };
        setupServer.collectHeaders(headers, 1);
        setupServer.on("/", HTTP_GET, showSetup);
        setupServer.on("/save", HTTP_POST, saveSetupRequest);
        setupServer.on("/networks", HTTP_GET, showNetworks);
        setupServer.on("/scan", HTTP_POST, rescanNetworks);
        setupServer.onNotFound([]() {
            if (setupServer.method() != HTTP_GET) {
                setupServer.send(404, "text/plain", "Not found");
                return;
            }
            redirectToSetup();
        });
        setupRoutesReady = true;
    }
    setupServer.begin();
    if (!setupDns.start(53, "*", setupAddress)) {
        Serial.println("Setup DNS failed; open http://192.168.4.1/ manually");
    }
    setupState = SetupState::Ready;
    setupMessage = setupDefaultsError
        ? "לא ניתן לקרוא פרטי הגדרה מוקדמים. הזינו אותם ידנית. / Unable to read prefilled settings; enter them manually."
        : "בחרו רשת לחיבור. / Enter the network details.";
    startNetworkScan();
    Serial.print("Wi-Fi setup access point: ");
    Serial.println(apName);
    Serial.println("Open http://192.168.4.1/");
    return true;
}

void updateSetupPortal() {
    setupDns.processNextRequest();
    setupServer.handleClient();
    if (setupState == SetupState::Disconnecting) {
        if (WiFi.scanComplete() == WIFI_SCAN_RUNNING) {
            if (millis() - attemptStarted >= 10000) {
                failSetup("הסריקה נמשכת זמן רב מדי. נסו שוב. / Scan timed out. Please retry.");
            }
            return;
        }
        if (WiFi.status() != WL_CONNECTED) {
            WiFi.scanDelete();
            const wl_status_t result = WiFi.begin(pendingConfig.wifi.ssid, pendingConfig.wifi.password);
            if (result == WL_CONNECT_FAILED || result == WL_NO_SHIELD) {
                failSetup("לא ניתן להתחיל חיבור. / Unable to start connection.");
                return;
            }
            attemptStarted = millis();
            setupState = SetupState::Connecting;
        } else if (millis() - attemptStarted >= 5000) {
            failSetup("לא ניתן להתנתק מהרשת הקודמת. / Unable to disconnect from the previous network.");
        }
    } else if (setupState == SetupState::Connecting) {
        if (WiFi.status() == WL_CONNECTED) {
            if (!saveDeviceConfiguration(wifiStore, pendingConfig)) {
                failSetup("לא ניתן לשמור במכשיר. / Unable to save on the device.");
                return;
            }
            clearSetupDefaults();
            memset(&pendingConfig, 0, sizeof(pendingConfig));
            setupState = SetupState::Saved;
            setupMessage = "הרשת התחברה וההגדרות נשמרו. היחידה תופעל מחדש ותנסה להתחבר לשרת. "
                "/ Wi-Fi connected and settings saved. The unit will restart and try to connect to the server.";
            savedAt = millis();
            Serial.println("Wi-Fi configured; restarting shortly");
        } else if (millis() - attemptStarted >= 25000) {
            failSetup("החיבור נכשל. בדקו את השם והסיסמה ונסו שוב. / Connection failed; check the details and retry.");
        }
    } else if (setupState == SetupState::Saved && millis() - savedAt >= 5000) {
        if (!WiFi.softAPdisconnect(true)) Serial.println("Unable to stop setup access point before restart");
        ESP.restart();
    }
}

void setup() {
    Serial.begin(115200);
    pinMode(SETUP_BUTTON_PIN, INPUT_PULLUP);
    if (xTaskCreate(watchSetupButton, "setup-button", 2048, nullptr, 1, nullptr) != pdPASS) {
        Serial.println("Unable to start setup button monitor");
    }
    WiFi.persistent(false);
    const WifiLoadResult result = loadDeviceConfiguration(wifiStore, deviceConfig);
    hasDeviceConfig = result == WifiLoadResult::Loaded;
    memset(&setupDefaults, 0, sizeof(setupDefaults));
    setupDefaultsError = false;
    if (result == WifiLoadResult::Missing) loadSetupDefaults();
    if (result != WifiLoadResult::Loaded) {
        if (result == WifiLoadResult::Error) Serial.println("Unable to read saved device configuration");
        setupMode = true;
        setupRunning = startSetupPortal();
        lastSetupAttempt = millis();
        return;
    }
    WiFi.mode(WIFI_STA);
    WiFi.setAutoReconnect(true);
    WiFi.begin(deviceConfig.wifi.ssid, deviceConfig.wifi.password);
    lastWifiAttempt = millis();
    Serial.println("Connecting to saved Wi-Fi; waiting for server connection");
    configTime(0, 0, NTP_SERVER);
}

void loop() {
    updateOutput();
    if (setupRequested && !setupMode) {
        stopOutput();
        setupRequested = false;
        setupMode = true;
        setupRunning = startSetupPortal();
        lastSetupAttempt = millis();
    }
    if (setupMode) {
        if (setupRunning) {
            updateSetupPortal();
        } else if (millis() - lastSetupAttempt >= 15000) {
            setupRunning = startSetupPortal();
            lastSetupAttempt = millis();
        }
        delay(10);
        return;
    }
    if (strstr(SERVER_CA, "REPLACE_WITH_CA_CERTIFICATE")) {
        static bool reported = false;
        if (!reported) {
            Serial.println("Remove the example CA placeholder in config.h");
            reported = true;
        }
        delay(1000);
        return;
    }
    if (WiFi.status() != WL_CONNECTED) {
        stopDisconnectedOutputs();
        if (socketStarted) {
            socketClient.disconnect();
            socketStarted = false;
        }
        if (millis() - lastWifiAttempt >= 15000) {
            WiFi.begin(deviceConfig.wifi.ssid, deviceConfig.wifi.password);
            lastWifiAttempt = millis();
            Serial.println("Connecting to Wi-Fi");
        }
        delay(100);
        return;
    }
    if (!socketStarted) {
        if (time(nullptr) < 1704067200) {
            if (millis() - lastTimeNotice >= 30000) {
                Serial.println("Waiting for NTP time synchronization");
                lastTimeNotice = millis();
            }
            delay(100);
            return;
        }
        const String credential = String(deviceConfig.id) + ":" + String(deviceConfig.token);
        const String encoded = base64::encode(credential);
        if (encoded == "-FAIL-") {
            Serial.println("Unable to prepare device authentication");
            delay(5000);
            return;
        }
        deviceHeaders = String("X-Device-Id: ") + deviceConfig.id + "\r\nAuthorization: Basic " + encoded;
        if (SERVER_CA[0] == '\0') {
            socketClient.beginSslWithBundle(deviceConfig.host, deviceConfig.port, "/hardware/connect", publicCaBundle);
        } else {
            socketClient.beginSslWithCA(deviceConfig.host, deviceConfig.port, "/hardware/connect", SERVER_CA);
        }
        socketClient.setExtraHeaders(deviceHeaders.c_str());
        socketClient.onEvent(onSocketEvent);
        socketClient.setReconnectInterval(5000);
        socketStarted = true;
    }
    socketClient.loop();
    delay(10);
}
