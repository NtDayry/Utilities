#include "meter_reader.h"
#include "config.h"
#include "meter_decode.h"
#include <Arduino.h>
#include <ModbusMaster.h>

namespace MeterReader {
namespace {

using namespace meter;

ModbusMaster node;
portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;
const Profile *prof = nullptr;
Plan plan{};
Reading latest{}; // แชร์ข้าม core — แตะผ่าน mux เท่านั้น
Reading work{};   // ใช้ใน poll() (core 1) เท่านั้น
uint32_t lastReadMs = 0;
bool readNow = true;

void preTransmission() { digitalWrite(RS485_DE, HIGH); }
void postTransmission() { digitalWrite(RS485_DE, LOW); }

bool readBlock(const Block &b, uint16_t *out) {
    for (int attempt = 0; attempt <= MODBUS_RETRIES; ++attempt) {
        if (attempt > 0) delay(MODBUS_RETRY_DELAY_MS);
        uint8_t rc = prof->function == 4 ? node.readInputRegisters(b.start, b.qty)
                                         : node.readHoldingRegisters(b.start, b.qty);
        delay(MODBUS_INTERFRAME_MS);
        if (rc == ModbusMaster::ku8MBSuccess) {
            for (uint8_t i = 0; i < b.qty; ++i) out[i] = node.getResponseBuffer(i);
            return true;
        }
        Serial.printf("[meter] read %u x%u failed rc=0x%02X (try %d)\n", b.start, b.qty, rc,
                      attempt + 1);
    }
    return false;
}

} // namespace

bool begin(const Profile &p, void (*idle)()) {
    prof = &p;
    plan = makePlan(p);
    if (!plan.ok) {
        Serial.printf("[meter] profile %s: ตารางใหญ่เกิน (field/ก้อน)\n", p.name);
        return false;
    }
    Serial.printf("[meter] profile %s: %u field → %u ก้อน\n", p.name, p.count, plan.nBlocks);
    for (uint8_t i = 0; i < plan.nBlocks; ++i)
        Serial.printf("[meter]   block %u: start %u qty %u\n", i, plan.blocks[i].start,
                      plan.blocks[i].qty);

    pinMode(RS485_DE, OUTPUT);
    digitalWrite(RS485_DE, LOW);
    Serial1.begin(MODBUS_BAUD, SERIAL_8N1, RS485_RX, RS485_TX);
    node.begin(MODBUS_SLAVE_ID, Serial1);
    node.preTransmission(preTransmission);
    node.postTransmission(postTransmission);
    if (idle) node.idle(idle);
    return true;
}

bool poll(uint32_t nowMs) {
    if (!prof || !plan.ok) return false;
    if (!readNow && (uint32_t)(nowMs - lastReadMs) < METER_READ_INTERVAL_MS) return false;
    readNow = false;
    lastReadMs = nowMs;

    const uint32_t t0 = millis();
    uint16_t regs[MAX_QTY];
    uint8_t ok = 0;
    for (uint8_t b = 0; b < plan.nBlocks; ++b) {
        const bool blockOk = readBlock(plan.blocks[b], regs);
        if (blockOk) ++ok;
        else work.errCount++;
        for (uint8_t i = 0; i < prof->count; ++i) {
            if (plan.fieldBlock[i] != b) continue;
            const Field &f = prof->fields[i];
            work.valid[i] = blockOk && decodeField(regs + plan.fieldOffset[i], f.type, f.scale,
                                                   work.v[i]);
        }
    }
    if (prof->post) prof->post(work.v, work.valid);
    work.blocksOk = ok;
    work.blocksTotal = plan.nBlocks;
    work.seq++;
    work.readAtMs = millis();

    portENTER_CRITICAL(&mux);
    latest = work;
    portEXIT_CRITICAL(&mux);

    Serial.printf("[meter] #%lu %u/%u blocks %lums\n", (unsigned long)work.seq, ok, plan.nBlocks,
                  (unsigned long)(work.readAtMs - t0));
    return true;
}

void getLatest(Reading &out) {
    portENTER_CRITICAL(&mux);
    out = latest;
    portEXIT_CRITICAL(&mux);
}

const Profile &profile() { return *prof; }

} // namespace MeterReader
