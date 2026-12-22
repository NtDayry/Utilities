"""จุดวัดของระบบไฟฟ้า (electrical), หน่วยบำบัดน้ำเสีย (wastewater), Boiler (boiler) และโซลาร์เซลล์ (solar) ที่ตั้งค่า MQTT ได้จากหน้าเว็บ

config 1 จุด (เก็บเป็น JSONB ในตาราง el_points / ww_points) — โครงสร้างเดียวกับ PointConfig ของ frontend (src/types/point.types.ts)

    id, name, nameEn, location, locationEn
    type        electrical: main | transformer | chiller | utility | generator | ats (สวิตช์สลับแหล่งจ่ายอัตโนมัติ)
                boiler: boiler | fuel | water | equipment ; solar: array | inverter | equipment ; chiller: chiller | equipment
                wastewater: process | effluent | equipment
    objectId    id วัตถุบนแผนผังโรงงาน ('' = ไม่มี)
    stage       wastewater: ลำดับในกระบวนการ (0 = อุปกรณ์/ตู้ควบคุม)
    icon        wastewater: รูปไอคอน (eq / eqpump / aer / anae / sand / pool / panel / generic)
    ratingKva   electrical: พิกัด kVA (หม้อแปลง) — 0 = ไม่ระบุ
    source      แหล่งข้อมูล: "mqtt" (ค่าเริ่มต้น) | "modbus" (Modbus TCP — app/utilities/modbus/poller.py อ่านตามรอบ)
    broker      MQTT: None = broker พื้นฐานของ backend ; {url, username, password}
    topic       MQTT: '' = ยังไม่เชื่อมต่อ (ไม่รับข้อมูล)
    modbus      Modbus TCP: {host, port, unitId, pollSec, timeoutSec} — host '' = ยังไม่เชื่อมต่อ
    tariff      solar: ค่าไฟต่อหน่วย (บาท/kWh) ใช้คำนวณรายได้/ค่าไฟที่ประหยัดได้ — 0 = ไม่ระบุ
    capacityKwp solar: ขนาดติดตั้งแผง (kWp, DC) ใช้คำนวณ kWh/kWp — 0 = ไม่ระบุ
    stringKwp   solar: String Capacity (kWp) ต่ออินเวอร์เตอร์ แบบ Set String Capacity ของ FusionSolar — {"<n>": kWp} (n ของ field inv<n>_*)
                ไม่มี key = ยังไม่ได้ตั้ง ; ถ้าตั้งไว้อย่างน้อย 1 ตัว หน้าเว็บใช้ผลรวมแทน capacityKwp
    gridDate    solar: วันที่เชื่อมต่อกริด (YYYY-MM-DD) — '' = ไม่ระบุ
    recording   การบันทึก {sampleSec, commTimeoutSec, logStateChange, stateHoldSec} — app/utilities/recording.py
    fields      ค่าที่อ่าน — [{key, enabled, path, scale, offset, reg, ...}]
                MQTT ใช้ path ; Modbus ใช้ reg = {unit, addr, type, fn} — ชนิด / Function code ตาม app/utilities/modbus/datatypes.py
                electrical: key ตาม EL_FIELDS (ชื่อ/หน่วย/ทศนิยมคงที่)
                wastewater / boiler / solar: key อิสระ + ชื่อ / หน่วย / ช่วงเหมาะสม (normal) / ค่ามาตรฐาน (limit)

ถ้าแก้ฝั่งใดฝั่งหนึ่ง ให้แก้ frontend (src/lib/points/model.ts) ด้วย
"""
from __future__ import annotations

import math
import re
from datetime import datetime, timezone
from typing import Any

from app.utilities.recording import default_recording, normalize_recording
from app.utilities.water.model import ID_PATTERN, _text, is_valid_broker_url, is_valid_path, is_valid_topic, is_obj, read_path, to_bool, to_num
from app.utilities.modbus.datatypes import ALL_TYPES, is_type, valid_fn

