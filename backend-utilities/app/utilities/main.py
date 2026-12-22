"""จุดเชื่อมส่วน Utilities เข้ากับแอปหลัก (app/main.py)

- start_utilities(): สร้างตาราง/นโยบาย TimescaleDB ของส่วนนี้ → เริ่ม alarm engine → เริ่มรับ MQTT
- stop_utilities(): ปิดตามลำดับกลับกัน
- utilities_routers(): router ทั้งหมดของส่วนนี้ พร้อม prefix

ต้องรันแอป 1 process เท่านั้น (MQTT / บันทึก / แจ้งเตือน อยู่ใน process เดียว) — ห้ามใช้ --workers > 1
"""
import asyncio
import logging

from fastapi import APIRouter

from app.utilities import db
from app.utilities.config import settings
from app.utilities.mqtt.hub import hub
from app.utilities.points import repository as points_repo
from app.utilities.points.builtins import BUILTINS
from app.utilities.modbus import template_store
from app.utilities.modbus.templates import upgrade_el_line_voltages, upgrade_smartlogger_fields, upgrade_tica_comp_on
from app.utilities.points.model import normalize_point
from app.utilities.routes import alarms, history, mqtt, points, settings as settings_routes, state_events, water_supply, water_systems, ws
from app.utilities.routes import chiller, chiller_pumps, generator
from app.utilities.services.alarms import engine
from app.utilities.services.chiller_pumps import pumps as chiller_pumps_svc
from app.utilities.services.gen_events import gen_events
from app.utilities.services.ingest import ingestor
from app.utilities.water.supply_source import source as supply_source

log = logging.getLogger("utilities")

health_router = APIRouter(tags=["utilities"])


@health_router.get("/health")
async def utilities_health() -> dict:
    try:
        await db.pool().fetchval("SELECT 1")
        db_ok = True
    except Exception:
        db_ok = False
    st = hub.status()
    return {
        "status": "ok" if db_ok else "degraded",
        "database": db_ok,
        "timescaledb": db.timescale_enabled,
        "mqttConnected": sum(1 for c in st if c["connected"]),
        "mqttBrokers": len(st),
        "systems": len(ingestor.systems),
        "dropped": ingestor.dropped,
        # ค่าที่ใช้เมื่อระบบ/จุดไม่ได้ตั้ง recording.sampleSec / commTimeoutSec (หน้าเว็บแสดงเป็นค่าเริ่มต้น)
        "recordingDefaults": {"sampleSec": settings.METRIC_SAMPLE_SEC, "commTimeoutSec": settings.COMM_TIMEOUT_SEC},
    }


def utilities_routers() -> list[tuple[APIRouter, str]]:
    p = settings.API_PREFIX
    return [(health_router, p), (water_systems.router, p), (alarms.router, p), (mqtt.router, p), (settings_routes.router, p), (water_supply.router, p), (points.router, p), (generator.router, p), (chiller.router, p), (chiller_pumps.router, p), (history.router, p), (state_events.router, p), (ws.router, "")]


# ลองเริ่มใหม่อัตโนมัติเมื่อเริ่มไม่สำเร็จ (เช่น DB / TimescaleDB ยังไม่พร้อมตอน Docker เพิ่งขึ้น)
# ระหว่างรอ API ส่วนนี้ตอบ 503 — สำเร็จเมื่อไหร่ใช้งานได้ทันที ไม่ต้อง restart container
RETRY_FIRST_SEC = 5
RETRY_MAX_SEC = 60

_started = False
_retry_task: asyncio.Task | None = None


