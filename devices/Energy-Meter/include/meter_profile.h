// =============================================================================
//  meter_profile.h — ชนิดข้อมูลของ "ตารางรีจิสเตอร์" มิเตอร์ (ไม่พึ่ง Arduino)
//
//  มิเตอร์แต่ละรุ่น = ไฟล์ include/profiles/<รุ่น>.h ที่มีแค่ตาราง FIELDS
//  ตัวอ่านจะรวมที่อยู่ที่ติดกันเป็นก้อนเอง, JSON/LoRa/codec สร้างจากตารางเดียวกัน
// =============================================================================
#pragma once
#include <stddef.h>
#include <stdint.h>

namespace meter {

// ชนิดข้อมูลในรีจิสเตอร์ (word แรก = บนสุด)
enum RegType : uint8_t {
    U16, // 1 reg unsigned
    S16, // 1 reg signed
    U32, // 2 reg unsigned Hi:Lo
    S32, // 2 reg signed Hi:Lo
    F32, // 2 reg IEEE-754 float Hi:Lo (NaN = ไม่มีข้อมูล)
    I64, // 4 reg signed (เช่นพลังงาน Wh ของ Schneider)
};

// วิธีบรรจุลง LoRa payload (ค่าจริง × loraScale → จำนวนเต็ม) ; L_NONE = ส่งแค่ทาง MQTT
enum LoraEnc : uint8_t { L_NONE, L_U16, L_S16, L_U24, L_S24, L_U32, L_S32 };

struct Field {
    const char *key;  // ชื่อใน JSON (ขึ้นต้นด้วย "_" = ใช้ภายใน ไม่ส่งออก)
    uint32_t addr;    // ที่อยู่ตามคู่มือ (ดู Profile::addrBase)
    RegType type;
    double scale;     // ค่าจริง = raw × scale
    uint8_t dp;       // ทศนิยมใน JSON
    LoraEnc lora;
    double loraScale; // ค่าใน LoRa = round(ค่าจริง × loraScale)
};

struct Profile {
    uint8_t id;         // byte ที่ 2 ของ LoRa payload — ห้ามซ้ำกันระหว่างรุ่น
    const char *name;
    uint8_t addrBase;   // 0 = ที่อยู่ในตารางคือที่อยู่จริง, 1 = คู่มือนับจาก 1 (อ่านที่ addr-1)
    uint8_t maxGap;     // รวมก้อนเมื่อห่างกันไม่เกินกี่ reg (0 = ติดกันเท่านั้น — ไม่อ่านช่องว่าง)
    uint8_t function;   // 3 = holding, 4 = input registers
    const Field *fields;
    uint8_t count;
    void (*post)(double *v, bool *valid); // ปรับค่าหลังอ่าน (nullptr = ไม่มี)
};

constexpr uint8_t MAX_FIELDS = 48;
constexpr uint8_t MAX_BLOCKS = 16;
constexpr uint8_t MAX_QTY = 64; // ModbusMaster::ku8MaxBufferSize
constexpr uint8_t LORA_VERSION = 0x03;
constexpr size_t LORA_MAX_PAYLOAD_DR0 = 51; // AS923 DR0–DR2

constexpr uint8_t regCount(RegType t) {
    return t == U16 || t == S16 ? 1 : t == I64 ? 4 : 2;
}
constexpr uint8_t loraBytes(LoraEnc e) {
    return e == L_U16 || e == L_S16 ? 2 : e == L_U24 || e == L_S24 ? 3 : e == L_NONE ? 0 : 4;
}

constexpr bool strEq(const char *a, const char *b) {
    while (*a && *a == *b) ++a, ++b;
    return *a == *b;
}
template <size_t N> constexpr int indexOf(const Field (&f)[N], const char *key) {
    for (size_t i = 0; i < N; ++i)
        if (strEq(f[i].key, key)) return (int)i;
    return -1;
}

// ขนาด LoRa payload: [version][profile id][mask ของ field ที่ส่ง LoRa][ค่าเรียงตามตาราง]
template <size_t N> constexpr size_t loraSize(const Field (&f)[N]) {
    size_t n = 0, bytes = 0;
    for (size_t i = 0; i < N; ++i)
        if (f[i].lora != L_NONE) ++n, bytes += loraBytes(f[i].lora);
    return 2 + (n + 7) / 8 + bytes;
}

template <size_t N> constexpr bool keysUnique(const Field (&f)[N]) {
    for (size_t i = 0; i < N; ++i)
        for (size_t j = i + 1; j < N; ++j)
            if (strEq(f[i].key, f[j].key)) return false;
    return true;
}

// ---------------------------------------------------------------------------
//  วางแผนการอ่าน: รวม field ที่อยู่ใกล้กันเป็นก้อนเดียว (ไม่เกิน MAX_QTY reg)
// ---------------------------------------------------------------------------
struct Block {
    uint16_t start; // ที่อยู่ใน PDU
    uint8_t qty;
};
struct Plan {
    Block blocks[MAX_BLOCKS];
    uint8_t nBlocks;
    uint8_t fieldBlock[MAX_FIELDS];  // field i อยู่ก้อนไหน
    uint8_t fieldOffset[MAX_FIELDS]; // ตำแหน่ง word ในก้อน
    bool ok;                         // false = ตารางใหญ่เกินขีดจำกัด
};

inline Plan makePlan(const Profile &p) {
    Plan plan{};
    plan.ok = p.count <= MAX_FIELDS;
    if (!plan.ok) return plan;

    // เรียง index ตามที่อยู่ (insertion sort — ตารางเล็ก)
    uint8_t order[MAX_FIELDS];
    for (uint8_t i = 0; i < p.count; ++i) order[i] = i;
    for (uint8_t i = 1; i < p.count; ++i)
        for (uint8_t j = i; j > 0 && p.fields[order[j]].addr < p.fields[order[j - 1]].addr; --j) {
            uint8_t t = order[j];
            order[j] = order[j - 1];
            order[j - 1] = t;
        }

    for (uint8_t k = 0; k < p.count; ++k) {
        const Field &f = p.fields[order[k]];
        const uint32_t a = f.addr - p.addrBase;
        const uint8_t n = regCount(f.type);
        Block *cur = plan.nBlocks ? &plan.blocks[plan.nBlocks - 1] : nullptr;
        if (cur && a <= (uint32_t)cur->start + cur->qty + p.maxGap &&
            a + n - cur->start <= MAX_QTY) {
            uint32_t end = a + n - cur->start;
            if (end > cur->qty) cur->qty = (uint8_t)end;
        } else {
            if (plan.nBlocks >= MAX_BLOCKS) {
                plan.ok = false;
                return plan;
            }
            cur = &plan.blocks[plan.nBlocks++];
            cur->start = (uint16_t)a;
            cur->qty = n;
        }
        plan.fieldBlock[order[k]] = plan.nBlocks - 1;
        plan.fieldOffset[order[k]] = (uint8_t)(a - cur->start);
    }
    return plan;
}

// ค่าล่าสุดของทุก field (หน่วยจริงหลังคูณ scale)
struct Reading {
    double v[MAX_FIELDS];
    bool valid[MAX_FIELDS];
    uint8_t blocksOk;    // จำนวนก้อนที่อ่านสำเร็จรอบล่าสุด
    uint8_t blocksTotal;
    uint32_t seq;        // เพิ่มทุกรอบ (0 = ยังไม่เคยอ่าน)
    uint32_t readAtMs;
    uint32_t errCount;   // ก้อนที่อ่านพลาดสะสม
};

} // namespace meter

// ใช้ในไฟล์ profile: ตรวจตารางตอน compile
#define METER_PROFILE_CHECKS(FIELDS)                                                               \
    static_assert(sizeof(FIELDS) / sizeof(FIELDS[0]) <= meter::MAX_FIELDS, "field เยอะเกิน");     \
    static_assert(meter::keysUnique(FIELDS), "key ใน FIELDS ซ้ำกัน");                              \
    static_assert(meter::loraSize(FIELDS) <= meter::LORA_MAX_PAYLOAD_DR0,                          \
                  "LoRa payload เกิน 51 byte (ส่งที่ DR0 ไม่ได้) — ลด field ที่ส่ง LoRa")
