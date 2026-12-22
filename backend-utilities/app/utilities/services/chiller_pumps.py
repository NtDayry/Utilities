"""ระบบปั๊มน้ำเย็นของชิลเลอร์ (CHP-1 / CHP-2 + วาล์วมอเตอร์ MV-CH-1..3) — ควบคุมด้วย PLC

PLC เป็นตัวทำลำดับเปิด/ปิด + interlock + ตารางเวลาเปิด/ปิดชิลเลอร์ เอง ; เว็บ (server) แค่
  - เขียนคำสั่ง/โหมด/ค่าตั้ง (D100–D124, D130–D169) และอ่านสถานะ (D200–D227) ตามตาราง config.plcMap
  - sync นาฬิกา PLC กับเวลาไทย (D116–D123 + D115)
  ลำดับ/ความหมายของ register ทั้งหมดอยู่ใน plc_interface.md (เหมือนกันทุกยี่ห้อ — ladder ของแต่ละรุ่นต้องใช้ D ชุดเดียวกัน)

รุ่น PLC เลือกจาก template (PLC_TEMPLATES): พอร์ต/unit/serial ตั้งต้น และฐาน address ของ D (Dn → holding dBase+n)
  samkoon_fas      Samkoon FAs ทุกรุ่น — Dn = holding 40000+n (คู่มือ SamSoar 2022), TCP port 2000 (2022 = SamSoar ห้ามใช้)
  mitsubishi_fx3u  FX3U/FX3UC/FX3G/FX3GE/FX3S — Dn = holding n (device assignment ตั้งต้น) ผ่าน 485ADP-MB / ENET-P502
  mitsubishi_fx5u  FX5U/FX5UC/FX5UJ/FX5S — Dn = holding n, Modbus/TCP ในตัว port 502
(ระบบ Waveshare relay เดิมถูกถอดออกแล้ว 2026-12-17 — config เดิมย้ายเป็น template samkoon_fas)

ความปลอดภัย
  - REAL_WRITES_ALLOWED = False → ไม่เขียนอะไรไปที่ PLC เลย (dry-run บังคับ) จนกว่าจะยืนยันการเดินสายกับเจ้าของ
    แล้วแก้ค่าในไฟล์นี้ + restart api ; ระหว่างนั้นปุ่มบนเว็บทำงานแบบจำลอง (บันทึก log ว่า "จะเขียน…")
  - config.enabled = อ่านสถานะจาก PLC (อ่านอย่างเดียว) ; config.dryRun = ไม่เขียน (ค่าตั้งต้น True)
  - การสั่งทุกครั้งต้องมีสิทธิ์ chiller:control และบันทึก Audit Log (ที่ routes/chiller_pumps.py)
"""
from __future__ import annotations

import asyncio
import json
import logging
import time
from datetime import datetime, timedelta, timezone
from typing import Any

from app.utilities import db
from app.utilities.modbus.client import ModbusError, ModbusException, ModbusTcpClient
from app.utilities.modbus.poller import poller
from app.utilities.points import repository
from app.utilities.services.ingest import ingestor

log = logging.getLogger("utilities.chiller_pumps")

# ห้ามเปลี่ยนเป็น True จนกว่าเจ้าของยืนยันการเดินสาย relay กับตู้แล้ว (ดู docstring)
REAL_WRITES_ALLOWED = True

TABLE = "chiller.ch_pump_control"
LOG_MAX = 40

# ------------------------------------------------------------ รุ่น PLC (template)
# dBase: Dn → holding register (เลข 0-based ที่ส่งใน PDU) = dBase + n ; xy: เลข X/Y ฐาน 8 ; serial = ค่าตั้งต้นของ RS-485 (RTU)
PLC_TEMPLATES: dict[str, dict[str, Any]] = {
    "samkoon_fas": {"brand": "Samkoon", "label": "Samkoon FAs (FAs-16/24/32/48/64 MT/MR, AC/DC)", "port": 2000, "unit": 1,
                    "serial": "9600 8N1 (COM0)", "dBase": 40000, "xy": "oct", "ioMapD": 170},
    "mitsubishi_fx3u": {"brand": "Mitsubishi", "label": "Mitsubishi FX3U / FX3UC / FX3G / FX3GE / FX3S", "port": 502, "unit": 1,
                        "serial": "9600 หรือ 19200, 8E1 / 8N1 (ตั้งใน GX Works2)", "dBase": 0, "xy": "oct", "ioMapD": 170},
    "mitsubishi_fx5u": {"brand": "Mitsubishi", "label": "Mitsubishi FX5U / FX5UC / FX5UJ / FX5S", "port": 502, "unit": 1,
                        "serial": "ตั้งใน GX Works3 (FX5-485ADP / 485-BD)", "dBase": 0, "xy": "oct", "ioMapD": 170},
}
DEFAULT_PLC_MODEL = "samkoon_fas"


def io_map_d0(cfg: dict) -> int:
    """D แรกของตารางขา I/O ที่ PLC ใช้ (ladder v12: D170–D185 ค่าตายตัว, เว็บอ่านอย่างเดียว)"""
    return int(PLC_TEMPLATES[cfg.get("plcModel", DEFAULT_PLC_MODEL)].get("ioMapD", IO_IN_D0))


def plc_d_base(cfg: dict) -> int:
    return int(cfg.get("dBase", PLC_TEMPLATES[cfg.get("plcModel", DEFAULT_PLC_MODEL)]["dBase"]))


# ------------------------------------------------------------ ตารางสัญญาณ PLC
# dir: w = เว็บเขียน, r = เว็บอ่าน ; area: coil (FC01/05) | discrete (FC02) | holding (FC03/06·16) | input (FC04) ; bit -1 = ทั้ง register
PLC_SIGNALS: dict[str, str] = {
    "web_hb": "w", "follow": "w", "chiller_on": "w", "duty": "w",
    "p1_mode": "w", "p2_mode": "w", "p1_start": "w", "p1_stop": "w", "p2_start": "w", "p2_stop": "w", "reset": "w",
    "swap_h": "w", "start_mode": "w", "pulse_t": "w",
    "seq_mode": "w", "seq_start_s": "w", "seq_stop_s": "w", "valve_mode": "w",
    "chiller_cmd_fb": "r", "seq_fb": "r", "delay_left": "r", "valve_fb": "r",
    "seq_start_fb": "r", "seq_stop_fb": "r", "runon_fb": "r",
    "plc_hb": "r", "step": "r", "alarm": "r",
    "p1_run": "r", "p1_ol": "r", "p1_mode_fb": "r", "p2_run": "r", "p2_ol": "r", "p2_mode_fb": "r",
    "mv1": "r", "mv2": "r", "mv3": "r",
    "duty_run_min": "r", "duty_fb": "r",
    "remote": "r",
    "sched_dem": "r", "sched_slot": "r", "chiller_out": "r", "runon_left": "r",
    "clk_y": "r", "clk_mo": "r", "clk_d": "r", "clk_h": "r", "clk_mi": "r", "clk_s": "r", "clk_wd": "r",
}
AREAS = ("coil", "discrete", "holding", "input")
# ค่าตั้งต้น: คำสั่ง D100–D124, สถานะ D200–D227 (เหมือนกันทุกรุ่น) ; holding address = dBase ของ template + n
_PLC_DEFAULT_D = {
    "web_hb": 100, "follow": 101, "chiller_on": 102, "duty": 103, "p1_mode": 104, "p2_mode": 105,
    "p1_start": 106, "p1_stop": 107, "p2_start": 108, "p2_stop": 109, "reset": 110,
    "swap_h": 111,  # ชั่วโมงก่อนสลับปั๊มหลัก (0 = ปิด ; PLC เก็บคงค่า)
    "start_mode": 112,  # รูปแบบสัญญาณ START: 0 = Trigger (pulse), 1 = Interlock (ค้าง) ; PLC เก็บคงค่า
    "pulse_t": 113,  # ความยาว pulse ×0.1 วินาที (3–50) — START แบบ Trigger และ STOP เสมอ
    # ลำดับเปิด/ปิด (plc_interface.md "ลำดับเปิด/ปิดแบบที่ 2"): D187 0 = แบบ 1 ตามวาล์ว, 1 = แบบ 2 หน่วงเวลา
    # (PLC รับเฉพาะ REMOTE + ปั๊มหยุด ไม่งั้นเขียนค่าเดิมกลับ) ; D188 ปั๊มเดิน→ชิลเลอร์ ON (วิ) ; D189 ชิลเลอร์ OFF→หยุดปั๊ม (วิ)
    "seq_mode": 187, "seq_start_s": 188, "seq_stop_s": 189,
    # เงื่อนไขวาล์ว (ladder v10): D190 0 = รอวาล์วทุกโหมด, 1 = MANUAL ไม่รอวาล์ว (ตั้งต้นของ PLC), 2 = ไม่มีวาล์ว
    # PLC รับค่าใหม่เฉพาะ REMOTE + ไม่มีปั๊มเดิน (ไม่งั้นคืนค่าเดิมใน 1 scan) ; เก็บคงค่าที่ D6074 ; D228 = สำเนาของ D190 (อ่านกลับ)
    "valve_mode": 190, "valve_fb": 228,
    "seq_fb": 187,  # อ่าน D187 กลับ — ไม่ตรงกับที่ตั้ง = PLC ไม่รับ
    "seq_start_fb": 188, "seq_stop_fb": 189, "runon_fb": 124,  # อ่าน D188 / D189 / D124 กลับ (แสดงขั้นตอนบนเว็บ)
    "chiller_cmd_fb": 102,  # อ่าน D102 กลับ (แบบ 2 = คำสั่ง ON/OFF ของผู้ใช้)
    "delay_left": 219,  # วินาทีที่เหลือของการหน่วงเวลา (แบบ 2)
    "duty_fb": 103,  # อ่าน D103 กลับ — PLC เปลี่ยนเองหลังสลับปั๊ม
    "duty_run_min": 212,  # นาทีที่ปั๊มหลักเดินในรอบนี้
    "remote": 213,  # สวิตช์ Local/Remote ที่ตู้ (X10): 1 = Remote (เว็บสั่งได้), 0 = Local
    # ตั้งเวลาเปิด/ปิดชิลเลอร์: สถานะ D214–D217, นาฬิกา PLC D220–D227 (ปี เดือน วัน ชม. นาที วินาที - วันในสัปดาห์ 0=อา.)
    "sched_dem": 214, "sched_slot": 215, "chiller_out": 216, "runon_left": 217,
    "clk_y": 220, "clk_mo": 221, "clk_d": 222, "clk_h": 223, "clk_mi": 224, "clk_s": 225, "clk_wd": 227,
    "plc_hb": 200, "step": 201, "alarm": 202, "p1_run": 203, "p1_ol": 204, "p1_mode_fb": 205,
    "p2_run": 206, "p2_ol": 207, "p2_mode_fb": 208, "mv1": 209, "mv2": 210, "mv3": 211,
}


