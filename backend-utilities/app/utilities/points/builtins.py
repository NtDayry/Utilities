"""จุดวัดไฟฟ้า / หน่วยบำบัดน้ำเสียตั้งต้นของโรงงาน (ตรงกับวัตถุบนแผนผังโรงงาน 3D)

ใส่ลงฐานข้อมูลครั้งเดียวต่อ id ตอนเริ่มระบบ (ถ้า admin ลบทิ้งแล้วจะไม่กลับมาอีก) — topic ว่าง = ยังไม่เชื่อมต่อ
admin ตั้ง broker / topic / ตำแหน่งข้อมูล (path) ได้ที่หน้า "ตั้งค่า MQTT" ของแต่ละระบบ
"""
from app.utilities.modbus.templates import TEMPLATES
from app.utilities.points.model import EL_DEFAULT_ON, EL_FIELDS, EL_GENERATOR_ON, el_field, ww_field


def _el(pid: str, obj: str, typ: str, th: str, en: str, loc_th: str, loc_en: str, kva: float = 0) -> dict:
    on = EL_DEFAULT_ON + (EL_GENERATOR_ON if typ == "generator" else ())
    return {
        "id": pid, "name": th, "nameEn": en, "location": loc_th, "locationEn": loc_en, "type": typ, "objectId": obj,
        "ratingKva": kva, "broker": None, "topic": "",
        "fields": [el_field(k, k in on) for k, *_ in EL_FIELDS],
    }


ELECTRICAL_BUILTINS: list[dict] = [
    _el("power", "o_emeter", "main", "มิเตอร์ไฟฟ้าหน้าโรงงาน", "Main Power Meter", "หน้าโรงงาน (จุดรับไฟจากการไฟฟ้า)", "Factory front (utility intake)"),
    _el("tr1", "o_tr1", "transformer", "หม้อแปลงไฟฟ้า 1", "Transformer 1", "แนวหม้อแปลง (ใกล้ประตูหน้า)", "Transformer row (front gate)", 1000),
    _el("tr2", "o_tr2", "transformer", "หม้อแปลงไฟฟ้า 2", "Transformer 2", "แนวหม้อแปลง", "Transformer row", 800),
    _el("tr3", "o_tr3", "transformer", "หม้อแปลงไฟฟ้า 3", "Transformer 3", "แนวหม้อแปลง", "Transformer row", 1000),
    _el("tr4", "o_tr4", "transformer", "หม้อแปลงไฟฟ้า 4", "Transformer 4", "แนวหม้อแปลง", "Transformer row", 630),
    _el("tr5", "o_tr5", "transformer", "หม้อแปลงไฟฟ้า 5", "Transformer 5", "แนวหม้อแปลง (ด้านใน)", "Transformer row (inner)", 800),
    # มิเตอร์ไฟของชิลเลอร์ 2 เครื่อง (ตัวชิลเลอร์อยู่ในระบบชิลเลอร์ ผูกด้วย meterId ; วัตถุบนผัง o_chiller / o_b5chiller เป็นของระบบชิลเลอร์)
    _el("b5chiller", "", "chiller", "Chiller ดาดฟ้าอาคาร 5", "Chiller – Bldg 5 Roof", "ดาดฟ้าอาคาร 5", "Building 5 rooftop"),
    _el("chiller", "", "chiller", "Chiller ลานโหลดโกดัง", "Chiller – Warehouse Yard", "ข้างอาคารโกดัง", "Beside the warehouse"),
    _el("cda", "r_cda", "utility", "ห้อง CDA", "CDA Room", "อาคารโรงงาน (ห้องงานระบบ)", "Factory building (utility room)"),
    _el("gen", "o_gen", "generator", "เครื่องปั่นไฟ", "Generator", "ข้างอาคาร 5", "Beside Building 5"),
]

F = ww_field
BESIDE = ("ข้างอาคารโกดัง", "Beside the warehouse")


