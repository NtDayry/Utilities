// =============================================================================
//  mpr60s_map.h — แผนที่รีจิสเตอร์ 32-bit ของ ENTES MPR60S + ตัวถอดค่า (ไม่พึ่ง Arduino)
//
//  อ้างอิง: docs/MPR60S_Series_User_Manual.pdf หัวข้อ 3.11 "Data Register Map (32 bit)"
//   - ทุกค่าเป็น 32-bit แบบ Hi:Lo (word แรก = 16 bit บน) คูณ CT/VT มาแล้ว
//   - Long = unsigned, Signed Long = int32
//
//  อ่านเป็น 2 ก้อนแทนการอ่านทีละค่า 13 ครั้ง:
//   ก้อน A 0x4000..0x403D (62 reg) แรงดัน กระแส กำลัง PF ความถี่
//   ก้อน B 0x4078..0x4095 (30 reg) พลังงาน CT/VT PF รวม กระแสนิวทรัล
//  (ModbusMaster รับได้สูงสุด 64 reg ต่อครั้ง)
// =============================================================================
#pragma once
#include <stddef.h>
#include <stdint.h>

namespace mpr60s {

// ---- ก้อน A ----
constexpr uint16_t BLOCK_A_START = 0x4000;
constexpr uint16_t BLOCK_A_QTY = 0x403E - 0x4000; // 62
// ---- ก้อน B ----
constexpr uint16_t BLOCK_B_START = 0x4078;
constexpr uint16_t BLOCK_B_QTY = 0x4096 - 0x4078; // 30
// ---- Setup register (16 bit): หน่วยตัวนับพลังงาน 0 = kWh, 1 = MWh ----
constexpr uint16_t REG_ENERGY_UNIT = 0x016C;

constexpr uint16_t MAX_QTY = 64; // ModbusMaster::ku8MaxBufferSize
static_assert(BLOCK_A_QTY <= MAX_QTY, "block A เกินบัฟเฟอร์ ModbusMaster");
static_assert(BLOCK_B_QTY <= MAX_QTY, "block B เกินบัฟเฟอร์ ModbusMaster");

enum : uint8_t {
    OK_BLOCK_A = 0x01,
    OK_BLOCK_B = 0x02,
};

// ค่าดิบตามหน่วยของมิเตอร์ (ยังไม่แปลงเป็น float เพื่อไม่เสียความละเอียด)
struct MeterData {
    // ก้อน A
    uint32_t v_ln[3];    // 0.01 V   (0x4000, 0x4002, 0x4004)
    uint32_t i_l[3];     // 0.001 A  (0x4006, 0x4008, 0x400A)
    uint32_t i_total;    // 0.001 A  (0x400C)
    int32_t p_l[3];      // 0.01 W   (0x400E..0x4012)
    int32_t q_l[3];      // 0.01 var (0x4014..0x4018)
    uint32_t s_l[3];     // 0.01 VA  (0x401A..0x401E)
    int32_t pf_l[3];     // 0.001    (0x4020..0x4024)
    uint32_t v_ll[3];    // 0.01 V   L12 L23 L31 (0x402C..0x4030)
    uint32_t v_ln_avg;   // 0.01 V   (0x4032)
    uint32_t v_ll_avg;   // 0.01 V   (0x4034)
    uint32_t freq;       // 0.01 Hz  (0x4036)
    int32_t p_total;     // 0.01 W   (0x4038)
    int32_t q_total;     // 0.01 var (0x403A)
    uint32_t s_total;    // 0.01 VA  (0x403C)
    // ก้อน B
    uint32_t e_import;   // kWh หรือ MWh ตาม energy_mega (0x4078)
    uint32_t e_export;   // (0x407A)
    uint32_t ct_ratio;   // (0x408C)
    uint32_t vt_ratio;   // 0.1 (0x408E)
    int32_t pf_total;    // 0.001 (0x4092)
    uint32_t i_n;        // 0.001 A (0x4094)
    // สถานะ
    bool unit_known;     // อ่าน REG_ENERGY_UNIT สำเร็จแล้ว
    bool energy_mega;    // true = ตัวนับเป็น MWh
    uint8_t ok_mask;     // OK_BLOCK_A | OK_BLOCK_B ของรอบล่าสุด
    uint32_t seq;        // เพิ่มทุกครั้งที่อ่านเสร็จ 1 รอบ (0 = ยังไม่เคยอ่าน)
    uint32_t read_at_ms; // millis() ตอนอ่านเสร็จ
    uint32_t err_count;  // จำนวนก้อนที่อ่านพลาดสะสม
};

// รวม 2 word แบบ Hi:Lo — cast ก่อน shift (uint16 << 16 ในชนิด int เป็น UB เมื่อบิตบนเป็น 1)
inline uint32_t u32(const uint16_t *regs, uint16_t offset) {
    return ((uint32_t)regs[offset] << 16) | (uint32_t)regs[offset + 1];
}
inline int32_t s32(const uint16_t *regs, uint16_t offset) { return (int32_t)u32(regs, offset); }

// regs = ผลอ่าน BLOCK_A_QTY word เริ่มที่ BLOCK_A_START
inline void decodeBlockA(const uint16_t *regs, MeterData &d) {
    auto at = [](uint16_t addr) { return (uint16_t)(addr - BLOCK_A_START); };
    for (int k = 0; k < 3; ++k) {
        d.v_ln[k] = u32(regs, at(0x4000 + 2 * k));
        d.i_l[k] = u32(regs, at(0x4006 + 2 * k));
        d.p_l[k] = s32(regs, at(0x400E + 2 * k));
        d.q_l[k] = s32(regs, at(0x4014 + 2 * k));
        d.s_l[k] = u32(regs, at(0x401A + 2 * k));
        d.pf_l[k] = s32(regs, at(0x4020 + 2 * k));
        d.v_ll[k] = u32(regs, at(0x402C + 2 * k));
    }
    d.i_total = u32(regs, at(0x400C));
    d.v_ln_avg = u32(regs, at(0x4032));
    d.v_ll_avg = u32(regs, at(0x4034));
    d.freq = u32(regs, at(0x4036));
    d.p_total = s32(regs, at(0x4038));
    d.q_total = s32(regs, at(0x403A));
    d.s_total = u32(regs, at(0x403C));
}

// regs = ผลอ่าน BLOCK_B_QTY word เริ่มที่ BLOCK_B_START
inline void decodeBlockB(const uint16_t *regs, MeterData &d) {
    auto at = [](uint16_t addr) { return (uint16_t)(addr - BLOCK_B_START); };
    d.e_import = u32(regs, at(0x4078));
    d.e_export = u32(regs, at(0x407A));
    d.ct_ratio = u32(regs, at(0x408C));
    d.vt_ratio = u32(regs, at(0x408E));
    d.pf_total = s32(regs, at(0x4092));
    d.i_n = u32(regs, at(0x4094));
}

} // namespace mpr60s