def plc_default_map(d_base: int) -> dict[str, dict]:
    return {k: {"area": "holding", "addr": d_base + d, "bit": -1} for k, d in _PLC_DEFAULT_D.items()}


PLC_DEFAULT_MAP = plc_default_map(PLC_TEMPLATES[DEFAULT_PLC_MODEL]["dBase"])
PLC_HB_STALE_SEC = 10
PLC_HB_STABLE_READS = 3
# ส่งต่อคำสั่งชิลเลอร์ (server mode): เขียน reg 0 ได้ไม่เกิน 1 ครั้ง / 10 วินาที, ลองซ้ำสูงสุด 3 ครั้ง
RELAY_MIN_INTERVAL_SEC = 10.0
RELAY_MAX_TRIES = 3
RELAY_VERIFY_DELAY_SEC = 0.5
RELAY_BLOCK_REFRESH_SEC = 10.0
# ซิงก์ D102 จากชิลเลอร์: คำสั่งของเว็บ/relay กันการซิงก์จนกว่า reg 0 จะถึงค่าที่สั่ง หรือครบเวลา ; รอปั๊มหลังซิงก์ ON = D188 + 60 วินาที
SYNC_HOLD_SEC = 120.0
SYNC_GRACE_EXTRA_SEC = 60.0
SYNC_MIN_INTERVAL_SEC = 10.0  # D200 ต้องเพิ่มขึ้นติดกันกี่ครั้งหลังต่อได้ / PLC เริ่มใหม่ ก่อนยึดค่าหรือเขียนอะไรนอกจาก heartbeat

# ------------------------------------------------------------ กำหนด I/O เอง (plc_interface.md "กำหนด I/O เอง (สเปกสุดท้าย)")
# ค่าเก็บแบบ "เลขฐาน 8 เขียนเป็นฐาน 10": 4 = X4, 10 = X10, 17 = X17 ; 99 = ไม่ใช้ (เฉพาะแถว optional)
# ladder v12: PLC เขียนค่าตายตัวที่ D170–D185 ทุกสแกน — เว็บอ่านอย่างเดียว (io_map_d0) ไม่เขียน D170–D186
IO_UNUSED = 99
IO_IN: list[tuple[str, int, int, bool]] = [  # (key, D, ค่าตั้งต้น, ไม่ใช้ได้)
    ("p1_run", 170, 0, False), ("p1_ol", 171, 1, False), ("p2_run", 172, 2, False), ("p2_ol", 173, 3, False),
    ("mv1", 174, 4, False), ("mv2", 175, 5, False), ("mv3", 176, 6, False), ("chiller", 177, 7, True), ("remote", 178, 10, True),
]
IO_OUT: list[tuple[str, int, int, bool]] = [
    ("p1_start", 180, 0, False), ("p1_stop", 181, 1, False), ("p2_start", 182, 2, False), ("p2_stop", 183, 3, False),
    ("alarm", 184, 4, True), ("chiller", 185, 5, True),
]
IO_IN_D0, IO_OUT_D0 = 170, 180


def io_default() -> dict:
    return {"in": {k: d for k, _, d, _ in IO_IN}, "out": {k: d for k, _, d, _ in IO_OUT}}


def _io_ok(v: Any) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and 0 <= v <= 17 and v % 10 <= 7  # X0–X7, X10–X17


def io_errors(inp: Any) -> list[str]:
    """ตรวจ I/O map: ค่านอก X0–X17 / Y0–Y17, 99 ในแถวที่ห้าม, ซ้ำกัน → รายการ 'in.p1_run:bad' ฯลฯ"""
    if not isinstance(inp, dict):
        return ["format"]
    errs: list[str] = []
    for side, rows in (("in", IO_IN), ("out", IO_OUT)):
        m = inp.get(side) if isinstance(inp.get(side), dict) else {}
        seen: dict[int, str] = {}
        for k, _, _, opt in rows:
            v = m.get(k)
            if v == IO_UNUSED and opt:
                continue
            if v == IO_UNUSED:
                errs.append(f"{side}.{k}:required")
            elif not _io_ok(v):
                errs.append(f"{side}.{k}:bad")
            elif v in seen:
                errs.append(f"{side}.{k}:dup")
            else:
                seen[v] = k
    return errs


def normalize_io(inp: Any) -> dict:
    d = io_default()
    if isinstance(inp, dict) and not io_errors(inp):
        return {side: {k: int(inp[side][k]) for k in d[side]} for side in d}
    return d

DEFAULTS: dict[str, Any] = {
    "device": "plc",
    "plcModel": DEFAULT_PLC_MODEL,  # key ของ PLC_TEMPLATES
    "dBase": 40000,  # Dn → holding dBase+n (ตั้งต้นจาก template ; แก้ได้ใน "ขั้นสูง")
    "transport": "tcp",  # tcp (Modbus TCP ของ PLC) | gateway (RS-485 RTU ผ่าน gateway → Modbus TCP)
    "plcMap": PLC_DEFAULT_MAP,
    "followChiller": True,  # เขียนให้ PLC รู้ว่าให้ปั๊ม AUTO ตามชิลเลอร์ (D101)
    "enabled": False,  # อ่านสถานะจาก PLC
    "dryRun": True,  # ไม่เขียน PLC
    "host": "",
    "port": 2000,
    "unit": 1,
    "timeoutSec": 3,
    "pollSec": 2,
    "pulseMs": 1000,
    "valves": 3,
    "pumpModes": {"1": "manual", "2": "manual"},  # ต่อปั๊ม: manual | auto
    "dutyPump": 1,
    "swapHours": 0,  # สลับปั๊มหลักอัตโนมัติทุก N ชั่วโมงที่เดิน (0 = ปิด)
    "seqMode": 1,  # 1 = ตามวาล์ว (เดิม), 2 = หน่วงเวลา (ปั๊ม → รอ → ชิลเลอร์ ; ปิดชิลเลอร์ → รอ → หยุดปั๊ม)
    "seqStartDelaySec": 10,
    "seqStopDelaySec": 30,
    "chillerStart": "server",  # วิธีสั่งเปิด/ปิดชิลเลอร์: server = เว็บเขียน reg 0 ของชิลเลอร์ตามคำสั่ง Y005 (D216) ของ PLC ; plc = dry contact Y5
    "chillerPoint": "",  # id จุดชิลเลอร์ที่จะสั่ง ("" = id เดียวกับชุดปั๊มนี้)
    "valveInterlock": 1,  # D190: 0 = รอวาล์วทุกโหมด, 1 = MANUAL ไม่รอ (ตั้งต้นของ ladder v10), 2 = ไม่มีวาล์ว
    "startMode": "pulse",  # pulse = Trigger (กดแทนคน, ตู้ล็อกตัวเอง) | hold = Interlock (จ่ายค้างตลอดที่ให้เดิน)
    "schedule": None,  # ตั้งเวลาเปิด/ปิดชิลเลอร์ (เก็บที่ PLC) — ดู normalize_schedule()
    "ioMap": None,  # กำหนด I/O เอง (D170–D185) — ดู normalize_io()
}

SCHEMA = f"""
CREATE TABLE IF NOT EXISTS {TABLE} (
    id          TEXT PRIMARY KEY,
    config      JSONB NOT NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by  TEXT
)
"""


def _int(v: Any, lo: int, hi: int, default: int) -> int:
    try:
        n = int(v)
    except (TypeError, ValueError):
        return default
    return n if lo <= n <= hi else default


# ------------------------------------------------------------ ตั้งเวลาเปิด/ปิดชิลเลอร์ (PLC)
# เขียนตรงที่ D (ไม่อยู่ในตาราง address): D114 เปิดใช้ตาราง, D124 นาทีปั๊มเดินต่อหลังปิด, D130+4k = [วัน bitmask b0=อา., ON HHMM, OFF HHMM, สำรอง]
# ตั้งนาฬิกา: D116–D123 = ปี เดือน วัน ชม. นาที วินาที 0 วันในสัปดาห์ (0=อา.) แล้ว D115 = 1
SCHED_EN_D, SCHED_RUNON_D, SCHED_SLOT_D, SCHED_SLOTS = 114, 124, 130, 10  # D130–D169
CLK_SET_D, CLK_VALS_D = 115, 116
CLOCK_DRIFT_SEC = 30
CLOCK_RESYNC_MIN_SEC = 300
BKK = timezone(timedelta(hours=7))  # Asia/Bangkok (ไม่มี DST)


def _hhmm(v: Any) -> int | None:
    try:
        n = int(v)
    except (TypeError, ValueError):
        return None
    return n if 0 <= n // 100 <= 23 and 0 <= n % 100 <= 59 and n >= 0 else None


def normalize_schedule(inp: Any) -> dict:
    src = inp if isinstance(inp, dict) else {}
    slots_in = src.get("slots") if isinstance(src.get("slots"), list) else []
    slots = []
    for i in range(SCHED_SLOTS):
        s = slots_in[i] if i < len(slots_in) and isinstance(slots_in[i], dict) else {}
        on, off = _hhmm(s.get("on")), _hhmm(s.get("off"))
        slots.append({
            "enabled": s.get("enabled") is True,
            "days": _int(s.get("days"), 0, 127, 0),
            "on": 730 if on is None else on,
            "off": 1730 if off is None else off,
        })
    return {"enabled": src.get("enabled") is True, "runOnMin": _int(src.get("runOnMin"), 0, 30, 5), "slots": slots}


