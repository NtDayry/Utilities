#include "mqtt_service.h"
#include "config.h"

#if USE_WIFI_MQTT

#include "lorawan_service.h"
#include "meter_reader.h"
#include "payload.h"
#include "wifi_service.h"
#include <PubSubClient.h>
#include <WiFi.h>

namespace MqttService {
namespace {
constexpr uint32_t BACKOFF_MIN_MS = 2000;
constexpr uint32_t BACKOFF_MAX_MS = 60000;
constexpr uint16_t BUFFER_SIZE = 1024; // JSON ≤ 768 byte + header (ค่าเริ่มต้น PubSubClient = 256)
constexpr const char *STATUS_TOPIC = MQTT_BASE_TOPIC "/status";

WiFiClient net;
PubSubClient mqtt(net);
uint32_t lastAttemptMs = 0;
uint32_t backoffMs = 0; // 0 = ลองต่อได้ทันที
uint32_t lastPublishMs = 0;
uint32_t lastSeq = 0;
bool disabled = false;
meter::Reading reading; // static — ไม่กิน stack ของ net task
char json[768];

const char *orNull(const char *s) { return (s && s[0]) ? s : nullptr; }

bool tryConnect() {
    Serial.printf("[mqtt] connecting %s:%d\n", MQTT_HOST, MQTT_PORT);
    // LWT: broker ประกาศ "offline" ให้เองเมื่อการเชื่อมต่อหลุด
    bool ok = mqtt.connect(MQTT_CLIENT_ID, orNull(MQTT_USER), orNull(MQTT_PASSWORD), STATUS_TOPIC,
                           1, true, "offline");
    if (!ok) {
        Serial.printf("[mqtt] connect failed state=%d\n", mqtt.state());
        return false;
    }
    mqtt.publish(STATUS_TOPIC, "online", true);
    Serial.printf("[mqtt] connected, topic %s\n", MQTT_BASE_TOPIC);
    return true;
}

// คืน true เมื่อส่งสำเร็จ
bool publishReading() {
    MeterReader::getLatest(reading);
    if (reading.seq == 0 || reading.seq == lastSeq) return false; // ยังไม่มีค่าใหม่

    payload::DeviceInfo info{};
    info.uptime_s = millis() / 1000;
    info.wifi_rssi = WifiService::rssi();
#if USE_LORAWAN
    info.has_lora = true;
    info.lora_rssi = LoraService::lastRssi();
    info.lora_snr = LoraService::lastSnr();
#endif
    size_t n = payload::buildJson(MeterReader::profile(), reading, info, json, sizeof(json));
    if (n == 0) {
        Serial.println("[mqtt] json buffer too small");
        lastSeq = reading.seq; // ข้ามค่านี้ ไม่วนพิมพ์ซ้ำ
        return false;
    }
    if (!mqtt.publish(MQTT_BASE_TOPIC, (const uint8_t *)json, n, MQTT_RETAIN_DATA)) {
        Serial.println("[mqtt] publish failed");
        return false;
    }
    lastSeq = reading.seq;
    return true;
}
} // namespace

void begin() {
    if (MQTT_HOST[0] == '\0') {
        Serial.println("[mqtt] MQTT_HOST ว่าง — ปิด MQTT (ตั้งค่าใน secrets.ini)");
        disabled = true;
        return;
    }
    mqtt.setServer(MQTT_HOST, MQTT_PORT);
    mqtt.setBufferSize(BUFFER_SIZE);
    mqtt.setKeepAlive(MQTT_KEEPALIVE_S);
    mqtt.setSocketTimeout(5); // รอ CONNACK นานสุด 5 s (ค่าเริ่มต้น 15 s)
}

void loop(uint32_t nowMs) {
    if (disabled || !WifiService::connected()) return;

    if (!mqtt.connected()) {
        if (backoffMs && (uint32_t)(nowMs - lastAttemptMs) < backoffMs) return;
        lastAttemptMs = nowMs;
        if (tryConnect()) {
            backoffMs = 0;
            lastPublishMs = 0; // ส่งค่าทันทีหลังต่อติด
        } else {
            backoffMs = backoffMs == 0 ? BACKOFF_MIN_MS
                                       : (backoffMs * 2 > BACKOFF_MAX_MS ? BACKOFF_MAX_MS
                                                                         : backoffMs * 2);
            return;
        }
    }

    mqtt.loop();
    // ครบรอบแล้ว → ส่งทันทีที่มีค่าใหม่
    if (lastPublishMs == 0 || (uint32_t)(nowMs - lastPublishMs) >= MQTT_PUBLISH_INTERVAL_MS) {
        if (publishReading()) lastPublishMs = nowMs ? nowMs : 1;
    }
}

bool connected() { return mqtt.connected(); }

} // namespace MqttService

#else // !USE_WIFI_MQTT

namespace MqttService {
void begin() {}
void loop(uint32_t) {}
bool connected() { return false; }
} // namespace MqttService

#endif
