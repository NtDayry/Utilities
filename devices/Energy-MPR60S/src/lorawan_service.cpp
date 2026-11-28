#include "lorawan_service.h"
#include "config.h"
#include "meter_service.h"
#include "payload.h"
#include <LoRaWan_APP.h>

// =============================================================================
//  ตัวแปร global ที่ไลบรารี Heltec (LoRaWan_APP) อ้างแบบ extern — ต้องมีเสมอ
//  แม้ TRANSPORT_MODE จะไม่ได้ใช้ LoRaWAN (ไม่งั้น link ไม่ผ่าน)
// =============================================================================

/* OTAA para */
uint8_t devEui[] = {0xE7, 0x11, 0xC0, 0x76, 0x3E, 0x35, 0x45, 0xF8};
uint8_t appEui[] = {0xAE, 0x60, 0xDE, 0x92, 0x7D, 0x7D, 0x69, 0xCC};
uint8_t appKey[] = {0x92, 0x8E, 0xF7, 0xC7, 0xB9, 0x7F, 0x3C, 0xD1,
                    0xAF, 0xE4, 0xE7, 0xE4, 0xFA, 0x47, 0xE2, 0x5C};

/* ABP para (ไม่ได้ใช้ — overTheAirActivation = true) */
uint8_t nwkSKey[] = {0x15, 0xb1, 0xd0, 0xef, 0xa4, 0x63, 0xdf, 0xbe,
                     0x3d, 0x11, 0x18, 0x1e, 0x1e, 0xc7, 0xda, 0x85};
uint8_t appSKey[] = {0xd7, 0x2c, 0x78, 0x75, 0x8c, 0xdc, 0xca, 0xbf,
                     0x55, 0xee, 0x4a, 0x77, 0x8d, 0x16, 0xef, 0x67};
uint32_t devAddr = (uint32_t)0x007e6ae1;

/* LoRaWAN channels mask (ช่อง 0-7) */
uint16_t userChannelsMask[6] = {0x00FF, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000};

LoRaMacRegion_t loraWanRegion = ACTIVE_REGION;

// Class C: วิทยุเปิดรับตลอด MCU ไม่เข้า deep sleep → loop() และ WiFi ทำงานต่อได้
// (Class A ใน Heltec จะพา MCU ไป sleep ระหว่างรอบ ซึ่งตัด WiFi/RS485)
DeviceClass_t loraWanClass = CLASS_C;

uint32_t appTxDutyCycle = LORA_TX_INTERVAL_MS;
bool overTheAirActivation = true;
bool loraWanAdr = LORA_ADR;
bool isTxConfirmed = LORA_CONFIRMED;
uint8_t appPort = LORA_APP_PORT;
uint8_t confirmedNbTrials = LORA_CONFIRMED_TRIALS;

// RSSI/SNR ของ downlink ล่าสุด — ประกาศใน LoRaWan_APP.cpp (ไม่มีใน header)
extern int revrssi, revsnr;

namespace LoraService {
namespace {
volatile bool macStarted = false; // poll() ห้ามแตะวิทยุก่อน LoRaWAN.init()
}

void poll() {
#if USE_LORAWAN
    if (!macStarted) return;
    Mcu.timerhandler();
    Radio.IrqProcess();
#endif
}

int lastRssi() { return revrssi; }
int lastSnr() { return revsnr; }

void loop() {
#if USE_LORAWAN
    switch (deviceState) {
    case DEVICE_STATE_INIT: {
#if (LORAWAN_DEVEUI_AUTO)
        LoRaWAN.generateDeveuiByChipID();
#endif
        LoRaWAN.init(loraWanClass, loraWanRegion);
        // DR ตอน join (และ DR ตายตัวเมื่อปิด ADR) — DR0 = SF12 ไกลสุด, เมื่อเปิด ADR ChirpStack ปรับต่อเอง
        LoRaWAN.setDefaultDR(LORA_DEFAULT_DR);
        macStarted = true;
        break;
    }
    case DEVICE_STATE_JOIN: {
        LoRaWAN.displayJoining();
        LoRaWAN.join();
        break;
    }
    case DEVICE_STATE_SEND: {
        mpr60s::MeterData d;
        MeterService::getLatest(d);
        appDataSize = (uint8_t)payload::buildLora(d, appData, LORAWAN_APP_DATA_MAX_SIZE);
        Serial.printf("[lora] uplink %u byte (seq %lu, ok=0x%X)\n", appDataSize,
                      (unsigned long)d.seq, d.ok_mask);
        LoRaWAN.displaySending();
        LoRaWAN.send();
        deviceState = DEVICE_STATE_CYCLE;
        break;
    }
    case DEVICE_STATE_CYCLE: {
        txDutyCycleTime = appTxDutyCycle + randr(-APP_TX_DUTYCYCLE_RND, APP_TX_DUTYCYCLE_RND);
        LoRaWAN.cycle(txDutyCycleTime);
        deviceState = DEVICE_STATE_SLEEP;
        break;
    }
    case DEVICE_STATE_SLEEP: {
        LoRaWAN.displayAck();
        LoRaWAN.sleep(loraWanClass);
        break;
    }
    default: {
        deviceState = DEVICE_STATE_INIT;
        break;
    }
    }
#endif
}

} // namespace LoraService
