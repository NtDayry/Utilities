"""/api/utilities/settings — การตั้งค่าส่วนกลางที่เดิมเก็บใน localStorage ของแต่ละเบราว์เซอร์

ทุกเครื่องเห็นค่าเดียวกัน: อ่าน = ผู้ใช้ที่ login ; แก้ = ตามสิทธิ์ของ key (EDIT_PERMS)
"""
import json
import re
import secrets
from pathlib import Path

from fastapi import APIRouter, Body, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse

from app.utilities.auth import User, current_user, ensure
from app.utilities.db import pool
from app.utilities.water.supply_source import TANK_KEY, source as supply_source

router = APIRouter(prefix="/settings", tags=["settings"])

# key ที่อนุญาต (กันการใช้เป็นที่เก็บข้อมูลทั่วไป)
ALLOWED_KEYS = {
    "factory-sensors",  # store/factorySensorSettings.ts — เซ็นเซอร์/alarm ที่แสดงบนแผนผังโรงงาน
    "pump-station-tank",  # lib/tankCalculations.ts — ขนาดบ่อประปาหลัก (ใช้คำนวณปริมาตร)
    "alarm-display",  # lib/alarmDisplay.ts — การแจ้งเตือนบนหน้าจอแยกตามความรุนแรง (กระดิ่ง / ผัง 3D / เสียง / popup)
    "scene-layout",  # lib/scene3d/sceneLayout.ts — วัตถุที่จัดวางในฉาก 3 มิติ (asset id + ตำแหน่ง/หมุน/ขนาด) จากเครื่องมือจัดวาง
    "scene-layout-default",  # ฉากค่าเริ่มต้นสำหรับปุ่ม "คืนค่าเริ่มต้น" (รูปแบบเดียวกับ scene-layout) ; ไม่มี = โรงงานตามแบบเดิม
}
MAX_BYTES = 64 * 1024
# key ที่ข้อมูลใหญ่กว่าปกติ (ฉาก 3 มิติ: สูงสุด 4,000 ชิ้น × ~100 ไบต์)
KEY_MAX_BYTES = {"scene-layout": 512 * 1024, "scene-layout-default": 512 * 1024}
# สิทธิ์แก้ไขของแต่ละ key
EDIT_PERMS = {
    "factory-sensors": "factory_layout:settings",
    "pump-station-tank": "water:settings",
    "alarm-display": "alarm:display_settings",
    "scene-layout": "factory_layout:settings",
    "scene-layout-default": "factory_layout:settings",
}
# ส่วนของ 'factory-sensors' ที่แก้ได้เฉพาะ super admin (เพิ่ม/ลบรายการช่องรายละเอียดของแต่ละจุด)
SUPER_ADMIN_PARTS = {"factory-sensors": ("extraFields", "removedFields")}


# การตั้งค่าส่วนตัว (แยกตามผู้ใช้ที่ login) — ทุกคนแก้ของตัวเองได้ ; ลบผู้ใช้ = ลบค่าเหล่านี้ด้วย
USER_KEYS = {
    "scene-view",  # store/factorySensorSettings.ts scene — ภูมิทัศน์ / แสงอาทิตย์ / ความเร็วหมุนของฉาก 3 มิติ
}
USER_MAX_BYTES = 8 * 1024


async def _user_id(user: User) -> int:
    uid = await pool().fetchval("SELECT id FROM core.users WHERE username = $1", user.username)
    if uid is None:
        raise HTTPException(404, "user not found")
    return uid


def _check_user_key(key: str) -> None:
    if key not in USER_KEYS:
        raise HTTPException(404, f"unknown user setting: {key}")


# ---------- โมเดล 3 มิติที่นำเข้าเอง (.glb) สำหรับเครื่องมือจัดวาง ----------
# เก็บไฟล์ที่ storage/scene-models/<id>.glb + index.json (รายการ asset) ; อ่าน = ผู้ใช้ที่ login ; เพิ่ม/ลบ = factory_layout:settings
MODELS_DIR = Path("storage") / "scene-models"
MODEL_MAX_BYTES = 40 * 1024 * 1024
MODELS_MAX = 200
_ID_RE = re.compile(r"^u_[a-z0-9]{10}$")
_SYS = {"electrical", "water", "purified", "wastewater", "chiller", "boiler", "solar", "air", "generator"}


