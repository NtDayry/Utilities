"""/api/utilities/points/{domain} — จุดวัดไฟฟ้า (electrical) / หน่วยบำบัดน้ำเสีย (wastewater) ที่ตั้งค่า MQTT ได้

GET    /points/{domain}               (login)  รายการ (รหัสผ่าน broker ปิดบัง)
PUT    /points/{domain}/order         (admin)  เรียงลำดับ  body: [id, ...]
POST   /points/{domain}/builtins      (admin)  สร้างจุดตั้งต้นตามแผนผังโรงงานที่ยังไม่มี (รวมที่เคยลบ) — ไม่แตะจุดที่มีอยู่
PUT    /points/{domain}/{id}          (admin)  เพิ่ม / แก้ — รหัสผ่าน "********" = ใช้รหัสผ่านเดิม
DELETE /points/{domain}/{id}          (admin)
GET    /points/{domain}/latest        (login)  ค่าล่าสุดของทุกจุด  {id: {at, stale, metrics}}   (domain = water ได้ด้วย)
GET    /points/{domain}/summary?tz=   (login)  ยอดสะสมวันนี้ / เมื่อวาน / เดือนนี้  (domain = water ได้ด้วย)
ทดสอบการเชื่อมต่อ / สแกนข้อความ: POST /mqtt/probe {broker, topic, system_id: "<domain>:<id>"}
GET    /points/modbus/templates       (login)  ชุด register สำเร็จรูป (เช่น Huawei SmartLogger 3000)
POST   /points/modbus/templates               (ตั้งค่าระบบนั้น)  เพิ่มชุด register  body: {id, name, nameEn, notes, domains: [domain], modbus, fields}
PUT    /points/modbus/templates/{id}          (ตั้งค่าระบบนั้น)  แก้
DELETE /points/modbus/templates/{id}          (ตั้งค่าระบบนั้น)  ลบ (ชุดตั้งต้นด้วย — คืนได้ด้วย builtins)
POST   /points/modbus/templates/{id}/reset    (ตั้งค่าระบบนั้น)  ชุดตั้งต้น → ค่าจากโค้ด
POST   /points/modbus/templates/builtins      (ตั้งค่าระบบใดก็ได้)  ใส่ชุดตั้งต้นที่ถูกลบกลับมา
PUT    /points/modbus/templates/order         (ตั้งค่าระบบใดก็ได้)  เรียงลำดับ  body: [id, ...]
POST   /points/{domain}/modbus/test   (admin)  ทดสอบอ่าน Modbus TCP  body: {modbus: {host, port, unitId, timeoutSec}, fields: [...]}
                                               → {ok, ms, error, values: {key: ค่าที่ถอดแล้ว (ยังไม่คูณ scale)}, errors: {key: ข้อผิดพลาด}}
"""
from __future__ import annotations

import asyncio
import time
from datetime import datetime, timedelta, timezone
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Body, Depends, HTTPException, Query

from app.utilities import db
from app.utilities.auth import User, current_user, ensure
from app.utilities.modbus.client import ModbusError, ModbusTcpClient, read_specs
from app.utilities.modbus.poller import specs_of
from app.utilities.modbus import template_store
from app.utilities.points import repository
from app.utilities.points.builtins import BUILTINS
from app.utilities.points.model import DOMAINS, HOST_PATTERN, _field, _modbus, normalize_point, validate_point
from app.utilities.routes.water_systems import _keep_password, _mask
from app.utilities.services.ingest import ingestor
from app.utilities.water.supply_source import SYSTEM_ID as SUPPLY_ID

router = APIRouter(prefix="/points", tags=["points"])

PointDomain = Literal["electrical", "wastewater", "boiler", "solar", "chiller"]
AnyDomain = Literal["water", "electrical", "wastewater", "boiler", "solar", "chiller"]


def _clean(domain: str, item: object) -> dict:
    cfg = normalize_point(domain, item)
    if cfg is None:
        raise HTTPException(422, detail={"errors": {"id": "id_or_name_invalid"}})
    errors = validate_point(cfg)
    if errors:
        raise HTTPException(422, detail={"id": cfg["id"], "errors": errors})
    return cfg


def _can_template(user: User, domains: list[str]) -> None:
    """จัดการชุด register ของระบบไหน = ต้องมีสิทธิ์ตั้งค่าของระบบนั้น"""
    for d in domains:
        ensure(user, f"{d}:settings")


def _template_body(body: object) -> dict:
    cfg, errors = template_store.normalize_template(body)
    if cfg is None:
        raise HTTPException(422, detail={"errors": errors})
    return cfg


