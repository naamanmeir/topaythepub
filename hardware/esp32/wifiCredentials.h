#pragma once

#include <stddef.h>
#include <stdint.h>
#include <string.h>

struct WifiCredentials {
    uint8_t version;
    char ssid[33];
    char password[65];
};

struct DeviceConfiguration {
    uint8_t version;
    WifiCredentials wifi;
    char host[254];
    uint16_t port;
    char id[33];
    char token[65];
};

inline bool validWifiCredentials(const char *ssid, const char *password) {
    const size_t ssidLength = strnlen(ssid, 33);
    const size_t passwordLength = strnlen(password, 65);
    if (ssidLength == 0 || ssidLength > 32 || passwordLength > 64 ||
        (passwordLength > 0 && passwordLength < 8)) return false;
    for (size_t i = 0; i < passwordLength; i++) {
        const char c = password[i];
        if (passwordLength == 64) {
            if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') ||
                (c >= 'A' && c <= 'F'))) return false;
        } else if (c < 32 || c > 126) {
            return false;
        }
    }
    return true;
}

inline bool validServerHost(const char *host) {
    const size_t length = strnlen(host, 254);
    if (length == 0 || length > 253) return false;
    size_t labelLength = 0;
    for (size_t i = 0; i < length; i++) {
        const char c = host[i];
        if (c == '.') {
            if (labelLength == 0 || host[i - 1] == '-') return false;
            labelLength = 0;
        } else {
            if (!((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
                (c >= '0' && c <= '9') || c == '-')) return false;
            if ((labelLength == 0 && c == '-') || ++labelLength > 63) return false;
        }
    }
    return labelLength > 0 && host[length - 1] != '-';
}

inline bool validDeviceConfiguration(const DeviceConfiguration &config) {
    if (config.version != 1 || config.wifi.version != 1 ||
        !validWifiCredentials(config.wifi.ssid, config.wifi.password) ||
        !validServerHost(config.host) || config.port == 0) return false;
    const size_t idLength = strnlen(config.id, sizeof(config.id));
    const size_t passwordLength = strnlen(config.token, sizeof(config.token));
    if (idLength == 0 || idLength > 32 || passwordLength < 4 || passwordLength > 64) return false;
    for (size_t i = 0; i < idLength; i++) {
        const char c = config.id[i];
        if (!((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
            (c >= '0' && c <= '9') || c == '_' || c == '-')) return false;
    }
    bool nonSpace = false;
    for (size_t i = 0; i < passwordLength; i++) {
        const char c = config.token[i];
        if (c < 32 || c > 126) return false;
        if (c != ' ') nonSpace = true;
    }
    return nonSpace;
}

enum class WifiLoadResult { Missing, Loaded, Error };

template<typename Store>
WifiLoadResult loadDeviceConfiguration(Store &store, DeviceConfiguration &config) {
    if (!store.begin("pub-unit", false)) return WifiLoadResult::Error;
    if (!store.isKey("settings")) {
        store.end();
        return WifiLoadResult::Missing;
    }
    DeviceConfiguration saved = {};
    const bool read = store.getBytesLength("settings") == sizeof(saved) &&
        store.getBytes("settings", &saved, sizeof(saved)) == sizeof(saved);
    store.end();
    if (!read || !validDeviceConfiguration(saved)) return WifiLoadResult::Error;
    config = saved;
    return WifiLoadResult::Loaded;
}

template<typename Store>
bool saveDeviceConfiguration(Store &store, const DeviceConfiguration &config) {
    if (!validDeviceConfiguration(config) || !store.begin("pub-unit", false)) return false;
    const bool saved = store.putBytes("settings", &config, sizeof(config)) == sizeof(config);
    store.end();
    return saved;
}

template<typename Store>
WifiLoadResult loadWifiCredentials(Store &store, WifiCredentials &credentials) {
    if (!store.begin("pub-wifi", false)) return WifiLoadResult::Error;
    if (!store.isKey("network")) {
        store.end();
        return WifiLoadResult::Missing;
    }
    WifiCredentials saved = {};
    const bool read = store.getBytesLength("network") == sizeof(saved) &&
        store.getBytes("network", &saved, sizeof(saved)) == sizeof(saved);
    store.end();
    if (!read || saved.version != 1 || !validWifiCredentials(saved.ssid, saved.password)) {
        return WifiLoadResult::Error;
    }
    credentials = saved;
    return WifiLoadResult::Loaded;
}

template<typename Store>
bool saveWifiCredentials(Store &store, const WifiCredentials &credentials) {
    if (credentials.version != 1 || !validWifiCredentials(credentials.ssid, credentials.password) ||
        !store.begin("pub-wifi", false)) return false;
    const bool saved = store.putBytes("network", &credentials, sizeof(credentials)) == sizeof(credentials);
    store.end();
    return saved;
}

class SetupButton {
public:
    bool update(bool pressed, uint32_t now) {
        if (!pressed) {
            holding = false;
            triggered = false;
            return false;
        }
        if (!holding) {
            holding = true;
            started = now;
        }
        if (!triggered && uint32_t(now - started) >= 5000) {
            triggered = true;
            return true;
        }
        return false;
    }
private:
    uint32_t started = 0;
    bool holding = false;
    bool triggered = false;
};