DOMAINS = ("electrical", "wastewater", "boiler", "solar", "chiller")
# domain ที่ใช้ field อิสระ (key / ชื่อ / หน่วย / ช่วงเหมาะสม / ค่ามาตรฐาน ตั้งเอง) — electrical ใช้ชุด EL_FIELDS
FREE_DOMAINS = ("wastewater", "boiler", "solar", "chiller")
EL_TYPES = ("main", "transformer", "chiller", "utility", "generator", "ats")
WW_TYPES = ("process", "effluent", "equipment")
BO_TYPES = ("boiler", "fuel", "water", "equipment")
SO_TYPES = ("array", "inverter", "equipment")
CH_TYPES = ("chiller", "equipment")
TYPES = {"electrical": EL_TYPES, "wastewater": WW_TYPES, "boiler": BO_TYPES, "solar": SO_TYPES, "chiller": CH_TYPES}
DEFAULT_TYPE = {"electrical": "transformer", "wastewater": "process", "boiler": "boiler", "solar": "array", "chiller": "chiller"}
WW_ICONS = ("eq", "eqpump", "aer", "anae", "sand", "pool", "panel", "boiler", "fuel", "solar", "generic")
FIELD_KINDS = ("value", "onoff", "counter")
FIELD_KEY = re.compile(r"^[a-z][a-z0-9_]{0,31}$")
MAX_FIELDS = 256  # SmartLogger + อินเวอร์เตอร์ 3 เครื่อง × สตริง PV 20 สตริง ≈ 190
# metric ที่ backend คำนวณเอง — ห้ามใช้เป็น key ของ field
RESERVED = {"unbalance_pct", "v_unbalance_pct", "load_pct", "load_kw", "cb1_trip", "cb2_trip"}
SOURCES = ("mqtt", "modbus")
# ชนิดข้อมูล / Function code ของ register: ชุดเดียวกับทุกระบบ (app/utilities/modbus/datatypes.py)
REG_TYPES = ALL_TYPES
HOST_PATTERN = re.compile(r"^(?=.{1,253}$)[A-Za-z0-9]([A-Za-z0-9-]{0,62}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,62}[A-Za-z0-9])?)*$")
# solar: ค่าที่คำนวณได้ — กำลังไฟที่โรงงานใช้ = กำลังผลิตโซลาร์ + กำลังไฟจากกริด
SOLAR_DERIVED: dict[str, tuple[str, int]] = {"load_kw": ("kW", 2)}

