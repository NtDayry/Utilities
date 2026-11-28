// host test (จากโฟลเดอร์โปรเจกต์): g++ -std=gnu++17 -Isrc tools/host_test/test_payload.cpp src/payload.cpp -o /tmp/t && /tmp/t
#include "payload.h"
#include "pm5350_map.h"
#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstring>

using namespace pm5350;

static void putF(uint16_t *regs, uint16_t first, uint16_t reg1, float v) {
    uint32_t bits;
    memcpy(&bits, &v, 4);
    regs[reg1 - first] = bits >> 16;
    regs[reg1 - first + 1] = bits & 0xFFFF;
}
static void put64(uint16_t *regs, uint16_t first, uint16_t reg1, int64_t v) {
    uint64_t u = (uint64_t)v;
    for (int k = 0; k < 4; ++k) regs[reg1 - first + k] = (u >> (48 - 16 * k)) & 0xFFFF;
}

int main() {
    uint16_t a[BLOCK_A_QTY] = {}, b[BLOCK_B_QTY] = {}, c[BLOCK_C_QTY] = {};
    putF(a, BLOCK_A_FIRST, 50000, 712.5f); // > 655.35 A → รูปแบบเดิม (x100 ใน uint16) ล้น
    putF(a, BLOCK_A_FIRST, 50002, 700.25f);
    putF(a, BLOCK_A_FIRST, 50004, 705.0f);
    putF(a, BLOCK_A_FIRST, 50006, 12.5f);
    putF(a, BLOCK_A_FIRST, 50008, 705.9f);
    putF(a, BLOCK_A_FIRST, 50016, 401.2f);
    putF(a, BLOCK_A_FIRST, 50018, 399.8f);
    putF(a, BLOCK_A_FIRST, 50020, 400.1f);
    putF(a, BLOCK_A_FIRST, 50022, 231.6f);
    putF(a, BLOCK_A_FIRST, 50024, 230.9f);
    putF(a, BLOCK_A_FIRST, 50026, 231.0f);
    putF(a, BLOCK_A_FIRST, 50028, 400.4f);
    putF(a, BLOCK_A_FIRST, 50030, 231.2f);
    putF(a, BLOCK_A_FIRST, 50032, 155.25f);
    putF(a, BLOCK_A_FIRST, 50034, -3.5f); // กำลังติดลบ → รูปแบบเดิม cast เป็น uint16 = UB
    putF(a, BLOCK_A_FIRST, 50036, 150.0f);
    putF(a, BLOCK_A_FIRST, 50038, 301.75f);
    put64(b, BLOCK_B_FIRST, 50056, 1111111);
    put64(b, BLOCK_B_FIRST, 50060, 2222222);
    put64(b, BLOCK_B_FIRST, 50064, 3333333);
    put64(b, BLOCK_B_FIRST, 50068, 6666666500LL); // 6,666,666.5 kWh (เกิน 32 bit ใน Wh)
    putF(c, 0, 0, 50.01f);

    MeterData d{};
    decodeBlockA(a, d);
    decodeBlockB(b, d);
    decodeBlockC(c, d);
    d.ok_mask = OK_BLOCK_A | OK_BLOCK_B | OK_BLOCK_C;
    d.seq = 3;
    assert(d.i[0] == 712.5f && d.p[1] == -3.5f && d.e_total == 6666666500LL);
    assert(fabsf(d.freq - 50.01f) < 1e-4);

    // NaN จากมิเตอร์ → 0
    uint16_t nanr[2] = {0xFFC0, 0x0000};
    assert(f32(nanr, 0) == 0.0f);
    assert(pdu(50000) == 49999);

    uint8_t buf[64];
    size_t n = payload::buildLora(d, buf, sizeof(buf));
    assert(n == payload::LORA_PAYLOAD_SIZE);
    FILE *f = fopen("payload.bin", "wb");
    fwrite(buf, 1, n, f);
    fclose(f);

    char json[768];
    payload::DeviceInfo info{55, -58, true, -101, 5};
    size_t jn = payload::buildJson(d, info, json, sizeof(json));
    assert(jn > 0 && jn == strlen(json));
    printf("lora %zu bytes, json %zu bytes\n%s\n", n, jn, json);
    assert(strstr(json, "\"a_l1\":712.500"));
    assert(strstr(json, "\"kw_l2\":-3.500"));
    assert(strstr(json, "\"kwh\":6666666.500"));
    assert(strstr(json, "\"hz\":50.01"));

    d.ok_mask = OK_BLOCK_B | OK_BLOCK_C;
    payload::buildJson(d, info, json, sizeof(json));
    assert(strstr(json, "\"ok\":false") && !strstr(json, "\"kw\":"));

    char tiny[40];
    assert(payload::buildJson(d, info, tiny, sizeof(tiny)) == 0 && tiny[0] == 0);
    assert(payload::buildLora(d, buf, 10) == 0);

    printf("ALL TESTS PASSED\n");
    return 0;
}
