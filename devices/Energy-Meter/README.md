# Energy-Meter — เฟิร์มแวร์มิเตอร์ไฟฟ้าโปรเจกต์เดียว ทุกรุ่น

มิเตอร์ Modbus RTU (RS485) → Heltec WiFi LoRa 32 V3 → LoRaWAN และ/หรือ WiFi-MQTT
รวม `Energy-MPR60S` และ `Energy-PM5350` ไว้ในโปรเจกต์นี้ — มิเตอร์แต่ละรุ่นเป็นแค่ "ตาราง"

## ใช้งาน

1. คัดลอก `secrets.example.ini` เป็น `secrets.ini` (ไม่ขึ้น git) ใส่ WiFi / broker / คีย์ OTAA ของแต่ละเครื่อง
2. เลือก env ตามเครื่องที่จะแฟลช:

```
pio run -e mpr60s_production -t upload
pio run -e pm5350_production -t upload
```

3. ChirpStack: วาง `codec/chirpstack-codec.js` ใน Device profile (ไฟล์เดียวใช้ได้ทุกรุ่น) และเปิด ADR

## โครงสร้าง

| ที่ | หน้าที่ |
|---|---|
| `platformio.ini` | 1 env = มิเตอร์ 1 เครื่อง: รุ่น (`-DMETER_PROFILE_*`), topic, hostname |
| `secrets.ini` | WiFi / MQTT (ใช้ร่วม) + คีย์ OTAA (section `secrets_<env>`) |
| `include/profiles/*.h` | **ตารางรีจิสเตอร์ของแต่ละรุ่น** |
| `include/config.h` | ค่าตั้งกลาง (RS485, รอบอ่าน, LoRa ADR/unconfirmed, MQTT) |
| `include/meter_select.h` | เลือกตารางจาก build flag |
| `lib/meter_core/` | โค้ดกลาง: อ่าน Modbus, payload/JSON, LoRaWAN, WiFi, MQTT |
| `tools/gen_codec.py` | สร้าง codec ChirpStack จากตาราง (รันเองอัตโนมัติก่อน build) |
| `tools/host_test/` | ทดสอบบนเครื่อง (ไม่ต้องมีบอร์ด) |

## ตาราง profile

```cpp
// key          addr    type scale   dp lora   loraScale
{"v_l1",        0x4000, U32, 0.01,   2, L_U16, 10},
{"kwh",         50068,  I64, 0.001,  3, L_U32, 1},
```

| คอลัมน์ | ความหมาย |
|---|---|
| key | ชื่อใน JSON — ใช้ชื่อมาตรฐานของ backend (`kw kva kvar pf hz v_ll v_l1-3 a_avg a_l1-3 kw_l1-3 kwh`) จะตั้ง field path ได้ทันที ; ขึ้นต้นด้วย `_` = ใช้ภายใน |
| addr | ที่อยู่ตามคู่มือ (`addrBase` ของ profile บอกว่าคู่มือนับจาก 0 หรือ 1) |
| type | `U16 S16 U32 S32 F32 I64` (word แรก = บนสุด) |
| scale / dp | ค่าจริง = raw × scale ; ทศนิยมใน JSON |
| lora / loraScale | ส่งทาง LoRa ด้วย `L_U16 L_S16 L_U24 L_S24 L_U32 L_S32` (ค่าจริง × loraScale) หรือ `L_NONE` = MQTT อย่างเดียว |

- ตัวอ่านรวมที่อยู่ใกล้กันเป็นก้อนเอง (`maxGap`: ยอมอ่านช่องว่างได้กี่ reg ; 0 = ไม่อ่านช่องว่าง) — log ตอนบูตบอกว่าได้กี่ก้อน
- compile ไม่ผ่านถ้า key ซ้ำ หรือ LoRa payload เกิน 51 byte (ส่งที่ DR0 ไม่ได้)
- ค่าที่ต้องคำนวณพิเศษใส่ใน `post()` ของ profile (เช่น MPR60S แปลง MWh → kWh)

### เพิ่มมิเตอร์รุ่นใหม่

1. สร้าง `include/profiles/<รุ่น>.h` (copy ของเดิม) — `PROFILE_ID` ห้ามซ้ำ
2. เพิ่ม `#elif defined(METER_PROFILE_<รุ่น>)` ใน `include/meter_select.h`
3. เพิ่ม env ใน `platformio.ini` + section คีย์ใน `secrets.ini`
4. build — codec อัปเดตเอง วางไฟล์ใหม่ใน ChirpStack

## ข้อมูลที่ส่ง

- MQTT `MQTT_BASE_TOPIC` ทุก 5 วินาที: `{"meter":"MPR60S","ok":true,"kw":...,"seq":..,"err":..,"uptime":..,"rssi":..}`
  ค่าที่อ่านไม่ได้จะไม่ถูกใส่ (ไม่ส่ง 0 ปลอม) ; สถานะ `MQTT_BASE_TOPIC/status` = `online`/`offline` (retained + LWT)
- LoRa payload v3: `[0x03][profile id][mask][ค่าเรียงตามตาราง]` — MPR60S 48 byte, PM5350 47 byte (ส่งได้ทุก DR)
- LoRa: ADR (DR auto), join ที่ DR0, unconfirmed, ทุก 60 วินาที

## ทดสอบบนเครื่อง

```
python tools/gen_codec.py
g++ -std=gnu++17 -Iinclude -Ilib/meter_core/src tools/host_test/test_meter.cpp lib/meter_core/src/payload.cpp -o /tmp/tm && /tmp/tm
```
