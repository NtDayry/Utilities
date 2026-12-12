"""/api/utilities/generator — สั่งงานเครื่องปั่นไฟจากหน้าเว็บ (หน้า "ระบบเครื่องปั่นไฟและ ATS")

POST /generator/{point_id}/command          body: {command}   สั่งคอนโทรลเลอร์ Deep Sea (GenComm) ของจุดชนิด generator
POST /generator/ats/{point_id}/command      body: {command}   สั่ง ABB ATS022 ของจุดชนิด ats (register 0 ตาม 1SDH001337R0001)
PUT  /generator/{point_id}/control-enabled  body: {enabled}   เปิด/ปิดการสั่งงานระยะไกลของจุดนั้น (generator / ats ; ค่าตั้งต้น = ปิด)

ความปลอดภัย
- ต้องมีสิทธิ์ electrical:control (ไม่ได้ให้ role ใดตั้งแต่ต้น — super admin ให้สิทธิ์ในหน้าตั้งค่าสิทธิ์)
  การเปิด/ปิดการสั่งงานระยะไกลต้องมี electrical:settings ด้วย
- จุดต้องเปิด control.enabled, อ่านผ่าน Modbus และมีข้อมูลล่าสุด (ไม่ขาดการสื่อสาร) — สั่งตามค่าที่ไม่เห็นจริงไม่ได้
- start: คอนโทรลเลอร์ต้องอยู่ในโหมด Manual และไม่มี Shutdown / Electrical trip ค้าง
- stop: ห้ามเมื่อไฟหลักดับและเครื่องกำลังจ่ายโหลด (จะทำให้ไฟดับทั้งโรงงาน)
- ทุกคำสั่ง (สำเร็จ / ถูกปฏิเสธ / ส่งไม่ได้) บันทึกใน Audit Log: ใคร สั่งอะไร จุดไหน เมื่อไร ผลเป็นอย่างไร

ATS022 (ต้องตั้งเครื่องเป็นโหมด Remote ที่หน้าเครื่อง)
- ปิด CB ได้เมื่อ CB อีกตัวเปิดอยู่ และสายฝั่งนั้นปกติ (กันจ่ายไฟสองแหล่งพร้อมกัน / ปิดเข้าสายที่ไม่มีไฟ)
- ห้ามสั่งดับเครื่องปั่นไฟเมื่อ CB2 ปิดอยู่ (เครื่องกำลังจ่ายโหลด)

GenComm: เขียน system control key ที่ page 16 offset 8 (4104) พร้อม ones' complement ที่ 4105 ด้วย FC16 ในคำขอเดียว
"""
from __future__ import annotations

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
from app.utilities.services.gen_events import list_events
from app.utilities.services.ingest import ingestor

router = APIRouter(prefix="/generator", tags=["generator"])

CONTROL_PERM = "electrical:control"
# GenComm system control keys (35700 + function)
DSE_KEYS: dict[str, int] = {
    "stop": 35700,
    "auto": 35701,
    "manual": 35702,
    "start": 35705,
    "reset": 35734,
}
DSE_KEY_ADDR = 16 * 256 + 8  # 4104 (+ 4105 = ones' complement)
# ATS022: register 0 = Command (FC06/FC16)
ATS_CMDS: dict[str, int] = {
    "reset": 1,
    "cb1_open": 7,
    "cb1_close": 8,
    "cb2_open": 14,
    "cb2_close": 15,
    "gen_start": 30,
    "gen_stop": 31,
}
ATS_CMD_ADDR = 0
MODE_MANUAL = 2
MIN_INTERVAL_SEC = 5.0
_last_cmd: dict[str, float] = {}


def _unit_of(cfg: dict) -> int:
    for f in cfg.get("fields") or []:
        if f.get("key") == "control_mode" and f.get("reg"):
            return int(f["reg"].get("unit", 0))
    return int((cfg.get("modbus") or {}).get("unitId") or 0)


def _on(m: dict, key: str) -> bool:
    v = m.get(key)
    return v is not None and v >= 0.5


def check_command(cfg: dict, latest: dict, command: str) -> str | None:
    """เหตุผลที่สั่งไม่ได้ (key ของคำแปล generator.blocked.*) หรือ None = สั่งได้"""
    if command not in DSE_KEYS:
        return "unknown_command"
    if cfg.get("type") != "generator":
        return "not_generator"
    if not (cfg.get("control") or {}).get("enabled"):
        return "control_disabled"
    dev = cfg.get("modbus") or {}
    if cfg.get("source") != "modbus" or not dev.get("host"):
        return "not_modbus"
    if not latest.get("at") or latest.get("stale"):
        return "no_data"
    m = latest.get("metrics") or {}
    if command == "start":
        if m.get("control_mode") is None or int(m["control_mode"]) != MODE_MANUAL:
            return "need_manual"
        if _on(m, "gen_fault") or _on(m, "gen_trip"):
            return "alarm_active"
    if command == "stop":
        mains = m.get("mains_v")
        if _on(m, "running") and mains is not None and mains < 100:
            return "mains_down"
    return None


def _closed(m: dict, key: str) -> bool:
    """bitfield สถานะ CB ของ ATS022: b0 = ปิดอยู่"""
    v = m.get(key)
    return v is not None and int(v) & 1 == 1


