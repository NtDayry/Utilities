"""แหล่งข้อมูล MQTT ของ "บ่อน้ำประปาโรงงาน + ระบบปั๊ม" (คอนโทรลเลอร์ WaterLevel — หน้า Water Supply / Pump Station / Control)

ตั้งค่าในหน้าเว็บ (Water Supply → ตั้งค่าคอนโทรลเลอร์, admin) — เก็บใน core.app_settings key "_water_supply_mqtt"
(key ขึ้นต้นด้วย _ ไม่อยู่ใน ALLOWED_KEYS ของ /settings จึงไม่ถูกส่งให้หน้าเว็บ — มีรหัสผ่าน broker)

  topic   : topic หลัก — ใช้ <topic> (ข้อมูล), <topic>/settings, <topic>/configs และส่งคำสั่งไป <topic>/set
  broker  : None = broker พื้นฐานของ backend (DEFAULT_MQTT_URL + bridge ไป broker เดิม) ; หรือ {url, username, password}
  recording : การบันทึก (app/utilities/recording.py)
  registers : เมื่อ broker = modbus://... (อุปกรณ์ Modbus TCP) — {ตำแหน่งในข้อความ: "@unit:addr:type[:fn][/gain]"}
              ตำแหน่งที่ใช้ได้ = REGISTER_PATHS (รูปแบบข้อความของคอนโทรลเลอร์ WaterLevel) — app/utilities/modbus/gateway.py
ยังไม่ได้ตั้ง = topic แรกใน MQTT_CONTROL_TOPICS (.env) บน broker พื้นฐาน (พฤติกรรมเดิม)

หน้าเว็บ subscribe / publish ผ่าน /ws/utilities/mqtt ด้วย systemId = SYSTEM_ID
"""
from __future__ import annotations

import logging
from typing import Any

from app.utilities.config import settings
from app.utilities.db import pool
from app.utilities.mqtt.hub import Broker, resolve_broker
from app.utilities.modbus.gateway import parse_spec
from app.utilities.recording import default_recording, normalize_recording
from app.utilities.water.model import is_obj, to_bool, to_num

log = logging.getLogger("utilities.water_supply")

KEY = "_water_supply_mqtt"
SYSTEM_ID = "__water_supply__"
DEFAULT_TOPIC = "water-system-production"
TANK_KEY = "pump-station-tank"  # ขนาดบ่อ 1 / บ่อ 2 (ตั้งในหน้า Water Supply → บ่อประปา) — routes/settings.py

# ค่าตั้งต้นเดียวกับ DEFAULT_TANK_CONFIG ของ frontend (lib/tankCalculations.ts)
DEFAULT_TANK = {
    "tank1": {"width_m": 2.2, "length_m": 8.2, "height_m": 2.2},
    "tank2": {"width_m": 4.0, "length_m": 8.0, "height_m": 1.5},
    "tank2_offset_cm": 0.0,
    "sensor_tank": 1,
}


def parse_tank(inp: Any) -> dict:
    """เหมือน parseTankConfig() ของ frontend"""
    d = inp if isinstance(inp, dict) else {}

    def dim(t: str, k: str) -> float:
        v = to_num((d.get(t) or {}).get(k) if isinstance(d.get(t), dict) else None)
        return v if v else DEFAULT_TANK[t][k]

    off = to_num(d.get("tank2_offset_cm"))
    return {
        "tank1": {k: dim("tank1", k) for k in ("width_m", "length_m", "height_m")},
        "tank2": {k: dim("tank2", k) for k in ("width_m", "length_m", "height_m")},
        "tank2_offset_cm": off if off is not None else 0.0,
        "sensor_tank": 2 if d.get("sensor_tank") == 2 else 1,
    }


def calc_tanks(sensor_cm: float, cfg: dict) -> dict:
    """เหมือน calculateTanks() ของ frontend — บ่อ 1 / บ่อ 2 ระดับน้ำเดียวกัน (ต่างกันตาม offset)"""
    t1, t2 = cfg["tank1"], cfg["tank2"]
    h1, h2, off = t1["height_m"] * 100, t2["height_m"] * 100, cfg["tank2_offset_cm"]
    if cfg["sensor_tank"] == 1:
        l1 = max(0.0, min(h1, sensor_cm))
        l2 = max(0.0, min(h2, sensor_cm + off))
    else:
        l2 = max(0.0, min(h2, sensor_cm))
        l1 = max(0.0, min(h1, sensor_cm - off))
    v1 = t1["width_m"] * t1["length_m"] * l1 * 10
    v2 = t2["width_m"] * t2["length_m"] * l2 * 10
    c1 = t1["width_m"] * t1["length_m"] * t1["height_m"] * 1000
    c2 = t2["width_m"] * t2["length_m"] * t2["height_m"] * 1000
    pct = lambda v, c: max(0.0, min(100.0, v / c * 100)) if c > 0 else 0.0  # noqa: E731
    return {"v1": v1, "v2": v2, "p1": pct(v1, c1), "p2": pct(v2, c2), "total": v1 + v2, "pct": pct(v1 + v2, c1 + c2)}


def _first(*vals: Any) -> Any:
    for v in vals:
        if v is not None and v != "":
            return v
    return None


# ค่าที่อ่านจาก register ได้ (Modbus TCP) — ตำแหน่งเดียวกับข้อความ MQTT ของคอนโทรลเลอร์ (metrics() อ่านได้ทันที)
REGISTER_PATHS = (
    "water_level.level_cm", "flow_meter.volumn", "flow_meter.flow_rate", "flow_meter.today_total", "flow_meter.month_total",
    "controls.pressure_bar", "controls.valve_on",
    "pump1.running", "pump1.freq", "pump1.current", "pump1.alarm",
    "pump2.running", "pump2.freq", "pump2.current", "pump2.alarm",
)


