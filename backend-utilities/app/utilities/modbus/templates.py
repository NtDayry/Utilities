"""ชุด register สำเร็จรูปของอุปกรณ์ Modbus TCP — หน้าเว็บกด "ใช้ชุด register" แล้วเติมตารางค่าที่อ่านให้ (แก้ต่อได้)

Huawei SmartLogger 3000 (docs/SmartLogger3000_Register_Map.xlsx)
    unit 0 = SmartLogger (ค่ารวมทั้งโรง) ; อุปกรณ์อื่นใช้ "Logical addr." ของ SmartLogger เครื่องนั้นเป็น unit
    (ดูที่ SmartLogger: Maintenance → Device Mgmt. → Device List) — ไม่ใช่ Comm Address และไม่เรียงตาม COM1-1, COM1-2 เสมอไป
    มิเตอร์ (Export+import meter): บวก = ซื้อไฟจากกริด, ลบ = ขายเข้ากริด ; Total positive = ซื้อสะสม, Total negative = ขายสะสม
    ตรวจกับเครื่องจริง 2026-11-26:
        192.168.1.37 หลังคาโรงงาน  inverter COM1-1→2, COM1-2→1, COM1-3→3 ; meter 4 ; EMI 9
        192.168.1.39 หลังคาโกดัง   inverter COM1-1→6 ; meter 3 ; EMI 5
    อินเวอร์เตอร์ n ในระบบ = COM1-n ของ SmartLogger (ชื่อตรงกับหน้าเว็บ SmartLogger)
ตัวคูณ (scale) = 1 / gain ตามเอกสาร ; ทุก register อ่านด้วย FC03

key ที่หน้าโซลาร์เซลล์ใช้: kw, kwh_today, kwh_total, grid_kw, grid_import_kwh, grid_export_kwh,
    grid_import_today, grid_export_today, consumption_today (ยอดวันนี้จาก SmartLogger), irradiance, inv<n>_*

Schneider Electric PowerLogic PM2230 (ระบบไฟฟ้าและมิเตอร์ — key ตาม EL_FIELDS ของ app/utilities/points/model.py)
    เอกสาร: PM2100/PM2200 Modbus register list ของ Schneider (ชุดเดียวกับ EM6400NG / PM2xxx)
    PM2230 มีแต่ RS-485 (Modbus RTU) → ต่อผ่าน gateway RS-485 → Modbus TCP (เช่น Link150 / EGX / USR) ; Unit ID = Address ของมิเตอร์
    (ค่าจากโรงงาน = 1, 19200 8E1 — ตั้งที่หน้าจอมิเตอร์ Setup → Comm)
    เอกสารเขียนเลข register แบบนับจาก 1 → address ที่ส่งจริง = เลขในเอกสาร − 1 (เช่น Active Power Total = 3060 → 3059)
    ทุกค่าเป็น Float32 big-endian (ABCD) อ่านด้วย FC03 ; หน่วยในมิเตอร์เป็น A / V / kW / kVAR / kVA / Hz / kWh อยู่แล้ว (scale 1)
    PF รวมใช้รูปแบบ 4Q FP PF ของ Schneider → ชนิด pf4q (ถอดเป็น PF จริง −1…+1)

Schneider Electric PowerLogic PM5350 (ระบบไฟฟ้าและมิเตอร์)
    เอกสาร: "Public PM5350 v1.11.0 Register List" ของ Schneider — ค่าทันที (กระแส / แรงดัน / กำลัง / PF / Hz) อยู่ที่ register เดียวกับ PM2230
    ต่างกันที่พลังงาน: PM5350 ไม่มีชุด Float32 ที่ 2700 → ใช้ Active Energy Delivered (Into Load) = 3204, INT64 หน่วย Wh (scale 0.001 → kWh)
    PM5350 มีแต่ RS-485 (Modbus RTU) → ต่อผ่าน gateway RS-485 → Modbus TCP เหมือน PM2230 ; Unit ID = Address ของมิเตอร์ (ค่าจากโรงงาน 1)
    เลข register ในเอกสารนับจาก 1 → address ที่ส่ง = เลขในเอกสาร − 1 ; Float32 / INT64 ลำดับ big-endian (ABCD)

ENTES MPR-60S (ระบบไฟฟ้าและมิเตอร์)
    เอกสาร: "MPR60S series User Manual v1.78" ของ ENTES หัวข้อ 3.11 Data Register Map (32 bit) — เลข address เป็นเลขฐาน 16 นับจาก 0
    (ตัวอย่างในเอกสาร: อ่านแรงดันเฟส 1 = address 0000H) → ส่งตามเลขในเอกสารได้เลย
    ชุด 32 บิต (4000H ขึ้นไป) คูณ CT / VT มาให้แล้ว (ชุด 16 บิตที่ 0000H ต้องคูณ CT / VT เอง — ไม่ใช้)
    Long = u32, Signed Long = i32 ลำดับ Hi:Lo (ABCD) ; อ่านด้วย FC03
    หน่วยในมิเตอร์: V × 0.01, A × 0.001, W / VAr / VA × 0.01 (→ kW คูณ 0.00001), PF × 0.001, Hz × 0.01
    พลังงาน Import Active Energy (4078H) เป็นจำนวนเต็ม หน่วย kWh หรือ MWh ตาม "Energy Counter Unit" ที่ตั้งในมิเตอร์ (ค่าที่ใช้ = kWh)
    ไม่มีกระแสเฉลี่ย (มีแต่ Total Current = ผลรวม) → ไม่ใส่ a_avg
    MPR-60S มีแต่ RS-485 (Modbus RTU) → ต่อผ่าน gateway RS-485 → Modbus TCP ; Unit ID = Address ของมิเตอร์ (ค่าที่ใช้ตั้งต้น 1)

Lovato Electric DMG610 (ระบบไฟฟ้าและมิเตอร์)
    เอกสาร: Lovato "DMG Series — Modbus communication protocol" (I317 I GB) ตารางค่าทันที 0002H… และตารางพลังงานสะสม 1B20H…
    DMG610 มีพอร์ต RS-485 ในตัว (DMG600 ไม่มี ต้องใส่โมดูล EXP10 12) → ต่อผ่าน gateway RS-485 → Modbus TCP
        ค่าจากโรงงาน: Address 01, 9600 bps, 8N1 — ตั้งที่มิเตอร์ เมนู M07 Communication
    เอกสารเขียน address นับจาก 1 → address ที่ส่ง = เลขในเอกสาร − 1 (เช่น L1 Phase Voltage 0002H → 1)
    อ่านด้วย FC04 (Read Input Register ตามเอกสาร) ; ทุกค่า 2 word (Unsigned / Signed long) ลำดับ Hi:Lo (ABCD) ; พลังงาน 4 word (Unsigned long-long)
    หน่วยในมิเตอร์: V/100, A/10000, W / var / VA /100 (→ kW คูณ 0.00001), PF /10000 (มีเครื่องหมาย), Hz /1000, kWh /100
    ค่ากำลังเป็น 1/100 W เมื่อกำลังสูงสุดต่อเฟส ≤ 5 MW (register 2F70H = 0) — เกินกว่านั้นมิเตอร์เปลี่ยนเป็น 1/10 W
    a_avg = Equivalent current (0038H), v_ll = Equivalent line voltage (0036H), pf = Equivalent power factor (0040H)

Deep Sea Electronics DSE7320 MKII (เครื่องปั่นไฟ — ระบบไฟฟ้า จุดชนิด generator)
    เอกสาร: DSE "GenComm" Modbus standard (ชุดเดียวกับ DSE73xx / 7xxx / 8xxx) — address = หน้า × 256 + offset (นับจาก 0) อ่านด้วย FC03
    หน้า 3 สถานะ, หน้า 4 ค่าพื้นฐาน (เครื่องยนต์ + ไฟฟ้าฝั่งปั่นไฟ / ไฟหลัก), หน้า 6 ค่าคำนวณ (W / VA / var / PF รวม), หน้า 7 ค่าสะสม
    ลำดับ 32 บิต = word สูงก่อน (ABCD) ; ค่าที่คอนโทรลเลอร์ไม่มี = 0xFFFF / 0xFFFFFFFF → ไม่มีข้อมูล
    3/6 (774) บิตสถานะ: GenComm นับบิต 1/16 … 16/16 → b(n−1) : 14/16 Control unit failure, 13/16 Shutdown alarm → b12,
        12/16 Electrical trip → b11, 11/16 Warning alarm → b10
    3/4 (772) Control mode: 0 Stop, 1 Auto, 2 Manual, 3 Test on load, 4 Auto + manual restore, 5 User config, 6 Test off load, 7 Off
    ต่อทางพอร์ต RS-485 (Modbus RTU) ผ่าน gateway RS-485 → Modbus TCP เหมือน PM2230 ; Slave ID ค่าที่พบบ่อย = 10
    (ตั้ง Slave ID / baud ได้ใน DSE Configuration Suite → Communications ; 8N1)

ABB ATS022 (สวิตช์สลับแหล่งจ่ายอัตโนมัติ — ระบบไฟฟ้า จุดชนิด ats)
    Modbus RTU ทาง RS-485 (ค่าจากโรงงาน: Address 1, 9600 bps, ไม่มี parity, 1 stop bit) → ต่อผ่าน gateway RS-485 → Modbus TCP
    ตาม ABB 1SDH001337R0001 rev F (ไฟล์ Modbus map ของ ATS022) — address นับจาก 0, FC03/FC04 ; ตรวจกับเครื่องจริงแล้ว 2026-12-12
    (register 500 = 49 ค่าคงที่ตามเอกสาร ; register 2000–2007 ของคู่มือรุ่นเก่าใช้กับเฟิร์มแวร์นี้ไม่ได้)
    40  Global (bitfield): b0–2 สถานะ LN1, b3–5 สถานะ LN2 (0 ปกติ, 1 ไม่มีไฟ, 2 ต่ำ, 3 เกิน, 4 เฟสหาย, 5 ไม่สมดุล, 6 ลำดับเฟสผิด, 7 ความถี่ผิด)
        b6–8 การสลับ (0 ไม่ต้องสลับ, 1 กำลังสลับ, 2 สลับแล้ว, 3 กำลังสลับกลับ, 4 ไม่สำเร็จ), b9 เครื่องปั่นไฟติด
    54  Alarm (bitfield): b0–2 เปิด CB1/2/3 ไม่สำเร็จ, b3–5 ปิด CB1/2/3 ไม่สำเร็จ, b6/b7 CB1/CB2 ถูกถอด, b8 logic locked,
        b9 external fault, b10/b11 CB1/CB2 trip, b12 generator alarm
    58/59  สถานะ CB1/CB2 (bitfield): b0 ปิดอยู่, b1 ถูกถอด, b2 trip
    150/152/154 แรงดัน LN1 L1-N/L2-N/L3-N, 158/160/162 LN1 L-L ; 164/166/168 LN2 L-N, 172/174/176 LN2 L-L (V ×10)
    250 / 252 ความถี่ LN1 / LN2 (Hz ×10) ; 600 Operating mode (ความหมาย 0/1 ยังไม่ได้ยืนยันกับหน้าจอ — ยังไม่ใช้)
    0 = register คำสั่ง (FC06): 1 reset, 7/8 เปิด/ปิด CB1, 14/15 เปิด/ปิด CB2, 30/31 สั่งติด/ดับเครื่องปั่นไฟ — ต้องอยู่โหมด Remote

Carrier / TICA modular air-cooled scroll chiller (ระบบชิลเลอร์ — field อิสระ ; หน้า "ระบบชิลเลอร์" + สั่งงาน routes/chiller.py)
    Modbus RTU Slave 1, 19200 8N1 → ต่อผ่าน gateway RS-485 → Modbus TCP (ยังไม่ได้เลือก gateway) ; ตรวจกับเครื่องจริง + หน้าจอ HMI 2026-12-15
    FC04 input register นับจาก 0 : 3 โมดูล × 50 register → address = (โมดูล − 1) × 50 + offset ; int16, อุณหภูมิ × 0.1 °C
        ไม่มีเซนเซอร์ = 32767 / 32768 → ไม่มีข้อมูล (32768 ตัดเฉพาะจุดของระบบชิลเลอร์ — modbus/poller.py)
        10 สถานะคอมเพรสเซอร์: byte สูง — nibble บน (b12–15) = Sys1, nibble ล่าง (b8–11) = Sys2 ; 1 = standby, 2 = run (ค่าอื่นยังไม่รู้)
        11 อุณหภูมิอากาศภายนอก, 12/13 discharge Sys1/2, 14/15 inner coil Sys1/2, 16/17 outlet coil Sys1/2,
        18/19 น้ำเข้า/ออกของโมดูล, 20/21 น้ำเข้า/ออกรวม (เฉพาะโมดูล 1), 32/33 EXV1/2 (step), 46 antifreeze
    FC03 holding: 0 ON/OFF (1 = เปิด), 1 โหมด (1 = cooling — ยังไม่ยืนยัน), 5/6 setpoint น้ำออก/น้ำกลับ cooling (°C × 1),
        7/8 setpoint น้ำออก/น้ำกลับ heating
    การเขียน: ได้เฉพาะ FC16 (1 register) — FC06 เครื่องตอบ CRC ผิด ; ทดสอบเขียน reg 5 แล้ว (7 → 8 → 7) ; reg 0 และ 6–8 ยังไม่ได้ทดสอบ
    ไม่มี: กระแสคอมเพรสเซอร์ (สแกน FC04 0–9999 / FC03 0–49 / slave 2–8 อ่านอย่างเดียว 2026-12-15 ไม่พบ), รหัส fault (ยังไม่รู้ register)
    FC04 offset 38/39 ต่อโมดูล ≈ ชั่วโมงเดินคอมเพรสเซอร์ Sys1/2 ; FC03 15–48 = พารามิเตอร์หน้า Service (ดู svc_* ด้านล่าง) — ยังไม่ยืนยัน
    หน้า Service ตั้ง Control Basis = Inlet Water → เครื่องคุมตาม setpoint น้ำกลับ (reg 6)
"""
from __future__ import annotations