def _ww(pid: str, obj: str, typ: str, stage: int, th: str, en: str, loc: tuple[str, str], fields: list[dict], icon: str | None = None) -> dict:
    # icon = รูปแบบไอคอน (WW_ICONS ใน model.py) — ไม่ใช่รหัสบ่อ ; ไม่ระบุ = ตรงกับ id
    return {
        "id": pid, "name": th, "nameEn": en, "location": loc[0], "locationEn": loc[1], "type": typ, "objectId": obj,
        "stage": stage, "icon": icon or pid, "broker": None, "topic": "", "fields": fields,
    }


# ช่วงเหมาะสม (normal) / ค่ามาตรฐาน (limit) — ค่าน้ำทิ้งตามประกาศกระทรวงอุตสาหกรรม พ.ศ. 2560 (ตรวจกับใบอนุญาตของโรงงานก่อนใช้จริง)
WASTEWATER_BUILTINS: list[dict] = [
    # รหัสบ่อ (พ.ย. 2026): final = บ่อ Final Sump (ตำแหน่งบ่อ EQ เดิม) · sbr = บ่อเติมอากาศ SBR · eq = บ่อปรับเสมอ (ตำแหน่งบ่อหมักเดิม)
    # ฐานข้อมูลเดิมย้ายด้วย scripts/migrate_ww_codes.py
    _ww("final", "o_wt_final", "process", 1, "บ่อ Final Sump", "Final Sump", BESIDE, [
        F("level", "ระดับน้ำ", "Level", "%", 1, normal=(20, 85), limit=(None, 95), featured=True),
        F("ph", "pH", "pH", "", 2, normal=(6, 9), featured=True),
    ], icon="eq"),
    _ww("eqpump", "o_wt_eqpump", "process", 2, "ปั๊มน้ำบ่อ Final Sump", "Final Sump Transfer Pumps", BESIDE, [
        F("flow", "อัตราการสูบ", "Transfer flow", "m³/h", 2, featured=True),
        F("p1", "ปั๊ม 1", "Pump 1", "", 0, "onoff", featured=True),
        F("p2", "ปั๊ม 2", "Pump 2", "", 0, "onoff", featured=True),
        F("amp", "กระแสมอเตอร์ (รวม)", "Motor current (total)", "A", 1, normal=(None, 10)),
    ]),
    _ww("sbr", "o_wt_sbr", "process", 3, "บ่อเติมอากาศ SBR (Aeration Tank)", "SBR Aeration Tank", BESIDE, [
        F("do", "ออกซิเจนละลาย (DO)", "Dissolved O₂ (DO)", "mg/L", 2, normal=(2, 4), limit=(1, None), featured=True),
        F("mlss", "MLSS", "MLSS", "mg/L", 0, normal=(2500, 3500), featured=True),
        F("temp", "อุณหภูมิ", "Temperature", "°C", 1, normal=(None, 38), featured=True),
        F("ph", "pH", "pH", "", 2, normal=(6.5, 8.5)),
        F("blower", "เครื่องเติมอากาศ (Blower)", "Blower", "", 0, "onoff"),
    ], icon="aer"),
    _ww("eq", "o_wt_eq", "process", 4, "บ่อปรับเสมอ (EQ Tank)", "Equalization Tank", BESIDE, [
        F("level", "ระดับน้ำ", "Level", "%", 1, normal=(20, 85), limit=(None, 95), featured=True),
        F("inflow", "น้ำเสียไหลเข้า", "Inflow", "m³/h", 2, featured=True),
        F("ph", "pH", "pH", "", 2, normal=(6, 9), featured=True),
        F("inflow_total", "มิเตอร์น้ำเสียเข้า", "Inflow meter", "m³", 1, "counter", chart=False, enabled=False),
    ], icon="eq"),
    _ww("sand", "o_wt_sand", "process", 5, "บ่อกรองทราย / ลานตากตะกอน", "Sand Filter / Drying Bed", BESIDE, [
        F("turb", "ความขุ่นน้ำออก", "Outlet turbidity", "NTU", 2, normal=(None, 10), featured=True),
        F("headloss", "Head loss", "Head loss", "m", 2, normal=(None, 1.5), featured=True),
        F("backwash", "ล้างย้อน (Backwash)", "Backwash", "", 0, "onoff", featured=True),
    ]),
    _ww("pool", "o_pool", "effluent", 6, "บ่อพักน้ำทิ้ง", "Effluent Holding Pond", ("สระน้ำโรงอาหาร", "Canteen pond"), [
        F("level", "ระดับน้ำ", "Level", "%", 1, normal=(20, 95), featured=True),
        F("discharge", "อัตราระบายน้ำทิ้ง", "Discharge flow", "m³/h", 2),
        F("ph", "pH", "pH", "", 2, limit=(5.5, 9.0)),
        F("cod", "COD", "COD", "mg/L", 1, limit=(None, 120), featured=True),
        F("bod", "BOD", "BOD", "mg/L", 1, limit=(None, 20), featured=True),
        F("tss", "TSS", "TSS", "mg/L", 1, limit=(None, 50)),
        F("temp", "อุณหภูมิ", "Temperature", "°C", 1, limit=(None, 40)),
        F("discharge_total", "มิเตอร์น้ำทิ้ง", "Discharge meter", "m³", 1, "counter", chart=False, enabled=False),
    ]),
    _ww("panel", "o_wwtp_panel", "equipment", 0, "ตู้ควบคุมระบบบำบัดน้ำเสีย", "WWTP Control Panel", BESIDE, [
        F("mode", "โหมด AUTO", "AUTO mode", "", 0, "onoff", featured=True),
        F("kw", "กำลังไฟฟ้ารวม", "Total power", "kW", 2, featured=True),
        F("volt", "แรงดันไฟฟ้า", "Voltage", "V", 1, normal=(380, 420), featured=True),
    ]),
]



