// =============================================================================
//  config.h — ค่าตั้งกลางของเฟิร์มแวร์มิเตอร์ไฟฟ้า (Heltec WiFi LoRa 32 V3)
//
//  ค่าเฉพาะเครื่อง (มิเตอร์รุ่นไหน, topic, คีย์ LoRa, WiFi) กำหนดใน platformio.ini / secrets.ini
//  ทุกค่าในไฟล์นี้ override ได้ด้วย build_flags = -DNAME=value
// =============================================================================
#pragma once

// -----------------------------------------------------------------------------
//  1) ช่องทางส่ง
// -----------------------------------------------------------------------------
#define TRANSPORT_LORAWAN 0x01
#define TRANSPORT_WIFI_MQTT 0x02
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
//  2) RS485 / Modbus RTU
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
#ifndef MODBUS_RETRIES
#define MODBUS_RETRIES 1 // ลองซ้ำต่อก้อน (timeout ของ ModbusMaster = 2 s)
#endif
#ifndef MODBUS_INTERFRAME_MS
#define MODBUS_INTERFRAME_MS 5 // ช่วงเงียบระหว่างเฟรม ≥ 3.5 ตัวอักษร (~4 ms ที่ 9600)
#endif
#ifndef MODBUS_RETRY_DELAY_MS
#define MODBUS_RETRY_DELAY_MS 50
#endif
#ifndef METER_READ_INTERVAL_MS
#define METER_READ_INTERVAL_MS 5000
#endif

// -----------------------------------------------------------------------------
//  3) LoRaWAN (AS923, OTAA, Class C)
// -----------------------------------------------------------------------------
#ifndef LORA_TX_INTERVAL_MS
#define LORA_TX_INTERVAL_MS 60000
#endif
#ifndef LORA_ADR
#define LORA_ADR 1 // DR auto — ChirpStack ปรับ DR/กำลังส่ง (เปิด ADR ใน device profile ด้วย)
#endif
#ifndef LORA_DEFAULT_DR
#define LORA_DEFAULT_DR 0 // DR ตอน join (และ DR ตายตัวเมื่อปิด ADR) ; DR0 = SF12
#endif
#ifndef LORA_CONFIRMED
#define LORA_CONFIRMED 0 // unconfirmed — kWh เป็นตัวนับสะสม เฟรมหายไม่ทำให้ข้อมูลหาย
#endif
#ifndef LORA_CONFIRMED_TRIALS
#define LORA_CONFIRMED_TRIALS 4
#endif
#ifndef LORA_APP_PORT
#define LORA_APP_PORT 2
#endif

// -----------------------------------------------------------------------------
//  4) WiFi / MQTT — ค่าจริงอยู่ใน secrets.ini
// -----------------------------------------------------------------------------
#ifndef WIFI_SSID
#define WIFI_SSID "" // ว่าง = ไม่ต่อ WiFi
#endif
#ifndef WIFI_PASSWORD
#define WIFI_PASSWORD ""
#endif
#ifndef WIFI_HOSTNAME
#define WIFI_HOSTNAME "energy-meter"
#endif
#ifndef MQTT_HOST
#define MQTT_HOST ""
#endif
#ifndef MQTT_PORT
#define MQTT_PORT 1883
#endif
#ifndef MQTT_USER
#define MQTT_USER ""
#endif
#ifndef MQTT_PASSWORD
#define MQTT_PASSWORD ""
#endif
// ข้อมูล = MQTT_BASE_TOPIC (JSON) ; สถานะ = MQTT_BASE_TOPIC "/status" (retained + LWT)
#ifndef MQTT_BASE_TOPIC
#define MQTT_BASE_TOPIC "energy/meter"
#endif
#ifndef MQTT_CLIENT_ID
#define MQTT_CLIENT_ID WIFI_HOSTNAME // ต้องไม่ซ้ำกันระหว่างเครื่อง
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
#ifndef NET_TASK_CORE
#define NET_TASK_CORE 0 // WiFi/MQTT รันบน core 0 → connect ที่บล็อกไม่กระทบ LoRa (core 1)
#endif
#ifndef NET_TASK_STACK
#define NET_TASK_STACK 6144
#endif
