#pragma once
#include <cstdint>
#include <cstring>
#include <cstdio>
#include <cstdlib>
#include <map>
#include <string>
#include <functional>
#include <vector>

#define F(value) value
#define HEX 16
#define LOW 0
#define HIGH 1
#define OUTPUT 1
#define INPUT_PULLUP 2
#define pdPASS 1
#define pdMS_TO_TICKS(value) (value)
using std::size_t;

struct String : std::string {
    using std::string::string;
    String() = default;
    String(const std::string &value) : std::string(value) {}
    String(unsigned int value, int) : std::string() {
        char buffer[9];
        snprintf(buffer, sizeof(buffer), "%x", value);
        assign(buffer);
    }
};
inline String operator+(const String &left, const char *right) {
    return String(static_cast<const std::string &>(left) + right);
}
inline String operator+(const String &left, const String &right) {
    return String(static_cast<const std::string &>(left) + static_cast<const std::string &>(right));
}
struct base64 {
    static String encode(const String &text) {
        static const char alphabet[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        String result;
        for (size_t i = 0; i < text.size(); i += 3) {
            unsigned value = static_cast<unsigned char>(text[i]) << 16;
            if (i + 1 < text.size()) value |= static_cast<unsigned char>(text[i + 1]) << 8;
            if (i + 2 < text.size()) value |= static_cast<unsigned char>(text[i + 2]);
            result += alphabet[(value >> 18) & 63];
            result += alphabet[(value >> 12) & 63];
            result += i + 1 < text.size() ? alphabet[(value >> 6) & 63] : '=';
            result += i + 2 < text.size() ? alphabet[value & 63] : '=';
        }
        return result;
    }
};

inline unsigned long &fakeTime() { static unsigned long value = 0; return value; }
inline unsigned long millis() { return fakeTime(); }
inline void delay(unsigned long ms) { fakeTime() += ms; }
inline void vTaskDelay(unsigned long) {}
inline std::map<int, int> &fakePins() { static std::map<int, int> pins; return pins; }
inline int digitalRead(int pin) { return fakePins().count(pin) ? fakePins()[pin] : 1; }
inline void digitalWrite(int pin, int level) { fakePins()[pin] = level; }
inline void pinMode(int, int) {}
inline std::map<int, int> &fakePwm() { static std::map<int, int> values; return values; }
inline double ledcSetup(uint8_t, double frequency, uint8_t) { return frequency; }
inline void ledcWrite(uint8_t channel, uint32_t value) { fakePwm()[channel] = value; }
inline void ledcAttachPin(uint8_t, uint8_t) {}
inline void ledcDetachPin(uint8_t) {}
inline int xTaskCreate(void (*)(void *), const char *, int, void *, int, void *) { return pdPASS; }
inline uint32_t esp_random() { static uint32_t value = 0; return ++value; }
inline void configTime(int, int, const char *) {}

struct esp_partition_t { uint32_t address = 0x10000; uint32_t size = 0x140000; };
constexpr int ESP_OK = 0;
static esp_partition_t fakePartition;
static unsigned char fakeDefaultsSector[0x1000];
static bool partitionReadFails = false;
inline const esp_partition_t *esp_ota_get_running_partition() { return &fakePartition; }
inline int esp_partition_read(const esp_partition_t *partition, size_t offset, void *target, size_t size) {
    if (partitionReadFails || offset != partition->size - 0x1000 || size > sizeof(fakeDefaultsSector)) return -1;
    memcpy(target, fakeDefaultsSector, size);
    return ESP_OK;
}

struct SerialMock {
    void begin(int) {}
    template<typename T> void print(T) {}
    template<typename T> void println(T) {}
};
static SerialMock Serial;

struct EspMock {
    bool restarted = false;
    uint64_t mac = 0x665544332211ULL;
    uint64_t getEfuseMac() { return mac; }
    void restart() { restarted = true; }
};
static EspMock ESP;

struct IPAddress { IPAddress(int, int, int, int) {} };
enum wl_status_t { WL_DISCONNECTED, WL_CONNECTED, WL_CONNECT_FAILED, WL_NO_SHIELD };
enum { WIFI_AP_STA, WIFI_STA };
enum { WIFI_SCAN_RUNNING = -1, WIFI_SCAN_FAILED = -2, WIFI_AUTH_OPEN = 0, WIFI_AUTH_WPA2_PSK = 3 };
struct WiFiMock {
    wl_status_t state = WL_DISCONNECTED;
    bool apSucceeds = true;
    bool apEnabled = false;
    bool apStopSucceeds = true;
    int apStopCount = 0;
    int beginCount = 0;
    int scanState = WIFI_SCAN_FAILED;
    int scanStarts = 0;
    int scanDeletes = 0;
    bool scanFails = false;
    struct Network { String ssid; int rssi; int auth; };
    std::vector<Network> networks;
    String attemptedSsid;
    String attemptedPassword;
    String apName;
    void persistent(bool) {}
    bool mode(int) { return true; }
    bool softAPConfig(IPAddress, IPAddress, IPAddress) { return true; }
    bool softAP(const char *name, const char *) { apName = name; apEnabled = apSucceeds; return apSucceeds; }
    bool softAPdisconnect(bool) { apStopCount++; if (!apStopSucceeds) return false; apEnabled = false; return true; }
    void setAutoReconnect(bool) {}
    bool disconnect(bool, bool) { state = WL_DISCONNECTED; return true; }
    wl_status_t status() { return state; }
    int16_t scanNetworks(bool, bool) {
        scanStarts++;
        if (scanFails) { scanState = WIFI_SCAN_FAILED; return WIFI_SCAN_FAILED; }
        scanState = static_cast<int>(networks.size());
        return WIFI_SCAN_RUNNING;
    }
    int16_t scanComplete() { return scanState; }
    void scanDelete() { scanDeletes++; scanState = WIFI_SCAN_FAILED; }
    String SSID(uint8_t i) { return networks.at(i).ssid; }
    int RSSI(uint8_t i) { return networks.at(i).rssi; }
    int encryptionType(uint8_t i) { return networks.at(i).auth; }
    wl_status_t begin(const char *ssid, const char *password) {
        beginCount++;
        attemptedSsid = ssid;
        attemptedPassword = password;
        state = WL_DISCONNECTED;
        return state;
    }
};
static WiFiMock WiFi;

struct Preferences {
    bool available = true;
    bool present = false;
    bool failWrite = false;
    size_t length = 0;
    unsigned char bytes[512] = {};
    bool begin(const char *, bool) { return available; }
    void end() {}
    bool isKey(const char *) { return present; }
    size_t getBytesLength(const char *) { return length; }
    size_t getBytes(const char *, void *data, size_t size) {
        if (size != length) return 0;
        memcpy(data, bytes, size);
        return size;
    }
    size_t putBytes(const char *, const void *data, size_t size) {
        if (failWrite) return 0;
        memcpy(bytes, data, size);
        length = size;
        present = true;
        return size;
    }
};

enum HTTPMethod { HTTP_GET, HTTP_POST };
struct WebServer {
    int response = 0;
    String body;
    String host = "192.168.4.1";
    String origin = "http://192.168.4.1";
    std::map<std::string, String> args;
    WebServer(IPAddress, int) {}
    void begin() {}
    void handleClient() {}
    void collectHeaders(const char **, size_t) {}
    void on(const char *, HTTPMethod, void (*)()) {}
    void onNotFound(void (*)()) {}
    void sendHeader(const char *, const char *) {}
    void send(int code, const char *, const String &value) { response = code; body = value; }
    String hostHeader() { return host; }
    String header(const char *) { return origin; }
    String arg(const char *key) { return args.count(key) ? args[key] : String(); }
    bool hasArg(const char *key) { return args.count(key) != 0; }
    HTTPMethod method() { return HTTP_GET; }
};

struct DNSServer {
    bool start(int, const char *, IPAddress) { return true; }
    void processNextRequest() {}
};

enum WStype_t { WStype_CONNECTED, WStype_DISCONNECTED, WStype_TEXT, WStype_BIN, WStype_ERROR };
struct WebSocketsClient {
    String lastMessage;
    int sent = 0;
    const uint8_t *bundle = nullptr;
    const char *ca = nullptr;
    String host;
    String path;
    String headers;
    uint16_t port = 0;
    bool sendTXT(String &message) { lastMessage = message; sent++; return true; }
    void disconnect() {}
    void beginSslWithCA(const char *server, uint16_t serverPort, const char *url, const char *cert) {
        host = server; port = serverPort; path = url; ca = cert;
    }
    void beginSslWithBundle(const char *server, uint16_t serverPort, const char *url, const uint8_t *certs) {
        host = server; port = serverPort; path = url; bundle = certs;
    }
    void setExtraHeaders(const char *value) { headers = value; }
    void onEvent(void (*)(WStype_t, uint8_t *, size_t)) {}
    void setReconnectInterval(int) {}
    void loop() {}
};
