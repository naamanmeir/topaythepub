#include <cassert>
#include "esp32-compat.h"
#include "esp32.ino"

const char *testToken = "pass word:1";

bool anyOutputActive() {
    for (const auto &output : outputSequences) if (output.active) return true;
    return false;
}

void submit(const char *ssid, const char *password, const char *host = "https://example.test/",
            const char *id = "test", const char *deviceToken = testToken, const char *port = "",
            const char *network = "") {
    setupServer.args = { {"token", setupToken}, {"ssid", ssid}, {"password", password},
        {"host", host}, {"port", port}, {"id", id}, {"deviceToken", deviceToken}, {"network", network} };
    saveSetupRequest();
}

int main(int argc, char **argv) {
    SetupDefaults initial = {};
    memcpy(initial.magic, "TPSET01", 8);
    strcpy(initial.ssid, "pre'&<>");
    strcpy(initial.password, "pass'&<>");
    strcpy(initial.host, "example.test");
    strcpy(initial.port, "8443");
    strcpy(initial.id, "first");
    strcpy(initial.token, testToken);
    memset(fakeDefaultsSector, 0xff, sizeof(fakeDefaultsSector));
    memcpy(fakeDefaultsSector, &initial, sizeof(initial));
    partitionReadFails = true;
    loadSetupDefaults();
    assert(setupDefaultsError && !setupDefaults.ssid[0]);
    partitionReadFails = false;
    setupDefaultsError = false;
    memset(fakeDefaultsSector, 0xff, sizeof(fakeDefaultsSector));
    loadSetupDefaults();
    assert(!setupDefaultsError && !setupDefaults.ssid[0]);
    SetupDefaults invalid = initial;
    memset(invalid.ssid, 'x', sizeof(invalid.ssid));
    memcpy(fakeDefaultsSector, &invalid, sizeof(invalid));
    loadSetupDefaults();
    assert(setupDefaultsError && !setupDefaults.ssid[0]);
    memcpy(fakeDefaultsSector, &initial, sizeof(initial));
    setup();
    onSocketEvent(WStype_CONNECTED, nullptr, 0);
#if defined(CONFIG_IDF_TARGET_ESP32S3)
    assert(socketClient.lastMessage == "V2:1.3.0:ESP32S3:31");
#else
    assert(socketClient.lastMessage == "V2:1.3.0:ESP32:31");
#endif
    if (argc == 2 && strcmp(argv[1], "--page") == 0) {
        showSetup();
        printf("%s", setupServer.body.c_str());
        return 0;
    }
    const char pulse[] = "P1:42:18:1:3000:4:1000";
    startOutput(reinterpret_cast<const uint8_t *>(pulse), strlen(pulse));
    assert(socketClient.lastMessage == "A1:42:started" && fakePins()[18] == HIGH);
    for (int i = 0; i < 4; i++) {
        fakeTime() += 2999;
        updateOutput();
        assert(fakePins()[18] == HIGH);
        fakeTime() += 1;
        updateOutput();
        assert(fakePins()[18] == LOW);
        if (i < 3) {
            fakeTime() += 1000;
            updateOutput();
            assert(fakePins()[18] == HIGH);
        }
    }
    assert(socketClient.lastMessage == "A1:42:done" && !anyOutputActive());
    startOutput(reinterpret_cast<const uint8_t *>(pulse), strlen(pulse));
    const char stop[] = "S1:44";
    handleStop(reinterpret_cast<const uint8_t *>(stop), strlen(stop));
    assert(socketClient.lastMessage == "A1:44:stopped" && !anyOutputActive() && fakePins()[18] == LOW);
    startOutput(reinterpret_cast<const uint8_t *>(pulse), strlen(pulse));
    onSocketEvent(WStype_DISCONNECTED, nullptr, 0);
    assert(!anyOutputActive() && fakePins()[18] == LOW);
    const char unsafe[] = "P1:43:0:1:3000:4:1000";
    startOutput(reinterpret_cast<const uint8_t *>(unsafe), strlen(unsafe));
    assert(socketClient.lastMessage == "A1:43:rejected" && !anyOutputActive());
    const char firstParallel[] = "P1:60:18:1:100:1:0";
#if defined(CONFIG_IDF_TARGET_ESP32S3)
    const int secondPin = 17;
    const char secondParallel[] = "P1:61:17:0:200:1:0";
    const char longParallel[] = "P1:65:17:0:1000:1:0";
#else
    const int secondPin = 19;
    const char secondParallel[] = "P1:61:19:0:200:1:0";
    const char longParallel[] = "P1:65:19:0:1000:1:0";
#endif
    startOutput(reinterpret_cast<const uint8_t *>(firstParallel), strlen(firstParallel));
    startOutput(reinterpret_cast<const uint8_t *>(secondParallel), strlen(secondParallel));
    assert(socketClient.lastMessage == "A1:61:started" && fakePins()[18] == HIGH && fakePins()[secondPin] == LOW);
    startOutput(reinterpret_cast<const uint8_t *>(firstParallel), strlen(firstParallel));
    assert(socketClient.lastMessage == "A1:60:rejected" && fakePins()[18] == HIGH && fakePins()[secondPin] == LOW);
    fakeTime() += 100;
    updateOutput();
    assert(socketClient.lastMessage == "A1:60:done" && fakePins()[18] == LOW && fakePins()[secondPin] == LOW);
    fakeTime() += 100;
    updateOutput();
    assert(socketClient.lastMessage == "A1:61:done" && fakePins()[secondPin] == HIGH && !anyOutputActive());
#if defined(CONFIG_IDF_TARGET_ESP32S3)
    const char rgb[] = "R1:50:4:5:6:1:255:128:64:1000:1:0:200";
    const char secondRgb[] = "R1:62:7:15:16:1:64:32:16:2000:1:0:0";
    const char overlapRgb[] = "P1:63:5:1:100:1:0";
#else
    const char rgb[] = "R1:50:18:19:21:1:255:128:64:1000:1:0:200";
    const char secondRgb[] = "R1:62:22:23:25:1:64:32:16:2000:1:0:0";
    const char overlapRgb[] = "P1:63:19:1:100:1:0";
#endif
    startRgb(reinterpret_cast<const uint8_t *>(rgb), strlen(rgb), false);
    assert(socketClient.lastMessage == "A1:50:started" && fakePwm()[0] == 0);
    startRgb(reinterpret_cast<const uint8_t *>(secondRgb), strlen(secondRgb), false);
    assert(socketClient.lastMessage == "A1:62:started" && fakePwm()[3] == 64 && fakePwm()[4] == 32);
    startOutput(reinterpret_cast<const uint8_t *>(overlapRgb), strlen(overlapRgb));
    assert(socketClient.lastMessage == "A1:63:rejected" && fakePwm()[3] == 64);
#if !defined(CONFIG_IDF_TARGET_ESP32S3)
    const char thirdRgb[] = "R1:64:26:27:32:1:64:32:16:1000:1:0:0";
    startRgb(reinterpret_cast<const uint8_t *>(thirdRgb), strlen(thirdRgb), false);
    assert(socketClient.lastMessage == "A1:64:rejected" && fakePwm()[3] == 64);
#endif
    fakeTime() += 100;
    updateOutput();
    assert(fakePwm()[0] == 127 && fakePwm()[1] == 63);
    fakeTime() += 100;
    updateOutput();
    assert(fakePwm()[0] == 255 && fakePwm()[1] == 128);
    fakeTime() += 700;
    updateOutput();
    assert(fakePwm()[0] == 127);
    fakeTime() += 100;
    updateOutput();
    assert(socketClient.lastMessage == "A1:50:done" && fakePwm()[0] == 0 && fakePwm()[3] == 64);
    handleStop(reinterpret_cast<const uint8_t *>(stop), strlen(stop));
    assert(socketClient.lastMessage == "A1:44:stopped" && fakePwm()[3] == 0 && !anyOutputActive());

    const char strip[] = "N1:51:18:3:255:64:0:1000:1:0:200";
    startRgb(reinterpret_cast<const uint8_t *>(strip), strlen(strip), true);
    startOutput(reinterpret_cast<const uint8_t *>(longParallel), strlen(longParallel));
    fakeTime() += 200;
    updateOutput();
    assert(fakePixels().size() == 3 && fakePixels()[0] == 0xff4000);
    onSocketEvent(WStype_DISCONNECTED, nullptr, 0);
    assert(!anyOutputActive() && fakePixels()[0] == 0 && fakePins()[secondPin] == HIGH);

    const char relayOn[] = "L1:52:18:1:1";
    setRelay(reinterpret_cast<const uint8_t *>(relayOn), strlen(relayOn));
    assert(socketClient.lastMessage == "A1:52:done" && fakePins()[18] == HIGH);
    startOutput(reinterpret_cast<const uint8_t *>(pulse), strlen(pulse));
    assert(socketClient.lastMessage == "A1:42:rejected" && fakePins()[18] == HIGH);
    onSocketEvent(WStype_DISCONNECTED, nullptr, 0);
    assert(fakePins()[18] == LOW && latchedLevels[18] == 0);
    const char relayLow[] = "L1:54:18:0:1";
    setRelay(reinterpret_cast<const uint8_t *>(relayLow), strlen(relayLow));
    assert(fakePins()[18] == LOW);
    handleStop(reinterpret_cast<const uint8_t *>(stop), strlen(stop));
    assert(fakePins()[18] == HIGH && latchedLevels[18] == 0);
    const char invalidRgb[] = "R1:53:18:18:21:1:255:128:64:1000:1:0:200";
    startRgb(reinterpret_cast<const uint8_t *>(invalidRgb), strlen(invalidRgb), false);
    assert(socketClient.lastMessage == "A1:53:rejected" && !anyOutputActive());
    fakeTime() = 0;
    assert(setupMode && setupRunning && !wifiStore.present && WiFi.beginCount == 0);
    assert(WiFi.apName == "ToPay-665544332211");
    assert(WiFi.scanStarts == 1);

    setupServer.host = "connectivity.example";
    showSetup();
    assert(setupServer.response == 302);
    setupServer.host = "192.168.4.1";
    showSetup();
    assert(setupServer.response == 200);
    assert(setupServer.body.find("name='network'") != String::npos);
    assert(setupServer.body.find("name='ssid'") != String::npos);
    assert(setupServer.body.find("value='pre&#39;&amp;&lt;&gt;'") != String::npos);
    assert(setupServer.body.find("value='pass&#39;&amp;&lt;&gt;'") != String::npos);
    assert(setupServer.body.find("value='example.test'") != String::npos);
    assert(setupServer.body.find("value='8443'") != String::npos);
    assert(setupServer.body.find("value='first'") != String::npos);
    assert(setupServer.body.find(testToken) != String::npos);

    WiFi.scanState = WIFI_SCAN_RUNNING;
    showNetworks();
    assert(setupServer.body == "{\"status\":\"scanning\"}");
    WiFi.networks = { {"Cafe\"\\\n<script>", -55, WIFI_AUTH_OPEN},
        {"Cafe\"\\\n<script>", -80, WIFI_AUTH_OPEN}, {"store", -70, WIFI_AUTH_WPA2_PSK}, {"", -80, WIFI_AUTH_OPEN} };
    WiFi.scanState = static_cast<int>(WiFi.networks.size());
    showNetworks();
    assert(setupServer.body == "{\"status\":\"ready\",\"networks\":["
        "{\"ssid\":\"Cafe\\\"\\\\\\u000a<script>\",\"rssi\":-55,\"open\":true},"
        "{\"ssid\":\"store\",\"rssi\":-70,\"open\":false}]}");
    setupServer.origin = "http://other.example";
    setupServer.args = { {"token", setupToken} };
    rescanNetworks();
    assert(setupServer.response == 403 && WiFi.scanStarts == 1);
    setupServer.origin = "http://192.168.4.1";
    setupServer.args["token"] = "wrong";
    rescanNetworks();
    assert(setupServer.response == 403 && WiFi.scanStarts == 1);
    setupServer.args["token"] = setupToken;
    rescanNetworks();
    assert(setupServer.response == 202 && WiFi.scanStarts == 2);
    WiFi.scanFails = true;
    rescanNetworks();
    assert(setupServer.response == 503);
    showNetworks();
    assert(setupServer.body == "{\"status\":\"error\"}");
    WiFi.scanFails = false;

    submit("store", "short");
    assert(setupServer.response == 400 && !wifiStore.present && WiFi.beginCount == 0);
    submit("store", "password", "http://example.test");
    assert(setupServer.response == 400 && !wifiStore.present && WiFi.beginCount == 0);
    submit("store", "password", "example.test", "test", "bad");
    assert(setupServer.response == 400 && !wifiStore.present && WiFi.beginCount == 0);
    submit("store", "password", "example.test", "test", testToken, "65536");
    assert(setupServer.response == 400 && !wifiStore.present && WiFi.beginCount == 0);
    setupServer.origin = "http://other.example";
    submit("store", "password");
    assert(setupServer.response == 403 && !wifiStore.present);
    setupServer.origin = "http://192.168.4.1";

    submit("", "password");
    assert(setupServer.response == 400 && !wifiStore.present);
    setupServer.args["network"] = "store";
    saveSetupRequest();
    assert(setupServer.response == 303 && setupState == SetupState::Disconnecting && !wifiStore.present);
    WiFi.scanState = WIFI_SCAN_RUNNING;
    updateSetupPortal();
    assert(setupState == SetupState::Disconnecting && WiFi.beginCount == 0);
    WiFi.scanState = 0;
    updateSetupPortal();
    assert(setupState == SetupState::Connecting && WiFi.beginCount == 1 && !wifiStore.present &&
        WiFi.attemptedSsid == "store");
    rescanNetworks();
    assert(setupServer.response == 409);
    fakeTime() += 25000;
    updateSetupPortal();
    assert(setupState == SetupState::Failed && !wifiStore.present && WiFi.apEnabled && !ESP.restarted);

    submit("store", "password", "https://example.test/", "test", testToken, "", "wrong-network");
    updateSetupPortal();
    assert(WiFi.attemptedSsid == "store");
    WiFi.state = WL_CONNECTED;
    updateSetupPortal();
    assert(setupState == SetupState::Saved && wifiStore.present);
    DeviceConfiguration saved = {};
    assert(loadDeviceConfiguration(wifiStore, saved) == WifiLoadResult::Loaded);
    assert(strcmp(saved.wifi.ssid, "store") == 0 && strcmp(saved.wifi.password, "password") == 0);
    assert(strcmp(saved.host, "example.test") == 0 && saved.port == 443);
    assert(strcmp(saved.id, "test") == 0 && strcmp(saved.token, testToken) == 0);
    fakeTime() += 4999;
    updateSetupPortal();
    assert(!ESP.restarted && WiFi.apEnabled);
    fakeTime() += 1;
    updateSetupPortal();
    assert(ESP.restarted && !WiFi.apEnabled && WiFi.apStopCount == 1);

    setupMode = false;
    setupRunning = false;
    setupRequested = false;
    WiFi.state = WL_DISCONNECTED;
    setup();
    assert(!setupMode && WiFi.attemptedSsid == "store" && WiFi.attemptedPassword == "password");
    setupRequested = true;
    ESP.mac = 0xAA5544332211ULL;
    loop();
    assert(setupMode && setupRunning && wifiStore.present);
    assert(WiFi.apName == "ToPay-AA5544332211");
    showSetup();
    assert(setupServer.body.find(testToken) == String::npos);

    submit("new-network", "password", "", "", "", "");
    WiFi.scanState = WIFI_SCAN_RUNNING;
    fakeTime() += 10000;
    updateSetupPortal();
    assert(setupState == SetupState::Failed);
    assert(loadDeviceConfiguration(wifiStore, saved) == WifiLoadResult::Loaded);
    assert(strcmp(saved.wifi.ssid, "store") == 0);
    WiFi.scanState = WIFI_SCAN_FAILED;

    submit("replacement", "password", "new.example", "", "", "");
    assert(setupServer.response == 400 && loadDeviceConfiguration(wifiStore, saved) == WifiLoadResult::Loaded);
    assert(strcmp(saved.host, "example.test") == 0 && strcmp(saved.token, testToken) == 0);

    submit("replacement", "password", "", "", "", "");
    updateSetupPortal();
    fakeTime() += 25000;
    updateSetupPortal();
    assert(setupState == SetupState::Failed);
    assert(loadDeviceConfiguration(wifiStore, saved) == WifiLoadResult::Loaded);
    assert(strcmp(saved.wifi.ssid, "store") == 0);

    submit("replacement", "password");
    updateSetupPortal();
    wifiStore.failWrite = true;
    WiFi.state = WL_CONNECTED;
    updateSetupPortal();
    assert(setupState == SetupState::Failed);
    assert(loadDeviceConfiguration(wifiStore, saved) == WifiLoadResult::Loaded);
    assert(strcmp(saved.wifi.ssid, "store") == 0);

    wifiStore.failWrite = false;
    submit("replacement", "password", "", "", "", "");
    updateSetupPortal();
    WiFi.state = WL_CONNECTED;
    updateSetupPortal();
    assert(setupState == SetupState::Saved);
    assert(loadDeviceConfiguration(wifiStore, saved) == WifiLoadResult::Loaded);
    assert(strcmp(saved.wifi.ssid, "replacement") == 0 && strcmp(saved.token, testToken) == 0);
    deviceConfig = saved;
    assert(startSetupPortal());
    submit("replacement", "password", "new.example", "new-id", testToken, "8443");
    updateSetupPortal();
    WiFi.state = WL_CONNECTED;
    updateSetupPortal();
    assert(setupState == SetupState::Saved);
    assert(loadDeviceConfiguration(wifiStore, saved) == WifiLoadResult::Loaded);
    assert(strcmp(saved.host, "new.example") == 0 && saved.port == 8443);
    deviceConfig = saved;

    setupMode = false;
    setupRequested = true;
    WiFi.apSucceeds = false;
    loop();
    assert(setupMode && !setupRunning);
    WiFi.apSucceeds = true;
    fakeTime() += 15000;
    loop();
    assert(setupRunning);

    setupMode = false;
    setupRequested = false;
    WiFi.state = WL_CONNECTED;
    loop();
    assert(socketStarted && socketClient.host == "new.example" && socketClient.port == 8443);
    assert(socketClient.path == "/hardware/connect");
    assert(socketClient.headers == "X-Device-Id: new-id\r\nAuthorization: Basic bmV3LWlkOnBhc3Mgd29yZDox");
#ifdef TEST_PUBLIC_CA
    assert(socketClient.bundle == publicCaBundle && socketClient.bundle[0] + socketClient.bundle[1] > 0);
    assert(socketClient.ca == nullptr);
#else
    assert(socketClient.ca == SERVER_CA && socketClient.bundle == nullptr);
#endif
}
