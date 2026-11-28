// =============================================================================
//  payload.h — แปลง MeterData เป็น LoRaWAN payload (binary) และ MQTT JSON (ไม่พึ่ง Arduino)
// =============================================================================
#pragma once
#include "mpr60s_map.h"
#include <stddef.h>
#include <stdint.h>

namespace payload {

// ---------------------------------------------------------------------------
//  LoRaWAN payload v2 — 46 byte, big-endian, ลำดับคงที่ (ตัวถอดค่า: codec/chirpstack-codec.js)
//
//  byte  ขนาด  ค่า
//   0     1    version = 0x02
//   1     1    flags: b0 ก้อน A ok, b1 ก้อน B ok, b2 ตัวนับพลังงานเป็น MWh, b3 รู้หน่วยแล้ว
//   2     4    Import energy     uint32 (kWh หรือ MWh ตาม b2)
//   6     4    Export energy     uint32
//  10     6    V L1-N, L2-N, L3-N uint16 x0.1 V
//  16     6    V L1-L2, L2-L3, L3-L1 uint16 x0.1 V
//  22    12    I L1, L2, L3, N   uint24 x0.001 A
//  34     4    P total           int32  W
//  38     4    Q total           int32  var
//  42     2    PF total          int16  x0.001
//  44     2    Frequency         uint16 x0.01 Hz
//
//  AS923 รับได้สูงสุด 51 byte ที่ DR0–DR2 → 46 byte ส่งได้ทุก DR
//  (รูปแบบเดิม 54 byte ส่งที่ DR0 ไม่ได้ ไลบรารีจะส่งเฟรมว่างแทน)
// ---------------------------------------------------------------------------
constexpr uint8_t LORA_VERSION = 0x02;
constexpr size_t LORA_PAYLOAD_SIZE = 46;
constexpr size_t LORA_MAX_PAYLOAD_DR0 = 51; // RegionAS923.h MaxPayloadOfDatarateDwell0AS923[0]
static_assert(LORA_PAYLOAD_SIZE <= LORA_MAX_PAYLOAD_DR0, "payload ต้องส่งได้ที่ DR0");

enum : uint8_t {
    FLAG_BLOCK_A_OK = 0x01,
    FLAG_BLOCK_B_OK = 0x02,
    FLAG_ENERGY_MWH = 0x04,
    FLAG_UNIT_KNOWN = 0x08,
};

// คืนจำนวน byte ที่เขียน (0 ถ้า cap ไม่พอ)
size_t buildLora(const mpr60s::MeterData &d, uint8_t *buf, size_t cap);

// ข้อมูลเสริมของอุปกรณ์ที่ใส่ใน JSON
struct DeviceInfo {
    uint32_t uptime_s;
    int wifi_rssi;    // dBm, 0 = ไม่ทราบ
    bool has_lora;    // ใส่ lora_rssi/lora_snr หรือไม่
    int lora_rssi;    // dBm ของ downlink ล่าสุด
    int lora_snr;
};

// JSON สำหรับ MQTT — key ตรงกับค่ามาตรฐานจุดไฟฟ้าของ backend-utilities
// (kw kva kvar pf hz v_ll v_l1-3 a_l1-3 kw_l1-3 kwh) → ตั้ง field path = ชื่อ key ได้เลย
// ค่าของก้อนที่อ่านไม่สำเร็จจะไม่ถูกใส่ (ไม่ส่ง 0 ปลอม) ; "ok" บอกสถานะรวม
// คืนความยาวสตริง (0 ถ้า cap ไม่พอ)
size_t buildJson(const mpr60s::MeterData &d, const DeviceInfo &info, char *buf, size_t cap);

} // namespace payload