def _models_index() -> list[dict]:
    try:
        data = json.loads((MODELS_DIR / "index.json").read_text("utf8"))
        return data if isinstance(data, list) else []
    except (OSError, ValueError):
        return []


def _models_save(items: list[dict]) -> None:
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    tmp = MODELS_DIR / "index.json.tmp"
    tmp.write_text(json.dumps(items, ensure_ascii=False), "utf8")
    tmp.replace(MODELS_DIR / "index.json")


@router.get("/scene-models")
async def list_scene_models(_: User = Depends(current_user)) -> dict:
    return {"assets": _models_index()}


@router.get("/scene-models/{model_id}.glb")
async def get_scene_model(model_id: str, _: User = Depends(current_user)):
    if not _ID_RE.match(model_id) or not (MODELS_DIR / f"{model_id}.glb").is_file():
        raise HTTPException(404, "model not found")
    return FileResponse(MODELS_DIR / f"{model_id}.glb", media_type="model/gltf-binary")


@router.post("/scene-models")
async def upload_scene_model(
    file: UploadFile = File(...),
    name: str = Form(...),
    name_en: str = Form(""),
    sys: str = Form(""),
    scale: float = Form(1.0),
    user: User = Depends(current_user),
) -> dict:
    ensure(user, "factory_layout:settings")
    items = _models_index()
    if len(items) >= MODELS_MAX:
        raise HTTPException(400, "too many models")
    data = await file.read(MODEL_MAX_BYTES + 1)
    if len(data) > MODEL_MAX_BYTES:
        raise HTTPException(413, "model too large (max 40 MB)")
    if data[:4] != b"glTF":
        raise HTTPException(400, "not a .glb file")
    name = name.strip()[:60]
    if not name:
        raise HTTPException(400, "name required")
    if not (0.001 <= scale <= 1000):
        raise HTTPException(400, "bad scale")
    model_id = "u_" + "".join(secrets.choice("abcdefghijklmnopqrstuvwxyz0123456789") for _ in range(10))
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    (MODELS_DIR / f"{model_id}.glb").write_bytes(data)
    entry = {"id": model_id, "name": [name, (name_en.strip()[:60] or name)], "category": "custom", "scale": scale, "bytes": len(data), "by": user.username}
    if sys in _SYS:
        entry["sys"] = sys
    items.append(entry)
    _models_save(items)
    return entry


@router.delete("/scene-models/{model_id}")
async def delete_scene_model(model_id: str, user: User = Depends(current_user)) -> dict:
    ensure(user, "factory_layout:settings")
    if not _ID_RE.match(model_id):
        raise HTTPException(404, "model not found")
    items = _models_index()
    left = [x for x in items if x.get("id") != model_id]
    if len(left) == len(items):
        raise HTTPException(404, "model not found")
    _models_save(left)
    (MODELS_DIR / f"{model_id}.glb").unlink(missing_ok=True)
    return {"ok": True}


@router.get("/me")
async def my_settings(user: User = Depends(current_user)) -> dict:
    uid = await _user_id(user)
    rows = await pool().fetch("SELECT key, data FROM core.user_settings WHERE user_id = $1 AND key = ANY($2::text[])", uid, list(USER_KEYS))
    return {r["key"]: r["data"] for r in rows}


@router.put("/me/{key}")
async def put_my_setting(key: str, data: dict = Body(...), user: User = Depends(current_user)) -> dict:
    _check_user_key(key)
    if len(json.dumps(data)) > USER_MAX_BYTES:
        raise HTTPException(413, "setting too large")
    uid = await _user_id(user)
    await pool().execute(
        """INSERT INTO core.user_settings (user_id, key, data) VALUES ($1, $2, $3)
           ON CONFLICT (user_id, key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()""",
        uid, key, data,
    )
    return data


def _check(key: str) -> None:
    if key not in ALLOWED_KEYS:
        raise HTTPException(404, f"unknown setting: {key}")


@router.get("")
async def all_settings(_: User = Depends(current_user)) -> dict:
    # key ข้อมูลใหญ่ (KEY_MAX_BYTES) ไม่รวมในชุดนี้ — หน้าที่ใช้โหลดเองผ่าน GET /settings/{key}
    rows = await pool().fetch("SELECT key, data FROM app_settings WHERE key = ANY($1::text[])", list(ALLOWED_KEYS - KEY_MAX_BYTES.keys()))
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
    if len(json.dumps(data)) > KEY_MAX_BYTES.get(key, MAX_BYTES):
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