# ---------------------------------------------------------------- ไฟฟ้า: ค่ามาตรฐานของมิเตอร์ไฟฟ้า
# (key, unit, dp, kind)
EL_FIELDS: list[tuple[str, str, int, str]] = [
    ("kw", "kW", 1, "value"),
    ("kva", "kVA", 1, "value"),
    ("kvar", "kVAR", 1, "value"),
    ("pf", "", 2, "value"),
    ("hz", "Hz", 2, "value"),
    ("v_ll", "V", 1, "value"),
    ("v_l1", "V", 1, "value"),
    ("v_l2", "V", 1, "value"),
    ("v_l3", "V", 1, "value"),
    ("v_l12", "V", 1, "value"),  # แรงดันสาย L1-L2
    ("v_l23", "V", 1, "value"),  # แรงดันสาย L2-L3
    ("v_l31", "V", 1, "value"),  # แรงดันสาย L3-L1
    ("a_avg", "A", 1, "value"),
    ("a_l1", "A", 1, "value"),
    ("a_l2", "A", 1, "value"),
    ("a_l3", "A", 1, "value"),
    ("kw_l1", "kW", 1, "value"),
    ("kw_l2", "kW", 1, "value"),
    ("kw_l3", "kW", 1, "value"),
    ("kwh", "kWh", 1, "counter"),
    ("phase_loss", "", 0, "onoff"),
    # เครื่องปั่นไฟ (generator) — เปิดใช้ได้กับจุดชนิดใดก็ได้
    ("running", "", 0, "onoff"),
    ("fuel_pct", "%", 1, "value"),
    ("fuel_l", "L", 0, "value"),
    ("run_hours", "h", 1, "counter"),
    ("battery_v", "V", 1, "value"),
    ("coolant_c", "°C", 1, "value"),
    ("oil_bar", "bar", 2, "value"),
    ("gen_fault", "", 0, "onoff"),
    # เครื่องปั่นไฟ — ค่าจากคอนโทรลเลอร์ (เช่น Deep Sea DSE7320 MKII)
    ("gen_warning", "", 0, "onoff"),
    ("gen_trip", "", 0, "onoff"),
    ("rpm", "rpm", 0, "value"),
    ("gen_load_pct", "%", 1, "value"),
    ("control_mode", "", 0, "value"),
    ("starts", "", 0, "counter"),
    ("mains_v", "V", 1, "value"),
    ("mains_hz", "Hz", 2, "value"),
    # ATS (เช่น ABB ATS022) — LN1 = ไฟหลัก (Normal), LN2 = เครื่องปั่นไฟ (Emergency)
    ("ln1_v", "V", 1, "value"),
    ("ln1_hz", "Hz", 2, "value"),
    ("ln2_v", "V", 1, "value"),
    ("ln2_hz", "Hz", 2, "value"),
    ("ln1_state", "", 0, "value"),   # 0 ปกติ, 1 ไม่มีไฟ, 2 ต่ำ, 3 เกิน, 4 เฟสหาย, 5 ไม่สมดุล, 6 ลำดับเฟสผิด, 7 ความถี่ผิด
    ("ln2_state", "", 0, "value"),
    ("ats_switch", "", 0, "value"),  # 0 ไม่ต้องสลับ (ไฟหลัก), 1 กำลังสลับไปปั่นไฟ, 2 สลับแล้ว (ปั่นไฟ), 3 กำลังสลับกลับ, 4 สลับไม่สำเร็จ
    ("cb1_state", "", 0, "value"),   # bitfield ATS022: b0 ปิดอยู่, b1 ถูกถอด, b2 trip
    ("cb2_state", "", 0, "value"),
    ("ats_gen", "", 0, "value"),     # เครื่องปั่นไฟติด (ATS เห็น): 1 ติด, 0 ไม่ติด
    ("ats_alarm", "", 0, "value"),   # bitmask alarm ของ ATS (0 = ไม่มี)
    ("ats_auto", "", 0, "onoff"),    # 1 = โหมด Auto
]
EL_FIELD_MAP = {k: (u, dp, kind) for k, u, dp, kind in EL_FIELDS}
# ค่าที่เปิดให้ตอนสร้างจุดใหม่ (path ตั้งต้น = ชื่อ key)
EL_DEFAULT_ON = ("kw", "pf", "hz", "v_l1", "v_l2", "v_l3", "a_l1", "a_l2", "a_l3", "kwh")
# ค่าที่เปิดเพิ่มเมื่อเป็นเครื่องปั่นไฟ
EL_GENERATOR_ON = ("running", "fuel_pct", "run_hours", "battery_v", "coolant_c", "gen_fault")
# metric ที่คำนวณได้ (ถ้าไม่ได้อ่านมาตรง) + หน่วย/ทศนิยม
EL_DERIVED: dict[str, tuple[str, int]] = {"unbalance_pct": ("%", 1), "v_unbalance_pct": ("%", 2), "load_pct": ("%", 1),
                                           "cb1_trip": ("", 0), "cb2_trip": ("", 0)}

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _num(v: Any) -> float | None:
    if v is None or v == "" or isinstance(v, bool):
        return None
    return to_num(v)


def _opt(v: Any) -> float | None:
    n = _num(v)
    return n if n is not None else None


def el_field(key: str, enabled: bool = False, path: str | None = None) -> dict:
    unit, dp, kind = EL_FIELD_MAP[key]
    return {"key": key, "enabled": enabled, "path": path if path is not None else key, "scale": 1, "offset": 0, "unit": unit, "dp": dp, "kind": kind}


def ww_field(key: str, name: str, name_en: str = "", unit: str = "", dp: int = 1, kind: str = "value", path: str | None = None,
             normal: tuple[float | None, float | None] = (None, None), limit: tuple[float | None, float | None] = (None, None),
             chart: bool = True, featured: bool = False, enabled: bool = True) -> dict:
    return {
        "key": key, "enabled": enabled, "path": path if path is not None else key, "scale": 1, "offset": 0,
        "name": name, "nameEn": name_en, "unit": unit, "dp": dp, "kind": kind,
        "normalMin": normal[0], "normalMax": normal[1], "limitMin": limit[0], "limitMax": limit[1],
        "chart": chart and kind != "onoff", "featured": featured,
    }


