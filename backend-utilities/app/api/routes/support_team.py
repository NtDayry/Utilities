import logging
from pathlib import Path
from typing import List
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import func
from sqlalchemy.future import select

from app.api.routes.auth import get_db, require_roles
from app.core.audit_log import create_audit_log
from app.core.config import settings
from app.db.models.support_team_model import (
    SupportTeam,
    SupportTeamBase,
    SupportTeamReorder,
    SupportTeamResponse,
)

router = APIRouter(prefix="/support-team", tags=["Support Team"])
logger = logging.getLogger(__name__)


def _support_team_snapshot(member: SupportTeam | None) -> dict | None:
    if not member:
        return None

    return {
        "id": member.id,
        "name_th": member.name_th,
        "name_en": member.name_en,
        "role_th": member.role_th,
        "role_en": member.role_en,
        "profile_image": member.profile_image,
        "sort_order": member.sort_order,
    }


# รูปโปรไฟล์ทีม Support เก็บใน storage/support-team และอ้างอิงใน DB เป็น "storage/support-team/<ไฟล์>"
# (รูปแบบเดียวกับข้อมูล seed — nginx /storage/ → backend StaticFiles)
SUPPORT_IMAGE_PREFIX = "storage/support-team/"
SUPPORT_IMAGE_TYPES = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}
SUPPORT_IMAGE_MAX_BYTES = 5 * 1024 * 1024


def _support_image_file(profile_image: str | None) -> Path | None:
    """คืน path ของไฟล์รูปใน SUPPORT_TEAM_DIR (เฉพาะรูปที่อยู่ในโฟลเดอร์นี้เท่านั้น)"""
    if not profile_image:
        return None
    clean = profile_image.split("?", 1)[0].replace("\\", "/").lstrip("/")
    if not clean.startswith(SUPPORT_IMAGE_PREFIX):
        return None
    return settings.SUPPORT_TEAM_DIR / Path(clean).name


async def _remove_image_if_unused(db: AsyncSession, profile_image: str | None) -> None:
    """ลบไฟล์รูปเก่า ถ้าไม่มีสมาชิกคนอื่นใช้รูปเดียวกันอยู่"""
    file_path = _support_image_file(profile_image)
    if not file_path:
        return
    result = await db.execute(select(SupportTeam.id).where(SupportTeam.profile_image == profile_image))
    if result.first():
        return
    try:
        if file_path.exists():
            file_path.unlink()
    except OSError as e:
        logger.warning("Could not remove support image %s: %s", file_path, e)


# ----------------------------------------------------
# CRUD ROUTE HANDLERS
# ----------------------------------------------------


@router.post("/upload-image")
async def upload_member_image(
    file: UploadFile = File(...),
    current_user=Depends(require_roles("support:create", "support:edit")),
):
    """อัปโหลดรูปโปรไฟล์ แล้วคืนค่า profile_image ไว้ส่งต่อใน POST / PUT"""
    extension = SUPPORT_IMAGE_TYPES.get((file.content_type or "").lower())
    if not extension:
        raise HTTPException(status_code=400, detail="Invalid image type (jpg, png, webp only)")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Empty file")
    if len(content) > SUPPORT_IMAGE_MAX_BYTES:
        raise HTTPException(status_code=413, detail="Image larger than 5 MB")

    filename = f"{uuid4().hex}{extension}"
    settings.SUPPORT_TEAM_DIR.mkdir(parents=True, exist_ok=True)
    (settings.SUPPORT_TEAM_DIR / filename).write_bytes(content)
    return {"profile_image": f"{SUPPORT_IMAGE_PREFIX}{filename}"}


@router.post("", response_model=SupportTeamResponse, status_code=status.HTTP_201_CREATED)
async def create_member(
    payload: SupportTeamBase,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user=Depends(require_roles("support:create")),
):
    try:
        # สมาชิกใหม่ต่อท้ายรายการเสมอ
        max_order = await db.scalar(select(func.max(SupportTeam.sort_order)))
        new_member = SupportTeam(**payload.model_dump(), sort_order=(max_order or 0) + 1)
        db.add(new_member)
        await db.flush()

        await create_audit_log(
            db,
            request,
            current_user,
            action="create",
            entity="support_team",
            entity_id=str(new_member.id),
            new_data=_support_team_snapshot(new_member),
        )

        await db.commit()
        await db.refresh(new_member)
        return new_member
    except Exception as e:
        logger.error("Error creating support member: %s", str(e))
        await db.rollback()
        raise HTTPException(status_code=500, detail="Could not create support member")