def _unit(pid: str, obj: str, typ: str, icon: str, th: str, en: str, loc: tuple[str, str], fields: list[dict]) -> dict:
    return {
        "id": pid, "name": th, "nameEn": en, "location": loc[0], "locationEn": loc[1], "type": typ, "objectId": obj,
        "stage": 0, "icon": icon, "broker": None, "topic": "", "fields": fields,
    }


# Boiler ใช้น้ำมันดีเซล: หม้อไอน้ำ + ถังน้ำมัน + ถังน้ำป้อน (น้ำสำรอง) รวมเป็นหน่วยเดียว (ไอคอนเดียวบนแผนผัง: ห้อง Boiler)
BOILER_BUILTINS: list[dict] = [
    _unit("boiler1", "r_boiler", "boiler", "boiler", "หม้อไอน้ำ (Boiler)", "Steam Boiler", ("ห้อง Boiler อาคารโรงงาน", "Boiler room, factory building"), [
        F("steam_bar", "แรงดันสตีม", "Steam pressure", "bar", 2, normal=(5, 9), limit=(None, 10), featured=True),
        F("fuel_pct", "ระดับน้ำมันดีเซล", "Diesel level", "%", 1, normal=(30, None), limit=(15, None), featured=True),
        F("feed_tank_pct", "ระดับถังน้ำสำรอง", "Feed-water tank level", "%", 1, normal=(30, None), limit=(15, None), featured=True),
        F("water_level_pct", "ระดับน้ำในหม้อไอน้ำ", "Drum water level", "%", 1, normal=(40, 80), limit=(25, 90)),
        F("running", "หัวเผาทำงาน", "Burner running", "", 0, "onoff"),
        F("fault", "Boiler ขัดข้อง", "Boiler fault", "", 0, "onoff"),
        F("stack_c", "อุณหภูมิไอเสีย", "Stack temperature", "°C", 0, normal=(None, 250)),
        F("feed_c", "อุณหภูมิน้ำป้อน", "Feed-water temperature", "°C", 1, enabled=False),
        F("steam_flow", "อัตราการผลิตไอน้ำ", "Steam flow", "kg/h", 0, enabled=False),
        F("fuel_rate", "อัตราใช้น้ำมัน", "Fuel consumption", "L/h", 1, enabled=False),
        F("fuel_l", "ปริมาณน้ำมันในถัง", "Diesel in tank", "L", 0, enabled=False),
        F("fuel_total", "มิเตอร์น้ำมันสะสม", "Fuel meter", "L", 1, "counter", chart=False, enabled=False),
    ]),
]