def normalize_registers(v: Any) -> dict[str, str]:
    if not isinstance(v, dict):
        return {}
    return {p: s.strip() for p, s in v.items() if p in REGISTER_PATHS and isinstance(s, str) and parse_spec(s) is not None}


def default_config() -> dict:
    topics = settings.control_topics
    return {"topic": topics[0] if topics else DEFAULT_TOPIC, "broker": None, "recording": default_recording(), "registers": {}}


class SupplySource:
    def __init__(self) -> None:
        self.cfg: dict = default_config()
        self.tank: dict = parse_tank(None)

    async def load(self) -> None:
        data = await pool().fetchval("SELECT data FROM app_settings WHERE key = $1", KEY)
        cfg = default_config()
        if isinstance(data, dict):
            if isinstance(data.get("topic"), str) and data["topic"]:
                cfg["topic"] = data["topic"]
            b = data.get("broker")
            if isinstance(b, dict) and b.get("url"):
                cfg["broker"] = {"url": b["url"], "username": b.get("username") or "", "password": b.get("password") or ""}
            cfg["recording"] = normalize_recording(data.get("recording"))
            cfg["registers"] = normalize_registers(data.get("registers"))
        self.cfg = cfg
        self.tank = parse_tank(await pool().fetchval("SELECT data FROM app_settings WHERE key = $1", TANK_KEY))

    def set_tank(self, data: Any) -> None:
        self.tank = parse_tank(data)

    async def save(self, cfg: dict, username: str | None) -> None:
        await pool().execute(
            """INSERT INTO app_settings (key, data, updated_by) VALUES ($1, $2, $3)
               ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now(), updated_by = EXCLUDED.updated_by""",
            KEY, cfg, username,
        )
        self.cfg = cfg
        log.info("water supply MQTT source: %s @ %s (by %s)", cfg["topic"], self.broker().key, username)

    @property
    def topic(self) -> str:
        return self.cfg["topic"]

    def broker(self) -> Broker:
        return resolve_broker(self.cfg.get("broker"))

    def topics(self) -> list[str]:
        """topic ที่หน้าเว็บฟังได้ / ที่บันทึกข้อความดิบ"""
        t = self.topic
        return [t, f"{t}/settings", f"{t}/configs"]


source = SupplySource()


# metric ชนิดเปิด/ปิด (บันทึกทันทีเมื่อสถานะเปลี่ยน)
ONOFF_METRICS = {"valve_on", "pump1_running", "pump2_running", "pump1_fault", "pump2_fault"}


def metrics(raw: Any) -> dict[str, float]:
    """ค่าจากข้อความของคอนโทรลเลอร์ WaterLevel → metric ที่บันทึก (system_id = SYSTEM_ID)

    อ่านแบบเดียวกับ parseTankData() ของ frontend (hooks/useMqttTank.ts) — รองรับ firmware รุ่นเก่า/ใหม่
    """
    if not is_obj(raw):
        return {}
    w = raw.get("water_level") if is_obj(raw.get("water_level")) else {}
    f = raw.get("flow_meter") if is_obj(raw.get("flow_meter")) else {}
    c = raw.get("controls") if is_obj(raw.get("controls")) else {}
    m: dict[str, float] = {}

    def put(name: str, v: Any, boolean: bool = False) -> None:
        if boolean:
            b = to_bool(v)
            if b is not None:
                m[name] = 1.0 if b else 0.0
        else:
            n = to_num(v)
            if n is not None:
                m[name] = n

    level = to_num(_first(w.get("level_cm"), raw.get("level_cm"), raw.get("level")))
    if level is not None:
        t = calc_tanks(level, source.tank)
        m.update({"level_cm": level, "level_pct": t["pct"], "pct_t1": t["p1"], "pct_t2": t["p2"],
                  "vol_t1_l": t["v1"], "vol_t2_l": t["v2"], "volume_l": t["total"]})
    put("meter_total", _first(f.get("volumn"), w.get("volumn"), raw.get("volumn"), raw.get("volume")))
    put("flow_rate", _first(f.get("flow_rate"), w.get("flow_rate"), raw.get("flow_rate")))
    put("meter_today", f.get("today_total"))
    put("meter_month", f.get("month_total"))
    put("pressure_bar", _first(c.get("pressure_bar"), raw.get("pressure_bar")))
    put("valve_on", _first(c.get("valve_on"), raw.get("valve_on"), raw.get("valve")), True)
    for i in (1, 2):
        p = raw.get(f"pump{i}") if is_obj(raw.get(f"pump{i}")) else {}
        put(f"pump{i}_running", _first(p.get("running"), c.get(f"pump{i}_on")), True)
        # ความถี่ / กระแส บันทึกเฉพาะขณะปั๊มทำงาน (ค่าเฉลี่ยในรายงาน = เฉลี่ยขณะทำงาน)
        if m.get(f"pump{i}_running"):
            put(f"pump{i}_freq", p.get("freq"))
            put(f"pump{i}_current", p.get("current"))
        fault = [to_bool(v) for v in (p.get("alarm"), c.get(f"pump{i}_alarm"), c.get(f"pump{i}_overload"), raw.get(f"pump{i}_overload"),
                                      c.get(f"overload_pump{i}"), c.get(f"pump{i}_ol"), c.get(f"pump{i}_trip"))]
        if any(x is not None for x in fault):
            m[f"pump{i}_fault"] = 1.0 if any(x is True for x in fault) else 0.0
    return m