import re

from app.utilities.points.model import EL_FIELDS, el_field, ww_field


def _f(key: str, th: str, en: str, unit: str, dp: int, reg: tuple[int, int, str], scale: float, kind: str = "value", **kw) -> dict:
    f = ww_field(key, th, en, unit, dp, kind, **kw)
    f["scale"] = scale
    f["path"] = ""
    f["reg"] = {"unit": reg[0], "addr": reg[1], "type": reg[2], "fn": 3}
    return f


# จำนวนสตริง PV ที่อ่าน (register PV1–PV24 ของ SUN2000 = 32016–32063) — รุ่นที่ใช้อยู่ SUN2000-100KTL-M2 มี 20 สตริง / 10 MPPT
#   หน้า Monitoring แสดงตามจำนวนสตริงที่อินเวอร์เตอร์แจ้ง (inv<n>_strings) ; สตริงที่ไม่มีอยู่จริงอ่านได้ 0
PV_STRINGS = 20


def _inverter(n: int, unit: int) -> list[dict]:
    p = f"inv{n}_"
    t, e = f"อินเวอร์เตอร์ {n}: ", f"Inverter {n}: "
    return [
        _f(p + "kw", t + "กำลังผลิต", e + "output", "kW", 2, (unit, 32080, "i32"), 0.001),
        _f(p + "kwh_today", t + "พลังงานวันนี้", e + "yield today", "kWh", 2, (unit, 32114, "u32"), 0.01, chart=False),
        _f(p + "temp", t + "อุณหภูมิภายใน", e + "internal temp.", "°C", 1, (unit, 32087, "i16"), 0.1, normal=(None, 70), limit=(None, 85)),
        _f(p + "status", t + "รหัสสถานะ", e + "status code", "", 0, (unit, 32089, "u16"), 1, chart=False),
        _f(p + "fault", t + "ขัดข้อง (fault code ≠ 0)", e + "fault", "", 0, (unit, 32090, "u16"), 1, "onoff"),
        # ---- หน้า Monitoring (อินเวอร์เตอร์ / สตริง PV แบบ FusionSolar)
        _f(p + "rated_kw", t + "กำลังพิกัด", e + "rated power", "kW", 1, (unit, 30073, "u32"), 0.001, chart=False),
        _f(p + "strings", t + "จำนวนสตริง PV", e + "PV strings", "", 0, (unit, 30071, "u16"), 1, chart=False),
        _f(p + "mppt", t + "จำนวน MPPT", e + "MPPT count", "", 0, (unit, 30072, "u16"), 1, chart=False),
        _f(p + "dc_kw", t + "กำลัง DC ขาเข้า", e + "DC input power", "kW", 2, (unit, 32064, "i32"), 0.001),
        _f(p + "pf", t + "ตัวประกอบกำลัง", e + "power factor", "", 3, (unit, 32084, "i16"), 0.001, chart=False),
        _f(p + "eff", t + "ประสิทธิภาพ", e + "efficiency", "%", 2, (unit, 32086, "u16"), 0.01, chart=False),
        _f(p + "kwh_total", t + "พลังงานผลิตสะสม", e + "total yield", "kWh", 1, (unit, 32106, "u32"), 0.01, "counter", chart=False),
        _f(p + "v_ab", t + "แรงดันสาย A-B", e + "line voltage A-B", "V", 1, (unit, 32066, "u16"), 0.1, chart=False),
        _f(p + "v_bc", t + "แรงดันสาย B-C", e + "line voltage B-C", "V", 1, (unit, 32067, "u16"), 0.1, chart=False),
        _f(p + "v_ca", t + "แรงดันสาย C-A", e + "line voltage C-A", "V", 1, (unit, 32068, "u16"), 0.1, chart=False),
        _f(p + "a_l1", t + "กระแสเฟส A", e + "phase A current", "A", 2, (unit, 32072, "i32"), 0.001, chart=False),
        _f(p + "a_l2", t + "กระแสเฟส B", e + "phase B current", "A", 2, (unit, 32074, "i32"), 0.001, chart=False),
        _f(p + "a_l3", t + "กระแสเฟส C", e + "phase C current", "A", 2, (unit, 32076, "i32"), 0.001, chart=False),
        *(
            f
            for k in range(1, PV_STRINGS + 1)
            for f in (
                _f(f"{p}pv{k}_v", t + f"แรงดันสตริง PV{k}", e + f"PV{k} voltage", "V", 1, (unit, 32016 + (k - 1) * 2, "i16"), 0.1, chart=False),
                _f(f"{p}pv{k}_a", t + f"กระแสสตริง PV{k}", e + f"PV{k} current", "A", 2, (unit, 32017 + (k - 1) * 2, "i16"), 0.01, chart=False),
            )
        ),
    ]