@router.get("", response_model=List[SupportTeamResponse])
async def get_all_members(db: AsyncSession = Depends(get_db)):
    try:
        result = await db.execute(select(SupportTeam).order_by(SupportTeam.sort_order, SupportTeam.id))
        members = result.scalars().all()
        return members
    except Exception as e:
        logger.error("Error fetching support members: %s", str(e))
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/{member_id}", response_model=SupportTeamResponse)
async def get_member_by_id(member_id: int, db: AsyncSession = Depends(get_db)):
    try:
        result = await db.execute(
            select(SupportTeam).where(SupportTeam.id == member_id)
        )
        member = result.scalars().first()

        if not member:
            raise HTTPException(status_code=404, detail="Support member not found")

        return member
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error fetching member %s: %s", member_id, str(e))
        raise HTTPException(status_code=500, detail="Internal server error")


@router.put("/reorder", response_model=List[SupportTeamResponse])
async def reorder_members(
    payload: SupportTeamReorder,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user=Depends(require_roles("support:edit")),
):
    """ตั้งลำดับใหม่ตาม ids ที่ส่งมา (ต้องอยู่ก่อน /{member_id})"""
    try:
        result = await db.execute(select(SupportTeam).order_by(SupportTeam.sort_order, SupportTeam.id))
        members = result.scalars().all()
        by_id = {m.id: m for m in members}

        if len(set(payload.ids)) != len(payload.ids) or set(payload.ids) != set(by_id):
            raise HTTPException(status_code=400, detail="ids must contain every support member exactly once")

        old_order = [m.id for m in members]
        for index, member_id in enumerate(payload.ids, start=1):
            by_id[member_id].sort_order = index

        await create_audit_log(
            db,
            request,
            current_user,
            action="update",
            entity="support_team",
            entity_id="reorder",
            old_data={"order": old_order},
            new_data={"order": payload.ids},
        )

        await db.commit()
        return [by_id[i] for i in payload.ids]
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error reordering support members: %s", str(e))
        await db.rollback()
        raise HTTPException(status_code=500, detail="Could not reorder support members")


@router.put("/{member_id}", response_model=SupportTeamResponse)
async def update_member(
    member_id: int,
    payload: SupportTeamBase,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user=Depends(require_roles("support:edit")),
):
    try:
        result = await db.execute(
            select(SupportTeam).where(SupportTeam.id == member_id)
        )
        member = result.scalars().first()

        if not member:
            raise HTTPException(status_code=404, detail="Support member not found")

        old_data = _support_team_snapshot(member)
        old_image = member.profile_image

        for key, value in payload.model_dump().items():
            setattr(member, key, value)

        await create_audit_log(
            db,
            request,
            current_user,
            action="update",
            entity="support_team",
            entity_id=str(member_id),
            old_data=old_data,
            new_data=_support_team_snapshot(member),
        )

        await db.commit()
        await db.refresh(member)
        if old_image and old_image != member.profile_image:
            await _remove_image_if_unused(db, old_image)
        return member
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error updating member %s: %s", member_id, str(e))
        await db.rollback()
        raise HTTPException(status_code=500, detail="Could not update support member")


@router.delete("/{member_id}", status_code=status.HTTP_200_OK)
async def delete_member(
    member_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user=Depends(require_roles("support:delete")),
):
    try:
        result = await db.execute(
            select(SupportTeam).where(SupportTeam.id == member_id)
        )
        member = result.scalars().first()

        if not member:
            raise HTTPException(status_code=404, detail="Support member not found")

        old_data = _support_team_snapshot(member)

        await create_audit_log(
            db,
            request,
            current_user,
            action="delete",
            entity="support_team",
            entity_id=str(member_id),
            old_data=old_data,
            new_data={"deleted": True},
        )

        old_image = member.profile_image
        await db.delete(member)
        await db.commit()
        await _remove_image_if_unused(db, old_image)

        return {"message": f"Successfully deleted member ID {member_id}"}
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error deleting member %s: %s", member_id, str(e))
        await db.rollback()
        raise HTTPException(status_code=500, detail="Could not delete support member")
