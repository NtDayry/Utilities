// host test (จากโฟลเดอร์โปรเจกต์): g++ -std=gnu++17 -Isrc tools/host_test/test_payload.cpp src/payload.cpp -o /tmp/t && /tmp/t
#include "mpr60s_map.h"
#include "payload.h"
#include <cassert>
#include <cstdio>
#include <cstring>

using namespace mpr60s;

static void put32(uint16_t *regs, uint16_t base, uint16_t addr, uint32_t v) {
    regs[addr - base] = v >> 16;
    regs[addr - base + 1] = v & 0xFFFF;
}

int main() {
    uint16_t a[BLOCK_A_QTY] = {}, b[BLOCK_B_QTY] = {};
    // ค่าที่ตั้งใจให้ "เกิน 16 bit" เพื่อพิสูจน์บั๊กเดิม
    put32(a, BLOCK_A_START, 0x4000, 23012);      // 230.12 V
    put32(a, BLOCK_A_START, 0x4002, 22950);
    put32(a, BLOCK_A_START, 0x4004, 23101);
    put32(a, BLOCK_A_START, 0x4006, 152345);     // 152.345 A (> 65.535)
    put32(a, BLOCK_A_START, 0x4008, 148000);
    put32(a, BLOCK_A_START, 0x400A, 150500);
    put32(a, BLOCK_A_START, 0x400C, 450845);
    put32(a, BLOCK_A_START, 0x400E, 3400000);    // 34 kW
    put32(a, BLOCK_A_START, 0x4020, 950);
    put32(a, BLOCK_A_START, 0x402C, 39870);
    put32(a, BLOCK_A_START, 0x402E, 39790);
    put32(a, BLOCK_A_START, 0x4030, 39950);
    put32(a, BLOCK_A_START, 0x4032, 23021);
    put32(a, BLOCK_A_START, 0x4034, 39870);
    put32(a, BLOCK_A_START, 0x4036, 5002);       // 50.02 Hz
    put32(a, BLOCK_A_START, 0x4038, (uint32_t)-10234567); // -102.34567 kW (ส่งกลับ)
    put32(a, BLOCK_A_START, 0x403A, 4567800);
    put32(a, BLOCK_A_START, 0x403C, 11234500);
    put32(b, BLOCK_B_START, 0x4078, 1234567);
    put32(b, BLOCK_B_START, 0x407A, 42);
    put32(b, BLOCK_B_START, 0x408C, 400);
    put32(b, BLOCK_B_START, 0x408E, 10);
    put32(b, BLOCK_B_START, 0x4092, (uint32_t)-912);
    put32(b, BLOCK_B_START, 0x4094, 12345);

    MeterData d{};
    decodeBlockA(a, d);
    decodeBlockB(b, d);
    d.ok_mask = OK_BLOCK_A | OK_BLOCK_B;
    d.unit_known = true;
    d.seq = 7;

    assert(d.i_l[0] == 152345);
    assert(d.p_total == -10234567);
    assert(d.pf_total == -912);
    assert(d.e_import == 1234567);

    // บั๊กเดิม: (uint16_t)combined → เหลือแค่ low word
    assert((uint16_t)d.i_l[0] != d.i_l[0]);

    uint8_t buf[64];
    size_t n = payload::buildLora(d, buf, sizeof(buf));
    assert(n == payload::LORA_PAYLOAD_SIZE);
    FILE *f = fopen("payload.bin", "wb");
    fwrite(buf, 1, n, f);
    fclose(f);

    char json[768];
    payload::DeviceInfo info{123, -61, true, -98, 7};
    size_t jn = payload::buildJson(d, info, json, sizeof(json));
    assert(jn > 0 && jn == strlen(json));
    printf("lora %zu bytes, json %zu bytes\n%s\n", n, jn, json);
    assert(strstr(json, "\"kw\":-102.346"));
    assert(strstr(json, "\"a_l1\":152.345"));
    assert(strstr(json, "\"kwh\":1234567"));
    assert(strstr(json, "\"pf\":-0.912"));

    // MWh → kWh
    d.energy_mega = true;
    payload::buildJson(d, info, json, sizeof(json));
    assert(strstr(json, "\"kwh\":1234567000"));

    // ก้อน A พลาด → ไม่มีค่า kw ใน JSON และ ok=false
    d.ok_mask = OK_BLOCK_B;
    payload::buildJson(d, info, json, sizeof(json));
    assert(strstr(json, "\"ok\":false") && !strstr(json, "\"kw\":"));

    // บัฟเฟอร์เล็กเกิน → คืน 0 ไม่ล้น
    char tiny[40];
    assert(payload::buildJson(d, info, tiny, sizeof(tiny)) == 0 && tiny[0] == 0);
    assert(payload::buildLora(d, buf, 10) == 0);

    printf("ALL TESTS PASSED\n");
    return 0;
}
