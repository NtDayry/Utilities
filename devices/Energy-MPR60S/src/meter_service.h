// =============================================================================
//  meter_service.h — อ่านมิเตอร์ MPR60S ผ่าน RS485 (Modbus RTU)
//
//  - poll() เรียกจาก loop() (core 1) อ่านตามรอบ METER_READ_INTERVAL_MS
//  - getLatest() อ่านค่าล่าสุดได้จากทุก core/task (ป้องกันด้วย spinlock)
// =============================================================================
#pragma once
#include "mpr60s_map.h"

namespace MeterService {

// idle = ฟังก์ชันที่ถูกเรียกซ้ำระหว่างรอคำตอบจากมิเตอร์ (ใช้เลี้ยง timer/IRQ ของ LoRaMAC)
void begin(void (*idle)() = nullptr);

// อ่านมิเตอร์เมื่อถึงรอบ — คืน true ถ้ารอบนี้อ่าน (สำเร็จหรือไม่ก็ตาม)
bool poll(uint32_t nowMs);

// สั่งให้รอบถัดไปของ poll() อ่านทันที
void requestRead();

// สำเนาค่าล่าสุด
void getLatest(mpr60s::MeterData &out);

} // namespace MeterService