def new_point(domain: str) -> dict:
    now = _now_iso()
    return {
        "id": "", "name": "", "nameEn": "", "location": "", "locationEn": "",
        "type": DEFAULT_TYPE.get(domain, "process"),
        "objectId": "", "stage": 0, "icon": "generic", "ratingKva": 0,
        "source": "mqtt", "broker": None, "topic": "", "modbus": None, "tariff": 0, "capacityKwp": 0, "stringKwp": {}, "gridDate": "", "control": {"enabled": False},
        "fields": [el_field(k, k in EL_DEFAULT_ON) for k, *_ in EL_FIELDS] if domain == "electrical" else [],
        "recording": default_recording(),
        "createdAt": now, "updatedAt": now,
    }


# ---------------------------------------------------------------- normalize / validate
def _reg(r: Any) -> dict | None:
    """ตำแหน่ง register ของ field (Modbus) — ผิดรูป = None"""
    if not is_obj(r):
        return None
    addr, unit, fn = _num(r.get("addr")), _num(r.get("unit")), _num(r.get("fn"))
    if addr is None or not 0 <= addr <= 65535 or addr != int(addr):
        return None
    typ = r.get("type") if is_type(r.get("type")) and r.get("type") != "r2" else "u16"
    return {
        "unit": int(unit) if unit is not None and 0 <= unit <= 255 else 0,
        "addr": int(addr),
        "type": typ,
        "fn": valid_fn(typ, fn),
    }


def _modbus(m: Any) -> dict | None:
    if not is_obj(m):
        return None
    port, unit, poll, timeout = _num(m.get("port")), _num(m.get("unitId")), _num(m.get("pollSec")), _num(m.get("timeoutSec"))
    return {
        "host": _text(m.get("host"))[:253],
        "port": int(port) if port is not None and 1 <= port <= 65535 else 502,
        "unitId": int(unit) if unit is not None and 0 <= unit <= 255 else 0,
        "pollSec": float(min(3600, max(1, poll))) if poll is not None else 10.0,
        "timeoutSec": float(min(30, max(0.5, timeout))) if timeout is not None else 3.0,
    }


def is_connected(cfg: dict) -> bool:
    """ตั้งแหล่งข้อมูลแล้ว (MQTT = มี topic ; Modbus = มี host)"""
    if cfg.get("source") == "modbus":
        return bool((cfg.get("modbus") or {}).get("host"))
    return bool(cfg.get("topic"))


def _field(domain: str, f: dict) -> dict | None:
    key = _text(f.get("key")).lower()
    scale = _num(f.get("scale"))
    offset = _num(f.get("offset"))
    base = {
        "enabled": f["enabled"] if isinstance(f.get("enabled"), bool) else True,
        "path": _text(f.get("path")),
        "scale": scale if scale is not None and scale != 0 else 1,
        "offset": offset if offset is not None else 0,
    }
    reg = _reg(f.get("reg"))
    if reg is not None:
        base["reg"] = reg
    if domain == "electrical":
        if key not in EL_FIELD_MAP:
            return None
        return {**el_field(key), **base, "key": key}
    if not FIELD_KEY.match(key) or key in RESERVED:
        return None
    kind = f.get("kind") if f.get("kind") in FIELD_KINDS else "value"
    dp = _num(f.get("dp"))
    return {
        "key": key, **base,
        "name": _text(f.get("name")) or key, "nameEn": _text(f.get("nameEn")),
        "unit": _text(f.get("unit"))[:16], "dp": int(min(4, max(0, dp))) if dp is not None else 1, "kind": kind,
        "normalMin": _opt(f.get("normalMin")), "normalMax": _opt(f.get("normalMax")),
        "limitMin": _opt(f.get("limitMin")), "limitMax": _opt(f.get("limitMax")),
        "chart": bool(f.get("chart", True)) and kind != "onoff",
        "featured": bool(f.get("featured", False)),
    }