def schedule_errors(inp: Any) -> list[str]:
    """ตรวจตารางก่อนบันทึก — คืนรายการปัญหา (ว่าง = ใช้ได้)"""
    src = inp if isinstance(inp, dict) else {}
    errs: list[str] = []
    try:
        if not 0 <= int(src.get("runOnMin", 5)) <= 30:
            errs.append("runOnMin")
    except (TypeError, ValueError):
        errs.append("runOnMin")
    for i, s in enumerate((src.get("slots") or [])[:SCHED_SLOTS]):
        if not isinstance(s, dict):
            errs.append(f"slot{i + 1}")
            continue
        if _hhmm(s.get("on")) is None or _hhmm(s.get("off")) is None:
            errs.append(f"slot{i + 1}.time")
        # ON == OFF หรือไม่ได้เลือกวัน = ช่วงที่ไม่ใช้งาน (ladder ข้ามเอง) — ไม่ถือว่าผิด
    return errs


def normalize(inp: Any) -> dict:
    """ตรวจ/เติมค่า config (ค่าผิดรูป → ค่าตั้งต้น)"""
    src = inp if isinstance(inp, dict) else {}
    out = dict(DEFAULTS)
    out["device"] = "plc"  # config เดิม (waveshare / samkoon) → PLC ทั้งหมด
    model = src.get("plcModel") if src.get("plcModel") in PLC_TEMPLATES else DEFAULT_PLC_MODEL
    tpl = PLC_TEMPLATES[model]
    out["plcModel"] = model
    out["dBase"] = _int(src.get("dBase"), 0, 65535, tpl["dBase"])
    out["transport"] = "gateway" if src.get("transport") == "gateway" else "tcp"
    out["followChiller"] = src.get("followChiller") is not False
    pm_in = src.get("plcMap") if isinstance(src.get("plcMap"), dict) else {}
    defaults = plc_default_map(out["dBase"])
    plc: dict[str, dict] = {}
    for k in PLC_SIGNALS:
        e = pm_in.get(k) if isinstance(pm_in.get(k), dict) else {}
        d = defaults[k]
        if k == "valve_fb" and e.get("area", "holding") == "holding" and e.get("addr") == out["dBase"] + 190:
            e = {}  # step 76 อ่านกลับที่ D190 → ladder v10 ใช้ D228
        plc[k] = {
            "area": e.get("area") if e.get("area") in AREAS else d["area"],
            "addr": _int(e.get("addr"), 0, 65535, d["addr"]),
            "bit": _int(e.get("bit"), -1, 15, d["bit"]),
        }
    out["plcMap"] = plc
    out["enabled"] = src.get("enabled") is True
    out["dryRun"] = src.get("dryRun") is not False
    out["host"] = str(src.get("host") or "").strip()[:100]
    was_ws = src.get("device") not in ("samkoon", "plc")  # waveshare เดิม → ใช้พอร์ต/unit ของ template
    out["port"] = tpl["port"] if was_ws else _int(src.get("port"), 1, 65535, tpl["port"])
    out["unit"] = tpl["unit"] if was_ws else _int(src.get("unit"), 1, 255, tpl["unit"])
    out["timeoutSec"] = _int(src.get("timeoutSec"), 1, 10, 3)
    out["pollSec"] = _int(src.get("pollSec"), 1, 60, 2)
    out["pulseMs"] = _int(src.get("pulseMs"), 300, 5000, 1000)
    out["valves"] = _int(src.get("valves"), 0, 3, 3)
    pm = src.get("pumpModes") if isinstance(src.get("pumpModes"), dict) else {}
    legacy = "auto" if src.get("mode") == "auto" else "manual"  # config เดิมมีโหมดเดียวทั้งระบบ
    out["pumpModes"] = {k: ("auto" if pm.get(k, legacy) == "auto" else "manual") for k in ("1", "2")}
    out["dutyPump"] = 2 if src.get("dutyPump") == 2 else 1
    out["swapHours"] = _int(src.get("swapHours"), 0, 720, 0)
    out["startMode"] = "hold" if src.get("startMode") == "hold" else "pulse"
    out["seqMode"] = 2 if src.get("seqMode") == 2 else 1
    out["valveInterlock"] = _int(src.get("valveInterlock"), 0, 2, 1)
    out["chillerStart"] = "plc" if src.get("chillerStart") == "plc" else "server"
    out["chillerPoint"] = str(src.get("chillerPoint") or "")[:64]
    out["seqStartDelaySec"] = _int(src.get("seqStartDelaySec"), 0, 600, 10)
    out["seqStopDelaySec"] = _int(src.get("seqStopDelaySec"), 0, 1800, 30)
    out["schedule"] = normalize_schedule(src.get("schedule"))
    out["ioMap"] = normalize_io(src.get("ioMap"))  # ค่าที่เว็บสั่งล่าสุด ; ค่าจริงอ่านกลับจาก PLC (state.plc.io)
    return out


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


