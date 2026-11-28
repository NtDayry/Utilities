// =============================================================================
//  mqtt_service.h — ส่งค่ามิเตอร์เป็น JSON ไป MQTT broker
//
//  topic:
//    MQTT_BASE_TOPIC          ข้อมูล JSON ทุก MQTT_PUBLISH_INTERVAL_MS (เมื่อมีค่าใหม่)
//    MQTT_BASE_TOPIC/status   "online" / "offline" (retained, offline = LWT ตอนหลุด)
//  เรียกจาก net task (core 0) เท่านั้น
// =============================================================================
#pragma once
#include <stdint.h>

namespace MqttService {

void begin();
void loop(uint32_t nowMs);
bool connected();

} // namespace MqttService