# โซลาร์เซลล์ 2 จุด ตามแผงบนหลังคา (ไอคอนอยู่บนแผงโซลาร์ของแต่ละอาคาร)
def _solar(pid: str, obj: str, th: str, en: str, loc: tuple[str, str]) -> dict:
    return _unit(pid, obj, "array", "solar", th, en, loc, [
        F("kw", "กำลังผลิต", "Output power", "kW", 1, featured=True),
        F("kwh_today", "พลังงานวันนี้", "Energy today", "kWh", 1, chart=False, featured=True),
        F("kwh_total", "พลังงานสะสม", "Total energy", "kWh", 0, "counter", chart=False),
        F("running", "อินเวอร์เตอร์ทำงาน", "Inverter running", "", 0, "onoff"),
        F("fault", "อินเวอร์เตอร์ขัดข้อง", "Inverter fault", "", 0, "onoff"),
        F("irradiance", "ความเข้มแสง", "Irradiance", "W/m²", 0, enabled=False),
        F("panel_c", "อุณหภูมิแผง", "Panel temperature", "°C", 1, normal=(None, 75), enabled=False),
        F("v_dc", "แรงดัน DC", "DC voltage", "V", 1, enabled=False),
    ])


# หลังคาโรงงาน (192.168.1.37) / หลังคาโกดัง (192.168.1.39) = Huawei SmartLogger 3000 ผ่าน Modbus TCP
# (ชุด register + Logical addr. ของแต่ละเครื่องอยู่ใน app/utilities/modbus/templates.py)
def _solar_modbus(tpl_id: str, pid: str, obj: str, th: str, en: str, loc: tuple[str, str]) -> dict:
    tpl = TEMPLATES[tpl_id]
    return {**_solar(pid, obj, th, en, loc), "source": "modbus", "modbus": dict(tpl["modbus"]), "fields": [dict(f) for f in tpl["fields"]]}


SOLAR_BUILTINS: list[dict] = [
    _solar_modbus("huawei_smartlogger3000", "solar_fac", "o_solar_fac", "โซลาร์เซลล์หลังคาอาคารโรงงาน", "Solar – Factory Roof", ("หลังคาอาคารโรงงาน", "Factory building roof")),
    _solar_modbus("huawei_smartlogger3000_wh", "solar_wh", "o_solar_wh", "โซลาร์เซลล์หลังคาโกดัง", "Solar – Warehouse Roof", ("หลังคาอาคารโกดัง", "Warehouse roof")),
]

# ชิลเลอร์ Carrier / TICA (Modbus ผ่าน gateway RS-485 — host ว่าง = ยังไม่เชื่อมต่อ ; ตั้ง IP ที่หน้าระบบชิลเลอร์)
# (ชิลเลอร์ 2 เครื่องบนผัง: o_chiller = ลานโหลดโกดัง, o_b5chiller = ดาดฟ้าอาคาร 5 — เดิมเป็นจุดมิเตอร์ในระบบไฟฟ้า)
def _chiller_modbus(tpl_id: str, pid: str, obj: str, th: str, en: str, loc: tuple[str, str], modules: int = 3) -> dict:
    tpl = TEMPLATES[tpl_id]
    fields = [dict(f) for f in tpl["fields"] if not (f["key"][0] == "m" and f["key"][1:].split("_")[0].isdigit() and int(f["key"][1:].split("_")[0]) > modules)]
    return {**_unit(pid, obj, "chiller", "generic", th, en, loc, fields), "source": "modbus", "modbus": dict(tpl["modbus"])}


CHILLER_BUILTINS: list[dict] = [
    _chiller_modbus("tica_modular_chiller", "chiller1", "o_chiller", "ชิลเลอร์โรงงาน (3 โมดูล)", "Factory chiller (3 modules)", ("ข้างอาคารโกดัง", "Beside warehouse building")),
    _chiller_modbus("tica_modular_chiller", "chiller2", "o_b5chiller", "ชิลเลอร์อาคาร (2 โมดูล)", "Building chiller (2 modules)", ("ดาดฟ้าอาคาร 5", "Building 5 rooftop"), modules=2),
]

BUILTINS = {"electrical": ELECTRICAL_BUILTINS, "wastewater": WASTEWATER_BUILTINS, "boiler": BOILER_BUILTINS, "solar": SOLAR_BUILTINS,
            "chiller": CHILLER_BUILTINS}
