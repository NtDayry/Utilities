#include "wifi_service.h"
#include "config.h"
#include <WiFi.h>

#if USE_WIFI_MQTT

// ปิด modem sleep: บอร์ดใช้ไฟเลี้ยงตลอด ได้ latency ต่ำและ MQTT keepalive ไม่หลุด
#ifndef WIFI_NO_SLEEP
#define WIFI_NO_SLEEP 1
#endif
// กำลังส่ง WiFi — ไม่กำหนด = ค่าเริ่มต้นของ core (เช่น -DWIFI_TX_POWER=WIFI_POWER_15dBm)

namespace WifiService {
namespace {
constexpr uint32_t BACKOFF_MIN_MS = 2000;
constexpr uint32_t BACKOFF_MAX_MS = 60000;
constexpr uint32_t CONNECT_TIMEOUT_MS = 15000; // รอผล WiFi.begin() นานสุดเท่านี้ก่อนลองใหม่

uint32_t attemptAt = 0;
uint32_t backoffMs = BACKOFF_MIN_MS;
bool attempting = false;
bool wasConnected = false;
bool disabled = false;

void startAttempt(uint32_t nowMs) {
    Serial.printf("[wifi] connecting to \"%s\"\n", WIFI_SSID);
    WiFi.disconnect(false, false);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    attemptAt = nowMs;
    attempting = true;
}
} // namespace

void begin() {
    if (WIFI_SSID[0] == '\0') {
        Serial.println("[wifi] WIFI_SSID ว่าง — ปิด WiFi (ตั้งค่าใน secrets.ini)");
        disabled = true;
        return;
    }
    WiFi.persistent(false);          // ไม่เขียน flash ทุกครั้งที่ begin()
    WiFi.setHostname(WIFI_HOSTNAME); // core 2.x: ต้องตั้งก่อน WiFi.mode() ถึงจะมีผล
    WiFi.mode(WIFI_STA);
    WiFi.setAutoReconnect(true);
#if WIFI_NO_SLEEP
    WiFi.setSleep(false);
#endif
#ifdef WIFI_TX_POWER
    WiFi.setTxPower(WIFI_TX_POWER);
#endif
    startAttempt(millis());
}

void loop(uint32_t nowMs) {
    if (disabled) return;
    const bool up = WiFi.status() == WL_CONNECTED;
    if (up) {
        if (!wasConnected) {
            Serial.printf("[wifi] connected ip=%s rssi=%d dBm\n", WiFi.localIP().toString().c_str(),
                          WiFi.RSSI());
            wasConnected = true;
        }
        attempting = false;
        backoffMs = BACKOFF_MIN_MS;
        return;
    }
    if (wasConnected) {
        Serial.println("[wifi] lost connection");
        wasConnected = false;
        attempting = true; // ให้ auto-reconnect ลองก่อนภายใน CONNECT_TIMEOUT_MS
        attemptAt = nowMs;
    }
    // ครบเวลาแล้วยังไม่ติด → ลองใหม่เอง แล้วเพิ่ม backoff
    const uint32_t wait = attempting ? CONNECT_TIMEOUT_MS : backoffMs;
    if ((uint32_t)(nowMs - attemptAt) >= wait) {
        if (attempting) {
            attempting = false;
            attemptAt = nowMs;
            backoffMs = backoffMs * 2 > BACKOFF_MAX_MS ? BACKOFF_MAX_MS : backoffMs * 2;
            Serial.printf("[wifi] not connected (status %d), retry in %lus\n", WiFi.status(),
                          (unsigned long)(backoffMs / 1000));
        } else {
            startAttempt(nowMs);
        }
    }
}

bool connected() { return !disabled && WiFi.status() == WL_CONNECTED; }

int rssi() { return connected() ? WiFi.RSSI() : 0; }

} // namespace WifiService

#else // !USE_WIFI_MQTT

namespace WifiService {
void begin() {}
void loop(uint32_t) {}
bool connected() { return false; }
int rssi() { return 0; }
} // namespace WifiService

#endif