INVERTER_NO_RE = re.compile(r"^[1-9][0-9]?$")


def _string_kwp(v: Any) -> dict[str, float]:
    """{"<หมายเลขอินเวอร์เตอร์>": kWp} — ตัดค่าที่ไม่ใช่ตัวเลข / ≤ 0 / key ผิดรูปทิ้ง"""
    if not is_obj(v):
        return {}
    out: dict[str, float] = {}
    for k, x in v.items():
        n = _num(x)
        if isinstance(k, str) and INVERTER_NO_RE.match(k) and n is not None and math.isfinite(n) and n > 0:
            out[k] = round(n, 3)
    return out


def _model3d(v: Any) -> dict:
    """ชิลเลอร์: โมเดล 3D หน้ารายละเอียด (ตรงกับ normalizeModel3d ใน src/lib/chiller.ts) — modules 0 = ตามข้อมูลของจุด"""
    o = v if is_obj(v) else {}
    preset = o.get("preset") if o.get("preset") in ("tica2", "tica1", "box") else "tica2"
    n = _num(o.get("modules"))
    fans = {"tica2": 2, "tica1": 1}.get(preset) or (1 if _num(o.get("fans")) == 1 else 2)
    return {
        "preset": preset,
        "modules": int(min(8, max(0, n))) if n is not None else 0,
        "fans": fans,
        "length": o.get("length") if o.get("length") in ("S", "M", "L") else "M",
    }


def normalize_point(domain: str, inp: Any) -> dict | None:
    """คืน None เมื่อขาด id / ชื่อ ; ค่าที่หาย/ผิดรูปเติมจากค่าตั้งต้น"""
    if domain not in DOMAINS or not is_obj(inp):
        return None
    pid = _text(inp.get("id")).lower()
    name = _text(inp.get("name"))
    if not ID_PATTERN.match(pid) or not name:
        return None
    base = new_point(domain)
    raw_fields = [f for f in (inp.get("fields") if isinstance(inp.get("fields"), list) else []) if is_obj(f)][:MAX_FIELDS]
    fields: list[dict] = []
    seen: set[str] = set()
    for f in raw_fields:
        nf = _field(domain, f)
        if nf is None or nf["key"] in seen:
            continue
        seen.add(nf["key"])
        fields.append(nf)
    if domain == "electrical":
        # ทุก key ของมิเตอร์ไฟฟ้ามีเสมอ (ที่ไม่ได้ส่งมา = ปิด) เรียงตาม EL_FIELDS
        by_key = {f["key"]: f for f in fields}
        fields = [by_key.get(k) or el_field(k, False) for k, *_ in EL_FIELDS]
    types = TYPES[domain]
    b = inp.get("broker") if is_obj(inp.get("broker")) else None
    broker = (
        {"url": _text(b.get("url")), "username": _text(b.get("username")), "password": b["password"] if isinstance(b.get("password"), str) else ""}
        if b and _text(b.get("url"))
        else None
    )
    stage = _num(inp.get("stage"))
    rating = _num(inp.get("ratingKva"))
    tariff = _num(inp.get("tariff"))
    kwp = _num(inp.get("capacityKwp"))
    grid_date = _text(inp.get("gridDate"))
    return {
        "id": pid,
        "name": name,
        "nameEn": _text(inp.get("nameEn")),
        "location": _text(inp.get("location")),
        "locationEn": _text(inp.get("locationEn")),
        "type": inp.get("type") if inp.get("type") in types else base["type"],
        "objectId": _text(inp.get("objectId"))[:64],
        "stage": int(min(99, max(0, stage))) if stage is not None else 0,
        "icon": inp.get("icon") if inp.get("icon") in WW_ICONS else "generic",
        "ratingKva": rating if rating is not None and rating > 0 else 0,
        "source": inp.get("source") if inp.get("source") in SOURCES else "mqtt",
        "broker": broker,
        "topic": _text(inp.get("topic")),
        "modbus": _modbus(inp.get("modbus")),
        "tariff": tariff if tariff is not None and tariff > 0 else 0,
        "capacityKwp": kwp if kwp is not None and kwp > 0 else 0,
        "stringKwp": _string_kwp(inp.get("stringKwp")),
        "gridDate": grid_date if DATE_RE.match(grid_date) else "",
        "fields": fields,
        "recording": normalize_recording(inp.get("recording")),
        # สั่งงานจากหน้าเว็บ (เครื่องปั่นไฟ) — ปิดไว้ตั้งแต่ต้น ; เปิดได้ที่หน้าระบบเครื่องปั่นไฟ (routes/generator.py)
        "control": {"enabled": is_obj(inp.get("control")) and inp["control"].get("enabled") is True},
        # ชิลเลอร์: id ของจุดในระบบไฟฟ้า (มิเตอร์ของเครื่อง) ; "" = อัตโนมัติตามตำแหน่ง ; "-" = ไม่ผูก
        **({"meterId": _text(inp.get("meterId"))[:64], "model3d": _model3d(inp.get("model3d"))} if domain == "chiller" else {}),
        "createdAt": _text(inp.get("createdAt")) or base["createdAt"],
        "updatedAt": _text(inp.get("updatedAt")) or base["updatedAt"],
    }


