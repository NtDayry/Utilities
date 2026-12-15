"""ที่เก็บจุดวัดไฟฟ้า (electrical.el_points) / หน่วยบำบัดน้ำเสีย (wastewater.ww_points) — config เก็บเป็น JSONB"""
from __future__ import annotations

from datetime import datetime, timezone

from app.utilities.db import pool

# domain → (ตาราง config, ตารางค่าที่อ่าน, continuous aggregate รายนาที, รายชั่วโมง)
TABLES: dict[str, dict[str, str]] = {
    "water": {"config": "water_systems", "readings": "readings", "agg1m": "readings_1m", "agg1h": "readings_1h"},
    "electrical": {"config": "el_points", "readings": "el_readings", "agg1m": "el_readings_1m", "agg1h": "el_readings_1h"},
    "wastewater": {"config": "ww_points", "readings": "ww_readings", "agg1m": "ww_readings_1m", "agg1h": "ww_readings_1h"},
    "boiler": {"config": "bo_points", "readings": "bo_readings", "agg1m": "bo_readings_1m", "agg1h": "bo_readings_1h"},
    "solar": {"config": "so_points", "readings": "so_readings", "agg1m": "so_readings_1m", "agg1h": "so_readings_1h"},
    "chiller": {"config": "ch_points", "readings": "ch_readings", "agg1m": "ch_readings_1m", "agg1h": "ch_readings_1h"},
}
SEEDED_KEY = "_points_seeded"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _t(domain: str) -> str:
    return TABLES[domain]["config"]


async def list_points(domain: str) -> list[dict]:
    rows = await pool().fetch(f"SELECT config FROM {_t(domain)} ORDER BY sort_order, created_at")
    return [r["config"] for r in rows]


async def get_point(domain: str, pid: str) -> dict | None:
    return await pool().fetchval(f"SELECT config FROM {_t(domain)} WHERE id = $1", pid)


async def upsert(domain: str, cfg: dict, user: str | None) -> dict:
    cfg = {**cfg, "updatedAt": _now_iso()}
    await pool().execute(
        f"""INSERT INTO {_t(domain)} (id, config, sort_order, updated_by)
            VALUES ($1, $2, COALESCE((SELECT max(sort_order) + 1 FROM {_t(domain)}), 0), $3)
            ON CONFLICT (id) DO UPDATE SET config = EXCLUDED.config, updated_at = now(), updated_by = EXCLUDED.updated_by""",
        cfg["id"], cfg, user,
    )
    return cfg


async def delete(domain: str, pid: str) -> bool:
    res = await pool().execute(f"DELETE FROM {_t(domain)} WHERE id = $1", pid)
    return res.endswith(" 1")


async def reorder(domain: str, ids: list[str], user: str) -> None:
    async with pool().acquire() as conn, conn.transaction():
        for order, pid in enumerate(ids):
            await conn.execute(f"UPDATE {_t(domain)} SET sort_order = $2, updated_by = $3 WHERE id = $1", pid, order, user)


async def seed_builtins(domain: str, items: list[dict]) -> int:
    """ใส่จุดตั้งต้นครั้งเดียวต่อ id (ลบแล้วไม่กลับมา) — คืนจำนวนที่ใส่"""
    added = 0
    async with pool().acquire() as conn, conn.transaction():
        await conn.execute(f"LOCK TABLE {_t(domain)} IN SHARE ROW EXCLUSIVE MODE")
        data = await conn.fetchval("SELECT data FROM app_settings WHERE key = $1", SEEDED_KEY) or {}
        seeded = set(data.get(domain, []))
        existing = {r["id"] for r in await conn.fetch(f"SELECT id FROM {_t(domain)}")}
        order = await conn.fetchval(f"SELECT COALESCE(max(sort_order) + 1, 0) FROM {_t(domain)}")
        for cfg in items:
            if cfg["id"] in seeded or cfg["id"] in existing:
                continue
            await conn.execute(
                f"INSERT INTO {_t(domain)} (id, config, sort_order, updated_by) VALUES ($1, $2, $3, 'system')",
                cfg["id"], cfg, order,
            )
            order += 1
            added += 1
        data[domain] = sorted(seeded | {c["id"] for c in items})
        await conn.execute(
            """INSERT INTO app_settings (key, data, updated_by) VALUES ($1, $2, 'system')
               ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()""",
            SEEDED_KEY, data,
        )
    return added


async def restore_builtins(domain: str, items: list[dict], user: str) -> list[str]:
    """ใส่จุดตั้งต้นที่ยังไม่มีในตาราง (รวมที่เคยลบไปแล้ว) — ไม่แตะจุดที่มีอยู่ ; คืน id ที่เพิ่ม"""
    added: list[str] = []
    async with pool().acquire() as conn, conn.transaction():
        await conn.execute(f"LOCK TABLE {_t(domain)} IN SHARE ROW EXCLUSIVE MODE")
        existing = {r["id"] for r in await conn.fetch(f"SELECT id FROM {_t(domain)}")}
        order = await conn.fetchval(f"SELECT COALESCE(max(sort_order) + 1, 0) FROM {_t(domain)}")
        for cfg in items:
            if cfg["id"] in existing:
                continue
            await conn.execute(
                f"INSERT INTO {_t(domain)} (id, config, sort_order, updated_by) VALUES ($1, $2, $3, $4)",
                cfg["id"], cfg, order, user,
            )
            order += 1
            added.append(cfg["id"])
    return added
