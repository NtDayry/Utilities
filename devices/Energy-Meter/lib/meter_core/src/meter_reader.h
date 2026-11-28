// =============================================================================
//  meter_reader.h — อ่านมิเตอร์ Modbus RTU ตามตาราง profile (RS485)
//
//  - begin(): วางแผนรวมก้อนจากตาราง
//  - poll(): เรียกจาก loop() (core 1) อ่านตามรอบ METER_READ_INTERVAL_MS
//  - getLatest(): อ่านค่าล่าสุดได้จากทุก core/task (spinlock)
// =============================================================================
#pragma once
#include "meter_profile.h"

namespace MeterReader {

// idle = เรียกซ้ำระหว่างรอคำตอบ (ใช้เลี้ยง timer/IRQ ของ LoRaMAC) ; คืน false ถ้าตารางใช้ไม่ได้
bool begin(const meter::Profile &profile, void (*idle)() = nullptr);
bool poll(uint32_t nowMs);
void getLatest(meter::Reading &out);
const meter::Profile &profile();

} // namespace MeterReader