def validate_point(cfg: dict) -> dict[str, str]:
    """คืน key ของข้อความผิดพลาด (ตรงกับ points.error.* ของ frontend) — topic ว่าง = ยังไม่เชื่อมต่อ (ยอมให้บันทึก)"""
    e: dict[str, str] = {}
    modbus = cfg.get("source") == "modbus"
    if not modbus and cfg["broker"] and not is_valid_broker_url(cfg["broker"]["url"]):
        e["broker"] = "broker_invalid"
    if not modbus and cfg["topic"] and not is_valid_topic(cfg["topic"]):
        e["topic"] = "topic_invalid"
    host = (cfg.get("modbus") or {}).get("host") or ""
    if modbus and host and not HOST_PATTERN.match(host):
        e["modbus"] = "modbus_host_invalid"
    on = [f for f in cfg["fields"] if f["enabled"]]
    if modbus and any("reg" not in f for f in on):
        e["fields"] = "field_reg_required"
    elif not modbus and any(not is_valid_path(f["path"]) for f in on):
        e["fields"] = "field_path_required"
    else:
        for f in cfg["fields"]:
            if "normalMin" not in f:
                continue
            for lo, hi in (("normalMin", "normalMax"), ("limitMin", "limitMax")):
                if f[lo] is not None and f[hi] is not None and not f[lo] < f[hi]:
                    e["fields"] = "field_range_invalid"
    return e


# ---------------------------------------------------------------- อ่านค่า
def _read_field(f: dict, raw: Any, path: str) -> float | None:
    v = read_path(raw, path)
    if f["kind"] == "onoff":
        b = to_bool(v)
        return None if b is None else (1.0 if b else 0.0)
    n = to_num(v)
    if n is None:
        return None
    out = n * f["scale"] + f["offset"]
    return out if math.isfinite(out) else None


def _mean(vals: list[float]) -> float | None:
    return sum(vals) / len(vals) if vals else None


