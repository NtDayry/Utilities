# มิเตอร์วัดไฟฝ่ายผลิต

    /* OTAA para*/
    uint8_t devEui[] = {0xB4, 0x78, 0x6B, 0xF0, 0xC4, 0x40, 0xB9, 0xE1};
    uint8_t appEui[] = {0x1A, 0x8F, 0x65, 0x95, 0xF0, 0x47, 0xEA, 0x9A};
    uint8_t appKey[] = {0x4B, 0x7A, 0x35, 0xC3, 0x59, 0x00, 0xF4, 0xC3,
                        0x41, 0xFF, 0xB4, 0x1A, 0xA2, 0x1F, 0xB1, 0xE6};

# มิเตอร์วัดไฟฝ่ายผลิต

Schneider PM5350 → RS485 (Modbus RTU 9600 8N1, ID 1) → Heltec WiFi LoRa 32 V3 → LoRaWAN และ/หรือ WiFi-MQTT

## โครงสร้าง `src/`

| ไฟล์ | หน้าที่ |
|---|---|
| `config.h` | ค่าตั้งทั้งหมด (ช่องทางส่ง, RS485, LoRaWAN, MQTT) — override ได้จาก `build_flags` |
| `secrets.h` | WiFi / MQTT host / user / password — **ไม่ขึ้น git** คัดลอกจาก `secrets.example.h` |
| `pm5350_map.h` | รีจิสเตอร์ที่ใช้ (float32 / INT64 Wh, ที่อยู่ 1-based) + ตัวถอดค่า (อ่าน 3 ก้อน) |
| `meter_service.*` | อ่านมิเตอร์ตามรอบ, ลองซ้ำ, เก็บค่าล่าสุดแบบปลอดภัยข้าม core |
| `payload.*` | LoRaWAN payload v2 (45 byte) และ MQTT JSON |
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

## รีจิสเตอร์ที่อ่าน (คงตามโค้ดเดิม)

| ก้อน | ที่อยู่ (1-based) | ค่า |
|---|---|---|
| A | 50000–50039 | กระแส A/B/C/N/avg, แรงดัน L-L, L-N, avg, กำลัง A/B/C/รวม (float32, A / V / kW) |
| B | 50056–50071 | พลังงาน delivered เฟส A/B/C + รวม (INT64, Wh) |
| C | 21016–21017 | ความถี่ (float32, Hz) |

## MQTT

- ข้อมูล: `energy/pm5350-production` (แก้ที่ `MQTT_BASE_TOPIC`) ทุก 5 วินาที
- สถานะ: `energy/pm5350-production/status` = `online` / `offline` (retained + LWT)

```json
{"ok":true,"kw":301.750,"v_l1":231.60,"v_l2":230.90,"v_l3":231.00,"v_ln":231.20,
 "v_l12":401.20,"v_l23":399.80,"v_l31":400.10,"v_ll":400.40,
 "a_l1":712.500,"a_l2":700.250,"a_l3":705.000,"a_avg":705.900,"a_n":12.500,
 "kw_l1":155.250,"kw_l2":-3.500,"kw_l3":150.000,
 "kwh":6666666.500,"kwh_l1":1111.111,"kwh_l2":2222.222,"kwh_l3":3333.333,"hz":50.01,
 "seq":3,"err":0,"uptime":55,"rssi":-58,"lora_rssi":-101,"lora_snr":5}
```

key ตรงกับค่ามาตรฐานจุดไฟฟ้าของ backend-utilities (`kw hz v_ll v_l1-3 a_avg a_l1-3 kw_l1-3 kwh`)
→ หน้า **ตั้งค่า MQTT ระบบไฟฟ้า** ใส่ topic แล้วใช้ field path ตามชื่อ key ได้เลย (`kva`, `kvar`, `pf` ไม่ได้อ่านจากมิเตอร์นี้)
ถ้าอ่านมิเตอร์ไม่ได้ จะส่ง `"ok":false` และไม่ใส่ค่าของก้อนที่พลาด (ไม่ส่ง 0 ปลอม)

## LoRaWAN

- payload v2 45 byte (ส่งได้ทุก DR ของ AS923) — วาง `codec/chirpstack-codec.js` ใน Device profile ของ ChirpStack
- ค่าเริ่มต้น: ADR เปิด (DR auto), join ที่ DR0, unconfirmed, ทุก 60 วินาที (แก้ใน `config.h`)
- เปิด ADR ใน Device profile ของ ChirpStack ด้วย และตรวจว่า region AS923 ตั้ง `uplink_dwell_time_400ms = false`

## ทดสอบนอกบอร์ด

`tools/host_test/test_payload.cpp` ทดสอบการถอดรีจิสเตอร์ + payload + JSON ด้วย g++ บนเครื่อง:

```
g++ -std=gnu++17 -Isrc tools/host_test/test_payload.cpp src/payload.cpp -o /tmp/t && /tmp/t
```
