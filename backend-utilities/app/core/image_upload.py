"""ตรวจไฟล์รูปที่อัปโหลด (รูปโปรไฟล์ผู้ใช้ / รูปทีมซัพพอร์ต)

- ดูชนิดไฟล์จาก magic bytes ของเนื้อไฟล์จริง — ไม่เชื่อ content-type หรือนามสกุลที่ client ส่งมา
- รับเฉพาะ JPEG / PNG / WebP ; นามสกุลของไฟล์ที่บันทึกมาจากชนิดที่ตรวจได้ ชื่อไฟล์สร้างที่ server (uuid)
- ไฟล์ HTML / SVG / อื่น ๆ ที่แอบอ้างเป็นรูป → 400 (กัน stored XSS ผ่าน /static/profile และ /storage/support-team)
"""
from __future__ import annotations

from uuid import uuid4

from fastapi import HTTPException, UploadFile

IMAGE_MAX_BYTES = 5 * 1024 * 1024
# นามสกุล → content-type (ใช้ตอนเสิร์ฟไฟล์ด้วย ดู app/main.py)
IMAGE_TYPES = {".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}


def sniff_image(data: bytes) -> str | None:
    """นามสกุลที่ตรงกับเนื้อไฟล์ (.jpg / .png / .webp) หรือ None ถ้าไม่ใช่รูปที่รับ"""
    if data[:3] == b"\xff\xd8\xff":
        return ".jpg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return ".png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"
    return None


async def read_image(file: UploadFile, max_bytes: int = IMAGE_MAX_BYTES) -> tuple[bytes, str]:
    """อ่านไฟล์ที่อัปโหลด → (เนื้อไฟล์, ชื่อไฟล์ใหม่ที่ปลอดภัย) ; ไม่ใช่รูปที่รับ / ว่าง / ใหญ่เกิน = HTTPException"""
    content = await file.read(max_bytes + 1)
    if not content:
        raise HTTPException(status_code=400, detail="Empty file")
    if len(content) > max_bytes:
        raise HTTPException(status_code=413, detail=f"Image larger than {max_bytes // (1024 * 1024)} MB")
    ext = sniff_image(content)
    if ext is None:
        raise HTTPException(status_code=400, detail="Invalid image type (jpg, png, webp only)")
    return content, f"{uuid4().hex}{ext}"
