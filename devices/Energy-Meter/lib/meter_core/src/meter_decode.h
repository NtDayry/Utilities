// meter_decode.h — แปลง word ดิบเป็นค่าจริงตาม RegType (ไม่พึ่ง Arduino)
#pragma once
#include "meter_profile.h"
#include <math.h>
#include <string.h>

namespace meter {

// regs ชี้ไปที่ word แรกของ field ; คืน false ถ้าค่าใช้ไม่ได้ (float NaN/Inf)
inline bool decodeField(const uint16_t *regs, RegType t, double scale, double &out) {
    // cast เป็น uint32/uint64 ก่อน shift — uint16 << 16 ในชนิด int เป็น UB เมื่อบิตบนเป็น 1
    const uint32_t w32 = ((uint32_t)regs[0] << 16) | (t == U16 || t == S16 ? 0 : regs[1]);
    switch (t) {
    case U16: out = regs[0]; break;
    case S16: out = (int16_t)regs[0]; break;
    case U32: out = w32; break;
    case S32: out = (int32_t)w32; break;
    case F32: {
        float f;
        memcpy(&f, &w32, sizeof(f));
        if (!isfinite(f)) return false;
        out = f;
        break;
    }
    case I64: {
        uint64_t v = ((uint64_t)regs[0] << 48) | ((uint64_t)regs[1] << 32) |
                     ((uint64_t)regs[2] << 16) | (uint64_t)regs[3];
        out = (double)(int64_t)v;
        break;
    }
    default: return false;
    }
    out *= scale;
    return true;
}

} // namespace meter
