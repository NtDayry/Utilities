// =============================================================================
//  payload.h — สร้าง LoRaWAN payload และ MQTT JSON จากตาราง profile (ไม่พึ่ง Arduino)
//
//  LoRa payload v3 (big-endian):
//    [0]      version = 0x03
//    [1]      profile id (MPR60S = 1, PM5350 = 2, ...)
//    [2..]    mask: 1 bit ต่อ field ที่ส่ง LoRa (เรียงตามตาราง) — 1 = ค่าถูกต้อง
//    [..]     ค่าของทุก field ที่ส่ง LoRa เรียงตามตาราง (ค่าไม่ถูกต้อง = 0)
//  ตัวถอดค่า: codec/chirpstack-codec.js (สร้างจากตารางเดียวกันด้วย tools/gen_codec.py)
// =============================================================================
#pragma once
#include "meter_profile.h"
#include <stddef.h>
#include <stdint.h>

namespace payload {

// คืนจำนวน byte (0 ถ้า cap ไม่พอ)
size_t buildLora(const meter::Profile &p, const meter::Reading &r, uint8_t *buf, size_t cap);

struct DeviceInfo {
    uint32_t uptime_s;
    int wifi_rssi; // 0 = ไม่ใส่
    bool has_lora;
    int lora_rssi;
    int lora_snr;
};

// JSON: {"meter":"<name>","ok":..., <key>:<ค่า>..., "seq","err","uptime",...}
// ไม่ใส่ field ที่ค่าไม่ถูกต้อง และ key ที่ขึ้นต้นด้วย "_" ; คืนความยาว (0 ถ้า cap ไม่พอ)
size_t buildJson(const meter::Profile &p, const meter::Reading &r, const DeviceInfo &info,
                 char *buf, size_t cap);

} // namespace payload