def smartlogger_fields(inverters: tuple[int, ...], meter: int, emi: int) -> list[dict]:
    """inverters = Logical addr. ของ COM1-1, COM1-2, … ตามลำดับ"""
    return [
        # ---- ทั้งโรง (SmartLogger unit 0)
        _f("kw", "กำลังผลิต AC รวม", "PV output (AC)", "kW", 2, (0, 40525, "i32"), 0.001, featured=True),
        _f("dc_kw", "กำลัง DC รวม", "DC input power", "kW", 2, (0, 40521, "u32"), 0.001),
        _f("kwh_today", "พลังงานผลิตวันนี้", "Yield today", "kWh", 1, (0, 40562, "u32"), 0.1, chart=False, featured=True),
        _f("kwh_total", "พลังงานผลิตสะสม", "Total yield", "kWh", 1, (0, 40560, "u32"), 0.1, "counter", chart=False),
        # ยอดของวันจาก SmartLogger (รีเซ็ตตอนเที่ยงคืนเหมือนหน้าเว็บ SmartLogger / FusionSolar) — ไม่มีในเอกสาร Huawei
        #   ตรวจกับเครื่องจริง 2026-11-26: ใช้ไฟ = ผลิต + ซื้อ − ขาย ตรงกันทั้ง 2 เครื่อง (40438 SUPPLY_FROM_GRID_TODAY ในเอกสารอ่านได้ 0 เสมอ)
        _f("grid_import_today", "ไฟจากกริดวันนี้", "Supply from grid today", "kWh", 2, (0, 40513, "u32"), 0.01, chart=False),
        _f("grid_export_today", "ขายเข้ากริดวันนี้", "Feed-in to grid today", "kWh", 2, (0, 40511, "u32"), 0.01, chart=False),
        _f("consumption_today", "ใช้ไฟวันนี้", "Consumption today", "kWh", 2, (0, 40509, "u32"), 0.01, chart=False),
        _f("gen_hours", "ชั่วโมงผลิตไฟวันนี้", "Generation hours today", "h", 1, (0, 40564, "u32"), 0.1, chart=False),
        _f("pf", "ตัวประกอบกำลังรวม", "Power factor", "", 3, (0, 40532, "i16"), 0.001, chart=False),
        _f("kvar", "กำลังรีแอกทีฟรวม", "Reactive power", "kVAR", 2, (0, 40544, "i32"), 0.001, chart=False),
        # Total string capacity ของ FusionSolar = ขนาดแผงที่ตั้งไว้ใน SmartLogger (0 = ยังไม่ได้ตั้ง → ใช้ค่า "ขนาดแผง (kWp)" ในหน้าแก้ไขจุด)
        _f("pv_kwp", "ขนาดติดตั้งแผง (SmartLogger)", "PV module capacity (SmartLogger)", "kWp", 2, (0, 41934, "u32"), 0.001, chart=False),
        _f("rated_kw", "ขนาดติดตั้งของโรง", "Rated plant capacity", "kW", 1, (0, 41936, "u32"), 0.001, chart=False),
        _f("inverters_on", "จำนวนอินเวอร์เตอร์ที่เชื่อมต่อ", "Connected inverters", "", 0, (0, 40206, "u16"), 1, chart=False),
        _f("plant_status", "สถานะโรงไฟฟ้า (รหัส)", "Plant status code", "", 0, (0, 40543, "u16"), 1, chart=False, enabled=False),
        _f("co2_kg", "CO₂ ที่ลดได้สะสม (SmartLogger)", "CO₂ reduced (SmartLogger)", "kg", 0, (0, 40523, "u32"), 0.1, "counter", chart=False, enabled=False),
        # ---- มิเตอร์ที่จุดรับไฟ
        _f("grid_kw", "กำลังไฟจากกริด", "Power from grid", "kW", 2, (meter, 32278, "i32"), 0.001, featured=True),
        _f("grid_import_kwh", "พลังงานซื้อจากกริดสะสม", "Grid import (total)", "kWh", 1, (meter, 32357, "i64"), 0.01, "counter", chart=False),
        _f("grid_export_kwh", "พลังงานขายเข้ากริดสะสม", "Grid export (total)", "kWh", 1, (meter, 32349, "i64"), 0.01, "counter", chart=False),
        _f("grid_pf", "PF ที่มิเตอร์", "Meter power factor", "", 3, (meter, 32284, "i16"), 0.001, chart=False, enabled=False),
        _f("grid_v_ab", "แรงดันสาย A-B ที่มิเตอร์", "Meter voltage A-B", "V", 1, (meter, 32266, "u32"), 0.01, enabled=False),
        _f("grid_a_l1", "กระแสเฟส A ที่มิเตอร์", "Meter current L1", "A", 1, (meter, 32272, "i32"), 0.1, enabled=False),
        _f("grid_a_l2", "กระแสเฟส B ที่มิเตอร์", "Meter current L2", "A", 1, (meter, 32274, "i32"), 0.1, enabled=False),
        _f("grid_a_l3", "กระแสเฟส C ที่มิเตอร์", "Meter current L3", "A", 1, (meter, 32276, "i32"), 0.1, enabled=False),
        # ---- EMI (ความเข้มแสง / อุณหภูมิ)
        _f("irradiance", "ความเข้มแสง", "Irradiance", "W/m²", 0, (emi, 40035, "u16"), 0.1),
        _f("panel_c", "อุณหภูมิแผง", "Module temperature", "°C", 1, (emi, 40033, "i16"), 0.1, normal=(None, 75)),
        _f("ambient_c", "อุณหภูมิอากาศ", "Ambient temperature", "°C", 1, (emi, 40034, "i16"), 0.1),
        _f("irradiation", "พลังงานแสงวันนี้", "Irradiation today", "kWh/m²", 3, (emi, 40043, "u32"), 0.001, chart=False),
        # ---- อินเวอร์เตอร์
        *(f for n, unit in enumerate(inverters, 1) for f in _inverter(n, unit)),
    ]


