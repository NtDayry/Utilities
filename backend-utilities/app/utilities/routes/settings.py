"""/api/utilities/settings — การตั้งค่าส่วนกลางที่เดิมเก็บใน localStorage ของแต่ละเบราว์เซอร์

ทุกเครื่องเห็นค่าเดียวกัน: อ่าน = ผู้ใช้ที่ login ; แก้ = ตามสิทธิ์ของ key (EDIT_PERMS)
"""
import json

from fastapi import APIRouter, Body, Depends, HTTPException

from app.utilities.auth import User, current_user, ensure
from app.utilities.db import pool
from app.utilities.water.supply_source import TANK_KEY, source as supply_source

router = APIRouter(prefix="/settings", tags=["settings"])

# key ที่อนุญาต (กันการใช้เป็นที่เก็บข้อมูลทั่วไป)
ALLOWED_KEYS = {
    "factory-sensors",  # store/factorySensorSettings.ts — เซ็นเซอร์/alarm ที่แสดงบนแผนผังโรงงาน
    "pump-station-tank",  # lib/tankCalculations.ts — ขนาดบ่อประปาหลัก (ใช้คำนวณปริมาตร)
    "alarm-display",  # lib/alarmDisplay.ts — การแจ้งเตือนบนหน้าจอแยกตามความรุนแรง (กระดิ่ง / ผัง 3D / เสียง / popup)
}
MAX_BYTES = 64 * 1024
# สิทธิ์แก้ไขของแต่ละ key
EDIT_PERMS = {
    "factory-sensors": "factory_layout:settings",
    "pump-station-tank": "water:settings",
    "alarm-display": "alarm:display_settings",
}
# ส่วนของ 'factory-sensors' ที่แก้ได้เฉพาะ super admin (เพิ่ม/ลบรายการช่องรายละเอียดของแต่ละจุด)
SUPER_ADMIN_PARTS = {"factory-sensors": ("extraFields", "removedFields")}


def _check(key: str) -> None:
    if key not in ALLOWED_KEYS:
        raise HTTPException(404, f"unknown setting: {key}")


@router.get("")
async def all_settings(_: User = Depends(current_user)) -> dict:
    rows = await pool().fetch("SELECT key, data FROM app_settings WHERE key = ANY($1::text[])", list(ALLOWED_KEYS))
    return {r["key"]: r["data"] for r in rows}


@router.get("/{key}")
async def get_setting(key: str, _: User = Depends(current_user)) -> dict:
    _check(key)
    data = await pool().fetchval("SELECT data FROM app_settings WHERE key = $1", key)
    if data is None:
        raise HTTPException(404, "not set")
    return data


@router.put("/{key}")
async def put_setting(key: str, data: dict = Body(...), user: User = Depends(current_user)) -> dict:
    _check(key)
    ensure(user, EDIT_PERMS[key])
    if len(json.dumps(data)) > MAX_BYTES:
        raise HTTPException(413, "setting too large")
    parts = SUPER_ADMIN_PARTS.get(key)
    if parts and not user.is_super_admin:
        # admin ทั่วไป: ส่วนนี้ต้องเท่ากับค่าเดิมในฐานข้อมูล (ไม่มีค่าเดิม = ว่าง)
        current = await pool().fetchval("SELECT data FROM app_settings WHERE key = $1", key) or {}
        if isinstance(current, str):
            current = json.loads(current)
        for part in parts:
            if (data.get(part) or {}) != (current.get(part) or {}):
                raise HTTPException(403, f"only super admin can change {part}")
    await pool().execute(
        """INSERT INTO app_settings (key, data, updated_by) VALUES ($1, $2, $3)
           ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now(), updated_by = EXCLUDED.updated_by""",
        key, data, user.username,
    )
    if key == TANK_KEY:
        supply_source.set_tank(data)  # ขนาดบ่อใหม่ใช้คำนวณปริมาตรที่บันทึกทันที
    return data
