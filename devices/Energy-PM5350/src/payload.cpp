#include "payload.h"
#include <math.h>
#include <stdarg.h>
#include <stdio.h>

namespace payload {
namespace {

// float × scale → จำนวนเต็มปัดเศษ แล้วบีบให้อยู่ในช่วง (กัน cast float→int ที่ล้น ซึ่งเป็น UB)
int64_t scaled(double v, double scale, int64_t minV, int64_t maxV) {
    double x = round(v * scale);
    if (!(x >= (double)minV)) return minV; // รวม NaN
    if (x > (double)maxV) return maxV;
    return (int64_t)x;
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
    void num(const char *k, double v, int dp) {
        key(k);
        raw("%.*f", dp, v);
    }
};

} // namespace

size_t buildLora(const pm5350::MeterData &d, uint8_t *buf, size_t cap) {
    if (cap < LORA_PAYLOAD_SIZE) return 0;
    Writer w{buf};

    uint8_t flags = 0;
    if (d.ok_mask & pm5350::OK_BLOCK_A) flags |= FLAG_BLOCK_A_OK;
    if (d.ok_mask & pm5350::OK_BLOCK_B) flags |= FLAG_BLOCK_B_OK;
    if (d.ok_mask & pm5350::OK_BLOCK_C) flags |= FLAG_BLOCK_C_OK;

    w.u8(LORA_VERSION);
    w.u8(flags);
    // Wh → kWh (ปัดเศษ)
    w.u32((uint32_t)scaled((double)d.e_total, 1e-3, 0, UINT32_MAX));
    for (int k = 0; k < 3; ++k) w.u16((uint32_t)scaled(d.v_ln[k], 10, 0, 0xFFFF));
    for (int k = 0; k < 3; ++k) w.u16((uint32_t)scaled(d.v_ll[k], 10, 0, 0xFFFF));
    for (int k = 0; k < 3; ++k) w.u24((uint32_t)scaled(d.i[k], 1000, 0, 0xFFFFFF));
    w.u24((uint32_t)scaled(d.i_n, 1000, 0, 0xFFFFFF));
    for (int k = 0; k < 3; ++k) w.u24((uint32_t)scaled(d.p[k], 1000, -0x800000, 0x7FFFFF)); // kW → W
    w.u32((uint32_t)scaled(d.p_total, 1000, INT32_MIN, INT32_MAX));
    w.u16((uint32_t)scaled(d.freq, 100, 0, 0xFFFF));
    return w.n;
}

size_t buildJson(const pm5350::MeterData &d, const DeviceInfo &info, char *buf, size_t cap) {
    if (cap == 0) return 0;
    JsonOut j{buf, cap};
    const bool okA = d.ok_mask & pm5350::OK_BLOCK_A;
    const bool okB = d.ok_mask & pm5350::OK_BLOCK_B;
    const bool okC = d.ok_mask & pm5350::OK_BLOCK_C;

    j.raw("{");
    j.key("ok");
    j.raw(okA && okB && okC ? "true" : "false");

    if (okA) {
        j.num("kw", d.p_total, 3);
        j.num("v_l1", d.v_ln[0], 2);
        j.num("v_l2", d.v_ln[1], 2);
        j.num("v_l3", d.v_ln[2], 2);
        j.num("v_ln", d.v_ln_avg, 2);
        j.num("v_l12", d.v_ll[0], 2);
        j.num("v_l23", d.v_ll[1], 2);
        j.num("v_l31", d.v_ll[2], 2);
        j.num("v_ll", d.v_ll_avg, 2);
        j.num("a_l1", d.i[0], 3);
        j.num("a_l2", d.i[1], 3);
        j.num("a_l3", d.i[2], 3);
        j.num("a_avg", d.i_avg, 3);
        j.num("a_n", d.i_n, 3);
        j.num("kw_l1", d.p[0], 3);
        j.num("kw_l2", d.p[1], 3);
        j.num("kw_l3", d.p[2], 3);
    }
    if (okB) {
        j.num("kwh", d.e_total / 1000.0, 3);
        j.num("kwh_l1", d.e_wh[0] / 1000.0, 3);
        j.num("kwh_l2", d.e_wh[1] / 1000.0, 3);
        j.num("kwh_l3", d.e_wh[2] / 1000.0, 3);
    }
    if (okC) j.num("hz", d.freq, 2);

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