@router.get("/modbus/templates")
async def modbus_templates(_: User = Depends(current_user)) -> list[dict]:
    return await template_store.list_templates()


@router.post("/modbus/templates")
async def create_template(body: dict = Body(...), user_: User = Depends(current_user)) -> dict:
    cfg = _template_body(body)
    _can_template(user_, cfg["domains"])
    out = await template_store.create(cfg, user_.username)
    if out is None:
        raise HTTPException(409, detail={"errors": {"id": "id_taken"}})
    return out


@router.put("/modbus/templates/order")
async def reorder_templates(ids: list[str] = Body(...), user_: User = Depends(current_user)) -> list[dict]:
    ensure(user_, *(f"{d}:settings" for d in DOMAINS))
    await template_store.reorder([str(i) for i in ids][:500], user_.username)
    return await template_store.list_templates()


@router.post("/modbus/templates/builtins")
async def restore_builtin_templates(user_: User = Depends(current_user)) -> dict:
    """ใส่ชุดตั้งต้นที่ถูกลบไปแล้วกลับมา (ไม่แตะชุดที่มีอยู่)"""
    ensure(user_, *(f"{d}:settings" for d in DOMAINS))
    added = await template_store.seed_builtins(force=True, user=user_.username)
    return {"added": added, "templates": await template_store.list_templates()}


@router.put("/modbus/templates/{tid}")
async def update_template(tid: str, body: dict = Body(...), user_: User = Depends(current_user)) -> dict:
    old = await template_store.get_template(tid)
    if old is None:
        raise HTTPException(404, detail="template_not_found")
    cfg = _template_body({**body, "id": tid})
    _can_template(user_, [*old["domains"], *cfg["domains"]])
    out = await template_store.update(tid, cfg, user_.username)
    if out is None:
        raise HTTPException(404, detail="template_not_found")
    return out


@router.post("/modbus/templates/{tid}/reset")
async def reset_template(tid: str, user_: User = Depends(current_user)) -> dict:
    """ชุดตั้งต้น → กลับเป็นค่าจากโค้ด"""
    old = await template_store.get_template(tid)
    if old is not None:
        _can_template(user_, old["domains"])
    out = await template_store.reset_builtin(tid, user_.username)
    if out is None:
        raise HTTPException(404, detail="template_not_builtin")
    _can_template(user_, out["domains"])
    return out


@router.delete("/modbus/templates/{tid}")
async def delete_template(tid: str, user_: User = Depends(current_user)) -> dict:
    old = await template_store.get_template(tid)
    if old is None:
        raise HTTPException(404, detail="template_not_found")
    _can_template(user_, old["domains"])
    await template_store.delete(tid)
    return {"deleted": tid}


def test_limit(timeout_sec: float) -> float:
    """เพดานเวลาของปุ่ม "ทดสอบอ่าน" ทั้งชุด = 4 เท่าของ timeout (อย่างน้อย 5 วินาที ไม่เกิน 45 — ต่ำกว่า timeout ของหน้าเว็บ / nginx)
    แต่ละคำขอหมดเวลาตาม timeout อยู่แล้ว อุปกรณ์ที่ไม่ตอบจะจบใน ~1–2 เท่าของ timeout ; เพดานนี้กันกรณีตอบช้าทีละนิดจนรวมแล้วนานเกิน"""
    return min(45.0, max(5.0, timeout_sec * 4))


@router.post("/{domain}/modbus/test")
async def modbus_test(domain: PointDomain, body: dict = Body(...), user_: User = Depends(current_user)) -> dict:
    ensure(user_, f"{domain}:settings")
    """อ่าน register ของทุก field ที่มี reg (รวมที่ยังปิดอยู่ เพื่อดูค่าก่อนเลือกใช้) — ไม่บันทึกอะไร"""
    dev = _modbus(body.get("modbus"))
    if dev is None or not dev["host"] or not HOST_PATTERN.match(dev["host"]):
        raise HTTPException(422, detail={"errors": {"modbus": "modbus_host_invalid"}})
    raw = body.get("fields") if isinstance(body.get("fields"), list) else []
    fields = [f for f in (_field(domain, x) for x in raw[:80] if isinstance(x, dict)) if f is not None and "reg" in f]
    specs = specs_of({"modbus": dev, "fields": fields}, only_enabled=False)
    client = ModbusTcpClient(dev["host"], dev["port"], dev["timeoutSec"])
    started = time.monotonic()
    limit = test_limit(dev["timeoutSec"])

    async def run() -> tuple[dict, dict]:
        await client.connect()
        return await read_specs(client, specs) if specs else ({}, {})

    try:
        values, errors = await asyncio.wait_for(run(), limit)
    except asyncio.TimeoutError:
        return {"ok": False, "ms": int((time.monotonic() - started) * 1000), "error": f"timeout: no complete reply within {limit:g} s", "values": {}, "errors": {}}
    except ModbusError as exc:
        return {"ok": False, "ms": int((time.monotonic() - started) * 1000), "error": str(exc), "values": {}, "errors": {}}
    finally:
        await client.close()
    return {"ok": True, "ms": int((time.monotonic() - started) * 1000), "error": None, "values": values, "errors": errors}


