"""/api/utilities/chiller — สั่งงานชิลเลอร์จากหน้าเว็บ (หน้า "ระบบชิลเลอร์")

POST /chiller/{point_id}/command          body: {command: "on" | "off"}  หรือ  {command: "setpoint", key, value}
PUT  /chiller/{point_id}/control-enabled  body: {enabled}   เปิด/ปิดการสั่งงานระยะไกลของจุดนั้น (ค่าตั้งต้น = ปิด)

Carrier / TICA modular chiller (template tica_modular_chiller ใน app/utilities/modbus/templates.py)
- เขียนได้เฉพาะ FC16 ทีละ 1 register (FC06 เครื่องตอบ CRC ผิด) ; address / unit เอาจาก reg ของ field ในจุดนั้น (ต้องเป็น FC03)
- unit_on (reg 0): 1 = เปิด, 0 = ปิด ; setpoint (reg 5–8) เป็น °C จำนวนเต็ม (×1) ต้องอยู่ในช่วง SETPOINTS
- เขียนแล้วอ่านกลับ (FC03) เพื่อยืนยันว่าเครื่องรับค่า → verified

ความปลอดภัย
- ต้องมีสิทธิ์ chiller:control (ไม่ได้ให้ role ใดตั้งแต่ต้น — super admin ให้สิทธิ์ในหน้าตั้งค่าสิทธิ์)
  การเปิด/ปิดการสั่งงานระยะไกลต้องมี chiller:settings ด้วย
- จุดต้องเปิด control.enabled, อ่านผ่าน Modbus และมีข้อมูลล่าสุด (ไม่ขาดการสื่อสาร)
- setpoint น้ำเย็นออก (cooling) ต้องต่ำกว่า setpoint น้ำกลับ (cooling) ; heating เช่นเดียวกัน
- ทุกคำสั่ง (สำเร็จ / ถูกปฏิเสธ / ส่งไม่ได้) บันทึกใน Audit Log
"""
from __future__ import annotations

import asyncio
import time
from datetime import datetime, timezone

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.routes.auth import get_current_user, get_db
from app.core.audit_log import create_audit_log
from app.utilities.auth import User, current_user, ensure
from app.utilities.modbus.client import ModbusError, ModbusException
from app.utilities.modbus.poller import poller
from app.utilities.points import repository
from app.utilities.services.chiller_pumps import pumps
from app.utilities.services.ingest import ingestor

router = APIRouter(prefix="/chiller", tags=["chiller"])

DOMAIN = "chiller"
CONTROL_PERM = "chiller:control"
# key → (ต่ำสุด, สูงสุด) °C — ตรงกับ CHILLER_SETPOINTS ของ frontend (src/lib/chiller.ts)
SETPOINTS: dict[str, tuple[int, int]] = {
    "sp_cool_owt": (5, 20),
    "sp_cool_rwt": (8, 25),
    "sp_heat_owt": (30, 55),
    "sp_heat_rwt": (30, 55),
}
# คู่ (น้ำออก, น้ำกลับ): cooling น้ำออก < น้ำกลับ ; heating น้ำออก > น้ำกลับ
_PAIRS = {"sp_cool_owt": ("sp_cool_rwt", "lt"), "sp_cool_rwt": ("sp_cool_owt", "gt"),
          "sp_heat_owt": ("sp_heat_rwt", "gt"), "sp_heat_rwt": ("sp_heat_owt", "lt")}
# พารามิเตอร์หน้า Service (FC03) — key → (ต่ำสุด, สูงสุด, ยืนยันตำแหน่ง register แล้ว, ค่าใน register ต่อ 1 หน่วยที่แสดง)
# ตรงกับ CHILLER_SERVICE ของ frontend ; ยืนยัน = เปลี่ยนค่าที่ HMI แล้วค่าบนเว็บเปลี่ยนตาม → ตั้ง True ทั้ง 2 ฝั่ง (restart api)
# ยืนยันแล้ว 2026-12-15 17:01–17:11: 17, 19, 20, 21, 23, 30, 24 (Defrost Interval เป็นวินาที → × 60)
SERVICE: dict[str, tuple[int, int, bool, int]] = {
    "svc_elec_ambient": (0, 20, True, 1),  # เจ้าของตรวจที่ HMI 17:32
    "svc_amb_fin_diff": (5, 20, True, 1),
    "svc_owt_high": (40, 60, True, 1),
    "svc_defrost_end": (5, 25, True, 1),
    "svc_low_limit_21": (2, 10, True, 1),
    "svc_defrost_start": (-10, 5, True, 1),
    "svc_defrost_interval": (20, 90, True, 60),
    "svc_low_limit_30": (2, 10, True, 1),
}
# ค่าแบบตัวเลือก (ยืนยันที่ HMI 17:19–17:26) — key → ค่าที่ยอมรับเท่านั้น ; เข้ารหัส/ถอดรหัสด้วย _encode / _decode
CHOICES: dict[str, tuple[int, ...]] = {
    "svc_control_basis": (0, 1),  # reg 13: 0 = Inlet Water (คุมตามน้ำกลับ), 1 = Outlet Water (คุมตามน้ำออก)
    "svc_power_memory": (0, 1),  # reg 12: 0 = Disable, 1 = Enable
    "svc_rwt_owt_diff": (5, 10),  # reg 39 ไบต์สูง: 0 = 5 °C, 1 = 10 °C (ไบต์ต่ำต้องคงเดิม → อ่านก่อนเขียน)
}
_HIGH_BYTE = {"svc_rwt_owt_diff": {5: 0, 10: 1}}


