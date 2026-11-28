// =============================================================================
//  ENTES MPR60S — docs/MPR60S_Series_User_Manual.pdf หัวข้อ 3.11 (32 bit) + 3.12 (setup)
//  ที่อยู่ตามคู่มือเป็นเลขจริง (0-based) ; ทุกค่าคูณ CT/VT มาแล้ว
//
//  รูปแบบแถว (ห้ามขึ้นบรรทัดใหม่กลางแถว — tools/gen_codec.py อ่านไฟล์นี้):
//    {"key", ที่อยู่, ชนิด, scale, ทศนิยม, LoRa, loraScale},
// =============================================================================
#pragma once
#include "../meter_profile.h"

namespace profile_mpr60s {
using namespace meter;

constexpr uint8_t PROFILE_ID = 1;

constexpr Field FIELDS[] = {
    // key          addr    type scale   dp lora   loraScale
    {"kwh",         0x4078, U32, 1,      0, L_U32, 1},     // Import active energy (kWh หรือ MWh → แปลงใน post)
    {"kwh_export",  0x407A, U32, 1,      0, L_U32, 1},
    {"v_l1",        0x4000, U32, 0.01,   2, L_U16, 10},    // V L-N
    {"v_l2",        0x4002, U32, 0.01,   2, L_U16, 10},
    {"v_l3",        0x4004, U32, 0.01,   2, L_U16, 10},
    {"v_l12",       0x402C, U32, 0.01,   2, L_U16, 10},    // V L-L
    {"v_l23",       0x402E, U32, 0.01,   2, L_U16, 10},
    {"v_l31",       0x4030, U32, 0.01,   2, L_U16, 10},
    {"a_l1",        0x4006, U32, 0.001,  3, L_U24, 1000},
    {"a_l2",        0x4008, U32, 0.001,  3, L_U24, 1000},
    {"a_l3",        0x400A, U32, 0.001,  3, L_U24, 1000},
    {"a_n",         0x4094, U32, 0.001,  3, L_U24, 1000},
    {"kw",          0x4038, S32, 1e-5,   3, L_S32, 1000},  // 0.01 W → kW ; LoRa เป็น W
    {"kvar",        0x403A, S32, 1e-5,   3, L_S32, 1000},
    {"pf",          0x4092, S32, 0.001,  3, L_S16, 1000},
    {"hz",          0x4036, U32, 0.01,   2, L_U16, 100},
    // ---- ส่งทาง MQTT อย่างเดียว ----
    {"kva",         0x403C, U32, 1e-5,   3, L_NONE, 0},
    {"v_ln",        0x4032, U32, 0.01,   2, L_NONE, 0},
    {"v_ll",        0x4034, U32, 0.01,   2, L_NONE, 0},
    {"a_total",     0x400C, U32, 0.001,  3, L_NONE, 0},    // มิเตอร์เรียก "Total Current"
    {"kw_l1",       0x400E, S32, 1e-5,   3, L_NONE, 0},
    {"kw_l2",       0x4010, S32, 1e-5,   3, L_NONE, 0},
    {"kw_l3",       0x4012, S32, 1e-5,   3, L_NONE, 0},
    {"pf_l1",       0x4020, S32, 0.001,  3, L_NONE, 0},
    {"pf_l2",       0x4022, S32, 0.001,  3, L_NONE, 0},
    {"pf_l3",       0x4024, S32, 0.001,  3, L_NONE, 0},
    {"ct",          0x408C, U32, 1,      0, L_NONE, 0},
    {"vt",          0x408E, U32, 0.1,    1, L_NONE, 0},
    {"_eunit",      0x016C, U16, 1,      0, L_NONE, 0},    // Energy Counter Unit 0 = kWh, 1 = MWh
};
METER_PROFILE_CHECKS(FIELDS);

// ตัวนับพลังงานเป็น kWh หรือ MWh ตาม _eunit → แปลงเป็น kWh เสมอ (ไม่รู้หน่วย = ไม่ส่ง)
inline void post(double *v, bool *valid) {
    constexpr int U = indexOf(FIELDS, "_eunit");
    constexpr int E[] = {indexOf(FIELDS, "kwh"), indexOf(FIELDS, "kwh_export")};
    static_assert(U >= 0 && E[0] >= 0 && E[1] >= 0, "ไม่พบ field ที่ post() ใช้");
    for (int k : E) {
        if (!valid[U]) valid[k] = false;
        else if (valid[k] && v[U] == 1) v[k] *= 1000; // ค่าเพิ่งถอดมาใหม่ทุกรอบที่ valid
    }
}

// maxGap 16: อ่าน 0x4000–0x403D และ 0x4078–0x4095 เป็นก้อนเดียวตามที่ทดสอบกับมิเตอร์แล้ว
constexpr Profile PROFILE = {PROFILE_ID, "MPR60S", 0, 16, 3, FIELDS,
                             sizeof(FIELDS) / sizeof(FIELDS[0]), post};

} // namespace profile_mpr60s