@router.get("/{domain}")
async def list_points(domain: PointDomain, _: User = Depends(current_user)) -> list[dict]:
    return [_mask(c) for c in await repository.list_points(domain)]


@router.put("/{domain}/order")
async def reorder(domain: PointDomain, ids: list[str] = Body(...), user: User = Depends(current_user)) -> list[dict]:
    ensure(user, f"{domain}:settings")
    await repository.reorder(domain, ids, user.username)
    await ingestor.resync()
    return [_mask(c) for c in await repository.list_points(domain)]


@router.post("/{domain}/builtins")
async def restore_builtins(domain: PointDomain, user: User = Depends(current_user)) -> dict:
    ensure(user, f"{domain}:settings")
    added = await repository.restore_builtins(domain, [normalize_point(domain, i) for i in BUILTINS[domain]], user.username)
    if added:
        await ingestor.resync()
    return {"added": added, "points": [_mask(c) for c in await repository.list_points(domain)]}


@router.put("/{domain}/{point_id}")
async def upsert_point(domain: PointDomain, point_id: str, item: dict = Body(...), user: User = Depends(current_user)) -> dict:
    ensure(user, f"{domain}:settings")
    cfg = _clean(domain, item)
    if cfg["id"] != point_id:
        raise HTTPException(422, detail={"errors": {"id": "id_mismatch"}})
    old = await repository.get_point(domain, point_id)
    if old and old.get("createdAt"):
        cfg["createdAt"] = old["createdAt"]
    cfg = _keep_password(cfg, old)
    saved = await repository.upsert(domain, cfg, user.username)
    await ingestor.resync()
    return _mask(saved)


@router.delete("/{domain}/{point_id}")
async def delete_point(domain: PointDomain, point_id: str, user_: User = Depends(current_user)) -> dict:
    ensure(user_, f"{domain}:settings")
    if not await repository.delete(domain, point_id):
        raise HTTPException(404, "point not found")
    await ingestor.resync()
    return {"status": "deleted", "id": point_id}


def _refs(domain: str) -> list[str]:
    return ingestor.refs(domain)


@router.get("/{domain}/latest")
async def latest(domain: AnyDomain, _: User = Depends(current_user)) -> dict:
    # หน้าเว็บรับค่าเดียวกันนี้ทาง WebSocket ด้วย (ws.py — {"type": "points"}) ; endpoint นี้ใช้สำรองตอน WebSocket หลุด
    now = datetime.now(timezone.utc).timestamp()
    return {pid: ingestor.latest_view(domain, pid, now) for pid in _refs(domain)}


# ---------------------------------------------------------------- summary
def tz_of(name: str | None) -> ZoneInfo:
    try:
        return ZoneInfo(name or "Asia/Bangkok")
    except (ZoneInfoNotFoundError, ValueError):
        raise HTTPException(422, f"unknown time zone: {name}")


def _kinds(domain: str, pid: str) -> tuple[set[str], set[str]]:
    """(metric ที่เป็นมิเตอร์สะสม, metric ที่เป็นอัตรา/กำลัง → อินทิเกรตเป็นปริมาณ)"""
    if domain == "water":
        if pid == SUPPLY_ID:
            return {"meter_total"}, {"flow_rate"}
        cfg = ingestor.systems.get(pid) or {}
        s = cfg.get("sensors") or {}
        counters = {"meter_total"} if (s.get("meterTotal") or {}).get("enabled") else set()
        rates = {"flow_rate"} if (s.get("flowRate") or {}).get("enabled") else set()
        return counters, rates
    cfg = ingestor.points.get(domain, {}).get(pid) or {}
    counters, rates = set(), set()
    for f in cfg.get("fields", []):
        if not f["enabled"]:
            continue
        if f["kind"] == "counter":
            counters.add(f["key"])
        elif f["kind"] == "value" and (f["unit"] == "kW" or f["unit"].endswith("/h")):
            rates.add(f["key"])
    if domain == "electrical":
        # กำลังไฟฟ้ารวมอาจคำนวณจากกำลังรายเฟส
        if "kw" not in rates and {"kw_l1", "kw_l2", "kw_l3"} <= rates:
            rates.add("kw")
        rates -= {"kw_l1", "kw_l2", "kw_l3"}
    return counters, rates


