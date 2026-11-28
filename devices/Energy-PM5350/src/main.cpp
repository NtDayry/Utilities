/* มิเตอร์วัดไฟฝ่ายผลิต — Schneider PM5350 → Heltec WiFi LoRa 32 V3
 *
 * ช่องทางส่ง (เลือกด้วย TRANSPORT_MODE ใน config.h หรือ env ใน platformio.ini):
 *   TRANSPORT_LORAWAN    LoRaWAN → ChirpStack (payload v2 45 byte, codec/chirpstack-codec.js)
 *   TRANSPORT_WIFI_MQTT  WiFi → MQTT JSON
 *   TRANSPORT_BOTH       ทั้งสองทาง
 *
 * การแบ่งงาน:
 *   core 1  loop(): อ่านมิเตอร์ (meter_service) + state machine LoRaWAN (lorawan_service)
 *   core 0  netTask: WiFi (wifi_service) + MQTT (mqtt_service) — connect ที่บล็อกไม่กระทบ LoRa
 *
 * พื้นฐานจาก Heltec Automation LoRaWAN example (https://github.com/Heltec-Aaron-Lee/WiFi_Kit_series)
 */
#include "config.h"
#include "HT_SSD1306Wire.h"
#include "lorawan_service.h"
#include "meter_service.h"
#include "mqtt_service.h"
#include "wifi_service.h"
#include <LoRaWan_APP.h>
#include <Wire.h>

static SSD1306Wire display(0x3c, 500000, SDA_OLED, SCL_OLED, GEOMETRY_128_64,
                           RST_OLED); // addr , freq , i2c group , resolution , rst

// Vext default ON (ไฟเลี้ยงจอ OLED)
static void VextON(void) {
    pinMode(Vext, OUTPUT);
    digitalWrite(Vext, LOW);
}

static void showSplash() {
    VextON();
    delay(100);
    display.init();
    display.setFont(ArialMT_Plain_16);
    display.drawString(15, 5, "POLIPHARM");
    display.setFont(ArialMT_Plain_10);
    display.drawString(5, 50, "CREATE BY ENGENEER");
    display.display();
    delay(5000);
    display.resetDisplay();
}

#if USE_WIFI_MQTT
static void netTask(void *) {
    WifiService::begin();
    MqttService::begin();
    for (;;) {
        const uint32_t now = millis();
        WifiService::loop(now);
        MqttService::loop(now);
        vTaskDelay(pdMS_TO_TICKS(20));
    }
}
#endif

RTC_DATA_ATTR bool firstrun = true;

void setup() {
    Serial.begin(115200);
    Serial.printf("\n[boot] Energy-PM5350 transport=%s%s\n", USE_LORAWAN ? "LoRaWAN " : "",
                  USE_WIFI_MQTT ? "WiFi-MQTT" : "");

#if USE_LORAWAN
    Mcu.begin(HELTEC_BOARD, SLOW_CLK_TPYE);
    if (firstrun) {
        LoRaWAN.displayMcuInit();
        firstrun = false;
    }
#endif

    showSplash();

    // ระหว่างรอคำตอบจากมิเตอร์ ให้ LoRaMAC ประมวลผล timer/IRQ ต่อ (ไม่พลาด RX window / ACK)
    MeterService::begin(USE_LORAWAN ? LoraService::poll : nullptr);

#if USE_WIFI_MQTT
    xTaskCreatePinnedToCore(netTask, "net", NET_TASK_STACK, nullptr, 1, nullptr, NET_TASK_CORE);
#endif
}

void loop() {
    MeterService::poll(millis());
#if USE_LORAWAN
    LoraService::loop();
#else
    delay(10); // ไม่มี LoRaWAN → ไม่ต้องวน loop ถี่
#endif
}
