// =============================================================================
//  config.h — ตั้งค่าทั้งหมดของมิเตอร์ไฟฟ้า MPR60S (Heltec WiFi LoRa 32 V3)
//
//  ทุกค่าใน #ifndef override ได้จาก platformio.ini (build_flags = -DNAME=value)
//  รหัสผ่าน WiFi / MQTT อยู่ใน secrets.h (ไม่ขึ้น git) — ดู secrets.example.h
// =============================================================================
#pragma once

// รหัสผ่าน/ที่อยู่ broker — include ก่อน เพื่อให้ secrets.h override ค่าด้านล่างได้ (เช่น MQTT_PORT)
#if __has_include("secrets.h")
#include "secrets.h"
#else
#warning "ไม่พบ src/secrets.h — ใช้ค่าตัวอย่างจาก secrets.example.h (WiFi จะต่อไม่ติด)"
#include "secrets.example.h"
#endif

// -----------------------------------------------------------------------------
//  1) เลือกช่องทางส่งข้อมูล
// -----------------------------------------------------------------------------
#define TRANSPORT_LORAWAN 0x01   // LoRaWAN → ChirpStack
#define TRANSPORT_WIFI_MQTT 0x02 // WiFi → MQTT broker (JSON)
#define TRANSPORT_BOTH (TRANSPORT_LORAWAN | TRANSPORT_WIFI_MQTT)

#ifndef TRANSPORT_MODE
#define TRANSPORT_MODE TRANSPORT_BOTH
#endif

#define USE_LORAWAN ((TRANSPORT_MODE & TRANSPORT_LORAWAN) != 0)
#define USE_WIFI_MQTT ((TRANSPORT_MODE & TRANSPORT_WIFI_MQTT) != 0)

#if !USE_LORAWAN && !USE_WIFI_MQTT
#error "TRANSPORT_MODE ต้องเปิดอย่างน้อย 1 ช่องทาง"
#endif

// -----------------------------------------------------------------------------
//  2) RS485 / Modbus RTU (ค่าเริ่มต้นของมิเตอร์: 9600 8N1, address 1)
// -----------------------------------------------------------------------------
#ifndef RS485_TX
#define RS485_TX 3
#endif
#ifndef RS485_RX
#define RS485_RX 2
#endif
#ifndef RS485_DE
#define RS485_DE 4 // DE + RE ต่อรวมกัน
#endif
#ifndef MODBUS_BAUD
#define MODBUS_BAUD 9600
#endif
#ifndef MODBUS_SLAVE_ID
#define MODBUS_SLAVE_ID 1
#endif
// อ่านซ้ำเมื่อก้อนนั้นอ่านไม่สำเร็จ (timeout ของ ModbusMaster = 2 s ต่อครั้ง)
#ifndef MODBUS_RETRIES
#define MODBUS_RETRIES 1
#endif
// รอบอ่านมิเตอร์ (ms) — LoRaWAN ใช้ค่าล่าสุด, MQTT ส่งตามรอบของตัวเอง
#ifndef METER_READ_INTERVAL_MS
#define METER_READ_INTERVAL_MS 5000
#endif
// อ่าน "Energy Counter Unit" (kWh/MWh) ใหม่ทุกกี่ ms
#ifndef METER_UNIT_REFRESH_MS
#define METER_UNIT_REFRESH_MS 600000UL
#endif

// -----------------------------------------------------------------------------
//  3) LoRaWAN (Heltec, AS923) — คีย์ OTAA อยู่ใน lorawan_service.cpp
// -----------------------------------------------------------------------------
#ifndef LORA_TX_INTERVAL_MS
#define LORA_TX_INTERVAL_MS 60000
#endif
// ADR: ให้ ChirpStack เลือก DR/กำลังส่งตาม SNR จริง (ต้องเปิด ADR ใน device profile)
#ifndef LORA_ADR
#define LORA_ADR 1
#endif
// DR ตอน join และ DR ตายตัวเมื่อปิด ADR (AS923: DR0=SF12 … DR5=SF7)
#ifndef LORA_DEFAULT_DR
#define LORA_DEFAULT_DR 0
#endif
// confirmed uplink = gateway ต้องส่ง ACK ทุกเฟรม (half-duplex → รับเครื่องอื่นไม่ได้ระหว่างนั้น)
// ค่าพลังงานเป็นตัวนับสะสม เฟรมหายไม่ทำให้ข้อมูล kWh หาย → แนะนำ unconfirmed
#ifndef LORA_CONFIRMED
#define LORA_CONFIRMED 0
#endif
#ifndef LORA_CONFIRMED_TRIALS
#define LORA_CONFIRMED_TRIALS 4
#endif
#ifndef LORA_APP_PORT
#define LORA_APP_PORT 2
#endif

// -----------------------------------------------------------------------------
//  4) WiFi / MQTT
// -----------------------------------------------------------------------------
#ifndef WIFI_HOSTNAME
#define WIFI_HOSTNAME "energy-mpr60s"
#endif
#ifndef MQTT_PORT
#define MQTT_PORT 1883
#endif
// topic ข้อมูล = MQTT_BASE_TOPIC (JSON), สถานะ = MQTT_BASE_TOPIC "/status" (retained, LWT)
#ifndef MQTT_BASE_TOPIC
#define MQTT_BASE_TOPIC "energy/mpr60s-production"
#endif
#ifndef MQTT_CLIENT_ID
#define MQTT_CLIENT_ID "energy-mpr60s-production"
#endif
#ifndef MQTT_PUBLISH_INTERVAL_MS
#define MQTT_PUBLISH_INTERVAL_MS 5000
#endif
#ifndef MQTT_KEEPALIVE_S
#define MQTT_KEEPALIVE_S 30
#endif
#ifndef MQTT_RETAIN_DATA
#define MQTT_RETAIN_DATA 0
#endif
// task ของ WiFi/MQTT รันบน core 0 (loop() + LoRaWAN อยู่ core 1) → connect ที่บล็อกไม่กระทบ LoRa
#ifndef NET_TASK_CORE
#define NET_TASK_CORE 0
#endif
#ifndef NET_TASK_STACK
#define NET_TASK_STACK 6144
#endif