_POLL = {"port": 502, "pollSec": 10, "timeoutSec": 3}


def _smartlogger(tid: str, name: str, name_en: str, host: str, inverters: tuple[int, ...], meter: int, emi: int) -> dict:
    return {
        "id": tid, "name": name, "nameEn": name_en, "domains": ["solar"],
        "modbus": {"host": host, **_POLL},
        "fields": smartlogger_fields(inverters, meter, emi),
    }


# ---------------------------------------------------------------- มิเตอร์ไฟฟ้า (domain electrical)
# key → (เลข register ในเอกสาร (นับจาก 1), ชนิด, เปิดใช้)
PM2230_REGS: dict[str, tuple[int, str, bool]] = {
    "kw": (3060, "f32", True),        # Active Power Total
    "kva": (3076, "f32", True),       # Apparent Power Total
    "kvar": (3068, "f32", True),      # Reactive Power Total
    "pf": (3084, "pf4q", True),       # Power Factor Total (4Q FP PF)
    "hz": (3110, "f32", True),        # Frequency
    "v_ll": (3026, "f32", True),      # Voltage L-L Avg
    "v_l1": (3028, "f32", True),      # Voltage A-N
    "v_l2": (3030, "f32", True),      # Voltage B-N
    "v_l3": (3032, "f32", True),      # Voltage C-N
    "v_l12": (3020, "f32", True),     # Voltage A-B
    "v_l23": (3022, "f32", True),     # Voltage B-C
    "v_l31": (3024, "f32", True),     # Voltage C-A
    "a_avg": (3010, "f32", True),     # Current Avg
    "a_l1": (3000, "f32", True),      # Current A
    "a_l2": (3002, "f32", True),      # Current B
    "a_l3": (3004, "f32", True),      # Current C
    "kw_l1": (3054, "f32", True),     # Active Power A
    "kw_l2": (3056, "f32", True),     # Active Power B
    "kw_l3": (3058, "f32", True),     # Active Power C
    "kwh": (2700, "f32", True),       # Active Energy Delivered (Into Load) — kWh
}

# PM5350: ค่าทันทีเหมือน PM2230 ; พลังงานเป็น INT64 Wh ที่ 3204 (ไม่มี Float32 ที่ 2700) → scale 0.001 = kWh
PM5350_REGS: dict[str, tuple] = {
    **{k: v for k, v in PM2230_REGS.items() if k != "kwh"},
    "kwh": (3204, "i64", True, 0.001),  # Active Energy Delivered (Into Load) — Wh, INT64
}

# ENTES MPR-60S: ชุด 32 บิต (คูณ CT / VT แล้ว) — address ฐาน 16 นับจาก 0 ตามเอกสาร
_KW = 0.00001  # W × 0.01 → kW
MPR60S_REGS: dict[str, tuple] = {
    "kw": (0x4038, "i32", True, _KW),        # Total Active Power (Signed Long, W × 0.01)
    "kva": (0x403C, "u32", True, _KW),       # Total Apparent Power (VA × 0.01)
    "kvar": (0x403A, "i32", True, _KW),      # Total Reactive Power (VAr × 0.01)
    "pf": (0x4092, "i32", True, 0.001),      # Total Power Factor (−1.000 … 1.000)
    "hz": (0x4036, "u32", True, 0.01),       # Frequency
    "v_ll": (0x4034, "u32", True, 0.01),     # Voltage LL (เฉลี่ยแรงดันสาย)
    "v_l1": (0x4000, "u32", True, 0.01),     # Voltage LN1
    "v_l2": (0x4002, "u32", True, 0.01),     # Voltage LN2
    "v_l3": (0x4004, "u32", True, 0.01),     # Voltage LN3
    "a_l1": (0x4006, "u32", True, 0.001),    # Current LN1
    "a_l2": (0x4008, "u32", True, 0.001),    # Current LN2
    "a_l3": (0x400A, "u32", True, 0.001),    # Current LN3
    "kw_l1": (0x400E, "i32", True, _KW),     # Active Power L1
    "kw_l2": (0x4010, "i32", True, _KW),     # Active Power L2
    "kw_l3": (0x4012, "i32", True, _KW),     # Active Power L3
    "kwh": (0x4078, "u32", True, 1),         # Import Active Energy (kWh เมื่อ Energy Counter Unit = kilo)
}

