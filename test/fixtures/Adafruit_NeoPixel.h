#pragma once
#include <cstdint>
#include <vector>

#define NEO_GRB 0
#define NEO_KHZ800 0
inline std::vector<uint32_t> &fakePixels() { static std::vector<uint32_t> pixels; return pixels; }
class Adafruit_NeoPixel {
public:
    Adafruit_NeoPixel(uint16_t count, int16_t, uint16_t) { fakePixels().assign(count, 0); }
    uint8_t *getPixels() { return fakePixels().empty() ? nullptr : reinterpret_cast<uint8_t *>(fakePixels().data()); }
    void begin() {}
    uint32_t Color(uint8_t red, uint8_t green, uint8_t blue) {
        return (static_cast<uint32_t>(red) << 16) | (static_cast<uint32_t>(green) << 8) | blue;
    }
    void fill(uint32_t color) { for (auto &pixel : fakePixels()) pixel = color; }
    void show() {}
};
