#include "lorawan_service.h"
#include "config.h"
#include "meter_reader.h"
#include "payload.h"
#include <LoRaWan_APP.h>

// =============================================================================
//  ตัวแปร global ที่ไลบรารี Heltec (LoRaWan_APP) อ้างแบบ extern — ต้องมีเสมอ
//  แม้ TRANSPORT_MODE จะไม่ได้ใช้ LoRaWAN (ไม่งั้น link ไม่ผ่าน)
//  คีย์ OTAA ของแต่ละเครื่องมาจาก secrets.ini → LORA_DEV_EUI / LORA_APP_EUI / LORA_APP_KEY
// =============================================================================
#if USE_LORAWAN && !(defined(LORA_DEV_EUI) && defined(LORA_APP_EUI) && defined(LORA_APP_KEY))
#error "ยังไม่ได้กำหนดคีย์ OTAA — ใส่ LORA_DEV_EUI / LORA_APP_EUI / LORA_APP_KEY ใน secrets.ini"
#endif
#ifndef LORA_DEV_EUI
#define LORA_DEV_EUI 0
#endif
#ifndef LORA_APP_EUI
#define LORA_APP_EUI 0
#endif
#ifndef LORA_APP_KEY
#define LORA_APP_KEY 0
#endif

uint8_t devEui[8] = {LORA_DEV_EUI};
uint8_t appEui[8] = {LORA_APP_EUI};
uint8_t appKey[16] = {LORA_APP_KEY};

/* ABP (ไม่ได้ใช้ — overTheAirActivation = true) */
uint8_t nwkSKey[16] = {0};
uint8_t appSKey[16] = {0};
uint32_t devAddr = 0;

/* channels mask (ช่อง 0-7) */
uint16_t userChannelsMask[6] = {0x00FF, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000};

LoRaMacRegion_t loraWanRegion = ACTIVE_REGION;

// Class C: วิทยุเปิดรับตลอด MCU ไม่เข้า deep sleep → loop() และ WiFi ทำงานต่อได้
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
meter::Reading reading;           // static — ไม่กิน stack ของ loop()
} // namespace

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
        // DR ตอน join (และ DR ตายตัวเมื่อปิด ADR) — เปิด ADR แล้ว ChirpStack ปรับต่อเอง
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
        MeterReader::getLatest(reading);
        appDataSize = (uint8_t)payload::buildLora(MeterReader::profile(), reading, appData,
                                                  LORAWAN_APP_DATA_MAX_SIZE);
        Serial.printf("[lora] uplink %u byte (seq %lu, %u/%u blocks)\n", appDataSize,
                      (unsigned long)reading.seq, reading.blocksOk, reading.blocksTotal);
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
