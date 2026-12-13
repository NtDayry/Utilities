"""สิทธิ์ของ API ที่อุปกรณ์เรียกโดยตรง (ส่งค่าเซนเซอร์ / สร้าง-ปิดแจ้งเตือน)

ผ่านได้ 2 ทาง
  1) อุปกรณ์: header  X-Device-Token: <key>  หรือ  Authorization: Bearer <key>
     key มาจาก DEVICE_TOKEN (key เดิมของ modbus-reader) และ DEVICE_API_KEYS ("ชื่อ:key,ชื่อ:key") ใน .env
  2) ผู้ใช้ที่ login (cookie access_token) และมีสิทธิ์ตามที่ route กำหนด

DEVICE_AUTH_MODE=warn = ช่วงเปลี่ยนผ่าน: คำขอที่ไม่มีสิทธิ์ยังผ่านได้ แต่บันทึก warning ใน log (ดูว่าอุปกรณ์ไหนยังไม่ได้ตั้ง key)

ใช้เป็น dependencies=[Depends(...)] ของ route เท่านั้น — ฟังก์ชันของ route ที่ถูกเรียกตรงภายใน process
(เช่น app/purified_water/mqtt_ingest.py) จึงไม่ถูกตรวจและทำงานเหมือนเดิม
"""
from __future__ import annotations

import hmac
import logging

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.routes.auth import get_current_user, get_db, has_permission
from app.core.config import settings

logger = logging.getLogger(__name__)


def device_keys() -> dict[str, str]:
    """{key: ชื่ออุปกรณ์} จาก DEVICE_TOKEN + DEVICE_API_KEYS (key ว่างถูกข้าม)"""
    keys: dict[str, str] = {}
    if (settings.DEVICE_TOKEN or "").strip():
        keys[settings.DEVICE_TOKEN.strip()] = "modbus-reader"
    for i, item in enumerate((settings.DEVICE_API_KEYS or "").split(",")):
        item = item.strip()
        if not item:
            continue
        name, sep, key = item.partition(":")
        if not sep:
            name, key = f"device-{i + 1}", name
        if key.strip():
            keys[key.strip()] = name.strip() or f"device-{i + 1}"
    return keys


def _presented_key(request: Request) -> str | None:
    key = request.headers.get("x-device-token")
    if not key:
        auth = request.headers.get("authorization") or ""
        if auth.lower().startswith("bearer "):
            key = auth[7:]
    return key.strip() if key and key.strip() else None


def match_device(key: str) -> str | None:
    """ชื่ออุปกรณ์ของ key (เทียบแบบเวลาคงที่) หรือ None"""
    found = None
    for k, name in device_keys().items():
        if hmac.compare_digest(k.encode(), key.encode()):
            found = name
    return found


def require_device_or_perm(*permission_keys: str):
    """Dependency: key อุปกรณ์ที่ถูกต้อง หรือผู้ใช้ที่ login และมีสิทธิ์อย่างน้อยหนึ่งใน permission_keys"""

    async def dep(request: Request, db: AsyncSession = Depends(get_db)) -> str:
        where = f"{request.method} {request.url.path} from {request.client.host if request.client else '?'}"
        key = _presented_key(request)
        if key is not None:
            name = match_device(key)
            if name:
                return f"device:{name}"
            reason = "invalid device key"
        else:
            token = request.cookies.get("access_token")
            reason = "no device key or login"
            if token:
                try:
                    user = await get_current_user(access_token=token, db=db)
                except HTTPException:
                    user, reason = None, "invalid login"
                if user is not None:
                    for perm in permission_keys:
                        if await has_permission(user, perm, db):
                            return f"user:{getattr(user, 'username', '?')}"
                    reason = "permission denied"
                    if (settings.DEVICE_AUTH_MODE or "").lower() != "warn":
                        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Permission denied")
        if (settings.DEVICE_AUTH_MODE or "").lower() == "warn":
            logger.warning("device auth (warn mode) allowed %s: %s — set X-Device-Token", where, reason)
            return "anonymous"
        logger.warning("device auth rejected %s: %s", where, reason)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Device key (X-Device-Token) or login required",
        )

    return dep
