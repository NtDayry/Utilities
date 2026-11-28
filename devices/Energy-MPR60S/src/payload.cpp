#include "payload.h"
#include <stdarg.h>
#include <stdio.h>

namespace payload {
namespace {

// หารปัดเศษแบบ half-away-from-zero (ใช้ได้ทั้งค่าบวกและลบ)
int64_t divRound(int64_t v, int64_t div) { return v >= 0 ? (v + div / 2) / div : (v - div / 2) / div; }

uint32_t clampU(int64_t v, uint32_t maxV) {
    if (v < 0) return 0;
    return v > (int64_t)maxV ? maxV : (uint32_t)v;
}

int32_t clampS(int64_t v, int32_t minV, int32_t maxV) {
    if (v < minV) return minV;
    return v > maxV ? maxV : (int32_t)v;
}

struct Writer {
    uint8_t *p;
    size_t n = 0;
    void u8(uint8_t v) { p[n++] = v; }
    void u16(uint32_t v) { u8(v >> 8); u8(v); }
    void u24(uint32_t v) { u8(v >> 16); u8(v >> 8); u8(v); }
    void u32(uint32_t v) { u8(v >> 24); u8(v >> 16); u8(v >> 8); u8(v); }
};

// ต่อท้ายสตริงแบบปลอดภัย — ถ้าล้นจะตั้ง overflow แล้วหยุดเขียน
struct JsonOut {
    char *buf;
    size_t cap;
    size_t len = 0;
    bool overflow = false;
    bool first = true;

    void raw(const char *fmt, ...) {
        if (overflow) return;
        va_list ap;
        va_start(ap, fmt);
        int w = vsnprintf(buf + len, cap - len, fmt, ap);
        va_end(ap);
        if (w < 0 || (size_t)w >= cap - len) {
            overflow = true;
            return;
        }
        len += (size_t)w;
    }
    void key(const char *k) {
        raw(first ? "\"%s\":" : ",\"%s\":", k);
        first = false;
    }
    // value = raw / div พิมพ์ทศนิยม dp ตำแหน่ง
    void num(const char *k, double raw_, double div, int dp) {
        key(k);
        raw("%.*f", dp, raw_ / div);
    }
};

} // namespace

size_t buildLora(const mpr60s::MeterData &d, uint8_t *buf, size_t cap) {
    if (cap < LORA_PAYLOAD_SIZE) return 0;
    Writer w{buf};

    uint8_t flags = 0;
    if (d.ok_mask & mpr60s::OK_BLOCK_A) flags |= FLAG_BLOCK_A_OK;
    if (d.ok_mask & mpr60s::OK_BLOCK_B) flags |= FLAG_BLOCK_B_OK;
    if (d.energy_mega) flags |= FLAG_ENERGY_MWH;
    if (d.unit_known) flags |= FLAG_UNIT_KNOWN;

    w.u8(LORA_VERSION);
    w.u8(flags);
    w.u32(d.e_import);
    w.u32(d.e_export);
    for (int k = 0; k < 3; ++k) w.u16(clampU(divRound(d.v_ln[k], 10), 0xFFFF)); // 0.01 → 0.1 V
    for (int k = 0; k < 3; ++k) w.u16(clampU(divRound(d.v_ll[k], 10), 0xFFFF));
    for (int k = 0; k < 3; ++k) w.u24(clampU(d.i_l[k], 0xFFFFFF)); // mA
    w.u24(clampU(d.i_n, 0xFFFFFF));
    w.u32((uint32_t)clampS(divRound(d.p_total, 100), INT32_MIN, INT32_MAX)); // 0.01 W → W
    w.u32((uint32_t)clampS(divRound(d.q_total, 100), INT32_MIN, INT32_MAX));
    w.u16((uint16_t)(int16_t)clampS(d.pf_total, -32768, 32767));
    w.u16(clampU(d.freq, 0xFFFF));
    return w.n;
}

size_t buildJson(const mpr60s::MeterData &d, const DeviceInfo &info, char *buf, size_t cap) {
    if (cap == 0) return 0;
    JsonOut j{buf, cap};
    const bool okA = d.ok_mask & mpr60s::OK_BLOCK_A;
    const bool okB = d.ok_mask & mpr60s::OK_BLOCK_B;

    j.raw("{");
    j.key("ok");
    j.raw(okA && okB ? "true" : "false");

    if (okA) {
        // 0.01 W → kW = /100 /1000
        j.num("kw", d.p_total, 1e5, 3);
        j.num("kvar", d.q_total, 1e5, 3);
        j.num("kva", d.s_total, 1e5, 3);
        j.num("hz", d.freq, 100, 2);
        j.num("v_l1", d.v_ln[0], 100, 2);
        j.num("v_l2", d.v_ln[1], 100, 2);
        j.num("v_l3", d.v_ln[2], 100, 2);
        j.num("v_ln", d.v_ln_avg, 100, 2);
        j.num("v_l12", d.v_ll[0], 100, 2);
        j.num("v_l23", d.v_ll[1], 100, 2);
        j.num("v_l31", d.v_ll[2], 100, 2);
        j.num("v_ll", d.v_ll_avg, 100, 2);
        j.num("a_l1", d.i_l[0], 1000, 3);
        j.num("a_l2", d.i_l[1], 1000, 3);
        j.num("a_l3", d.i_l[2], 1000, 3);
        // มิเตอร์เรียก 0x400C ว่า "Total Current" — ไม่ส่งเป็น a_avg ให้ backend คำนวณเองจาก a_l1-3
        j.num("a_total", d.i_total, 1000, 3);
        j.num("kw_l1", d.p_l[0], 1e5, 3);
        j.num("kw_l2", d.p_l[1], 1e5, 3);
        j.num("kw_l3", d.p_l[2], 1e5, 3);
        j.num("pf_l1", d.pf_l[0], 1000, 3);
        j.num("pf_l2", d.pf_l[1], 1000, 3);
        j.num("pf_l3", d.pf_l[2], 1000, 3);
    }
    if (okB) {
        j.num("pf", d.pf_total, 1000, 3);
        j.num("a_n", d.i_n, 1000, 3);
        if (d.unit_known) {
            const double mul = d.energy_mega ? 1000.0 : 1.0; // ตัวนับเป็นจำนวนเต็มของหน่วยที่ตั้งไว้
            j.num("kwh", (double)d.e_import * mul, 1, 0);
            j.num("kwh_export", (double)d.e_export * mul, 1, 0);
        }
        j.num("ct", d.ct_ratio, 1, 0);
        j.num("vt", d.vt_ratio, 10, 1);
    }

    j.key("seq");
    j.raw("%lu", (unsigned long)d.seq);
    j.key("err");
    j.raw("%lu", (unsigned long)d.err_count);
    j.key("uptime");
    j.raw("%lu", (unsigned long)info.uptime_s);
    if (info.wifi_rssi != 0) {
        j.key("rssi");
        j.raw("%d", info.wifi_rssi);
    }
    if (info.has_lora) {
        j.key("lora_rssi");
        j.raw("%d", info.lora_rssi);
        j.key("lora_snr");
        j.raw("%d", info.lora_snr);
    }
    j.raw("}");

    if (j.overflow) {
        buf[0] = '\0';
        return 0;
    }
    return j.len;
}

} // namespace payload
