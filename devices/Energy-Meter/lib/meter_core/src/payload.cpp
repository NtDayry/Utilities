#include "payload.h"
#include <math.h>
#include <stdarg.h>
#include <stdio.h>

namespace payload {
namespace {

using namespace meter;

// ค่าจริง × scale → จำนวนเต็มปัดเศษ บีบให้อยู่ในช่วงของ encoding (กัน cast ล้นซึ่งเป็น UB)
int64_t toInt(double v, double scale, LoraEnc e) {
    int64_t lo = 0, hi = 0;
    switch (e) {
    case L_U16: hi = 0xFFFF; break;
    case L_S16: lo = -0x8000; hi = 0x7FFF; break;
    case L_U24: hi = 0xFFFFFF; break;
    case L_S24: lo = -0x800000; hi = 0x7FFFFF; break;
    case L_U32: hi = 0xFFFFFFFFLL; break;
    case L_S32: lo = INT32_MIN; hi = INT32_MAX; break;
    default: return 0;
    }
    double x = round(v * scale);
    if (!(x >= (double)lo)) return lo; // รวม NaN
    if (x > (double)hi) return hi;
    return (int64_t)x;
}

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
};

} // namespace

size_t buildLora(const Profile &p, const Reading &r, uint8_t *buf, size_t cap) {
    // ขนาดจริงจากตาราง
    size_t nLora = 0, bytes = 0;
    for (uint8_t i = 0; i < p.count; ++i)
        if (p.fields[i].lora != L_NONE) ++nLora, bytes += loraBytes(p.fields[i].lora);
    const size_t maskLen = (nLora + 7) / 8;
    const size_t total = 2 + maskLen + bytes;
    if (cap < total) return 0;

    buf[0] = LORA_VERSION;
    buf[1] = p.id;
    for (size_t i = 0; i < maskLen; ++i) buf[2 + i] = 0;

    size_t n = 2 + maskLen, bit = 0;
    for (uint8_t i = 0; i < p.count; ++i) {
        const Field &f = p.fields[i];
        if (f.lora == L_NONE) continue;
        const uint64_t v = r.valid[i] ? (uint64_t)toInt(r.v[i], f.loraScale, f.lora) : 0;
        if (r.valid[i]) buf[2 + bit / 8] |= (uint8_t)(0x80 >> (bit % 8));
        ++bit;
        for (int b = loraBytes(f.lora) - 1; b >= 0; --b) buf[n++] = (uint8_t)(v >> (8 * b));
    }
    return n;
}

size_t buildJson(const Profile &p, const Reading &r, const DeviceInfo &info, char *buf,
                 size_t cap) {
    if (cap == 0) return 0;
    JsonOut j{buf, cap};

    j.raw("{");
    j.key("meter");
    j.raw("\"%s\"", p.name);
    j.key("ok");
    j.raw(r.blocksTotal && r.blocksOk == r.blocksTotal ? "true" : "false");

    for (uint8_t i = 0; i < p.count; ++i) {
        const Field &f = p.fields[i];
        if (f.key[0] == '_' || !r.valid[i]) continue;
        j.key(f.key);
        j.raw("%.*f", f.dp, r.v[i]);
    }

    j.key("seq");
    j.raw("%lu", (unsigned long)r.seq);
    j.key("err");
    j.raw("%lu", (unsigned long)r.errCount);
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
