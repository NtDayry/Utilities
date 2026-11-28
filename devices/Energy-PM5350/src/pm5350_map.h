// =============================================================================
//  pm5350_map.h — รีจิสเตอร์ของ Schneider PM5350 ที่ใช้ + ตัวถอดค่า (ไม่พึ่ง Arduino)
//
//  ที่อยู่และชนิดข้อมูลคงไว้ตามโค้ดเดิมของโปรเจกต์นี้ทุกตัว (ใช้งานจริงอยู่แล้ว):
//   - ที่อยู่ในตาราง = แบบ 1-based ตามคู่มือ → อ่านจริงที่ (reg - 1)
//   - ค่าวัด = float32 สอง word, word แรก = 16 bit บน
//   - พลังงาน = INT64 สี่ word (word แรก = บนสุด) หน่วย Wh
//
//  อ่านเป็น 3 ก้อนแทนการอ่านทีละค่า 22 ครั้ง:
//   ก้อน A 50000..50039 (40 reg) กระแส แรงดัน กำลัง
//   ก้อน B 50056..50071 (16 reg) พลังงานเฟส A/B/C + รวม
//   ก้อน C 21016..21017 (2 reg)  ความถี่
// =============================================================================
#pragma once
#include <math.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

namespace pm5350 {

// ---- ที่อยู่แบบ 1-based (ตามคู่มือ/โค้ดเดิม) ----
constexpr uint16_t BLOCK_A_FIRST = 50000;
constexpr uint16_t BLOCK_A_QTY = 50040 - 50000; // 40
constexpr uint16_t BLOCK_B_FIRST = 50056;
constexpr uint16_t BLOCK_B_QTY = 50072 - 50056; // 16
constexpr uint16_t BLOCK_C_FIRST = 21016;
constexpr uint16_t BLOCK_C_QTY = 2;

// ที่อยู่ที่ส่งใน Modbus PDU (0-based)
constexpr uint16_t pdu(uint16_t reg1) { return reg1 - 1; }

constexpr uint16_t MAX_QTY = 64; // ModbusMaster::ku8MaxBufferSize
static_assert(BLOCK_A_QTY <= MAX_QTY && BLOCK_B_QTY <= MAX_QTY, "block เกินบัฟเฟอร์ ModbusMaster");

enum : uint8_t {
    OK_BLOCK_A = 0x01, // กระแส แรงดัน กำลัง
    OK_BLOCK_B = 0x02, // พลังงาน
    OK_BLOCK_C = 0x04, // ความถี่
};

struct MeterData {
    // ก้อน A
    float i[3];      // A    เฟส A B C (50000, 50002, 50004)
    float i_n;       // A    (50006)
    float i_avg;     // A    (50008)
    float v_ll[3];   // V    A-B B-C C-A (50016, 50018, 50020)
    float v_ln[3];   // V    A-N B-N C-N (50022, 50024, 50026)
    float v_ll_avg;  // V    (50028)
    float v_ln_avg;  // V    (50030)
    float p[3];      // kW   เฟส A B C (50032, 50034, 50036)
    float p_total;   // kW   (50038)
    // ก้อน B
    int64_t e_wh[3]; // Wh   เฟส A B C (50056, 50060, 50064)
    int64_t e_total; // Wh   Active Energy Delivered (Into Load) (50068)
    // ก้อน C
    float freq;      // Hz   (21016)
    // สถานะ
    uint8_t ok_mask;
    uint32_t seq;        // เพิ่มทุกครั้งที่อ่านเสร็จ 1 รอบ (0 = ยังไม่เคยอ่าน)
    uint32_t read_at_ms;
    uint32_t err_count;  // จำนวนก้อนที่อ่านพลาดสะสม
};

inline uint32_t u32(const uint16_t *regs, uint16_t off) {
    return ((uint32_t)regs[off] << 16) | (uint32_t)regs[off + 1];
}

// float32 — ค่าที่มิเตอร์ส่งเป็น NaN (ไม่มีข้อมูล) แปลงเป็น 0 เพื่อไม่ให้ JSON/payload เสีย
inline float f32(const uint16_t *regs, uint16_t off) {
    uint32_t bits = u32(regs, off);
    float v;
    memcpy(&v, &bits, sizeof(v));
    return isfinite(v) ? v : 0.0f;
}

inline int64_t i64(const uint16_t *regs, uint16_t off) {
    uint64_t v = ((uint64_t)regs[off] << 48) | ((uint64_t)regs[off + 1] << 32) |
                 ((uint64_t)regs[off + 2] << 16) | (uint64_t)regs[off + 3];
    return (int64_t)v;
}

// regs = ผลอ่าน BLOCK_A_QTY word เริ่มที่ pdu(BLOCK_A_FIRST)
inline void decodeBlockA(const uint16_t *regs, MeterData &d) {
    auto at = [](uint16_t reg1) { return (uint16_t)(reg1 - BLOCK_A_FIRST); };
    for (int k = 0; k < 3; ++k) {
        d.i[k] = f32(regs, at(50000 + 2 * k));
        d.v_ll[k] = f32(regs, at(50016 + 2 * k));
        d.v_ln[k] = f32(regs, at(50022 + 2 * k));
        d.p[k] = f32(regs, at(50032 + 2 * k));
    }
    d.i_n = f32(regs, at(50006));
    d.i_avg = f32(regs, at(50008));
    d.v_ll_avg = f32(regs, at(50028));
    d.v_ln_avg = f32(regs, at(50030));
    d.p_total = f32(regs, at(50038));
}

inline void decodeBlockB(const uint16_t *regs, MeterData &d) {
    auto at = [](uint16_t reg1) { return (uint16_t)(reg1 - BLOCK_B_FIRST); };
    for (int k = 0; k < 3; ++k) d.e_wh[k] = i64(regs, at(50056 + 4 * k));
    d.e_total = i64(regs, at(50068));
}

inline void decodeBlockC(const uint16_t *regs, MeterData &d) { d.freq = f32(regs, 0); }

} // namespace pm5350
