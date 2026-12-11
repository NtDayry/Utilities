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


def el_meter_fields(regs: dict[str, tuple], unit: int) -> list[dict]:
    """field ครบทุก key ของมิเตอร์ไฟฟ้า (เรียงตาม EL_FIELDS) — key ที่มิเตอร์ไม่มี = ปิด ไม่มี register
    regs[key] = (เลขในเอกสาร, ชนิด, เปิดใช้) หรือ (เลขในเอกสาร, ชนิด, เปิดใช้, scale)"""
    out: list[dict] = []
    for key, *_ in EL_FIELDS:
        f = el_field(key)
        f["path"] = ""
        if key in regs:
            doc_no, typ, on, *rest = regs[key]
            f["enabled"] = on
            if rest:
                f["scale"] = rest[0]
            f["reg"] = {"unit": unit, "addr": doc_no - 1, "type": typ, "fn": 3}
        out.append(f)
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
        "id": "schneider_pm5350", "name": "Schneider Electric PM5350 — มิเตอร์ไฟฟ้า 3 เฟส (ผ่าน gateway RS-485, Unit ID 1)",
        "nameEn": "Schneider Electric PM5350 — 3-phase power meter (via RS-485 gateway, Unit ID 1)",
        "domains": ["electrical"],
        "modbus": {"host": "", "unitId": 1, **_POLL},
        "fields": el_meter_fields(PM5350_REGS, unit=1),
    },
)}


# ---------------------------------------------------------------- ปรับจุดที่สร้างไว้แล้วให้มี register ชุดใหม่
_PLANT_KEYS = {f["key"] for f in smartlogger_fields((), 0, 0) if f["reg"]["unit"] == 0}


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
