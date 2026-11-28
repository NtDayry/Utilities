// =============================================================================
//  lorawan_service.h — LoRaWAN (Heltec SX1262, OTAA, Class C, AS923)
// =============================================================================
#pragma once

namespace LoraService {

// state machine ของ Heltec — เรียกทุกรอบ loop() (ต้องเรียก Mcu.begin() ใน setup() ก่อน)
void loop();

// เลี้ยง timer/IRQ ของ LoRaMAC ระหว่างงานที่บล็อก (เช่นรอคำตอบ Modbus)
void poll();

// RSSI/SNR ของ downlink ล่าสุด (0 ถ้ายังไม่เคยได้รับ)
int lastRssi();
int lastSnr();

} // namespace LoraService