def _derive_electrical(cfg: dict, m: dict[str, float]) -> None:
    """เติมค่าที่คำนวณได้จากค่าที่มี (ไม่ทับค่าที่อ่านมาตรง)"""
    amps = [m[k] for k in ("a_l1", "a_l2", "a_l3") if k in m]
    if "a_avg" not in m and amps:
        m["a_avg"] = _mean(amps)  # type: ignore[assignment]
    vll = [m[k] for k in ("v_l12", "v_l23", "v_l31") if k in m]
    if "v_ll" not in m and vll:
        m["v_ll"] = _mean(vll)  # type: ignore[assignment]
    vln = [m[k] for k in ("v_l1", "v_l2", "v_l3") if k in m]
    if "v_ll" not in m and vln:
        m["v_ll"] = _mean(vln) * math.sqrt(3)  # type: ignore[operator]
    phase_kw = [m[k] for k in ("kw_l1", "kw_l2", "kw_l3") if k in m]
    if "kw" not in m and len(phase_kw) == 3:
        m["kw"] = sum(phase_kw)
    if "kva" not in m:
        if "kw" in m and "pf" in m and m["pf"] > 0:
            m["kva"] = m["kw"] / m["pf"]
        elif "v_ll" in m and "a_avg" in m:
            m["kva"] = math.sqrt(3) * m["v_ll"] * m["a_avg"] / 1000
    if "pf" not in m and "kw" in m and m.get("kva", 0) > 0:
        m["pf"] = min(1.0, abs(m["kw"]) / m["kva"])
    if "kvar" not in m and "kva" in m and "kw" in m:
        m["kvar"] = math.sqrt(max(0.0, m["kva"] ** 2 - m["kw"] ** 2))
    if len(amps) == 3:
        avg = sum(amps) / 3
        if avg > 0:
            m["unbalance_pct"] = max(abs(a - avg) for a in amps) / avg * 100
    if cfg.get("ratingKva") and "kva" in m:
        m["load_pct"] = m["kva"] / cfg["ratingKva"] * 100
    # แรงดันไม่สมดุล (NEMA: ผลต่างมากสุดจากค่าเฉลี่ย / ค่าเฉลี่ย) — ใช้ L-L ถ้ามีครบ ไม่งั้น L-N
    for keys in (("v_l12", "v_l23", "v_l31"), ("v_l1", "v_l2", "v_l3")):
        vs = [m[k] for k in keys if k in m]
        if len(vs) == 3:
            avg = sum(vs) / 3
            if avg > 0:
                m["v_unbalance_pct"] = max(abs(v - avg) for v in vs) / avg * 100
            break
    # ATS022: bitfield ของเบรกเกอร์ b2 = trip
    for cb in ("cb1", "cb2"):
        if f"{cb}_state" in m:
            m[f"{cb}_trip"] = 1.0 if int(m[f"{cb}_state"]) & 4 else 0.0


def point_metrics(domain: str, cfg: dict, raw: Any) -> dict[str, float]:
    """อ่านทุกค่าของจุดจากข้อความ 1 ก้อน → {metric: value} (metric = key ของ field)"""
    m: dict[str, float] = {}
    # Modbus: poller ส่ง {key: ค่าที่ถอดจาก register} — อ่านด้วย key ; MQTT: อ่านตาม path ของ field
    modbus = cfg.get("source") == "modbus"
    for f in cfg["fields"]:
        path = f["key"] if modbus else f["path"]
        if not f["enabled"] or not path or (modbus and "reg" not in f):
            continue
        v = _read_field(f, raw, path)
        if v is not None:
            m[f["key"]] = v
    if domain == "electrical":
        _derive_electrical(cfg, m)
    elif domain == "solar" and "kw" in m and "grid_kw" in m:
        m["load_kw"] = max(0.0, m["kw"] + m["grid_kw"])
    return m


def onoff_metrics(cfg: dict) -> set[str]:
    """metric ชนิดเปิด/ปิดของจุด (บันทึกทันทีเมื่อสถานะเปลี่ยน — services/ingest.py)"""
    return {f["key"] for f in cfg["fields"] if f["enabled"] and f["kind"] == "onoff"}


def field_meta(domain: str, cfg: dict) -> dict[str, dict]:
    """หน่วย / ทศนิยม / ชนิดของทุก metric ที่จุดนี้อาจมี (ใช้กับรายงาน / แจ้งเตือน)"""
    out = {f["key"]: {"unit": f["unit"], "dp": f["dp"], "kind": f["kind"], "name": f.get("name") or "", "nameEn": f.get("nameEn") or ""} for f in cfg["fields"]}
    if domain == "electrical":
        for k, (u, dp) in EL_DERIVED.items():
            out[k] = {"unit": u, "dp": dp, "kind": "value", "name": "", "nameEn": ""}
    elif domain == "solar":
        for k, (u, dp) in SOLAR_DERIVED.items():
            out[k] = {"unit": u, "dp": dp, "kind": "value", "name": "กำลังไฟที่โรงงานใช้", "nameEn": "Consumed by load"}
    return out
