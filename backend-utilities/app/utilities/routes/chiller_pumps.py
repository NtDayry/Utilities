"""/api/utilities/chiller/{point_id}/pumps — ระบบปั๊มน้ำเย็น (CHP-1/2 + วาล์ว MV-CH) ผ่าน Waveshare Modbus RTU Relay (D)

GET    …/pumps          config + สถานะ (DI / ลำดับ AUTO / log)          สิทธิ์ chiller:view
PUT    …/pumps/config   บันทึก config (gateway, channel, เวลา)           สิทธิ์ chiller:settings + chiller:control
POST   …/pumps/action   {action: start|stop|abort|mode|duty|pump_start|pump_stop, pump?, mode?}  (mode = ต่อปั๊ม)   สิทธิ์ chiller:control
ทุกคำสั่งบันทึก Audit Log ; ตอนนี้ dry-run บังคับ (REAL_WRITES_ALLOWED = False ใน services/chiller_pumps.py)
"""
from __future__ import annotations

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.routes.auth import get_current_user, get_db
from app.core.audit_log import create_audit_log
from app.utilities.auth import User, current_user, ensure
from app.utilities.points import repository
from app.utilities.services.chiller_pumps import pumps

router = APIRouter(prefix="/chiller", tags=["chiller"])


async def _audit(db: AsyncSession, request: Request, raw_user, pid: str, data: dict) -> None:
    try:
        await create_audit_log(db, request, raw_user, action="chiller_pump_command", entity="chiller", entity_id=pid, new_data=data)
        await db.commit()
    except Exception:  # บันทึก log ไม่ได้ ไม่ควรทำให้ผลคำสั่งหาย
        await db.rollback()


async def _point(pid: str) -> dict:
    cfg = await repository.get_point("chiller", pid)
    if cfg is None:
        raise HTTPException(404, "point not found")
    return cfg


@router.get("/{point_id}/pumps")
async def get_pumps(point_id: str, user: User = Depends(current_user)) -> dict:
    ensure(user, "chiller:view", "chiller:control", "chiller:settings")
    await _point(point_id)
    return pumps.view(point_id)


@router.put("/{point_id}/pumps/config")
async def put_config(
    point_id: str,
    request: Request,
    body: dict = Body(...),
    user: User = Depends(current_user),
    raw_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    ensure(user, "chiller:settings")
    ensure(user, "chiller:control")
    await _point(point_id)
    old = pumps.config(point_id)
    if body.get("startMode", old["startMode"]) != old["startMode"] or body.get("seqMode", old["seqMode"]) != old["seqMode"] \
            or body.get("valveInterlock", old["valveInterlock"]) != old["valveInterlock"]:  # D112: ห้ามเปลี่ยนตอน LOCAL / ตอนปั๊มเดิน (ladder ไม่ปลด output ค้าง)
        why = "local_mode" if pumps.is_local(point_id) else "pump_running" if pumps.any_running(point_id) else None
        if why:
            await _audit(db, request, raw_user, point_id, {"command": "pump_config", "point": point_id, "result": "blocked", "reason": why})
            raise HTTPException(409, detail={"reason": why})
    keep = {"pumpModes": old["pumpModes"], "dutyPump": old["dutyPump"], "swapHours": old["swapHours"], "schedule": old["schedule"], "ioMap": old["ioMap"]}  # เปลี่ยนผ่าน action เท่านั้น
    pumps.pop_valve_rejected(point_id)
    saved = await pumps.save(point_id, {**body, **keep}, user.username)
    rej = pumps.pop_valve_rejected(point_id)
    await _audit(db, request, raw_user, point_id, {"command": "pump_config", "point": point_id, "from": old, "to": saved,
                                                   "result": "saved" if rej is None else "valve_rejected", "plcValue": rej})
    if rej is not None:  # ค่าอื่นบันทึกแล้ว ; เงื่อนไขวาล์วกลับเป็นค่าของ PLC
        raise HTTPException(409, detail={"reason": "valve_rejected", "plcValue": rej})
    return pumps.view(point_id)


@router.post("/{point_id}/pumps/test")
async def post_test(point_id: str, body: dict = Body(...), user: User = Depends(current_user)) -> dict:
    """ทดสอบการเชื่อมต่อ PLC ด้วยค่าในฟอร์ม (ยังไม่บันทึก) — อ่านอย่างเดียว (FC03)"""
    ensure(user, "chiller:settings")
    ensure(user, "chiller:control")
    await _point(point_id)
    return await pumps.test_connection(body)


@router.post("/{point_id}/pumps/action")
async def post_action(
    point_id: str,
    request: Request,
    body: dict = Body(...),
    user: User = Depends(current_user),
    raw_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    ensure(user, "chiller:control")
    await _point(point_id)
    res = await pumps.action(point_id, body, user.username)
    record = {"command": str(body.get("action") or ""), "pump": body.get("pump"), "mode": body.get("mode"), "hours": body.get("hours"), "on": body.get("on"), "schedule": body.get("schedule"), "ioMap": body.get("ioMap"), "point": point_id,
              "dryRun": not pumps.writes_active(point_id), "result": "accepted" if res.get("ok") else "blocked", "reason": res.get("reason"), "ioResult": res.get("ioResult"), "errors": res.get("errors")}
    await _audit(db, request, raw_user, point_id, record)
    if not res.get("ok"):
        raise HTTPException(409, detail={"reason": res.get("reason"), "error": res.get("error")})
    return pumps.view(point_id)
