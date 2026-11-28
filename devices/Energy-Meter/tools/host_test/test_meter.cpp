// host test (จากโฟลเดอร์โปรเจกต์):
//   g++ -std=gnu++17 -Iinclude -Ilib/meter_core/src tools/host_test/test_meter.cpp lib/meter_core/src/payload.cpp -o /tmp/tm && /tmp/tm
// ทดสอบ: การรวมก้อน, การถอดค่า, LoRa payload (เขียน lora_<id>.bin ให้ node ทดสอบ codec), JSON
#include "meter_decode.h"
#include "payload.h"
#include "profiles/mpr60s.h"
#include "profiles/pm5350.h"
#include <cassert>
#include <cstdio>
#include <cstring>

using namespace meter;

// จำลองมิเตอร์: memory ของรีจิสเตอร์ตามที่อยู่ PDU
static uint16_t mem[65536];

static void putU32(uint32_t pdu, uint32_t v) { mem[pdu] = v >> 16; mem[pdu + 1] = v & 0xFFFF; }
static void putF32(uint32_t pdu, float f) { uint32_t b; memcpy(&b, &f, 4); putU32(pdu, b); }
static void putI64(uint32_t pdu, int64_t v) {
    for (int k = 0; k < 4; ++k) mem[pdu + k] = ((uint64_t)v >> (48 - 16 * k)) & 0xFFFF;
}

// ทำงานแบบเดียวกับ MeterReader::poll() แต่อ่านจาก mem
static Reading readAll(const Profile &p, const Plan &plan, int failBlock = -1) {
    Reading r{};
    for (uint8_t b = 0; b < plan.nBlocks; ++b) {
        const bool ok = (int)b != failBlock;
        if (ok) ++r.blocksOk;
        for (uint8_t i = 0; i < p.count; ++i)
            if (plan.fieldBlock[i] == b)
                r.valid[i] = ok && decodeField(&mem[plan.blocks[b].start + plan.fieldOffset[i]],
                                               p.fields[i].type, p.fields[i].scale, r.v[i]);
    }
    if (p.post) p.post(r.v, r.valid);
    r.blocksTotal = plan.nBlocks;
    r.seq = 1;
    return r;
}

static double val(const Profile &p, const Reading &r, const char *key) {
    for (uint8_t i = 0; i < p.count; ++i)
        if (!strcmp(p.fields[i].key, key)) { assert(r.valid[i]); return r.v[i]; }
    assert(!"no key");
    return 0;
}

static void dump(const Profile &p, const Reading &r) {
    uint8_t buf[64];
    size_t n = payload::buildLora(p, r, buf, sizeof(buf));
    assert(n > 0 && n <= LORA_MAX_PAYLOAD_DR0);
    char fn[32];
    snprintf(fn, sizeof(fn), "lora_%u.bin", p.id);
    FILE *f = fopen(fn, "wb");
    fwrite(buf, 1, n, f);
    fclose(f);
    char json[768];
    payload::DeviceInfo info{10, -60, true, -99, 6};
    size_t jn = payload::buildJson(p, r, info, json, sizeof(json));
    assert(jn > 0);
    printf("%s: %u blocks, LoRa %zu byte, JSON %zu byte\n%s\n", p.name, r.blocksTotal, n, jn, json);
}

int main() {
    // ---------------- MPR60S ----------------
    const Profile &m = profile_mpr60s::PROFILE;
    Plan pm = makePlan(m);
    assert(pm.ok && pm.nBlocks == 3);
    // ก้อนเหมือนเวอร์ชันแยกไฟล์: 0x016C x1, 0x4000 x62, 0x4078 x30
    assert(pm.blocks[0].start == 0x016C && pm.blocks[0].qty == 1);
    assert(pm.blocks[1].start == 0x4000 && pm.blocks[1].qty == 62);
    assert(pm.blocks[2].start == 0x4078 && pm.blocks[2].qty == 30);

    putU32(0x4000, 23012); putU32(0x4002, 22950); putU32(0x4004, 23101);
    putU32(0x4006, 152345); putU32(0x4008, 148000); putU32(0x400A, 150500);
    putU32(0x402C, 39870); putU32(0x402E, 39790); putU32(0x4030, 39950);
    putU32(0x4036, 5002);
    putU32(0x4038, (uint32_t)-10234567); putU32(0x403A, 4567800);
    putU32(0x4078, 1234); putU32(0x407A, 42);
    putU32(0x4092, (uint32_t)-912); putU32(0x4094, 12345);
    mem[0x016C] = 1; // MWh

    Reading rm = readAll(m, pm);
    assert(val(m, rm, "a_l1") == 152.345);
    assert(val(m, rm, "kw") < -102.345 && val(m, rm, "kw") > -102.346);
    assert(val(m, rm, "kwh") == 1234000); // MWh → kWh
    assert(val(m, rm, "pf") == -0.912);
    dump(m, rm);

    // ก้อนหน่วยพลังงานพลาด → kwh ต้องไม่ถูกส่ง
    Reading rx = readAll(m, pm, 0);
    for (uint8_t i = 0; i < m.count; ++i)
        if (!strcmp(m.fields[i].key, "kwh")) assert(!rx.valid[i]);

    // ---------------- PM5350 ----------------
    memset(mem, 0, sizeof(mem));
    const Profile &s = profile_pm5350::PROFILE;
    Plan ps = makePlan(s);
    assert(ps.ok && ps.nBlocks == 4);
    // maxGap 0 → ไม่อ่านช่องว่าง 50010–50015 / 50040–50055
    assert(ps.blocks[0].start == 21015 && ps.blocks[0].qty == 2);
    assert(ps.blocks[1].start == 49999 && ps.blocks[1].qty == 10);
    assert(ps.blocks[2].start == 50015 && ps.blocks[2].qty == 24);
    assert(ps.blocks[3].start == 50055 && ps.blocks[3].qty == 16);

    putF32(49999, 712.5f); putF32(50001, 700.25f); putF32(50003, 705.0f); putF32(50005, 12.5f);
    putF32(50015, 401.2f); putF32(50017, 399.8f); putF32(50019, 400.1f);
    putF32(50021, 231.6f); putF32(50023, 230.9f); putF32(50025, 231.0f);
    putF32(50031, 155.25f); putF32(50033, -3.5f); putF32(50035, 150.0f); putF32(50037, 301.75f);
    putI64(50067, 6666666500LL);
    putF32(21015, 50.01f);
    putU32(50007, 0x7FC00000); // a_avg = NaN → ไม่ valid

    Reading rs = readAll(s, ps);
    assert(val(s, rs, "a_l1") == 712.5 && val(s, rs, "kw_l2") == -3.5);
    assert(val(s, rs, "kwh") > 6666666.49 && val(s, rs, "kwh") < 6666666.51);
    for (uint8_t i = 0; i < s.count; ++i)
        if (!strcmp(s.fields[i].key, "a_avg")) assert(!rs.valid[i]);
    dump(s, rs);

    printf("ALL TESTS PASSED\n");
    return 0;
}