# Lovato DMG610: address ตามเอกสาร (นับจาก 1, ฐาน 16) ; อ่าน FC04
DMG610_REGS: dict[str, tuple] = {
    "kw": (0x003A, "i32", True, _KW),        # Equivalent active power (W/100)
    "kva": (0x003E, "u32", True, _KW),       # Equivalent apparent power (VA/100)
    "kvar": (0x003C, "i32", True, _KW),      # Equivalent reactive power (var/100)
    "pf": (0x0040, "i32", True, 0.0001),     # Equivalent power factor (/10000)
    "hz": (0x0032, "u32", True, 0.001),      # Frequency (Hz/1000)
    "v_ll": (0x0036, "u32", True, 0.01),     # Equivalent line voltage
    "v_l1": (0x0002, "u32", True, 0.01),     # L1 Phase voltage
    "v_l2": (0x0004, "u32", True, 0.01),
    "v_l3": (0x0006, "u32", True, 0.01),
    "v_l12": (0x000E, "u32", True, 0.01),    # L1-L2 voltage
    "v_l23": (0x0010, "u32", True, 0.01),
    "v_l31": (0x0012, "u32", True, 0.01),
    "a_avg": (0x0038, "u32", True, 0.0001),  # Equivalent current (A/10000)
    "a_l1": (0x0008, "u32", True, 0.0001),   # L1 current
    "a_l2": (0x000A, "u32", True, 0.0001),
    "a_l3": (0x000C, "u32", True, 0.0001),
    "kw_l1": (0x0014, "i32", True, _KW),     # L1 active power
    "kw_l2": (0x0016, "i32", True, _KW),
    "kw_l3": (0x0018, "i32", True, _KW),
    "kwh": (0x1B20, "u64", True, 0.01),      # Total imported active energy (kWh/100, unsigned long-long)
}


# Deep Sea DSE7320 MKII (GenComm) — key → (address, ชนิด, เปิดใช้, scale)
_P3, _P4, _P6, _P7 = 3 * 256, 4 * 256, 6 * 256, 7 * 256
DSE7320_REGS: dict[str, tuple] = {
    "kw": (_P6 + 0, "i32", True, 0.001),        # Generator total watts (W)
    "kva": (_P6 + 8, "i32", True, 0.001),       # Generator total VA
    "kvar": (_P6 + 16, "i32", True, 0.001),     # Generator total var
    "pf": (_P6 + 21, "i16", True, 0.01),        # Generator average power factor
    "gen_load_pct": (_P6 + 22, "i16", True, 0.1),  # Generator percentage of full power
    "hz": (_P4 + 7, "u16", True, 0.1),          # Generator frequency
    "v_ll": (_P4 + 14, "u32", True, 0.1),       # Generator L1-L2 voltage
    "v_l1": (_P4 + 8, "u32", True, 0.1),        # Generator L1-N voltage
    "v_l2": (_P4 + 10, "u32", True, 0.1),
    "v_l3": (_P4 + 12, "u32", True, 0.1),
    "v_l12": (_P4 + 14, "u32", True, 0.1),      # Generator L1-L2 voltage
    "v_l23": (_P4 + 16, "u32", True, 0.1),      # Generator L2-L3 voltage
    "v_l31": (_P4 + 18, "u32", True, 0.1),      # Generator L3-L1 voltage
    "a_l1": (_P4 + 20, "u32", True, 0.1),       # Generator L1 current
    "a_l2": (_P4 + 22, "u32", True, 0.1),
    "a_l3": (_P4 + 24, "u32", True, 0.1),
    "kw_l1": (_P4 + 28, "i32", True, 0.001),    # Generator L1 watts
    "kw_l2": (_P4 + 30, "i32", True, 0.001),
    "kw_l3": (_P4 + 32, "i32", True, 0.001),
    "kwh": (_P7 + 8, "u32", True, 0.1),         # Generator positive kWh (× 0.1)
    # เครื่องยนต์
    "running": (_P4 + 6, "u16", True, 1),       # Engine speed (rpm) ≠ 0 = เครื่องหมุน
    "rpm": (_P4 + 6, "u16", True, 1),
    "fuel_pct": (_P4 + 3, "u16", True, 1),      # Fuel level %
    "run_hours": (_P7 + 6, "u32", True, 1 / 3600),  # Engine run time (วินาที → ชั่วโมง)
    "starts": (_P7 + 16, "u32", True, 1),       # Number of starts
    "battery_v": (_P4 + 5, "u16", True, 0.1),   # Engine battery volts
    "coolant_c": (_P4 + 1, "i16", True, 1),     # Coolant temperature °C
    "oil_bar": (_P4 + 0, "u16", True, 0.01),    # Oil pressure kPa → bar
    # สถานะ / alarm (หน้า 3)
    "control_mode": (_P3 + 4, "u16", True, 1),
    "gen_fault": (_P3 + 6, "b12", True, 1),     # Shutdown alarm active
    "gen_trip": (_P3 + 6, "b11", True, 1),      # Electrical trip alarm active
    "gen_warning": (_P3 + 6, "b10", True, 1),   # Warning alarm active
    # ไฟหลัก (ฝั่งการไฟฟ้า ที่ ATS ในตัว)
    "mains_v": (_P4 + 36, "u32", True, 0.1),    # Mains L1-N voltage
    "mains_hz": (_P4 + 35, "u16", True, 0.1),   # Mains frequency
}


# ABB ATS022 — key → (address, ชนิด, เปิดใช้, scale) ตาม 1SDH001337R0001 (ดูหมายเหตุบนสุด)
# cb1_state / cb2_state = bitfield ดิบ (b0 ปิด, b1 ถอด, b2 trip) ; ats_gen = b9 ของ register 40 (1 = เครื่องติด)
ATS022_REGS: dict[str, tuple] = {
    "ln1_v": (150, "u16", True, 0.1),
    "ln1_hz": (250, "u16", True, 0.1),
    "ln2_v": (164, "u16", True, 0.1),
    "ln2_hz": (252, "u16", True, 0.1),
    "ln1_state": (40, "b0_2", True, 1),
    "ln2_state": (40, "b3_5", True, 1),
    "ats_switch": (40, "b6_8", True, 1),
    "cb1_state": (58, "u16", True, 1),
    "cb2_state": (59, "u16", True, 1),
    "ats_gen": (40, "b9", True, 1),
    "ats_alarm": (54, "u16", True, 1),
}


def el_meter_fields(regs: dict[str, tuple], unit: int, one_based: bool = True, fn: int = 3) -> list[dict]:
    """field ครบทุก key ของมิเตอร์ไฟฟ้า (เรียงตาม EL_FIELDS) — key ที่มิเตอร์ไม่มี = ปิด ไม่มี register
    regs[key] = (เลขในเอกสาร, ชนิด, เปิดใช้) หรือ (เลขในเอกสาร, ชนิด, เปิดใช้, scale)
    one_based = เอกสารนับ register จาก 1 (Schneider) → address = เลขในเอกสาร − 1 ; False = ใช้เลขในเอกสารตรง ๆ (ENTES)
    fn = function code ที่ใช้อ่าน (3 Holding, 4 Input)"""
    out: list[dict] = []
    for key, *_ in EL_FIELDS:
        f = el_field(key)
        f["path"] = ""
        if key in regs:
            doc_no, typ, on, *rest = regs[key]
            f["enabled"] = on
            if rest:
                f["scale"] = rest[0]
            f["reg"] = {"unit": unit, "addr": doc_no - 1 if one_based else doc_no, "type": typ, "fn": fn}
        out.append(f)
    return out


