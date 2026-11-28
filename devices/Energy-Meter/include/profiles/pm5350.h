// =============================================================================
//  Schneider PM5350 — ที่อยู่/ชนิดข้อมูลคงตามโค้ด Energy-PM5350 เดิม (ใช้งานจริงอยู่)
//  ที่อยู่เป็นแบบคู่มือ (นับจาก 1) → อ่านที่ addr-1 ; float32 Hi:Lo ; พลังงาน INT64 Wh
//
//  รูปแบบแถว (ห้ามขึ้นบรรทัดใหม่กลางแถว — tools/gen_codec.py อ่านไฟล์นี้):
//    {"key", ที่อยู่, ชนิด, scale, ทศนิยม, LoRa, loraScale},
// =============================================================================
#pragma once
#include "../meter_profile.h"

namespace profile_pm5350 {
using namespace meter;

constexpr uint8_t PROFILE_ID = 2;

constexpr Field FIELDS[] = {
    // key        addr   type scale  dp lora   loraScale
    {"kwh",       50068, I64, 0.001, 3, L_U32, 1},     // Active Energy Delivered (Into Load), Wh → kWh
    {"v_l1",      50022, F32, 1,     2, L_U16, 10},    // V A-N
    {"v_l2",      50024, F32, 1,     2, L_U16, 10},
    {"v_l3",      50026, F32, 1,     2, L_U16, 10},
    {"v_l12",     50016, F32, 1,     2, L_U16, 10},    // V A-B
    {"v_l23",     50018, F32, 1,     2, L_U16, 10},
    {"v_l31",     50020, F32, 1,     2, L_U16, 10},
    {"a_l1",      50000, F32, 1,     3, L_U24, 1000},
    {"a_l2",      50002, F32, 1,     3, L_U24, 1000},
    {"a_l3",      50004, F32, 1,     3, L_U24, 1000},
    {"a_n",       50006, F32, 1,     3, L_U24, 1000},
    {"kw_l1",     50032, F32, 1,     3, L_S24, 1000},  // kW ; LoRa เป็น W
    {"kw_l2",     50034, F32, 1,     3, L_S24, 1000},
    {"kw_l3",     50036, F32, 1,     3, L_S24, 1000},
    {"kw",        50038, F32, 1,     3, L_S32, 1000},
    {"hz",        21016, F32, 1,     2, L_U16, 100},
    // ---- ส่งทาง MQTT อย่างเดียว ----
    {"a_avg",     50008, F32, 1,     3, L_NONE, 0},
    {"v_ll",      50028, F32, 1,     2, L_NONE, 0},
    {"v_ln",      50030, F32, 1,     2, L_NONE, 0},
    {"kwh_l1",    50056, I64, 0.001, 3, L_NONE, 0},
    {"kwh_l2",    50060, I64, 0.001, 3, L_NONE, 0},
    {"kwh_l3",    50064, I64, 0.001, 3, L_NONE, 0},
};
METER_PROFILE_CHECKS(FIELDS);

// maxGap 0: อ่านเฉพาะช่วงที่มี field จริง (โค้ดเดิมไม่เคยอ่านช่อง 50010–50015 / 50040–50055)
constexpr Profile PROFILE = {PROFILE_ID, "PM5350", 1, 0, 3, FIELDS,
                             sizeof(FIELDS) / sizeof(FIELDS[0]), nullptr};

} // namespace profile_pm5350