def check_ats_command(cfg: dict, latest: dict, command: str) -> str | None:
    """เหตุผลที่สั่ง ATS ไม่ได้ (key ของคำแปล generator_page.blocked.*) หรือ None = สั่งได้"""
    if command not in ATS_CMDS:
        return "unknown_command"
    if cfg.get("type") != "ats":
        return "not_ats"
    if not (cfg.get("control") or {}).get("enabled"):
        return "control_disabled"
    dev = cfg.get("modbus") or {}
    if cfg.get("source") != "modbus" or not dev.get("host"):
        return "not_modbus"
    if not latest.get("at") or latest.get("stale"):
        return "no_data"
    m = latest.get("metrics") or {}
    if command == "cb1_close":
        if _closed(m, "cb2_state"):
            return "other_cb_closed"
        if m.get("ln1_state") is None or int(m["ln1_state"]) != 0:
            return "line_not_ok"
    if command == "cb2_close":
        if _closed(m, "cb1_state"):
            return "other_cb_closed"
        if m.get("ln2_state") is None or int(m["ln2_state"]) != 0:
            return "line_not_ok"
    if command == "gen_stop" and _closed(m, "cb2_state"):
        return "gen_feeding"
    return None


async def _audit(db: AsyncSession, request: Request, raw_user, pid: str, data: dict, entity: str = "generator") -> None:
    try:
        await create_audit_log(db, request, raw_user, action="generator_command", entity=entity, entity_id=pid, new_data=data)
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
    command = str(body.get("command") or "")
    cfg = await repository.get_point("electrical", point_id)
    if cfg is None:
        raise HTTPException(404, "point not found")
    latest = ingestor.latest_view("electrical", point_id, datetime.now(timezone.utc).timestamp())
    m = latest.get("metrics") or {}
    record = {
        "command": command,
        "point": point_id,
        "pointName": cfg.get("name"),
        "before": {k: m.get(k) for k in ("control_mode", "running", "kw", "mains_v", "gen_fault", "gen_trip")},
    }
    reason = check_command(cfg, latest, command)
    now = time.monotonic()
    if reason is None and now - _last_cmd.get(point_id, 0) < MIN_INTERVAL_SEC:
        reason = "too_fast"
    if reason is not None:
        await _audit(db, request, raw_user, point_id, {**record, "result": "blocked", "reason": reason})
        raise HTTPException(409, detail={"reason": reason})
    dev = cfg["modbus"]
    key = DSE_KEYS[command]
    client = poller.client(dev["host"], int(dev.get("port") or 502), float(dev.get("timeoutSec") or 3))
    _last_cmd[point_id] = now
    try:
        await client.write_registers(_unit_of(cfg), DSE_KEY_ADDR, [key, (~key) & 0xFFFF])
    except (ModbusError, ModbusException) as exc:
        await _audit(db, request, raw_user, point_id, {**record, "result": "failed", "error": str(exc)})
        raise HTTPException(502, detail={"reason": "write_failed", "error": str(exc)})
    await _audit(db, request, raw_user, point_id, {**record, "result": "sent"})
    return {"ok": True, "command": command}


@router.post("/ats/{point_id}/command")
async def send_ats_command(
    point_id: str,
    request: Request,
    body: dict = Body(...),
    user: User = Depends(current_user),
    raw_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    ensure(user, CONTROL_PERM)
    command = str(body.get("command") or "")
    cfg = await repository.get_point("electrical", point_id)
    if cfg is None:
        raise HTTPException(404, "point not found")
    latest = ingestor.latest_view("electrical", point_id, datetime.now(timezone.utc).timestamp())
    m = latest.get("metrics") or {}
    record = {
        "command": f"ats_{command}",
        "point": point_id,
        "pointName": cfg.get("name"),
        "before": {k: m.get(k) for k in ("ln1_state", "ln2_state", "ats_switch", "cb1_state", "cb2_state", "ats_gen", "ats_alarm")},
    }
    reason = check_ats_command(cfg, latest, command)
    now = time.monotonic()
    if reason is None and now - _last_cmd.get(point_id, 0) < MIN_INTERVAL_SEC:
        reason = "too_fast"
    if reason is not None:
        await _audit(db, request, raw_user, point_id, {**record, "result": "blocked", "reason": reason}, "ats")
        raise HTTPException(409, detail={"reason": reason})
    dev = cfg["modbus"]
    client = poller.client(dev["host"], int(dev.get("port") or 502), float(dev.get("timeoutSec") or 3))
    _last_cmd[point_id] = now
    try:
        await client.write_registers(int(dev.get("unitId") or 0), ATS_CMD_ADDR, [ATS_CMDS[command]])
    except (ModbusError, ModbusException) as exc:
        await _audit(db, request, raw_user, point_id, {**record, "result": "failed", "error": str(exc)}, "ats")
        raise HTTPException(502, detail={"reason": "write_failed", "error": str(exc)})
    await _audit(db, request, raw_user, point_id, {**record, "result": "sent"}, "ats")
    return {"ok": True, "command": command}


@router.get("/{point_id}/events")
async def generator_events(
    point_id: str,
    start: datetime | None = None,
    stop: datetime | None = None,
    limit: int = 1000,
    _: User = Depends(current_user),
) -> list[dict]:
    """บันทึกเหตุการณ์ของเครื่องปั่นไฟ (ใหม่ → เก่า) — แยกจากค่าที่วัดได้ ดู services/gen_events.py"""
    return await list_events(point_id, start, stop, max(1, min(5000, limit)))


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
    ensure(user, "electrical:settings")
    enabled = body.get("enabled") is True
    cfg = await repository.get_point("electrical", point_id)
    if cfg is None:
        raise HTTPException(404, "point not found")
    if cfg.get("type") not in ("generator", "ats"):
        raise HTTPException(422, detail={"reason": "not_generator"})
    old = bool((cfg.get("control") or {}).get("enabled"))
    saved = await repository.upsert("electrical", {**cfg, "control": {"enabled": enabled}}, user.username)
    await ingestor.resync()
    await _audit(db, request, raw_user, point_id, {"command": "control_enabled", "point": point_id, "from": old, "to": enabled, "result": "saved"})
    return {"ok": True, "enabled": bool((saved.get("control") or {}).get("enabled"))}
