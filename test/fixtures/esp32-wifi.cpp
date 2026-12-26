#include <cassert>
#include <cstring>
#include "wifiCredentials.h"

struct FakeStore {
    bool available = true;
    bool present = false;
    bool failWrite = false;
    size_t length = 0;
    unsigned char data[sizeof(WifiCredentials)] = {};
    bool begin(const char *, bool) { return available; }
    void end() {}
    bool isKey(const char *) { return present; }
    size_t getBytesLength(const char *) { return length; }
    size_t getBytes(const char *, void *target, size_t size) {
        if (size != length) return 0;
        memcpy(target, data, size);
        return size;
    }
    size_t putBytes(const char *, const void *source, size_t size) {
        if (failWrite) return 0;
        memcpy(data, source, size);
        present = true;
        length = size;
        return size;
    }
};

int main() {
    assert(!validWifiCredentials("", "password"));
    assert(!validWifiCredentials("network", "short"));
    assert(validWifiCredentials("network", ""));
    assert(validWifiCredentials("network", "password"));
    assert(validWifiCredentials("network", "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"));
    assert(!validWifiCredentials("network", "g123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"));
    assert(!validWifiCredentials("123456789012345678901234567890123", "password"));

    DeviceConfiguration device = {};
    device.version = device.wifi.version = 1;
    strcpy(device.wifi.ssid, "store");
    strcpy(device.host, "example.test");
    device.port = 443;
    strcpy(device.id, "unit-1");
    strcpy(device.token, "0000");
    assert(validDeviceConfiguration(device));
    strcpy(device.token, "pass word:1");
    assert(validDeviceConfiguration(device));
    strcpy(device.token, "123");
    assert(!validDeviceConfiguration(device));
    strcpy(device.token, "    ");
    assert(!validDeviceConfiguration(device));

    FakeStore store;
    WifiCredentials saved = {};
    assert(loadWifiCredentials(store, saved) == WifiLoadResult::Missing);
    store.available = false;
    assert(loadWifiCredentials(store, saved) == WifiLoadResult::Error);
    store.available = true;
    WifiCredentials input = {};
    input.version = 1;
    strcpy(input.ssid, "store");
    strcpy(input.password, "password");
    assert(saveWifiCredentials(store, input));
    assert(loadWifiCredentials(store, saved) == WifiLoadResult::Loaded);
    assert(strcmp(saved.ssid, "store") == 0 && strcmp(saved.password, "password") == 0);

    strcpy(input.ssid, "other");
    store.failWrite = true;
    assert(!saveWifiCredentials(store, input));
    assert(loadWifiCredentials(store, saved) == WifiLoadResult::Loaded);
    assert(strcmp(saved.ssid, "store") == 0);
    store.failWrite = false;
    store.data[0] = 2;
    assert(loadWifiCredentials(store, saved) == WifiLoadResult::Error);
    store.length = 1;
    assert(loadWifiCredentials(store, saved) == WifiLoadResult::Error);

    SetupButton button;
    assert(!button.update(true, 100));
    assert(!button.update(true, 5099));
    assert(button.update(true, 5100));
    assert(!button.update(true, 9000));
    assert(!button.update(false, 9001));
    assert(!button.update(true, UINT32_MAX - 1000));
    assert(button.update(true, 3999));
}
