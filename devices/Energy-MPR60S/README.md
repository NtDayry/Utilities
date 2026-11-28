# มิเตอร์วัดไฟฝ่ายผลิต

    /* OTAA para*/
    uint8_t devEui[] = {0xB4, 0x78, 0x6B, 0xF0, 0xC4, 0x40, 0xB9, 0xE1};
    uint8_t appEui[] = {0x1A, 0x8F, 0x65, 0x95, 0xF0, 0x47, 0xEA, 0x9A};
    uint8_t appKey[] = {0x4B, 0x7A, 0x35, 0xC3, 0x59, 0x00, 0xF4, 0xC3,
                        0x41, 0xFF, 0xB4, 0x1A, 0xA2, 0x1F, 0xB1, 0xE6};

# มิเตอร์วัดไฟฝ่ายผลิต

ENTES MPR60S → RS485 (Modbus RTU 9600 8N1, ID 1) → Heltec WiFi LoRa 32 V3 → LoRaWAN และ/หรือ WiFi-MQTT

## โครงสร้าง `src/`

| ไฟล์ | หน้าที่ |
|---|---|
| `config.h` | ค่าตั้งทั้งหมด (ช่องทางส่ง, RS485, LoRaWAN, MQTT) — override ได้จาก `build_flags` |
| `secrets.h` | WiFi / MQTT host / user / password — **ไม่ขึ้น git** คัดลอกจาก `secrets.example.h` |
| `mpr60s_map.h` | แผนที่รีจิสเตอร์ 32-bit + ตัวถอดค่า (อ่าน 2 ก้อน) |
| `meter_service.*` | อ่านมิเตอร์ตามรอบ, ลองซ้ำ, เก็บค่าล่าสุดแบบปลอดภัยข้าม core |
| `payload.*` | LoRaWAN payload v2 (46 byte) และ MQTT JSON |
| `lorawan_service.*` | คีย์ OTAA + state machine ของ Heltec (Class C) |
| `wifi_service.*` | WiFi STA ต่อใหม่อัตโนมัติ (backoff) |
| `mqtt_service.*` | PubSubClient, LWT `status`, ส่ง JSON |
| `main.cpp` | setup/loop — core 1: มิเตอร์ + LoRaWAN, core 0: WiFi + MQTT |

## เลือกช่องทางส่ง

```
pio run -e heltec_wifi_lora_32_V3 -t upload   # LoRaWAN + WiFi/MQTT
pio run -e lorawan_only -t upload
pio run -e wifi_mqtt_only -t upload
```

หรือแก้ `TRANSPORT_MODE` ใน `src/config.h` (`TRANSPORT_LORAWAN` / `TRANSPORT_WIFI_MQTT` / `TRANSPORT_BOTH`)

## MQTT

- ข้อมูล: `energy/mpr60s-production` (แก้ที่ `MQTT_BASE_TOPIC`) ทุก 5 วินาที
- สถานะ: `energy/mpr60s-production/status` = `online` / `offline` (retained + LWT)

```json
{"ok":true,"kw":34.120,"kvar":4.567,"kva":35.012,"hz":50.02,
 "v_l1":230.12,"v_l2":229.50,"v_l3":231.01,"v_ln":230.21,
 "v_l12":398.70,"v_l23":397.90,"v_l31":399.50,"v_ll":398.70,
 "a_l1":52.345,"a_l2":48.000,"a_l3":50.500,"a_total":150.845,
 "kw_l1":11.2,"kw_l2":11.4,"kw_l3":11.5,"pf_l1":0.95,"pf_l2":0.96,"pf_l3":0.95,
 "pf":0.953,"a_n":2.345,"kwh":1234567,"kwh_export":0,"ct":400,"vt":1.0,
 "seq":7,"err":0,"uptime":123,"rssi":-61,"lora_rssi":-98,"lora_snr":7}
```

key ตรงกับค่ามาตรฐานจุดไฟฟ้าของ backend-utilities (`kw kva kvar pf hz v_ll v_l1-3 a_l1-3 kw_l1-3 kwh`)
→ หน้า **ตั้งค่า MQTT ระบบไฟฟ้า** ใส่ topic แล้วใช้ field path ตามชื่อ key ได้เลย (`a_avg` ให้ backend คำนวณ)
ถ้าอ่านมิเตอร์ไม่ได้ จะส่ง `"ok":false` และไม่ใส่ค่าของก้อนที่พลาด (ไม่ส่ง 0 ปลอม)
หน่วยพลังงาน: อ่าน setup register 0x016C (kWh/MWh) แล้วแปลงเป็น kWh ให้

## LoRaWAN

- payload v2 46 byte (ส่งได้ทุก DR ของ AS923) — วาง `codec/chirpstack-codec.js` ใน Device profile ของ ChirpStack
- ค่าเริ่มต้น: ADR เปิด, join ที่ DR0, unconfirmed, ทุก 60 วินาที (แก้ใน `config.h`)
- เปิด ADR ใน Device profile ของ ChirpStack ด้วย และตรวจว่า region AS923 ตั้ง `uplink_dwell_time_400ms = false`
  (ถ้า dwell time เปิด DR0–1 ใช้ไม่ได้ และ DR2 ส่งได้แค่ 11 byte)

## ทดสอบนอกบอร์ด

`tools/host_test/test_payload.cpp` ทดสอบการถอดรีจิสเตอร์ + payload + JSON ด้วย g++ บนเครื่อง:

```
g++ -std=gnu++17 -Isrc tools/host_test/test_payload.cpp src/payload.cpp -o /tmp/t && /tmp/t
```