# ---------------------------------------------------------------- Carrier / TICA modular chiller (domain chiller — field อิสระ)
TICA_MODULES = 3
TICA_BLOCK = 50  # register ต่อโมดูล (FC04)


def _cf(key: str, th: str, en: str, unit: str, dp: int, addr: int, typ: str, scale: float, fn: int, kind: str = "value", **kw) -> dict:
    f = ww_field(key, th, en, unit, dp, kind, **kw)
    f["scale"] = scale
    f["path"] = ""
    f["reg"] = {"unit": 1, "addr": addr, "type": typ, "fn": fn}
    return f


def tica_comp_on_fields(m: int, unit: int = 1) -> list[dict]:
    """FC04 off7 ของโมดูล m: 1 = มีคอมเพรสเซอร์เดิน (ตรวจกับเครื่องจริง 2026-12-22: ตรงกับหน้าเครื่องทุกตัว, เป็น 0 ทันทีที่คอมเพรสเซอร์หยุด)
    คู่กับ nibble off10 (Sys1 = bit 12–15, Sys2 = bit 8–11): คอมเพรสเซอร์เดิน = off7 = 1 และ nibble = 2 ; โมดูลหยุด nibble เป็น 2 ทั้งคู่"""
    b = (m - 1) * TICA_BLOCK
    f = _cf(f"m{m}_comp_on", f"โมดูล {m}: มีคอมเพรสเซอร์เดิน (0/1)", f"Module {m}: compressor running (0/1)", "", 0, b + 7, "u16", 1, 4, "onoff", chart=False)
    f["reg"]["unit"] = unit
    return [f]


def upgrade_tica_comp_on(cfg: dict) -> dict | None:
    """จุดชิลเลอร์ TICA ที่สร้างก่อนมี m<n>_comp_on → เติม field ต่อท้าย (ไม่แตะ field เดิม) ; None = ไม่ใช่ TICA / ครบแล้ว"""
    if cfg.get("source") != "modbus":
        return None
    fields = cfg.get("fields") or []
    by_key = {f.get("key"): f for f in fields}
    add: list[dict] = []
    for key, f in by_key.items():
        mm = re.fullmatch(r"m(\d+)_sys1_state", key or "")
        reg = f.get("reg") or {}
        if not mm or int(reg.get("fn") or 0) != 4 or reg.get("addr") != (int(mm.group(1)) - 1) * TICA_BLOCK + 10:
            continue
        if f"m{mm.group(1)}_comp_on" not in by_key:
            add += tica_comp_on_fields(int(mm.group(1)), int(reg.get("unit", 1)))
    return {**cfg, "fields": [*fields, *add]} if add else None


def tica_chiller_fields(modules: int = TICA_MODULES) -> list[dict]:
    out: list[dict] = [
        _cf("unit_on", "เปิด/ปิดเครื่อง", "Unit ON/OFF", "", 0, 0, "u16", 1, 3, "onoff", featured=True),
        _cf("mode", "โหมด (1 = cooling)", "Mode (1 = cooling)", "", 0, 1, "u16", 1, 3, chart=False),
        _cf("sp_cool_owt", "Setpoint น้ำเย็นออก (cooling)", "Cooling outlet water setpoint", "°C", 1, 5, "i16", 1, 3, featured=True),
        _cf("sp_cool_rwt", "Setpoint น้ำกลับ (cooling)", "Cooling return water setpoint", "°C", 1, 6, "i16", 1, 3),
        _cf("sp_heat_owt", "Setpoint น้ำออก (heating)", "Heating outlet water setpoint", "°C", 1, 7, "i16", 1, 3, chart=False),
        _cf("sp_heat_rwt", "Setpoint น้ำกลับ (heating)", "Heating return water setpoint", "°C", 1, 8, "i16", 1, 3, chart=False),
        # พารามิเตอร์หน้า Service (FC03) — ยืนยันแล้ว = เจ้าของเปลี่ยนค่าที่ HMI แล้วค่าตรงนี้เปลี่ยนตาม (2026-12-15) ; ดู SERVICE ใน routes/chiller.py
        _cf("svc_elec_ambient", "Electric Ambient Temp (ยังไม่ยืนยัน)", "Electric ambient temp (unverified)", "°C", 0, 15, "i16", 1, 3, chart=False),
        _cf("svc_amb_fin_diff", "Ambient Temp Diff Fin Temp", "Ambient–fin temp diff", "°C", 0, 17, "i16", 1, 3, chart=False),
        _cf("svc_owt_high", "Too High Outlet Water Temp", "Too high outlet water temp", "°C", 0, 19, "i16", 1, 3, chart=False),
        _cf("svc_defrost_end", "Fin Temp Defrost End", "Fin temp defrost end", "°C", 0, 20, "i16", 1, 3, chart=False),
        _cf("svc_low_limit_21", "Too Low Outlet Water Temp", "Too low outlet water temp", "°C", 0, 21, "i16", 1, 3, chart=False),
        _cf("svc_defrost_start", "Fin Temp Defrost Start", "Fin temp defrost start", "°C", 0, 23, "i16", 1, 3, chart=False),
        # Defrost Interval เก็บเป็นวินาที (40 นาที = 2400 ; ตั้ง 39 ที่ HMI → 2340) → scale 1/60 = นาที
        _cf("svc_defrost_interval", "Defrost Interval", "Defrost interval", "min", 0, 24, "i16", 1 / 60, 3, chart=False),
        # ยืนยันที่ HMI 17:19–17:23: reg 13 = Control Basis (0 = Inlet Water, 1 = Outlet Water) ; reg 12 = Power down memory (0 Disable, 1 Enable)
        _cf("svc_control_basis", "Control Basis (0 = น้ำกลับ, 1 = น้ำออก)", "Control basis (0 = inlet, 1 = outlet)", "", 0, 13, "u16", 1, 3, chart=False),
        _cf("svc_power_memory", "Power Down Memory (1 = Enable)", "Power down memory (1 = enable)", "", 0, 12, "u16", 1, 3, "onoff", chart=False),
        _cf("svc_low_limit_30", "Cooling Low Temp Limit", "Cooling low temp limit", "°C", 0, 30, "i16", 1, 3, chart=False),
        # Temp-diff RWT/OWT (ตัวเลือก 5 / 10 °C) = ไบต์สูงของ reg 39: 0 → 5 °C, 1 (= 256) → 10 °C → scale 5 + offset 5
        {**_cf("svc_rwt_owt_diff", "Temp-diff RWT / OWT", "RWT–OWT temp diff", "°C", 0, 39, "b8_15", 5, 3, chart=False), "offset": 5},
        _cf("total_iwt_c", "น้ำเข้ารวม", "Total inlet water temp", "°C", 1, 20, "i16", 0.1, 4, featured=True),
        _cf("total_owt_c", "น้ำออกรวม", "Total outlet water temp", "°C", 1, 21, "i16", 0.1, 4, featured=True),
    ]
    t = "i16"
    for m in range(1, modules + 1):
        b = (m - 1) * TICA_BLOCK
        p, th, en = f"m{m}_", f"โมดูล {m}: ", f"Module {m}: "
        out += [
            *tica_comp_on_fields(m),
            _cf(p + "sys1_state", th + "คอมเพรสเซอร์ Sys1 (1 พัก, 2 เดิน/พร้อม)", en + "Sys1 compressor (1 idle, 2 run/ready)", "", 0, b + 10, "b12_15", 1, 4, chart=False),
            _cf(p + "sys2_state", th + "คอมเพรสเซอร์ Sys2 (1 พัก, 2 เดิน/พร้อม)", en + "Sys2 compressor (1 idle, 2 run/ready)", "", 0, b + 10, "b8_11", 1, 4, chart=False),
            _cf(p + "ambient_c", th + "อากาศภายนอก", en + "Ambient temp", "°C", 1, b + 11, t, 0.1, 4),
            _cf(p + "dis1_c", th + "Discharge Sys1", en + "Discharge temp Sys1", "°C", 1, b + 12, t, 0.1, 4),
            _cf(p + "dis2_c", th + "Discharge Sys2", en + "Discharge temp Sys2", "°C", 1, b + 13, t, 0.1, 4),
            _cf(p + "coil_in1_c", th + "Inner coil Sys1", en + "Inner coil temp Sys1", "°C", 1, b + 14, t, 0.1, 4),
            _cf(p + "coil_in2_c", th + "Inner coil Sys2", en + "Inner coil temp Sys2", "°C", 1, b + 15, t, 0.1, 4),
            _cf(p + "coil_out1_c", th + "Outlet coil Sys1", en + "Outlet coil temp Sys1", "°C", 1, b + 16, t, 0.1, 4),
            _cf(p + "coil_out2_c", th + "Outlet coil Sys2", en + "Outlet coil temp Sys2", "°C", 1, b + 17, t, 0.1, 4),
            _cf(p + "iwt_c", th + "น้ำเข้า", en + "Inlet water temp", "°C", 1, b + 18, t, 0.1, 4),
            _cf(p + "owt_c", th + "น้ำออก", en + "Outlet water temp", "°C", 1, b + 19, t, 0.1, 4),
            _cf(p + "exv1", th + "EXV1", en + "EXV1 opening", "step", 0, b + 32, t, 1, 4),
            _cf(p + "exv2", th + "EXV2", en + "EXV2 opening", "step", 0, b + 33, t, 1, 4),
            _cf(p + "antifreeze_c", th + "Antifreeze", en + "Antifreeze temp", "°C", 1, b + 46, t, 0.1, 4),
            # offset 38/39: ค่าคงที่ ~18,900–19,700 ต่อคอมเพรสเซอร์ — น่าจะเป็นชั่วโมงเดินสะสม (ยังไม่ยืนยันกับ HMI)
            _cf(p + "run1_h", th + "ชั่วโมงเดินคอมเพรสเซอร์ Sys1 (ยังไม่ยืนยัน)", en + "Sys1 compressor run hours (unverified)", "h", 0, b + 38, "u16", 1, 4, chart=False),
            _cf(p + "run2_h", th + "ชั่วโมงเดินคอมเพรสเซอร์ Sys2 (ยังไม่ยืนยัน)", en + "Sys2 compressor run hours (unverified)", "h", 0, b + 39, "u16", 1, 4, chart=False),
        ]
    return out


