"""ชุด register สำเร็จรูป (Modbus template) ที่แก้ได้จากหน้าเว็บ — เก็บใน core.modbus_templates (config JSONB)

ชุดตั้งต้นจากโค้ด (app/utilities/modbus/templates.py TEMPLATES) ใส่ลงตารางครั้งเดียวต่อ id ตอนเริ่ม
    → หลังจากนั้นตารางเป็นตัวจริง: แก้ / ลบได้ ; ลบแล้วไม่กลับมาเองจนกว่าจะกด "คืนชุดตั้งต้น"
    → ชุดตั้งต้นที่แก้ไปแล้วกด "คืนค่าเดิม" ได้ (กลับเป็นค่าจากโค้ดรุ่นปัจจุบัน)
config = {id, name, nameEn, notes, domains: [domain เดียว], modbus: {...}, fields: [...], builtin, updatedAt, updatedBy}
"""
from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any

from app.utilities.db import pool
from app.utilities.modbus.templates import TEMPLATES
from app.utilities.points.model import DOMAINS, EL_FIELDS, MAX_FIELDS, _field, _modbus, el_field
from app.utilities.water.model import _text, is_obj

TEMPLATE_ID = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
SEEDED_KEY = "_modbus_templates_seeded"
MAX_NOTES = 4000


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _complete_el(fields: list[dict]) -> list[dict]:
    """มิเตอร์ไฟฟ้า: ครบทุก key ของ EL_FIELDS ตามลำดับ (key ที่ไม่มีใน template = ปิด ไม่มี register) แบบเดียวกับ el_meter_fields"""
    by_key = {f["key"]: f for f in fields}
    out = []
    for key, *_ in EL_FIELDS:
        f = by_key.get(key)
        if f is None:
            f = {**el_field(key), "path": ""}
        out.append(f)
    return out


def normalize_template(item: Any) -> tuple[dict | None, dict[str, str]]:
    """ตรวจ / จัดรูป template จากหน้าเว็บ → (config, errors) ; errors ว่าง = ใช้ได้"""
    errors: dict[str, str] = {}
    if not is_obj(item):
        return None, {"template": "invalid"}
    tid = _text(item.get("id")).lower()
    if not TEMPLATE_ID.match(tid):
        errors["id"] = "id_invalid"
    name = _text(item.get("name"))[:200]
    if not name:
        errors["name"] = "name_required"
    domains = item.get("domains") if isinstance(item.get("domains"), list) else []
    domain = domains[0] if domains and domains[0] in DOMAINS else None
    if domain is None:
        errors["domains"] = "domain_invalid"
    dev = _modbus(item.get("modbus")) or _modbus({})
    raw = item.get("fields") if isinstance(item.get("fields"), list) else []
    fields: list[dict] = []
    seen: set[str] = set()
    if domain is not None:
        for x in raw[:MAX_FIELDS]:
            f = _field(domain, x) if is_obj(x) else None
            if f is None or f["key"] in seen:
                continue
            seen.add(f["key"])
            f["path"] = ""
            fields.append(f)
        if domain == "electrical":
            fields = _complete_el(fields)
        if not any("reg" in f for f in fields):
            errors["fields"] = "no_registers"
    if errors:
        return None, errors
    cfg = {
        "id": tid, "name": name, "nameEn": _text(item.get("nameEn"))[:200],
        "notes": _text(item.get("notes"))[:MAX_NOTES],
        "domains": [domain],
        "modbus": {**dev, "host": dev["host"] if dev["host"] else ""},
        "fields": fields,
    }
    return cfg, {}


def _builtin_config(tid: str) -> dict | None:
    tpl = TEMPLATES.get(tid)
    if tpl is None:
        return None
    cfg, _ = normalize_template({**tpl, "notes": tpl.get("notes", "")})
    if cfg is None:  # ชุดในโค้ดผิดรูป — ไม่ควรเกิด
        return None
    cfg["builtin"] = True
    return cfg


def _row(r: Any) -> dict:
    cfg = dict(r["config"])
    cfg["builtin"] = bool(r["builtin"])
    cfg["updatedAt"] = r["updated_at"].isoformat(timespec="milliseconds").replace("+00:00", "Z") if r["updated_at"] else None
    cfg["updatedBy"] = r["updated_by"]
    return cfg


async def list_templates() -> list[dict]:
    rows = await pool().fetch("SELECT config, builtin, updated_at, updated_by FROM core.modbus_templates ORDER BY sort_order, created_at")
    return [_row(r) for r in rows]