def minute_source(domain: str) -> tuple[str, str]:
    """(FROM ..., คอลัมน์เวลา) ของข้อมูลรายนาที — TimescaleDB = continuous aggregate ; ไม่มี = รวมจากข้อมูลดิบ"""
    t = repository.TABLES[domain]
    if db.timescale_enabled:
        return t["agg1m"], "bucket"
    return (
        f"""(SELECT date_bin(INTERVAL '1 minute', time, TIMESTAMPTZ '2000-01-01') AS bucket, system_id, metric,
                    avg(value) AS avg, min(value) AS min, max(value) AS max, count(*) AS cnt
             FROM {t['readings']} WHERE time >= $3 AND time < $4 GROUP BY 1, 2, 3) m""",
        "bucket",
    )


@router.get("/{domain}/summary")
async def summary(domain: AnyDomain, tz: str | None = Query(None), _: User = Depends(current_user)) -> dict:
    """ยอดของแต่ละจุดในวันนี้ / เมื่อวาน / เดือนนี้ (ตามเขตเวลา tz)

    counter  = ค่าสูงสุด − ค่าต่ำสุดของมิเตอร์สะสมในช่วง (เช่น kWh, m³)
    integral = อินทิเกรตค่าเฉลี่ยรายนาทีของอัตรา/กำลัง (kW → kWh, m³/h → m³) — นาทีที่ไม่มีข้อมูลนับเป็น 0
    """
    zone = tz_of(tz)
    now_local = datetime.now(zone)
    today = now_local.replace(hour=0, minute=0, second=0, microsecond=0)
    yesterday = today - timedelta(days=1)
    month = today.replace(day=1)
    t0 = min(yesterday, month)
    t1 = datetime.now(timezone.utc) + timedelta(minutes=1)
    ids = _refs(domain)
    kinds = {pid: _kinds(domain, pid) for pid in ids}
    metrics = sorted({m for c, r in kinds.values() for m in c | r})
    out: dict[str, dict] = {pid: {"counter": {}, "integral": {}} for pid in ids}
    if not ids or not metrics:
        return {"tz": str(zone), "today": today.isoformat(), "yesterday": yesterday.isoformat(), "month": month.isoformat(), "points": out}
    src, tcol = minute_source(domain)
    rows = await db.pool().fetch(
        f"""SELECT system_id, metric,
                   max(max) FILTER (WHERE {tcol} >= $5) - min(min) FILTER (WHERE {tcol} >= $5) AS c_today,
                   max(max) FILTER (WHERE {tcol} >= $6 AND {tcol} < $5) - min(min) FILTER (WHERE {tcol} >= $6 AND {tcol} < $5) AS c_yesterday,
                   max(max) FILTER (WHERE {tcol} >= $7) - min(min) FILTER (WHERE {tcol} >= $7) AS c_month,
                   sum(avg) FILTER (WHERE {tcol} >= $5) / 60.0 AS i_today,
                   sum(avg) FILTER (WHERE {tcol} >= $6 AND {tcol} < $5) / 60.0 AS i_yesterday,
                   sum(avg) FILTER (WHERE {tcol} >= $7) / 60.0 AS i_month
            FROM {src}
            WHERE system_id = ANY($1::text[]) AND metric = ANY($2::text[]) AND {tcol} >= $3 AND {tcol} < $4
            GROUP BY system_id, metric""",
        ids, metrics, t0, t1, today, yesterday, month,
    )
    for r in rows:
        pid, metric = r["system_id"], r["metric"]
        if pid not in kinds:
            continue
        counters, rates = kinds[pid]
        if metric in counters:
            out[pid]["counter"][metric] = {"today": r["c_today"], "yesterday": r["c_yesterday"], "month": r["c_month"]}
        if metric in rates:
            out[pid]["integral"][metric] = {"today": r["i_today"], "yesterday": r["i_yesterday"], "month": r["i_month"]}
    return {"tz": str(zone), "today": today.isoformat(), "yesterday": yesterday.isoformat(), "month": month.isoformat(), "points": out}