def _encode(key: str, value: int, current: int | None) -> int:
    """ค่าที่จะเขียนลง register ; key ที่อยู่ในไบต์สูงต้องให้ค่าปัจจุบันของ register (คงไบต์ต่ำไว้)"""
    if key in _HIGH_BYTE:
        assert current is not None
        return (current & 0x00FF) | (_HIGH_BYTE[key][value] << 8)
    return value * (SERVICE[key][3] if key in SERVICE else 1)


def _decode(key: str, raw: int) -> int | None:
    """ค่าจาก register → ค่าที่แสดง (None = อ่านไม่ออก)"""
    if key in _HIGH_BYTE:
        hb = (raw >> 8) & 0xFF
        return next((v for v, b in _HIGH_BYTE[key].items() if b == hb), None)
    v = raw - 0x10000 if raw >= 0x8000 else raw
    f = SERVICE[key][3] if key in SERVICE else 1
    return v // f if v % f == 0 else None
MIN_INTERVAL_SEC = 5.0
VERIFY_DELAY_SEC = 0.5
_last_cmd: dict[str, float] = {}


def _target(cfg: dict, key: str) -> tuple[int, int] | None:
    """(unit, address) ของ field ที่เขียนได้ (Holding register, FC03) หรือ None"""
    for f in cfg.get("fields") or []:
        r = f.get("reg")
        if f.get("key") == key and r and int(r.get("fn") or 3) == 3:
            unit = r.get("unit")
            return int(unit if unit is not None else (cfg.get("modbus") or {}).get("unitId") or 0), int(r["addr"])
    return None


def parse_command(body: dict) -> tuple[str, str, int] | str:
    """→ (command, field key, ค่าที่จะเขียน) หรือ เหตุผลที่ไม่รับ (key ของคำแปล chiller.blocked.*)"""
    command = str(body.get("command") or "")
    if command in ("on", "off"):
        return command, "unit_on", 1 if command == "on" else 0
    if command != "setpoint":
        return "unknown_command"
    key = str(body.get("key") or "")
    if key not in SETPOINTS and key not in SERVICE and key not in CHOICES:
        return "unknown_setpoint"
    if key in SERVICE and not SERVICE[key][2]:
        return "not_verified"
    v = body.get("value")
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v != int(v):
        return "value_invalid"
    if key in CHOICES:
        return (command, key, int(v)) if int(v) in CHOICES[key] else "out_of_range"
    lo, hi = SETPOINTS[key] if key in SETPOINTS else SERVICE[key][:2]
    if not lo <= int(v) <= hi:
        return "out_of_range"
    return command, key, int(v)


def check_command(cfg: dict, latest: dict, key: str, value: int) -> str | None:
    """เหตุผลที่สั่งไม่ได้ หรือ None = สั่งได้"""
    if not (cfg.get("control") or {}).get("enabled"):
        return "control_disabled"
    dev = cfg.get("modbus") or {}
    if cfg.get("source") != "modbus" or not dev.get("host"):
        return "not_modbus"
    if _target(cfg, key) is None:
        return "no_register"
    if not latest.get("at") or latest.get("stale"):
        return "no_data"
    pair = _PAIRS.get(key)
    if pair:
        other = (latest.get("metrics") or {}).get(pair[0])
        if other is not None and ((pair[1] == "lt" and value >= other) or (pair[1] == "gt" and value <= other)):
            return "setpoint_order"
    return None


async def _audit(db: AsyncSession, request: Request, raw_user, pid: str, data: dict) -> None:
    try:
        await create_audit_log(db, request, raw_user, action="chiller_command", entity="chiller", entity_id=pid, new_data=data)
        await db.commit()
    except Exception:  # บันทึก log ไม่ได้ ไม่ควรทำให้ผลคำสั่งหาย
        await db.rollback()