TEMPLATES: dict[str, dict] = {t["id"]: t for t in (
    _smartlogger("huawei_smartlogger3000", "Huawei SmartLogger 3000 — หลังคาโรงงาน (192.168.1.37, 3 inverters)",
                 "Huawei SmartLogger 3000 — Factory roof (192.168.1.37, 3 inverters)",
                 "192.168.1.37", inverters=(2, 1, 3), meter=4, emi=9),
    _smartlogger("huawei_smartlogger3000_wh", "Huawei SmartLogger 3000 — หลังคาโกดัง (192.168.1.39, 1 inverter)",
                 "Huawei SmartLogger 3000 — Warehouse roof (192.168.1.39, 1 inverter)",
                 "192.168.1.39", inverters=(6,), meter=3, emi=5),
    {
        "id": "schneider_pm2230", "name": "Schneider Electric PM2230 — มิเตอร์ไฟฟ้า 3 เฟส (ผ่าน gateway RS-485, Unit ID 1)",
        "nameEn": "Schneider Electric PM2230 — 3-phase power meter (via RS-485 gateway, Unit ID 1)",
        "domains": ["electrical"],
        "modbus": {"host": "", "unitId": 1, **_POLL},
        "fields": el_meter_fields(PM2230_REGS, unit=1),
    },
    {
        # PM2200 series ใช้ register list เดียวกัน (PM2100_PM2200_Register_List) → ใช้ PM2230_REGS ; template PM2230 เดิมไม่แตะ
        "id": "schneider_pm2200", "name": "Schneider Electric PM2200 series (PM2210 / PM2220 / PM2230) — มิเตอร์ไฟฟ้า 3 เฟส (ผ่าน gateway RS-485, Unit ID 1)",
        "nameEn": "Schneider Electric PM2200 series (PM2210 / PM2220 / PM2230) — 3-phase power meter (via RS-485 gateway, Unit ID 1)",
        "domains": ["electrical"],
        "modbus": {"host": "", "unitId": 1, **_POLL},
        "fields": el_meter_fields(PM2230_REGS, unit=1),
        "notes": "register ชุดเดียวกับ PM2230 (Float32 ABCD, FC03, เลขในเอกสาร − 1) ; ค่าจากโรงงาน Address 1, 19200 8E1 ; "
                 "PM2210 เป็นรุ่นพื้นฐาน ค่าขั้นสูงบางตัว (เช่น THD) ไม่มี อาจอ่านได้ N/A — ปิด field นั้นได้ในหน้าแก้ไขจุด",
    },
    {
        "id": "schneider_pm5350", "name": "Schneider Electric PM5350 — มิเตอร์ไฟฟ้า 3 เฟส (ผ่าน gateway RS-485, Unit ID 1)",
        "nameEn": "Schneider Electric PM5350 — 3-phase power meter (via RS-485 gateway, Unit ID 1)",
        "domains": ["electrical"],
        "modbus": {"host": "", "unitId": 1, **_POLL},
        "fields": el_meter_fields(PM5350_REGS, unit=1),
    },
    {
        "id": "entes_mpr60s", "name": "ENTES MPR-60S — มิเตอร์ไฟฟ้า 3 เฟส (ผ่าน gateway RS-485, Unit ID 1)",
        "nameEn": "ENTES MPR-60S — 3-phase power meter (via RS-485 gateway, Unit ID 1)",
        "notes": "ชุด 32 บิต (4000H…) ที่คูณ CT/VT แล้ว ; พลังงานเป็น kWh เมื่อตั้ง Energy Counter Unit = kilo ที่มิเตอร์",
        "domains": ["electrical"],
        "modbus": {"host": "", "unitId": 1, **_POLL},
        "fields": el_meter_fields(MPR60S_REGS, unit=1, one_based=False),
    },
    {
        "id": "lovato_dmg610", "name": "Lovato DMG610 — มิเตอร์ไฟฟ้า 3 เฟส (RS-485 ในตัว ผ่าน gateway, Address 1)",
        "nameEn": "Lovato DMG610 — 3-phase power meter (built-in RS-485 via gateway, Address 1)",
        "notes": "ตาม Lovato DMG Series Modbus protocol: address ในเอกสาร − 1, อ่าน FC04 ; ค่าจากโรงงาน Address 01, 9600 8N1 (เมนู M07) ; kWh = Total imported active energy (1B20H, kWh/100)",
        "domains": ["electrical"],
        "modbus": {"host": "", "unitId": 1, **_POLL},
        "fields": el_meter_fields(DMG610_REGS, unit=1, fn=4),
    },
    {
        "id": "dse_7320_mkii", "name": "Deep Sea DSE7320 MKII — คอนโทรลเลอร์เครื่องปั่นไฟ (ผ่าน gateway RS-485, Slave ID 10)",
        "nameEn": "Deep Sea DSE7320 MKII — generator controller (via RS-485 gateway, Slave ID 10)",
        "notes": "GenComm: ไฟฟ้าฝั่งปั่นไฟ + เครื่องยนต์ + สถานะ/alarm + แรงดันไฟหลัก ; ใช้กับจุดชนิดเครื่องปั่นไฟ ; Slave ID / baud ตั้งใน DSE Config Suite (8N1)",
        "domains": ["electrical"],
        "modbus": {"host": "", "unitId": 10, **_POLL},
        "fields": el_meter_fields(DSE7320_REGS, unit=10, one_based=False),
    },
    {
        "id": "abb_ats022", "name": "ABB ATS022 — สวิตช์สลับแหล่งจ่ายอัตโนมัติ (ผ่าน gateway RS-485, Address 1)",
        "nameEn": "ABB ATS022 — automatic transfer switch (via RS-485 gateway, Address 1)",
        "notes": "ตาม ABB 1SDH001337R0001 rev F (ตรวจกับเครื่องจริงแล้ว): แรงดัน/ความถี่ LN1-LN2 (150/164, 250/252), สถานะสาย + การสลับ + เครื่องปั่นไฟ (40), alarm (54), CB1/CB2 (58/59) ; ค่าจากโรงงาน 9600 8N1",
        "domains": ["electrical"],
        "modbus": {"host": "", "unitId": 1, **_POLL},
        "fields": el_meter_fields(ATS022_REGS, unit=1, one_based=False),
    },
    {
        "id": "tica_modular_chiller", "name": "Carrier / TICA Modular Chiller — ชิลเลอร์ระบายความร้อนด้วยอากาศ 3 โมดูล (ผ่าน gateway RS-485, Slave 1)",
        "nameEn": "Carrier / TICA modular air-cooled scroll chiller — 3 modules (via RS-485 gateway, Slave 1)",
        "notes": "ตรวจกับเครื่องจริง 2026-12-15: RTU Slave 1, 19200 8N1 ; FC04 3 โมดูล × 50 register (address = (โมดูล−1)×50 + offset), อุณหภูมิ ×0.1 °C, 32767 = ไม่มีเซนเซอร์ ; FC03 0 ON/OFF, 1 โหมด, 5–8 setpoint (°C ×1) ; เขียนได้เฉพาะ FC16 (ปุ่มสั่งงานที่หน้าระบบชิลเลอร์) ; ไม่มีกระแสคอมเพรสเซอร์ / รหัส fault",
        "domains": ["chiller"],
        "modbus": {"host": "", "unitId": 1, **_POLL},
        "fields": tica_chiller_fields(),
    },
)}


