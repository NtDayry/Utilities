#include "meter_service.h"
#include "config.h"
#include <Arduino.h>
#include <ModbusMaster.h>

// เว้นช่วงเงียบระหว่างเฟรม Modbus — สเปกกำหนด ≥ 3.5 ตัวอักษร (~4 ms ที่ 9600)
// ModbusMaster ไม่ได้เว้นให้ มิเตอร์บางรุ่นจะทิ้งเฟรมที่ส่งติดกันเกินไป
#ifndef MODBUS_INTERFRAME_MS
#define MODBUS_INTERFRAME_MS 5
#endif
// พักหลังอ่านพลาด ให้สายนิ่งก่อนลองใหม่
#ifndef MODBUS_RETRY_DELAY_MS
#define MODBUS_RETRY_DELAY_MS 50
#endif

namespace MeterService {
namespace {

ModbusMaster node;
portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;
mpr60s::MeterData latest = {}; // แชร์ข้าม core — แตะผ่าน mux เท่านั้น
mpr60s::MeterData work = {};   // ใช้ภายใน poll() (core 1) เท่านั้น
uint32_t lastReadMs = 0;
uint32_t lastUnitMs = 0;
bool readNow = true;

void preTransmission() { digitalWrite(RS485_DE, HIGH); }
void postTransmission() { digitalWrite(RS485_DE, LOW); }

// อ่าน qty word เริ่มที่ start ลง out — ลองซ้ำ MODBUS_RETRIES ครั้งถ้าพลาด
bool readBlock(uint16_t start, uint16_t qty, uint16_t *out) {
    for (int attempt = 0; attempt <= MODBUS_RETRIES; ++attempt) {
        if (attempt > 0) delay(MODBUS_RETRY_DELAY_MS);
        uint8_t rc = node.readHoldingRegisters(start, qty);
        delay(MODBUS_INTERFRAME_MS);
        if (rc == ModbusMaster::ku8MBSuccess) {
            for (uint16_t i = 0; i < qty; ++i) out[i] = node.getResponseBuffer(i);
            return true;
        }
        Serial.printf("[meter] read 0x%04X x%u failed rc=0x%02X (try %d)\n", start, qty, rc,
                      attempt + 1);
    }
    return false;
}

} // namespace

void begin(void (*idle)()) {
    pinMode(RS485_DE, OUTPUT);
    digitalWrite(RS485_DE, LOW);
    Serial1.begin(MODBUS_BAUD, SERIAL_8N1, RS485_RX, RS485_TX);

    node.begin(MODBUS_SLAVE_ID, Serial1);
    node.preTransmission(preTransmission);
    node.postTransmission(postTransmission);
    if (idle) node.idle(idle);
}

void requestRead() { readNow = true; }

bool poll(uint32_t nowMs) {
    if (!readNow && (uint32_t)(nowMs - lastReadMs) < METER_READ_INTERVAL_MS) return false;
    readNow = false;
    lastReadMs = nowMs;

    uint16_t regs[mpr60s::MAX_QTY];
    const uint32_t t0 = millis();

    // หน่วยตัวนับพลังงาน (kWh/MWh) — อ่านตอนเริ่มและทุก METER_UNIT_REFRESH_MS
    if (!work.unit_known || (uint32_t)(nowMs - lastUnitMs) >= METER_UNIT_REFRESH_MS) {
        if (readBlock(mpr60s::REG_ENERGY_UNIT, 1, regs)) {
            work.energy_mega = regs[0] == 1;
            work.unit_known = true;
            lastUnitMs = nowMs;
        }
    }

    uint8_t ok = 0;
    if (readBlock(mpr60s::BLOCK_A_START, mpr60s::BLOCK_A_QTY, regs)) {
        mpr60s::decodeBlockA(regs, work);
        ok |= mpr60s::OK_BLOCK_A;
    } else {
        work.err_count++;
    }
    if (readBlock(mpr60s::BLOCK_B_START, mpr60s::BLOCK_B_QTY, regs)) {
        mpr60s::decodeBlockB(regs, work);
        ok |= mpr60s::OK_BLOCK_B;
    } else {
        work.err_count++;
    }
    // ค่าของก้อนที่พลาดยังเป็นค่าเก่า — ผู้ใช้ข้อมูลต้องดู ok_mask
    work.ok_mask = ok;
    work.seq++;
    work.read_at_ms = millis();

    portENTER_CRITICAL(&mux);
    latest = work;
    portEXIT_CRITICAL(&mux);

    Serial.printf("[meter] #%lu ok=0x%X %lums P=%.2fkW E=%lu%s\n", (unsigned long)work.seq, ok,
                  (unsigned long)(work.read_at_ms - t0), work.p_total / 1e5,
                  (unsigned long)work.e_import, work.energy_mega ? "MWh" : "kWh");
    return true;
}

void getLatest(mpr60s::MeterData &out) {
    portENTER_CRITICAL(&mux);
    out = latest;
    portEXIT_CRITICAL(&mux);
}

} // namespace MeterService