@router.post("/{point_id}/command")
async def send_command(
    point_id: str,
    request: Request,
    body: dict = Body(...),
    user: User = Depends(current_user),
    raw_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    ensure(user, CONTROL_PERM)
    cfg = await repository.get_point(DOMAIN, point_id)
    if cfg is None:
        raise HTTPException(404, "point not found")
    latest = ingestor.latest_view(DOMAIN, point_id, datetime.now(timezone.utc).timestamp())
    m = latest.get("metrics") or {}
    parsed = parse_command(body)
    record: dict = {
        "command": str(body.get("command") or ""),
        "key": body.get("key"),
        "value": body.get("value"),
        "point": point_id,
        "pointName": cfg.get("name"),
        "before": {k: m.get(k) for k in ("unit_on", "mode", *SETPOINTS, *SERVICE, *CHOICES, "total_iwt_c", "total_owt_c")},
    }
    reason = parsed if isinstance(parsed, str) else check_command(cfg, latest, parsed[1], parsed[2])
    # ลำดับแบบ 2 (D187 = 1): เปิด/ปิดชิลเลอร์ต้องผ่าน PLC (D102) เท่านั้น — ห้ามเขียน reg 0 ตรง
    if not isinstance(parsed, str) and parsed[1] == "unit_on" and pumps.seq_mode(point_id) == 2:
        reason = "use_plc"
    now = time.monotonic()
    if reason is None and now - _last_cmd.get(point_id, 0) < MIN_INTERVAL_SEC:
        reason = "too_fast"
    if reason is not None:
        await _audit(db, request, raw_user, point_id, {**record, "result": "blocked", "reason": reason})
        raise HTTPException(409, detail={"reason": reason})
    assert not isinstance(parsed, str)
    command, key, value = parsed
    unit, addr = _target(cfg, key)  # type: ignore[misc]
    record.update(key=key, value=value, register=addr, unit=unit)
    dev = cfg["modbus"]
    client = poller.client(dev["host"], int(dev.get("port") or 502), float(dev.get("timeoutSec") or 3))
    _last_cmd[point_id] = now
    try:
        current = None
        if key in _HIGH_BYTE:  # อ่านค่าปัจจุบันก่อน เพื่อคงไบต์ต่ำไว้
            current = (await client.read(unit, addr, 1, 3))[0]
            record["rawBefore"] = current
            if (current >> 8) & 0xFF not in _HIGH_BYTE[key].values():
                await _audit(db, request, raw_user, point_id, {**record, "result": "blocked", "reason": "register_unexpected"})
                raise HTTPException(409, detail={"reason": "register_unexpected"})
        raw_value = _encode(key, value, current)  # เช่น Defrost Interval: นาที → วินาที
        record["raw"] = raw_value
        await client.write_registers(unit, addr, [raw_value])  # FC16, 1 register
    except (ModbusError, ModbusException) as exc:
        await _audit(db, request, raw_user, point_id, {**record, "result": "failed", "error": str(exc)})
        raise HTTPException(502, detail={"reason": "write_failed", "error": str(exc)})
    read_back: int | None = None
    try:
        await asyncio.sleep(VERIFY_DELAY_SEC)
        read_back = _decode(key, (await client.read(unit, addr, 1, 3))[0])
    except (ModbusError, ModbusException):
        read_back = None
    verified = read_back == value
    await _audit(db, request, raw_user, point_id, {**record, "result": "sent", "readBack": read_back, "verified": verified})
    return {"ok": True, "command": command, "key": key, "value": value, "readBack": read_back, "verified": verified}


@router.put("/{point_id}/control-enabled")
async def set_control_enabled(
    point_id: str,
    request: Request,
    body: dict = Body(...),
    user: User = Depends(current_user),
    raw_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    ensure(user, CONTROL_PERM)
    ensure(user, "chiller:settings")
    enabled = body.get("enabled") is True
    cfg = await repository.get_point(DOMAIN, point_id)
    if cfg is None:
        raise HTTPException(404, "point not found")
    old = bool((cfg.get("control") or {}).get("enabled"))
    saved = await repository.upsert(DOMAIN, {**cfg, "control": {"enabled": enabled}}, user.username)
    await ingestor.resync()
    await _audit(db, request, raw_user, point_id, {"command": "control_enabled", "point": point_id, "from": old, "to": enabled, "result": "saved"})
    return {"ok": True, "enabled": bool((saved.get("control") or {}).get("enabled"))}