# ---------------------------------------------------------------- ปรับจุดที่สร้างไว้แล้วให้มี register ชุดใหม่
_PLANT_KEYS = {f["key"] for f in smartlogger_fields((), 0, 0) if f["reg"]["unit"] == 0}


# แรงดันสายรายเฟส (L1-L2 / L2-L3 / L3-L1) ที่เพิ่มทีหลัง: จำชุด register จาก v_ll เดิมของจุด แล้วเติมให้
# (addr ของ v_ll, ชนิด) → {key: (addr, ชนิด, scale)}
_LL_UPGRADES: dict[tuple[int, str], dict[str, tuple[int, str, float | None]]] = {
    (3025, "f32"): {"v_l12": (3019, "f32", None), "v_l23": (3021, "f32", None), "v_l31": (3023, "f32", None)},  # PM2230 / PM5350
    (_P4 + 14, "u32"): {"v_l12": (_P4 + 14, "u32", 0.1), "v_l23": (_P4 + 16, "u32", 0.1), "v_l31": (_P4 + 18, "u32", 0.1)},  # DSE7320
}


def upgrade_el_line_voltages(cfg: dict) -> dict | None:
    """จุดมิเตอร์ไฟฟ้า (Modbus) ที่สร้างก่อนมี field แรงดันสายรายเฟส → เติม register + เปิดใช้ ให้ field ที่ยังไม่มี register
    ไม่แตะ field ที่ admin ตั้ง register ไว้แล้ว ; คืน config ใหม่ หรือ None ถ้าไม่ใช่มิเตอร์ที่รู้จัก / ครบแล้ว"""
    if cfg.get("source") != "modbus":
        return None
    fields = cfg.get("fields") or []
    by_key = {f.get("key"): f for f in fields}
    reg = (by_key.get("v_ll") or {}).get("reg") or {}
    plan = _LL_UPGRADES.get((reg.get("addr"), reg.get("type")))
    if not plan:
        return None
    def new_field(base: dict, key: str) -> dict:
        addr, typ, scale = plan[key]
        f = {**base, "enabled": True, "reg": {"unit": reg.get("unit", 1), "addr": addr, "type": typ, "fn": reg.get("fn", 3)}}
        if scale is not None:
            f["scale"] = scale
        return f
    changed = False
    out: list[dict] = []
    for f in fields:
        if f.get("key") in plan and not f.get("reg"):
            f = new_field(f, f["key"])
            changed = True
        out.append(f)
    for key in plan:  # จุดเก่าที่ยังไม่มี field นี้เลย
        if key not in by_key:
            out.append(new_field({**el_field(key, True), "path": ""}, key))
            changed = True
    return {**cfg, "fields": out} if changed else None


def upgrade_smartlogger_fields(cfg: dict) -> dict | None:
    """จุด SmartLogger ที่สร้างก่อนเพิ่ม register ชุดใหม่ (สตริง PV / AC ของอินเวอร์เตอร์ / ขนาดแผง) → เติม field ที่ยังไม่มี
    ต่อท้าย ไม่แตะ field เดิม (ชื่อ / ขีดจำกัด / เปิด-ปิดที่ admin แก้ไว้ยังอยู่) — unit ของอินเวอร์เตอร์ n ดูจาก inv<n>_kw เดิม
    คืน config ใหม่ หรือ None ถ้าไม่ใช่จุด SmartLogger / ครบแล้ว
    """
    if cfg.get("source") != "modbus":
        return None
    fields = cfg.get("fields") or []
    by_key = {f.get("key"): f for f in fields}
    kw = by_key.get("kw")
    if not kw or (kw.get("reg") or {}).get("addr") != 40525:  # ไม่ใช่ชุด SmartLogger
        return None
    add: list[dict] = []
    for f in smartlogger_fields((), 0, 0):
        if f["key"] in _PLANT_KEYS and f["key"] not in by_key:
            add.append(f)
    for key, f in by_key.items():
        m = re.fullmatch(r"inv(\d+)_kw", key or "")
        reg = f.get("reg") or {}
        if not m or reg.get("addr") != 32080:
            continue
        add += [x for x in _inverter(int(m.group(1)), int(reg.get("unit", 0))) if x["key"] not in by_key]
    if not add:
        return None
    return {**cfg, "fields": [*fields, *add]}
