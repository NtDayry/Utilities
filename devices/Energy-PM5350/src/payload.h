// =============================================================================
//  payload.h — แปลง MeterData เป็น LoRaWAN payload (binary) และ MQTT JSON (ไม่พึ่ง Arduino)
// =============================================================================
#pragma once
#include "pm5350_map.h"
#include <stddef.h>
#include <stdint.h>

namespace payload {

// ---------------------------------------------------------------------------
//  LoRaWAN payload v2 (PM5350) — 45 byte, big-endian (ตัวถอดค่า: codec/chirpstack-codec.js)
//
//  byte  ขนาด  ค่า
//   0     1    version = 0x02
//   1     1    flags: b0 ก้อน A (I/V/P) ok, b1 ก้อน B (พลังงาน) ok, b2 ก้อน C (ความถี่) ok
//   2     4    Active energy delivered รวม  uint32 kWh
//   6     6    V A-N, B-N, C-N    uint16 x0.1 V
//  12     6    V A-B, B-C, C-A    uint16 x0.1 V
//  18    12    I A, B, C, N       uint24 x0.001 A
//  30     9    P A, B, C          int24  W
//  39     4    P total            int32  W
//  43     2    Frequency          uint16 x0.01 Hz
//
//  AS923 รับได้สูงสุด 51 byte ที่ DR0–DR2 → 45 byte ส่งได้ทุก DR
//  (รูปแบบเดิม 96 byte ส่งได้เฉพาะ DR3 ขึ้นไป — ถ้า ADR ลด DR ลง ไลบรารีจะส่งเฟรมว่างแทน)
//  พลังงานแยกเฟสส่งทาง MQTT เท่านั้น
// ---------------------------------------------------------------------------
constexpr uint8_t LORA_VERSION = 0x02;
constexpr size_t LORA_PAYLOAD_SIZE = 45;
constexpr size_t LORA_MAX_PAYLOAD_DR0 = 51; // RegionAS923.h MaxPayloadOfDatarateDwell0AS923[0]
static_assert(LORA_PAYLOAD_SIZE <= LORA_MAX_PAYLOAD_DR0, "payload ต้องส่งได้ที่ DR0");

enum : uint8_t {
    FLAG_BLOCK_A_OK = 0x01,
    FLAG_BLOCK_B_OK = 0x02,
    FLAG_BLOCK_C_OK = 0x04,
};

// คืนจำนวน byte ที่เขียน (0 ถ้า cap ไม่พอ)
size_t buildLora(const pm5350::MeterData &d, uint8_t *buf, size_t cap);

// ข้อมูลเสริมของอุปกรณ์ที่ใส่ใน JSON
struct DeviceInfo {
    uint32_t uptime_s;
    int wifi_rssi;    // dBm, 0 = ไม่ทราบ
    bool has_lora;    // ใส่ lora_rssi/lora_snr หรือไม่
    int lora_rssi;    // dBm ของ downlink ล่าสุด
    int lora_snr;
};

// JSON สำหรับ MQTT — key ตรงกับค่ามาตรฐานจุดไฟฟ้าของ backend-utilities
// (kw hz v_ll v_l1-3 a_avg a_l1-3 kw_l1-3 kwh) → ตั้ง field path = ชื่อ key ได้เลย
// ค่าของก้อนที่อ่านไม่สำเร็จจะไม่ถูกใส่ (ไม่ส่ง 0 ปลอม) ; "ok" บอกสถานะรวม
// คืนความยาวสตริง (0 ถ้า cap ไม่พอ)
size_t buildJson(const pm5350::MeterData &d, const DeviceInfo &info, char *buf, size_t cap);

} // namespace payload