class PumpControl:
    def __init__(self) -> None:
        self._cfg: dict[str, dict] = {}
        self._state: dict[str, dict] = {}
        self._loop: asyncio.Task | None = None
        self._clients: dict[tuple[str, int], ModbusTcpClient] = {}
        self._ready = False

    # ------------------------------------------------------------ เริ่ม / หยุด
    async def start(self) -> None:
        await db.pool().execute(SCHEMA)
        for r in await db.pool().fetch(f"SELECT id, config FROM {TABLE}"):
            cfg = r["config"] if isinstance(r["config"], dict) else json.loads(r["config"])
            self._cfg[r["id"]] = normalize(cfg)
        self._ready = True
        self._loop = asyncio.create_task(self._poll_loop(), name="chiller-pumps")

    async def stop(self) -> None:
        if self._loop is not None:
            self._loop.cancel()
            await asyncio.gather(self._loop, return_exceptions=True)
        self._loop = None
        for c in self._clients.values():
            await c.close()
        self._clients.clear()

    # ------------------------------------------------------------ config / state
    def config(self, pid: str) -> dict:
        return self._cfg.get(pid) or normalize({})

    def state(self, pid: str) -> dict:
        st = self._state.setdefault(pid, {"di": {}, "diAt": None, "diError": None, "simulated": True, "log": [],
                                          "plc": {"step": None, "alarm": None, "hb": None, "hbAt": None, "modeFb": {}, "remote": None}, "webHb": 0,
                                          "dutyRunMin": None})
        return st

    def view(self, pid: str) -> dict:
        cfg = self.config(pid)
        st = self.state(pid)
        return {
            "config": cfg,
            "realWritesAllowed": REAL_WRITES_ALLOWED,
            "writesActive": self.writes_active(pid),
            "state": {
                "di": st["di"],
                "diAt": st["diAt"],
                "diError": st["diError"],
                "simulated": st["simulated"],
                "seq": None,  # ลำดับทำใน PLC (ดู plc.step)
                "running": False,
                "log": st["log"][-LOG_MAX:],
                "chillerOn": self._chiller_on(pid),
                "dutyRunMin": st["dutyRunMin"],
                "plc": {**st["plc"], "hbStale": self._plc_hb_stale(pid)},
                "chillerHold": bool(st.get("chillerHold")),
                "plcStarting": bool(cfg["enabled"] and cfg["host"] and st["diAt"] and not st["diError"] and not self.plc_ready(pid)),
                "relay": self._relay_view(pid),
                "template": PLC_TEMPLATES[cfg["plcModel"]],
            },
        }

    async def _store(self, pid: str, cfg: dict, user: str | None) -> None:
        """บันทึก config ลง DB + หน่วยความจำ — ไม่เขียน PLC"""
        await db.pool().execute(
            f"""INSERT INTO {TABLE} (id, config, updated_by) VALUES ($1, $2, $3)
                ON CONFLICT (id) DO UPDATE SET config = EXCLUDED.config, updated_at = now(), updated_by = EXCLUDED.updated_by""",
            pid, cfg, user,
        )
        self._cfg[pid] = cfg

    async def save(self, pid: str, inp: Any, user: str | None) -> dict:
        cfg = normalize(inp)
        old = self._cfg.get(pid)
        await self._store(pid, cfg, user)
        if old is not None and cfg["followChiller"] and not old["followChiller"] and self.state(pid).get("chillerHold"):
            self.state(pid)["chillerOk"] = True  # ผู้ใช้เปิด "ตามชิลเลอร์" เอง
        chg = lambda *ks: old is not None and any(old.get(k) != cfg[k] for k in ks)  # noqa: E731  เขียน PLC เฉพาะช่องที่ผู้ใช้เปลี่ยน
        if chg("startMode", "pulseMs"):
            try:
                if chg("startMode"):
                    await self._plc_write(pid, "start_mode", 1 if cfg["startMode"] == "hold" else 0, "รูปแบบ START (1 = Interlock)")
                if chg("pulseMs"):
                    await self._plc_write(pid, "pulse_t", max(3, min(50, round(cfg["pulseMs"] / 100))), "ความยาว pulse (×0.1 วิ)")
            except (ModbusError, ModbusException, OSError, asyncio.TimeoutError, RuntimeError) as exc:
                self._log(pid, f"เขียน PLC ไม่ได้: {exc}", "error")
        if chg("seqMode", "seqStartDelaySec", "seqStopDelaySec"):
            try:
                if chg("seqStartDelaySec"):
                    await self._plc_write(pid, "seq_start_s", cfg["seqStartDelaySec"], "แบบ 2: ปั๊มเดิน → ชิลเลอร์ ON (วิ)")
                if chg("seqStopDelaySec"):
                    await self._plc_write(pid, "seq_stop_s", cfg["seqStopDelaySec"], "แบบ 2: ชิลเลอร์ OFF → หยุดปั๊ม (วิ)")
                if chg("seqMode"):
                    await self._plc_write(pid, "seq_mode", cfg["seqMode"] - 1, "ลำดับเปิด/ปิด (0 = แบบ 1 ตามวาล์ว, 1 = แบบ 2 หน่วงเวลา)")
                if chg("seqMode") and self.writes_active(pid):
                    await self._seq_readback(pid, cfg)
            except (ModbusError, ModbusException, OSError, asyncio.TimeoutError, RuntimeError) as exc:
                self._log(pid, f"เขียน PLC ไม่ได้: {exc}", "error")
        if chg("valveInterlock"):
            try:
                await self._plc_write(pid, "valve_mode", cfg["valveInterlock"], "เงื่อนไขวาล์ว (0 = รอทุกโหมด, 1 = MANUAL ไม่รอ, 2 = ไม่มีวาล์ว)")
                if self.writes_active(pid):
                    e = cfg["plcMap"]["valve_fb"]
                    got = None
                    for _ in range(4):  # D228 = สำเนาของ D190 ในสแกนถัดไป ; ไม่รับ = คืนค่าเดิมใน 1 scan
                        await asyncio.sleep(0.25)
                        got = (await self._client(cfg).read(cfg["unit"], e["addr"], 1, self._FN_READ[e["area"]]))[0]
                        if got == cfg["valveInterlock"]:
                            break
                    if got != cfg["valveInterlock"]:
                        self._log(pid, f"PLC ไม่รับเงื่อนไขวาล์ว {cfg['valveInterlock']} (อ่านกลับได้ {got})", "warn")
                        self.state(pid)["valveRejected"] = got
                        if got in (0, 1, 2):
                            cfg = {**cfg, "valveInterlock": got}
                            await self._store(pid, cfg, "plc")
            except (ModbusError, ModbusException, OSError, asyncio.TimeoutError, RuntimeError) as exc:
                self._log(pid, f"เขียน PLC ไม่ได้: {exc}", "error")
        if chg("followChiller", "swapHours"):
            try:
                if chg("followChiller"):
                    await self._plc_write(pid, "follow", int(cfg["followChiller"]), "ปั๊ม AUTO ตามชิลเลอร์")
                if chg("swapHours"):
                    await self._plc_write(pid, "swap_h", cfg["swapHours"], "สลับปั๊มหลักทุก (ชม.)")
            except (ModbusError, ModbusException, OSError, asyncio.TimeoutError, RuntimeError) as exc:
                self._log(pid, f"เขียน PLC ไม่ได้: {exc}", "error")
        st = self.state(pid)
        if not cfg["enabled"]:
            st.update(diError=None, simulated=True)
        return cfg

    def pop_valve_rejected(self, pid: str) -> int | None:
        """ค่าที่ PLC คืนกลับหลังไม่รับเงื่อนไขวาล์วในการบันทึกล่าสุด (None = รับ / ไม่ได้เขียน)"""
        return self.state(pid).pop("valveRejected", None)

    async def _seq_readback(self, pid: str, cfg: dict) -> None:
        """อ่าน D187 กลับหลังเขียน — PLC ไม่รับ (LOCAL / ปั๊มเดิน) จะเขียนค่าเดิมกลับ"""
        e = cfg["plcMap"]["seq_fb"]
        v = (await self._client(cfg).read(cfg["unit"], e["addr"], 1, self._FN_READ.get(e["area"], 3)))[0]
        plc = self.state(pid)["plc"]
        plc["seqFb"] = 2 if v == 1 else 1
        if plc["seqFb"] != cfg["seqMode"]:
            self._log(pid, f"PLC ไม่รับลำดับเปิด/ปิดแบบ {cfg['seqMode']} (D187 = {v})", "warn")

    def any_running(self, pid: str) -> bool:
        di = self.state(pid)["di"]
        return di.get("p1_run") is True or di.get("p2_run") is True

    def seq_mode(self, pid: str) -> int:
        """ลำดับที่ใช้จริง: D187 ที่อ่านจาก PLC ; อ่านไม่ได้ / ยังไม่เชื่อมต่อ = ค่าที่ตั้งไว้"""
        cfg, st = self.config(pid), self.state(pid)
        fb = st["plc"].get("seqFb")
        if cfg["enabled"] and cfg["host"] and st["diAt"] and not st["diError"] and fb in (1, 2):
            return fb
        return cfg["seqMode"]

    def is_local(self, pid: str) -> bool:
        """ตู้อยู่ Local (อ่านจาก PLC) — ไม่ทราบ = False (ไม่บล็อก)"""
        return self.state(pid)["plc"].get("remote") is False

    def writes_active(self, pid: str) -> bool:
        cfg = self.config(pid)
        return REAL_WRITES_ALLOWED and cfg["enabled"] and not cfg["dryRun"] and bool(cfg["host"])

    def _log(self, pid: str, msg: str, level: str = "info", **extra: Any) -> None:
        st = self.state(pid)
        st["log"].append({"at": _now(), "level": level, "msg": msg, **extra})
        del st["log"][:-LOG_MAX]
        log.info("chiller-pumps %s: %s", pid, msg)

    def _chiller_on(self, pid: str) -> bool | None:
        lv = ingestor.latest_view("chiller", pid, time.time())
        if lv.get("stale"):
            return None  # ข้อมูลค้าง / สื่อสารขาด
        v = (lv.get("metrics") or {}).get("unit_on")
        return None if v is None else bool(v)

    # ------------------------------------------------------------ Modbus client
    def _client(self, cfg: dict) -> ModbusTcpClient:
        key = (cfg["host"], cfg["port"])
        c = self._clients.get(key)
        if c is None:
            c = self._clients[key] = ModbusTcpClient(cfg["host"], cfg["port"], float(cfg["timeoutSec"]))
        return c

    async def _poll_loop(self) -> None:
        last: dict[str, float] = {}
        while True:
            await asyncio.sleep(1)
            for pid, cfg in list(self._cfg.items()):
                if not cfg["enabled"] or not cfg["host"]:
                    continue
                if time.monotonic() - last.get(pid, 0) < cfg["pollSec"]:
                    continue
                last[pid] = time.monotonic()
                try:
                    await self._plc_cycle(pid, cfg)
                except Exception:  # noqa: BLE001
                    log.exception("chiller-pumps plc %s", pid)

    # ------------------------------------------------------------ PLC
    _FN_READ = {"coil": 1, "discrete": 2, "holding": 3, "input": 4}

    async def _plc_read_all(self, pid: str, cfg: dict) -> dict[str, int]:
        """อ่านสัญญาณ r ทั้งหมด — รวมเป็นช่วงต่อเนื่องต่อ area (ช่วงละไม่เกิน 60)"""
        base = plc_d_base(cfg)
        # ตารางขา I/O ของ PLC (ladder v12: D170–D185 ตายตัว อ่านอย่างเดียว) — รวมช่วงกับ D187–D228 ในการอ่านครั้งเดียว
        io_d = list(range(io_map_d0(cfg), io_map_d0(cfg) + 16))
        extra = {f"io:{d}": {"area": "holding", "addr": base + d, "bit": -1} for d in io_d}
        m = {**cfg["plcMap"], **extra}
        want = [k for k, d in PLC_SIGNALS.items() if d == "r"] + ["follow", "swap_h", "start_mode", "pulse_t"] + list(extra)
        by: dict[str, list[str]] = {}
        for k in want:
            by.setdefault(m[k]["area"], []).append(k)
        out: dict[str, int] = {}
        cl = self._client(cfg)
        for area, keys in by.items():
            keys.sort(key=lambda k: m[k]["addr"])
            i = 0
            while i < len(keys):
                a0 = m[keys[i]]["addr"]
                j = i
                while j + 1 < len(keys) and m[keys[j + 1]]["addr"] - a0 < 60:
                    j += 1
                regs = await cl.read(cfg["unit"], a0, m[keys[j]]["addr"] - a0 + 1, self._FN_READ[area])
                for k in keys[i:j + 1]:
                    v = int(regs[m[k]["addr"] - a0])
                    b = m[k]["bit"]
                    out[k] = (v >> b) & 1 if b >= 0 and area in ("holding", "input") else v
                i = j + 1
        return out

    async def _plc_write(self, pid: str, key: str, value: int, label: str) -> None:
        """เขียนสัญญาณ w หนึ่งตัว (เคารพ dry-run) — holding+bit = อ่าน-แก้บิต-เขียน"""
        cfg = self.config(pid)
        e = cfg["plcMap"][key]
        where = f"{e['area']} {e['addr']}" + (f".{e['bit']}" if e["bit"] >= 0 else "")
        if not self.writes_active(pid):
            if key != "web_hb":
                self._log(pid, f"[DRY-RUN] จะเขียน PLC {label} = {value} ({where})", "dry")
            return
        cl = self._client(cfg)
        if e["area"] == "coil":
            await cl.write_coil(cfg["unit"], e["addr"], 0xFF00 if value else 0)
        elif e["area"] == "holding":
            v = int(value) & 0xFFFF
            if e["bit"] >= 0:
                cur = (await cl.read(cfg["unit"], e["addr"], 1, 3))[0]
                v = (cur | (1 << e["bit"])) if value else (cur & ~(1 << e["bit"]))
            await cl.write_registers(cfg["unit"], e["addr"], [v & 0xFFFF])
        else:
            raise RuntimeError("read_only_area")
        if key != "web_hb":
            self._log(pid, f"เขียน PLC {label} = {value} ({where})")

    async def _plc_cycle(self, pid: str, cfg: dict) -> None:
        st = self.state(pid)
        try:
            v = await self._plc_read_all(pid, cfg)
        except (ModbusError, ModbusException, OSError, asyncio.TimeoutError) as exc:
            if st["diError"] != str(exc):
                self._log(pid, f"อ่าน PLC ไม่ได้: {exc}", "error")
            st["diError"] = str(exc)
            st["clkConn"] = False  # ต่อใหม่เมื่อไร → ตั้งนาฬิกาใหม่
            st["lastChillerSent"] = None  # PLC อาจดับไป (D102 ไม่คงค่า) → ซิงก์ใหม่
            st["hbPrev"], st["hbRun"] = None, 0
            self._relay_reset(pid, "plc_lost")
            return
        plc = st["plc"]
        was_stable = self.plc_ready(pid)
        self._hb_track(pid, v.get("plc_hb"))
        if was_stable and not self.plc_ready(pid):
            self._log(pid, f"heartbeat PLC เริ่มนับใหม่ (D200 = {v.get('plc_hb')}) — PLC เพิ่งเริ่มทำงาน: หยุดยึดค่า/เขียนค่าจนกว่าจะเดินต่อเนื่อง", "warn")
            st["clkConn"] = False
            st["lastChillerSent"] = None
        if v.get("plc_hb") != plc["hb"]:
            plc["hbAt"] = time.monotonic()
        rm = v.get("remote")
        if rm is not None and plc.get("remote") is not None and bool(rm) != plc["remote"]:
            self._log(pid, f"ตู้เปลี่ยนเป็น {'REMOTE' if rm else 'LOCAL'}", "warn")
        plc["remote"] = None if rm is None else bool(rm)
        plc.update(hb=v.get("plc_hb"), step=v.get("step"), alarm=v.get("alarm"),
                   modeFb={"1": "auto" if v.get("p1_mode_fb") else "manual", "2": "auto" if v.get("p2_mode_fb") else "manual"})
        self._io_update(pid, v)
        sf = v.get("seq_fb")
        plc["seqFb"] = None if sf is None else (2 if sf == 1 else 1)
        plc["delayLeft"] = v.get("delay_left")
        plc.update(seqStart=v.get("seq_start_fb"), seqStop=v.get("seq_stop_fb"), runOn=v.get("runon_fb"))
        cc = v.get("chiller_cmd_fb")
        plc["chillerCmd"] = None if cc is None else bool(cc)
        plc["sched"] = {"demand": v.get("sched_dem"), "slot": v.get("sched_slot"), "out": v.get("chiller_out"), "runOnLeft": v.get("runon_left")}
        if self.plc_ready(pid):
            await self._clock_check(pid, v)
        st["di"] = {k: bool(v[k]) for k in ("p1_run", "p1_ol", "p2_run", "p2_ol", "mv1", "mv2", "mv3")[: 4 + cfg["valves"]] if k in v}
        st.update(diAt=_now(), diError=None, simulated=False, dutyRunMin=v.get("duty_run_min"))
        if not self.plc_ready(pid):  # PLC เพิ่งเริ่ม / เพิ่งต่อได้: register อาจเป็น 0 ชั่วคราว → ส่งแค่ heartbeat
            self._relay_reset(pid, "plc_starting")
            try:
                st["webHb"] = (st["webHb"] + 1) % 65536
                await self._plc_write(pid, "web_hb", st["webHb"], "heartbeat")
            except (ModbusError, ModbusException, OSError, asyncio.TimeoutError, RuntimeError) as exc:
                self._log(pid, f"เขียน PLC ไม่ได้: {exc}", "error")
            return
        await self._adopt(pid, v)
        try:
            await self._relay(pid, cfg, v)
        except Exception:  # noqa: BLE001  ส่งต่อคำสั่งชิลเลอร์ผิดพลาด ไม่ควรหยุด heartbeat
            log.exception("chiller-pumps relay %s", pid)
        # เว็บ → PLC ทุกรอบ: heartbeat + สถานะชิลเลอร์ (PLC ใช้ทำลำดับ ถ้าไม่ได้ต่อสาย run ของชิลเลอร์เข้า PLC)
        try:
            st["webHb"] = (st["webHb"] + 1) % 65536
            await self._plc_write(pid, "web_hb", st["webHb"], "heartbeat")
            on = self._chiller_on(pid)
            if cfg["schedule"]["enabled"]:  # D114 = 1: ตารางเวลาเป็นตัวสั่ง ladder ไม่ใช้ D102 → ไม่ต้องเขียน
                st["lastChillerSent"] = None
            elif self.seq_mode(pid) == 2:  # แบบ 2: D102 = คำสั่งของผู้ใช้ (action chiller_cmd) — ไม่สะท้อนสถานะเดินของชิลเลอร์
                st["lastChillerSent"] = None
            elif not self.writes_active(pid):  # dry-run: ไม่นับว่าส่งแล้ว → ปิด dry-run เมื่อไรค่อยซิงก์จริง
                st["lastChillerSent"] = None
                if on is not None and on != st.get("chillerDry"):
                    await self._plc_write(pid, "chiller_on", int(on), "ชิลเลอร์ ON")
                    st["chillerDry"] = on
            elif on is not None and on != st.get("lastChillerSent"):
                if st.get("lastChillerSent") is None and self._chiller_sync_would_start(pid, v, on):
                    if not st.get("chillerHold"):
                        self._log(pid, "ยังไม่ส่งสถานะชิลเลอร์ ON (D102) ตอนซิงก์ เพราะจะทำให้ปั๊ม AUTO สตาร์ทเอง — กดเลือก AUTO อีกครั้งเพื่อให้เริ่ม", "warn")
                    st["chillerHold"] = True
                    return
                await self._plc_write(pid, "chiller_on", int(on), "ชิลเลอร์ ON")
                st["lastChillerSent"] = on
            st["chillerHold"] = st["chillerOk"] = False
        except (ModbusError, ModbusException, OSError, asyncio.TimeoutError, RuntimeError) as exc:
            self._log(pid, f"เขียน PLC ไม่ได้: {exc}", "error")

    # ------------------------------------------------------------ ส่งต่อคำสั่งชิลเลอร์ (server mode)
    def _relay_st(self, pid: str) -> dict:
        return self.state(pid).setdefault("relay", {"state": "off", "prev": None, "want": None, "why": None, "tries": 0, "lastWrite": 0.0,
                                                    "last": None, "alarm": False, "block": None, "blockAt": 0.0, "plcOut": None,
                                                    "chPrev": None, "hold": None, "holdUntil": 0.0, "syncOnAt": None, "lastSync": 0.0, "sync": None})

    def _relay_reset(self, pid: str, why: str) -> None:
        """PLC ขาดการติดต่อ / เพิ่งเริ่ม: ไม่แตะชิลเลอร์ ; ค่าแรกหลังพร้อม = สถานะตั้งต้น (ไม่สั่ง)"""
        r = self._relay_st(pid)
        if self.config(pid)["chillerStart"] != "server":
            r.update(state="off", prev=None, want=None)
            return
        if r["want"] is not None:
            self._log(pid, f"ยกเลิกการส่งคำสั่งชิลเลอร์ {'ON' if r['want'] else 'OFF'} ที่ค้างอยู่ — {'อ่าน PLC ไม่ได้' if why == 'plc_lost' else 'PLC เพิ่งเริ่มทำงาน'} (ไม่แตะชิลเลอร์)", "warn")
        r.update(state=why, prev=None, want=None, chPrev=None, syncOnAt=None)

    def hold_chiller(self, pid: str, on: bool) -> None:
        """คำสั่งชิลเลอร์จากเว็บ (D102) / relay (reg 0): ไม่ซิงก์ D102 จาก reg 0 จนกว่า reg 0 จะเป็นค่าที่สั่ง หรือครบเวลา"""
        r = self._relay_st(pid)
        wait = SYNC_HOLD_SEC + (self.config(pid)["seqStartDelaySec"] if on else 0)
        r.update(hold=int(on), holdUntil=time.monotonic() + wait)

    async def _sync_d102(self, pid: str, cpid: str, val: int, why: str) -> bool:
        """เขียน D102 = สถานะจริงของชิลเลอร์ + อ่านกลับ + audit "chiller-sync" ; True = เขียนสำเร็จ"""
        r = self._relay_st(pid)
        if not self.writes_active(pid):
            r["sync"] = {"at": _now(), "value": val, "result": "dry", "why": why}
            self._log(pid, f"dry-run: ไม่ซิงก์ D102 = {val} จากชิลเลอร์")
            return False
        if time.monotonic() - r["lastSync"] < SYNC_MIN_INTERVAL_SEC:
            return False
        r["lastSync"] = time.monotonic()
        cfg = self.config(pid)
        err, rb = None, None
        try:
            await self._plc_write(pid, "chiller_on", val, f"ซิงก์คำสั่งชิลเลอร์จากชิลเลอร์ ({why})")
            e = cfg["plcMap"]["chiller_cmd_fb"]
            await asyncio.sleep(0.25)
            rb = (await self._client(cfg).read(cfg["unit"], e["addr"], 1, self._FN_READ[e["area"]]))[0]
        except (ModbusError, ModbusException, OSError, asyncio.TimeoutError, RuntimeError) as exc:
            err = str(exc)
        ok = err is None and rb == val
        r["sync"] = {"at": _now(), "value": val, "result": "ok" if ok else "failed", "why": why, "readBack": rb, "error": err}
        await self._relay_audit(cpid, {"command": "plc_d102_sync", "key": "chiller_on", "value": val, "pumpControl": pid, "reason": why,
                                       "result": "sent" if err is None else "failed", "readBack": rb, "verified": ok, "error": err, "source": "chiller-sync"})
        txt = {"startup": "ชิลเลอร์ ON อยู่แต่คำสั่งใน PLC = OFF", "edge_on": "ชิลเลอร์ถูกเปิดจากที่อื่น", "edge_off": "ชิลเลอร์ถูกปิดจากที่อื่น"}.get(why, why)
        res = "สำเร็จ" if ok else "ไม่สำเร็จ (" + (err or f"อ่านกลับ {rb}") + ")"
        self._log(pid, f"ซิงก์จากชิลเลอร์: {txt} → D102 = {val} {res}"
                       + (" — PLC จะสตาร์ทปั๊ม" if val and ok else " — PLC จะหยุดปั๊มหลังหน่วงเวลา" if ok else ""), "warn" if ok else "error")
        if ok and val:
            r["syncOnAt"] = time.monotonic()
        return ok

    def _relay_view(self, pid: str) -> dict:
        r = self._relay_st(pid)
        return {k: r[k] for k in ("state", "want", "tries", "last", "alarm", "block", "plcOut", "sync")} | {"chillerPoint": self.config(pid)["chillerPoint"] or pid}

    async def _relay_target(self, cpid: str) -> tuple[str | None, dict | None]:
        """(เหตุผลที่สั่งไม่ได้, ข้อมูลเชื่อมต่อ) — ใช้เงื่อนไขเดียวกับปุ่มสั่งงานหน้าระบบชิลเลอร์"""
        ccfg = await repository.get_point("chiller", cpid)
        if ccfg is None:
            return "no_chiller", None
        if not (ccfg.get("control") or {}).get("enabled"):
            return "control_disabled", None
        dev = ccfg.get("modbus") or {}
        if ccfg.get("source") != "modbus" or not dev.get("host"):
            return "not_modbus", None
        for f in ccfg.get("fields") or []:
            reg = f.get("reg")
            if f.get("key") == "unit_on" and reg and int(reg.get("fn") or 3) == 3:
                unit = reg.get("unit")
                return None, {"host": dev["host"], "port": int(dev.get("port") or 502), "timeout": float(dev.get("timeoutSec") or 3),
                              "unit": int(unit if unit is not None else dev.get("unitId") or 0), "addr": int(reg["addr"]), "name": ccfg.get("name")}
        return "no_register", None

    async def _relay_audit(self, cpid: str, data: dict) -> None:
        sync = data.get("source") == "chiller-sync"
        try:
            await db.pool().execute(
                "INSERT INTO core.audit_logs (username, action, entity, entity_id, new_data) VALUES ($1, $2, $3, $4, $5)",
                "chiller-sync" if sync else "plc-relay", "chiller_command", "chiller", cpid, {"source": "PLC relay", **data},
            )
        except Exception:  # noqa: BLE001  บันทึก log ไม่ได้ ไม่ควรทำให้ผลคำสั่งหาย
            log.exception("chiller-pumps relay audit %s", cpid)

    async def _relay(self, pid: str, cfg: dict, v: dict) -> None:
        """server mode: ส่งต่อคำสั่ง Y005 (D216) ของ PLC → reg 0 ของชิลเลอร์ — เฉพาะแบบ 2 (D187 = 1), REMOTE, หลัง PLC พร้อม
        สั่งเฉพาะเมื่อ D216 เปลี่ยน ; ค่าแรก = สถานะตั้งต้น ยกเว้นกันปั๊มหยุด: D216 = 0 + ไม่มีปั๊มเดิน + ชิลเลอร์ ON → สั่ง OFF (ไม่สั่ง ON จากค่าแรกเด็ดขาด)"""
        r = self._relay_st(pid)
        if cfg["chillerStart"] != "server":
            r.update(state="off", prev=None, want=None)
            return
        cpid = cfg["chillerPoint"] or pid
        if time.monotonic() - r["blockAt"] >= RELAY_BLOCK_REFRESH_SEC:
            r["blockAt"] = time.monotonic()
            r["block"], _ = await self._relay_target(cpid)
        cur = v.get("chiller_out")
        if cur not in (0, 1):
            r.update(state="no_signal", prev=None, want=None, plcOut=None)
            return
        r["plcOut"] = cur
        if self.seq_mode(pid) != 2:  # แบบ 1: D216 = แค่อนุญาตรีโมต (เป็น 1 ตั้งแต่สแกนแรก) — ห้ามใช้สั่ง reg 0
            r.update(state="seq1", prev=None, want=None)
            return
        if self.state(pid)["plc"].get("remote") is False:
            if r["want"] is not None:
                self._log(pid, "ตู้เป็น LOCAL — ยกเลิกการส่งคำสั่งชิลเลอร์ที่ค้างอยู่", "warn")
            on = self._chiller_on(cpid)
            r.update(state="local", prev=cur, want=None, chPrev=None if on is None else int(on), syncOnAt=None)
            return
        prev, r["prev"] = r["prev"], cur
        on = self._chiller_on(cpid)
        now = time.monotonic()
        d102 = v.get("chiller_cmd_fb")
        sched = cfg["schedule"]["enabled"]  # D114 = 1: ตารางเวลาเป็นตัวสั่ง (ladder ไม่ใช้ D102) → ไม่ซิงก์
        pump = bool(v.get("p1_run") or v.get("p2_run"))
        # reg 0 เปลี่ยนเอง (ค่าสดทั้งสองรอบ ; อ่านไม่ได้ / ค่าค้าง / ค่าแรก ไม่นับ) → ซิงก์ D102
        chp, r["chPrev"] = r["chPrev"], (None if on is None else int(on))
        if r["hold"] is not None and (now > r["holdUntil"] or (on is not None and int(on) == r["hold"])):
            r["hold"] = None  # คำสั่งของเว็บ / relay ถึงค่าที่สั่งแล้ว หรือครบเวลา
            edge_ours = chp is not None and on is not None and int(on) != chp and now <= r["holdUntil"]
        else:
            edge_ours = r["hold"] is not None  # ยังมีคำสั่งค้าง → ไม่ซิงก์สวนคำสั่ง
        if prev is not None and chp is not None and on is not None and int(on) != chp and not edge_ours and not sched \
                and d102 in (0, 1) and d102 != int(on):
            await self._sync_d102(pid, cpid, int(on), "edge_on" if on else "edge_off")
        # หลังซิงก์ ON: รอปั๊มเดิน D188 + 60 วินาที ไม่งั้นกันปั๊มหยุด
        if r["syncOnAt"] is not None:
            grace = (v.get("seq_start_fb") if isinstance(v.get("seq_start_fb"), int) else cfg["seqStartDelaySec"]) + SYNC_GRACE_EXTRA_SEC
            if pump or cur == 1 or on is False:
                r["syncOnAt"] = None
            elif now - r["syncOnAt"] > grace:
                r["syncOnAt"] = None
                if on is True and r["want"] is None:
                    r.update(want=0, why="protect", tries=0)
                    self._log(pid, f"กันปั๊มหยุด: ซิงก์ D102 = 1 แล้วแต่ไม่มีปั๊มเดินภายใน {grace:.0f} วินาที"
                                   f"{' (ปิด ตามชิลเลอร์ D101 = 0 อยู่)' if not v.get('follow') else ''} → สั่งชิลเลอร์ OFF", "warn")
        if prev is None:
            if on is True and not sched and d102 == 0:
                self._log(pid, f"เริ่มส่งต่อคำสั่งชิลเลอร์: ชิลเลอร์ ON แต่คำสั่งใน PLC = OFF (D102 = 0) → ซิงก์ D102 = 1 ให้ PLC สตาร์ทปั๊ม")
                await self._sync_d102(pid, cpid, 1, "startup")
            elif cur == 0 and not pump and on is True and (sched or d102 != 1):
                r.update(want=0, why="protect", tries=0)
                self._log(pid, "กันปั๊มหยุด: PLC ไม่สั่งชิลเลอร์ (D216 = 0) และไม่มีปั๊มเดิน แต่ชิลเลอร์ยัง ON → สั่งชิลเลอร์ OFF", "warn")
            elif cur == 0 and not pump and on is True:
                r["syncOnAt"] = now  # D102 = 1 อยู่แล้ว: PLC กำลังจะสตาร์ทปั๊ม → รอก่อน
                self._log(pid, "เริ่มส่งต่อคำสั่งชิลเลอร์: ชิลเลอร์ ON, D102 = 1, ยังไม่มีปั๊มเดิน → รอปั๊มเดินก่อนใช้กฎกันปั๊มหยุด")
            elif on is False and d102 == 1 and not sched:
                self._log(pid, "เริ่มส่งต่อคำสั่งชิลเลอร์: ชิลเลอร์ OFF แต่ D102 = 1 — ไม่ซิงก์ตอนเริ่ม (อาจกำลังรอปั๊ม D188) ; ถ้าไม่ตั้งใจ กด OFF ที่หน้าระบบชิลเลอร์", "warn")
            else:
                self._log(pid, f"เริ่มส่งต่อคำสั่งชิลเลอร์จาก PLC (D216 = {cur}, ชิลเลอร์ {'—' if on is None else 'ON' if on else 'OFF'}) — ค่าแรกถือเป็นสถานะตั้งต้น ไม่สั่ง")
        elif cur != prev:
            r.update(want=cur, why="plc", tries=0)
            self._log(pid, f"PLC สั่งชิลเลอร์ {'ON' if cur else 'OFF'} (D216 {prev} → {cur}) → ส่งต่อให้ชิลเลอร์")
        if r["want"] is None:
            r["state"] = "blocked" if r["block"] else "ready"
            return
        want = r["want"]
        rec = {"command": "on" if want else "off", "key": "unit_on", "value": want, "pumpControl": pid, "plcOut": cur,
               "reason": "pump_loss_protection" if r["why"] == "protect" else "plc_y005", "before": {"unit_on": None if on is None else int(on)}}
        if on is not None and int(on) == want:
            r.update(want=None, state="ready", alarm=False, last={"at": _now(), "value": want, "result": "already", "why": r["why"]})
            self._log(pid, f"ชิลเลอร์ {'ON' if want else 'OFF'} อยู่แล้ว — ไม่ต้องสั่ง")
            return
        if not self.writes_active(pid):
            r.update(want=None, state="dry", last={"at": _now(), "value": want, "result": "dry", "why": r["why"]})
            self._log(pid, f"dry-run: ไม่ส่งคำสั่งชิลเลอร์ {'ON' if want else 'OFF'} จริง")
            return
        if time.monotonic() - r["lastWrite"] < RELAY_MIN_INTERVAL_SEC:
            r["state"] = "waiting"
            return
        block, tgt = await self._relay_target(cpid)
        r["block"], r["blockAt"] = block, time.monotonic()
        if block or tgt is None:
            r.update(want=None, state="blocked", last={"at": _now(), "value": want, "result": "blocked", "reason": block, "why": r["why"]})
            self._log(pid, f"ส่งคำสั่งชิลเลอร์ {'ON' if want else 'OFF'} ไม่ได้: {block}", "warn")
            await self._relay_audit(cpid, {**rec, "result": "blocked", "blockReason": block})
            return
        r["lastWrite"] = time.monotonic()
        r["tries"] += 1
        self.hold_chiller(pid, bool(want))  # reg 0 ที่เปลี่ยนจากคำสั่งนี้ ไม่ใช่การเปลี่ยนจากที่อื่น
        rec.update(register=tgt["addr"], unit=tgt["unit"], attempt=r["tries"], pointName=tgt["name"])
        client = poller.client(tgt["host"], tgt["port"], tgt["timeout"])
        err, rb = None, None
        try:
            await client.write_registers(tgt["unit"], tgt["addr"], [want])  # FC16, 1 register (เหมือนปุ่มหน้าระบบชิลเลอร์)
            await asyncio.sleep(RELAY_VERIFY_DELAY_SEC)
            rb = (await client.read(tgt["unit"], tgt["addr"], 1, 3))[0]
        except (ModbusError, ModbusException, OSError, asyncio.TimeoutError) as exc:
            err = str(exc)
        ok = err is None and rb == want
        await self._relay_audit(cpid, {**rec, "result": "sent" if err is None else "failed", "readBack": rb, "verified": ok, "error": err})
        if ok:
            r.update(want=None, state="ready", alarm=False, last={"at": _now(), "value": want, "result": "ok", "readBack": rb, "why": r["why"]})
            self._log(pid, f"สั่งชิลเลอร์ {'ON' if want else 'OFF'} สำเร็จ (reg {tgt['addr']} อ่านกลับ {rb})")
        elif r["tries"] >= RELAY_MAX_TRIES:
            r.update(want=None, state="failed", alarm=True, last={"at": _now(), "value": want, "result": "failed", "readBack": rb, "error": err, "why": r["why"]})
            self._log(pid, f"สั่งชิลเลอร์ไม่สำเร็จ: {'ON' if want else 'OFF'} ลอง {r['tries']} ครั้ง ({err or f'อ่านกลับได้ {rb}'})", "error")
        else:
            r["state"] = "retry"
            self._log(pid, f"สั่งชิลเลอร์ {'ON' if want else 'OFF'} ครั้งที่ {r['tries']} ไม่สำเร็จ ({err or f'อ่านกลับได้ {rb}'}) — ลองใหม่ใน {RELAY_MIN_INTERVAL_SEC:.0f} วินาที", "warn")

    def _hb_track(self, pid: str, hb: Any) -> None:
        """นับครั้งที่ D200 เพิ่มขึ้นติดกัน ; ลดลง (PLC เริ่มใหม่) / อ่านไม่ได้ = เริ่มนับใหม่ ; 65535 → 0 = นับต่อ"""
        st = self.state(pid)
        prev, run = st.get("hbPrev"), st.get("hbRun", 0)
        if not isinstance(hb, int) or prev is None:
            run = 0
        elif hb > prev or (prev > 65000 and hb < 1000):
            run += 1
        elif hb < prev:
            run = 0
        st["hbPrev"], st["hbRun"] = (hb if isinstance(hb, int) else None), run

    def plc_ready(self, pid: str) -> bool:
        """heartbeat PLC เดินต่อเนื่องแล้ว (ไม่ใช่ช่วงเพิ่งต่อได้ / PLC เพิ่งเริ่มทำงาน)"""
        return self.state(pid).get("hbRun", 0) >= PLC_HB_STABLE_READS

    def _chiller_sync_would_start(self, pid: str, v: dict, on: bool) -> bool:
        """ซิงก์ D102 ครั้งแรกหลังต่อ PLC / ปิด dry-run / restart api: True = จะทำให้ปั๊มที่หยุดอยู่สตาร์ทเอง
        (ผู้ใช้กดเลือก AUTO หรือเปิดตามชิลเลอร์เอง → chillerOk = อนุญาต)"""
        st = self.state(pid)
        if not on or v.get("chiller_cmd_fb") == 1 or st.get("chillerOk"):
            return False
        return bool(v.get("follow")) and bool(v.get("p1_mode_fb") or v.get("p2_mode_fb")) and not (v.get("p1_run") or v.get("p2_run"))

    async def _adopt(self, pid: str, v: dict) -> None:
        """เว็บยึดค่าที่อยู่ใน PLC จริง (ไม่เขียนทับ PLC) — ต้องอ่านได้ค่าเดิม 2 รอบติดกัน กันชนกับคำสั่งที่เพิ่งเขียน
        โหมดปั๊ม / ปั๊มหลัก: ตลอด ; ตามชิลเลอร์ / สลับปั๊ม / รูปแบบ START / pulse / ลำดับเปิด-ปิด: เฉพาะตอนเขียนจริงได้ (dry-run ยังตั้งค่าลองได้)"""
        cfg, st = self.config(pid), self.state(pid)
        new: dict[str, Any] = {}
        modes = {n: ("auto" if v[f"p{n}_mode_fb"] else "manual") for n in ("1", "2") if v.get(f"p{n}_mode_fb") is not None}
        if any(cfg["pumpModes"][n] != m for n, m in modes.items()):
            new["pumpModes"] = {**cfg["pumpModes"], **modes}
        if v.get("duty_fb") in (1, 2) and v["duty_fb"] != cfg["dutyPump"]:
            new["dutyPump"] = v["duty_fb"]
        if self.writes_active(pid):
            if v.get("follow") in (0, 1) and bool(v["follow"]) != cfg["followChiller"]:
                new["followChiller"] = bool(v["follow"])
            if v.get("swap_h") is not None and 0 <= v["swap_h"] <= 720 and v["swap_h"] != cfg["swapHours"]:
                new["swapHours"] = v["swap_h"]
            if v.get("start_mode") in (0, 1) and (v["start_mode"] == 1) != (cfg["startMode"] == "hold"):
                new["startMode"] = "hold" if v["start_mode"] else "pulse"
            if v.get("pulse_t") is not None and 3 <= v["pulse_t"] <= 50 and v["pulse_t"] != max(3, min(50, round(cfg["pulseMs"] / 100))):
                new["pulseMs"] = v["pulse_t"] * 100
            for key, sig, off, hi in (("seqMode", "seq_fb", 1, 2), ("seqStartDelaySec", "seq_start_fb", 0, 600), ("seqStopDelaySec", "seq_stop_fb", 0, 1800),
                                      ("valveInterlock", "valve_fb", 0, 2)):
                if v.get(sig) is not None and v[sig] + off <= hi and v[sig] + off != cfg[key]:
                    new[key] = v[sig] + off
        seen, st["adoptSeen"] = st.get("adoptSeen"), new
        if not new or seen != new:
            return
        st["adoptSeen"] = None
        old = {k: cfg[k] for k in new}
        await self._store(pid, normalize({**cfg, **new}), "plc")
        self._log(pid, f"ใช้ค่าจาก PLC: {new} (เดิม {old})", "warn")

    def mode_of(self, pid: str, n: int) -> str:
        """โหมดที่ PLC ใช้จริง (D205 / D208) ; ยังไม่ได้อ่าน = ค่าที่บันทึกไว้"""
        cfg, st = self.config(pid), self.state(pid)
        fb = st["plc"]["modeFb"].get(str(n))
        if fb and cfg["enabled"] and cfg["host"] and st["diAt"] and not st["diError"]:
            return fb
        return cfg["pumpModes"][str(n)]

    async def _mode_readback(self, pid: str, n: int, want: str) -> bool:
        """หลังเขียน D104 / D105: อ่านโหมดที่ PLC ใช้จริงกลับ (สูงสุด ~1 วินาที)"""
        cfg = self.config(pid)
        e = cfg["plcMap"][f"p{n}_mode_fb"]
        got = None
        for _ in range(4):
            await asyncio.sleep(0.25)
            x = (await self._client(cfg).read(cfg["unit"], e["addr"], 1, self._FN_READ[e["area"]]))[0]
            got = "auto" if ((x >> e["bit"]) & 1 if e["bit"] >= 0 and e["area"] in ("holding", "input") else x) else "manual"
            if got == want:
                break
        self.state(pid)["plc"]["modeFb"][str(n)] = got
        return got == want

    async def test_connection(self, inp: dict) -> dict:
        """ทดสอบการเชื่อมต่อด้วยค่าในฟอร์ม (ยังไม่บันทึก) — อ่านอย่างเดียว FC03 D200–D227 สองครั้ง ; ไม่แตะ config / state"""
        host = str(inp.get("host") or "").strip()[:100]
        port, unit, base = _int(inp.get("port"), 1, 65535, 0), _int(inp.get("unit"), 1, 247, 0), _int(inp.get("dBase"), 0, 65535 - 227, -1)
        res: dict[str, Any] = {"ok": False, "reason": None, "connectMs": None, "readMs": None, "hb": None, "hbMoving": None,
                               "remote": None, "alarm": None, "address": base + 200}
        if not host or not port or not unit or base < 0:
            return {**res, "reason": "bad_input"}
        cl = ModbusTcpClient(host, port, float(_int(inp.get("timeoutSec"), 1, 10, 3)))
        try:
            t = time.monotonic()
            try:
                await cl.connect()
            except ModbusError as exc:
                return {**res, "reason": "connect", "error": str(exc)}
            res["connectMs"] = round((time.monotonic() - t) * 1000)
            t = time.monotonic()
            a = await cl.read(unit, base + 200, 28, 3)
            res["readMs"] = round((time.monotonic() - t) * 1000)
            await asyncio.sleep(1.5)  # D200 +1 ทุก 1 วินาที
            b = await cl.read(unit, base + 200, 28, 3)
            res.update(ok=True, hb=b[0], hbMoving=a[0] != b[0], alarm=b[2], remote=bool(b[13]))
        except ModbusException as exc:
            res.update(reason="illegal_address" if exc.code == 2 else "exception", error=str(exc))
        except (ModbusError, OSError, asyncio.TimeoutError) as exc:
            res.update(reason="timeout" if "Timeout" in str(exc) else "bad_response", error=str(exc))
        finally:
            await cl.close()
        return res

    def _io_update(self, pid: str, v: dict) -> None:
        """state.plc.io: ขา X / Y ที่ PLC ใช้ (อ่านจาก D170–D185) ; valid = ค่าถูกต้องครบ (ไม่ซ้ำ / อยู่ใน X0–X17 / Y0–Y17)"""
        d0 = io_map_d0(self.config(pid))
        if f"io:{d0}" not in v:
            return
        at = lambda d: v.get(f"io:{d0 + d - IO_IN_D0}")  # noqa: E731
        io = {"in": {k: at(d) for k, d, _, _ in IO_IN}, "out": {k: at(d) for k, d, _, _ in IO_OUT}, "base": d0, "at": _now()}
        io["valid"] = not io_errors(io)
        self.state(pid)["plc"]["io"] = io

    async def _plc_write_d(self, pid: str, d: int, values: list[int], label: str) -> None:
        """เขียน D ต่อเนื่อง (FC16) — เคารพ dry-run"""
        cfg = self.config(pid)
        base = plc_d_base(cfg)
        where = f"D{d}" + (f"–D{d + len(values) - 1}" if len(values) > 1 else "") + f" (holding {base + d})"
        if not self.writes_active(pid):
            self._log(pid, f"[DRY-RUN] จะเขียน PLC {label} = {values} ({where})", "dry")
            return
        await self._client(cfg).write_registers(cfg["unit"], base + d, [int(x) & 0xFFFF for x in values])
        self._log(pid, f"เขียน PLC {label} = {values} ({where})")

    async def _plc_write_schedule(self, pid: str, sch: dict) -> None:
        slots: list[int] = []
        for s in sch["slots"]:
            slots += [s["days"] if s["enabled"] else 0, s["on"], s["off"], 0]
        await self._plc_write_d(pid, SCHED_RUNON_D, [sch["runOnMin"]], "ปั๊มเดินต่อหลังปิดชิลเลอร์ (นาที)")
        await self._plc_write_d(pid, SCHED_SLOT_D, slots, "ช่วงเวลา (วัน, ON, OFF, -) ×10")
        await self._plc_write_d(pid, SCHED_EN_D, [int(sch["enabled"])], "เปิดใช้ตารางเวลา")

    async def _clock_sync(self, pid: str, why: str) -> None:
        now = datetime.now(BKK)
        vals = [now.year, now.month, now.day, now.hour, now.minute, now.second, 0, (now.weekday() + 1) % 7]
        st = self.state(pid)
        await self._plc_write_d(pid, CLK_VALS_D, vals, "นาฬิกา")
        await self._plc_write_d(pid, CLK_SET_D, [1], f"ตั้งนาฬิกา PLC = {now:%Y-%m-%d %H:%M:%S} ({why})")
        st["clkSyncAt"] = time.monotonic()
        st["plc"]["clockSyncAt"] = _now()
        st["plc"]["clockSyncWhy"] = why

    async def _clock_check(self, pid: str, v: dict) -> None:
        """อ่านนาฬิกา PLC (D220–D227) ; sync เมื่อเพิ่งต่อได้ / ตี 3 ทุกวัน / เพี้ยนเกิน 30 วินาที (เว้นอย่างน้อย 5 นาที)"""
        st, plc = self.state(pid), self.state(pid)["plc"]
        now = datetime.now(BKK)
        try:
            pt = datetime(v["clk_y"], v["clk_mo"], v["clk_d"], v["clk_h"], v["clk_mi"], v["clk_s"], tzinfo=BKK)
            drift = round((pt - now).total_seconds())
            plc.update(clock=pt.strftime("%Y-%m-%dT%H:%M:%S"), clockDrift=drift)
        except (KeyError, TypeError, ValueError):
            pt, drift = None, None
            plc.update(clock=None, clockDrift=None)
        why = ""
        if not st.get("clkConn"):
            why = "เชื่อมต่อ PLC"
        elif now.hour == 3 and st.get("clkDay") != now.date().isoformat():
            why = "ประจำวัน 03:00"
        elif (drift is None or abs(drift) > CLOCK_DRIFT_SEC) and time.monotonic() - st.get("clkSyncAt", 0) > CLOCK_RESYNC_MIN_SEC:
            why = "นาฬิกาเพี้ยน" if drift is not None else "อ่านนาฬิกาไม่ได้"
        if not why:
            return
        st["clkConn"] = True
        if now.hour == 3:
            st["clkDay"] = now.date().isoformat()
        try:
            await self._clock_sync(pid, why)
            res = "dry_run" if not self.writes_active(pid) else "ok"
        except (ModbusError, ModbusException, OSError, asyncio.TimeoutError, RuntimeError) as exc:
            self._log(pid, f"ตั้งนาฬิกา PLC ไม่ได้: {exc}", "error")
            res = f"failed: {exc}"
        await self._audit_system(pid, {"command": "plc_clock_sync", "point": pid, "reason": why, "plcClock": plc.get("clock"),
                                       "driftSec": drift, "setTo": now.strftime("%Y-%m-%dT%H:%M:%S"), "result": res})

    async def _audit_system(self, pid: str, data: dict) -> None:
        """Audit Log ของงานอัตโนมัติ (ผู้ทำ = system) — 1 แถวต่อเหตุการณ์ ; ล้มเหลวไม่กระทบการทำงาน"""
        try:
            from app.db.models.audit_log_model import AuditLog
            from app.db.session import AsyncSessionLocal

            async with AsyncSessionLocal() as s:
                s.add(AuditLog(user_id=None, username="system", action="chiller_pump_command", entity="chiller", entity_id=pid,
                               new_data=data, ip_address=None, user_agent="utilities-api (auto)"))
                await s.commit()
        except Exception:  # noqa: BLE001
            log.exception("chiller-pumps audit %s", pid)

    def _plc_hb_stale(self, pid: str) -> bool | None:
        at = self.state(pid)["plc"]["hbAt"]
        return None if at is None else time.monotonic() - at > PLC_HB_STALE_SEC

    async def _plc_action(self, pid: str, act: str, body: dict, user: str) -> dict:
        cfg = self.config(pid)
        n = 2 if body.get("pump") == 2 else 1
        if act == "clock_sync":  # ตั้งนาฬิกาได้แม้อยู่ LOCAL
            try:
                await self._clock_sync(pid, f"สั่งจากเว็บ ({user})")
            except (ModbusError, ModbusException, OSError, asyncio.TimeoutError, RuntimeError) as exc:
                self._log(pid, f"ตั้งนาฬิกา PLC ไม่ได้: {exc}", "error")
                return {"ok": False, "reason": "write_failed", "error": str(exc)}
            return {"ok": True}
        if self.state(pid)["plc"].get("remote") is False:  # ตู้อยู่ Local → ไม่รับคำสั่งจากเว็บ
            return {"ok": False, "reason": "local_mode"}
        try:
            if act == "chiller_cmd":  # แบบ 2: สั่งชิลเลอร์ ON/OFF ผ่าน PLC (D102 → dry contact)
                if self.seq_mode(pid) != 2:
                    return {"ok": False, "reason": "seq_mode_1"}
                if cfg["schedule"]["enabled"]:
                    return {"ok": False, "reason": "schedule_active"}
                on = bool(body.get("on"))
                self.hold_chiller(pid, on)  # ชิลเลอร์ยังไม่เปลี่ยนทันที (รอปั๊ม / หน่วงเวลา) → ไม่ซิงก์ D102 สวนคำสั่งนี้
                await self._plc_write(pid, "chiller_on", int(on), f"สั่งชิลเลอร์ {'ON' if on else 'OFF'} (แบบ 2)")
                if self.state(pid)["simulated"]:
                    self.state(pid)["plc"]["chillerCmd"] = on
                warn = "" if cfg["followChiller"] else " — ระวัง: ปิด 'ปั๊มตามชิลเลอร์' (D101 = 0) อยู่"
                self._log(pid, f"สั่งชิลเลอร์ {'ON' if on else 'OFF'} ผ่าน PLC ({user}){warn}", "info" if not warn else "warn")
                return {"ok": True}
            if act == "io_map":  # ladder v12: ขา I/O ตายตัวใน PLC — เว็บไม่เขียน D170–D186 อีก
                return {"ok": False, "reason": "io_fixed"}
            if act == "schedule":
                if schedule_errors(body.get("schedule")):
                    return {"ok": False, "reason": "bad_schedule", "errors": schedule_errors(body.get("schedule"))}
                sch = normalize_schedule(body.get("schedule"))
                await self._plc_write_schedule(pid, sch)
                await self.save(pid, {**cfg, "schedule": sch}, user)
                self._log(pid, f"บันทึกตารางเวลาเปิด/ปิดชิลเลอร์ ({'เปิดใช้' if sch['enabled'] else 'ปิดใช้'}) ({user})")
                return {"ok": True}
            if act == "mode":
                mode = "auto" if body.get("mode") == "auto" else "manual"
                await self._plc_write(pid, f"p{n}_mode", 1 if mode == "auto" else 0, f"CHP-{n} โหมด {mode.upper()}")
                if self.writes_active(pid):
                    if not await self._mode_readback(pid, n, mode):
                        self._log(pid, f"PLC ไม่รับ CHP-{n} โหมด {mode.upper()} ({user})", "warn")
                        return {"ok": False, "reason": "mode_rejected"}
                    if mode == "auto" and self.state(pid).get("chillerHold"):
                        self.state(pid)["chillerOk"] = True
                cfg = self.config(pid)  # อาจเปลี่ยนระหว่างรอ PLC
                await self.save(pid, {**cfg, "pumpModes": {**cfg["pumpModes"], str(n): mode}}, user)
                self._log(pid, f"CHP-{n} เปลี่ยนเป็น {mode.upper()} ({user})")
            elif act == "duty":
                await self._plc_write(pid, "duty", n, f"ปั๊มหลัก CHP-{n}")
                await self.save(pid, {**cfg, "dutyPump": n}, user)
            elif act in ("pump_start", "pump_stop"):
                if self.mode_of(pid, n) == "auto":
                    return {"ok": False, "reason": "pump_auto"}
                on = act == "pump_start"
                await self._plc_write(pid, f"p{n}_{'start' if on else 'stop'}", 1, f"{'START' if on else 'STOP'} CHP-{n}")  # PLC รีเซ็ตเอง
                self._log(pid, f"MANUAL: {'START' if on else 'STOP'} CHP-{n} ({user})")
                if self.state(pid)["simulated"]:
                    self.state(pid)["di"][f"p{n}_run"] = on
            elif act == "reset":
                await self._plc_write(pid, "reset", 1, "รีเซ็ตสัญญาณเตือน")
            elif act == "swap_hours":
                h = _int(body.get("hours"), 0, 720, cfg["swapHours"])
                await self.save(pid, {**cfg, "swapHours": h}, user)  # save() เขียน D111
                self._log(pid, f"ตั้งสลับปั๊มหลักทุก {h} ชม. ({user})" if h else f"ปิดการสลับปั๊มหลักอัตโนมัติ ({user})")
            else:
                return {"ok": False, "reason": "unknown_action"}
        except (ModbusError, ModbusException, OSError, asyncio.TimeoutError, RuntimeError) as exc:
            self._log(pid, f"สั่ง PLC ไม่สำเร็จ: {exc}", "error")
            return {"ok": False, "reason": "write_failed", "error": str(exc)}
        return {"ok": True}

    # ------------------------------------------------------------ คำสั่งจากหน้าเว็บ
    async def action(self, pid: str, body: dict, user: str) -> dict:
        """คืน {ok, reason?} ; reason = key ของคำแปล chiller_pumps.blocked.* — PLC ทำลำดับ/interlock เอง เว็บแค่เขียนคำสั่ง"""
        if not self._ready:
            return {"ok": False, "reason": "not_ready"}
        cfg = self.config(pid)
        if self.writes_active(pid) and not self.plc_ready(pid):  # PLC เพิ่งเริ่ม / เพิ่งต่อได้ — รอให้ heartbeat เดินก่อน
            return {"ok": False, "reason": "plc_starting"}
        if REAL_WRITES_ALLOWED and not cfg["dryRun"] and not self.writes_active(pid):  # ปิดอ่านสถานะ / ไม่มี IP → อย่าทำเหมือนส่งแล้ว
            return {"ok": False, "reason": "plc_off"}
        return await self._plc_action(pid, str(body.get("action") or ""), body, user)


pumps = PumpControl()