async def get_template(tid: str) -> dict | None:
    r = await pool().fetchrow("SELECT config, builtin, updated_at, updated_by FROM core.modbus_templates WHERE id = $1", tid)
    return _row(r) if r else None


async def create(cfg: dict, user: str) -> dict | None:
    """None = id ซ้ำ"""
    res = await pool().execute(
        """INSERT INTO core.modbus_templates (id, config, builtin, sort_order, updated_by)
           VALUES ($1, $2, false, COALESCE((SELECT max(sort_order) + 1 FROM core.modbus_templates), 0), $3)
           ON CONFLICT (id) DO NOTHING""",
        cfg["id"], _store(cfg), user,
    )
    return await get_template(cfg["id"]) if res.endswith(" 1") else None


async def update(tid: str, cfg: dict, user: str) -> dict | None:
    """None = ไม่มี template นี้ (id ใน body ต้องตรงกับ URL — ผู้เรียกตรวจ)"""
    res = await pool().execute(
        "UPDATE core.modbus_templates SET config = $2, updated_at = now(), updated_by = $3 WHERE id = $1",
        tid, _store(cfg), user,
    )
    return await get_template(tid) if res.endswith(" 1") else None


async def delete(tid: str) -> bool:
    res = await pool().execute("DELETE FROM core.modbus_templates WHERE id = $1", tid)
    return res.endswith(" 1")


async def reset_builtin(tid: str, user: str) -> dict | None:
    """ชุดตั้งต้นที่แก้ไปแล้ว → กลับเป็นค่าจากโค้ด (ใส่กลับถ้าถูกลบไปแล้ว) ; None = ไม่ใช่ชุดตั้งต้น"""
    cfg = _builtin_config(tid)
    if cfg is None:
        return None
    await pool().execute(
        """INSERT INTO core.modbus_templates (id, config, builtin, sort_order, updated_by)
           VALUES ($1, $2, true, COALESCE((SELECT max(sort_order) + 1 FROM core.modbus_templates), 0), $3)
           ON CONFLICT (id) DO UPDATE SET config = EXCLUDED.config, builtin = true, updated_at = now(), updated_by = EXCLUDED.updated_by""",
        tid, _store(cfg), user,
    )
    return await get_template(tid)


async def seed_builtins(force: bool = False, user: str = "system") -> list[str]:
    """ใส่ชุดตั้งต้นที่ยังไม่มี — ปกติครั้งเดียวต่อ id (ลบแล้วไม่กลับมา) ; force = ใส่ทุกชุดที่ไม่มีอยู่ (ปุ่ม "คืนชุดตั้งต้น") → คืน id ที่ใส่"""
    added: list[str] = []
    async with pool().acquire() as conn, conn.transaction():
        await conn.execute("LOCK TABLE core.modbus_templates IN SHARE ROW EXCLUSIVE MODE")
        data = await conn.fetchval("SELECT data FROM core.app_settings WHERE key = $1", SEEDED_KEY) or {}
        seeded = set(data.get("ids", []))
        existing = {r["id"] for r in await conn.fetch("SELECT id FROM core.modbus_templates")}
        order = await conn.fetchval("SELECT COALESCE(max(sort_order) + 1, 0) FROM core.modbus_templates")
        for tid in TEMPLATES:
            if tid in existing or (tid in seeded and not force):
                continue
            cfg = _builtin_config(tid)
            if cfg is None:
                continue
            await conn.execute(
                "INSERT INTO core.modbus_templates (id, config, builtin, sort_order, updated_by) VALUES ($1, $2, true, $3, $4)",
                tid, _store(cfg), order, user,
            )
            order += 1
            added.append(tid)
        await conn.execute(
            """INSERT INTO core.app_settings (key, data, updated_by) VALUES ($1, $2, 'system')
               ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()""",
            SEEDED_KEY, {"ids": sorted(seeded | set(TEMPLATES))},
        )
    return added


async def reorder(ids: list[str], user: str) -> None:
    async with pool().acquire() as conn, conn.transaction():
        for order, tid in enumerate(ids):
            await conn.execute("UPDATE core.modbus_templates SET sort_order = $2, updated_by = $3 WHERE id = $1", tid, order, user)


def _store(cfg: dict) -> dict:
    """ส่วนที่เก็บใน config (builtin / เวลาแก้ไข อยู่ในคอลัมน์ของตาราง)"""
    return {k: v for k, v in cfg.items() if k not in ("builtin", "updatedAt", "updatedBy")}