async def _start_once() -> None:
    await db.init_db()
    await supply_source.load()
    # จุดวัดไฟฟ้า / หน่วยบำบัดน้ำเสียตั้งต้นของโรงงาน (ครั้งเดียวต่อ id)
    for domain, items in BUILTINS.items():
        added = await points_repo.seed_builtins(domain, [normalize_point(domain, i) for i in items])
        if added:
            log.info("seeded %d %s point(s)", added, domain)
    # ชุด register สำเร็จรูปตั้งต้น (ครั้งเดียวต่อ id — หลังจากนั้นแก้ / ลบได้จากหน้าตั้งค่า)
    added_tpl = await template_store.seed_builtins()
    if added_tpl:
        log.info("seeded modbus template(s): %s", ", ".join(added_tpl))
    # จุดโซลาร์ (SmartLogger) ที่สร้างก่อนเพิ่ม register ชุดใหม่ → เติม field ที่ขาด (สตริง PV / AC ของอินเวอร์เตอร์ / ขนาดแผง)
    for cfg in await points_repo.list_points("solar"):
        up = upgrade_smartlogger_fields(cfg)
        norm = normalize_point("solar", up) if up else None
        if norm:
            await points_repo.upsert("solar", norm, "system")
            log.info("solar point %s: added %d SmartLogger field(s)", cfg.get("id"), len(norm["fields"]) - len(cfg.get("fields") or []))
    # มิเตอร์ไฟฟ้า (PM2230 / PM5350 / DSE7320) ที่สร้างก่อนมีแรงดันสายรายเฟส → เติม register L1-L2 / L2-L3 / L3-L1
    for cfg in await points_repo.list_points("electrical"):
        up = upgrade_el_line_voltages(cfg)
        norm = normalize_point("electrical", up) if up else None
        if norm:
            await points_repo.upsert("electrical", norm, "system")
            log.info("electrical point %s: added line-to-line voltage registers", cfg.get("id"))
    # ชิลเลอร์ TICA ที่สร้างก่อนมีสถานะเดินคอมเพรสเซอร์ (FC04 off7) → เติม m<n>_comp_on
    for cfg in await points_repo.list_points("chiller"):
        up = upgrade_tica_comp_on(cfg)
        norm = normalize_point("chiller", up) if up else None
        if norm:
            await points_repo.upsert("chiller", norm, "system")
            log.info("chiller point %s: added compressor running registers", cfg.get("id"))
    if settings.ALARM_ENGINE_ENABLED:
        await engine.start()
    await gen_events.start()
    await ingestor.start()
    # ระบบปั๊มน้ำเย็นชิลเลอร์ (dry-run จนกว่าจะยืนยันการเดินสาย — services/chiller_pumps.py)
    await chiller_pumps_svc.start()


async def _cleanup_failed_start() -> None:
    # ปิดเฉพาะส่วนของ Utilities ให้กลับเป็นสถานะ "ยังไม่เริ่ม" (API ตอบ 503 ชัดเจน แทนการทำงานครึ่งๆ กลางๆ)
    # ไม่ปิด MQTT hub: Purified Water ใช้ hub ร่วมกัน และ ingestor.resync() เทียบ subscription เดิมให้เองตอนลองใหม่
    for step in (chiller_pumps_svc.stop, ingestor.stop, gen_events.stop, engine.stop, db.close_db):
        try:
            await step()
        except Exception:
            log.debug("cleanup step %s failed", getattr(step, "__qualname__", step), exc_info=True)


async def _try_start() -> bool:
    global _started
    try:
        await _start_once()
    except Exception:
        log.exception("utilities failed to start — water-system / MQTT features are unavailable (will retry)")
        await _cleanup_failed_start()
        return False
    _started = True
    log.info("utilities started")
    return True


async def _retry_loop() -> None:
    delay = RETRY_FIRST_SEC
    attempt = 1
    while True:
        await asyncio.sleep(delay)
        attempt += 1
        log.info("utilities: retrying start (attempt %d)", attempt)
        if await _try_start():
            return
        delay = min(delay * 2, RETRY_MAX_SEC)


async def start_utilities() -> bool:
    """เริ่มส่วน Utilities — ถ้าไม่สำเร็จจะลองใหม่เบื้องหลังเรื่อยๆ (5s, 10s, 20s ... สูงสุดทุก 60s)"""
    global _retry_task
    if await _try_start():
        return True
    _retry_task = asyncio.create_task(_retry_loop(), name="utilities-start-retry")
    return False


async def stop_utilities() -> None:
    """ปิดส่วน Utilities — เรียกได้เสมอ (ยกเลิกการลองใหม่ที่ค้างอยู่ด้วย)"""
    global _retry_task, _started
    if _retry_task is not None:
        _retry_task.cancel()
        await asyncio.gather(_retry_task, return_exceptions=True)
        _retry_task = None
    if _started:
        await chiller_pumps_svc.stop()
        await ingestor.stop()
        await gen_events.stop()
        await engine.stop()
    await hub.close()
    await db.close_db()
    _started = False
