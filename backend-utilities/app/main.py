import asyncio
import logging
import re
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.api.router import api_router
from app.core.config import settings
from app.db.session import init_db, wait_for_db
from app.utilities.main import start_utilities, stop_utilities, utilities_routers

logging.basicConfig(
    level=getattr(logging, settings.LOG_LEVEL.upper(), logging.INFO),
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("purifield_app")


class _PollingAccessFilter(logging.Filter):
    """ไม่บันทึก access log ของ request ที่หน้าเว็บเรียกซ้ำเป็นรอบ (poll) เมื่อสำเร็จ

    จอมอนิเตอร์ที่เปิด 24/7 ยิง request พวกนี้หลายหมื่นครั้งต่อวัน — request ที่ error และ request อื่นยังบันทึกตามปกติ
    (รายการเดียวกับ map $loggable ใน nginx/templates/default.conf.template)
    """

    _PATTERNS = (
        ("GET", re.compile(r"^/api/utilities/points/[^/]+/(latest|summary)$")),
        ("GET", re.compile(r"^/api/utilities/(health|alarms/events|settings)$")),
        ("POST", re.compile(r"^/api/utilities/history/aggregate$")),
        ("GET", re.compile(r"^/api/(sensors/configs|alerts/rules|purified-water/mqtt/sources)$")),
        ("GET", re.compile(r"^/(api/)?health$")),  # docker healthcheck
    )

    def filter(self, record: logging.LogRecord) -> bool:
        args = record.args
        # uvicorn: (client_addr, method, full_path, http_version, status_code)
        if not isinstance(args, tuple) or len(args) < 5:
            return True
        method, full_path, status_code = args[1], str(args[2]), args[4]
        try:
            if int(status_code) >= 400:
                return True
        except (TypeError, ValueError):
            return True
        path = full_path.split("?", 1)[0]
        method = "GET" if method == "HEAD" else method
        return not any(m == method and rx.match(path) for m, rx in self._PATTERNS)


logging.getLogger("uvicorn.access").addFilter(_PollingAccessFilter())


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application startup and shutdown lifespan context."""
    # ตอนเปิดเครื่อง Docker start ทุก container พร้อมกัน (ไม่สน depends_on) — utilities-db อาจยัง recovery อยู่
    # ต้องรอให้รับ connection ได้ก่อน ไม่งั้น init_db (สร้างตาราง/เพิ่มคอลัมน์) จะพังและไม่ได้รันอีกจนกว่าจะ restart
    await wait_for_db()

    logger.info("Initializing database schema and TimescaleDB hypertables...")
    try:
        await init_db()
        logger.info("Database initialization completed successfully.")
        from app.core.redis_client import preload_sensor_configs_cache
        await preload_sensor_configs_cache()
    except Exception as e:
        logger.error(f"Failed to initialize database: {e}", exc_info=True)

    # Start backup scheduler background worker
    from app.services.backup_scheduler import backup_scheduler_worker
    backup_task = asyncio.create_task(backup_scheduler_worker())

    # Utilities (ระบบน้ำ / MQTT / แจ้งเตือน) — เริ่มหลังฐานข้อมูลหลักพร้อม
    await start_utilities()

    # Purified Water: รับค่าเซนเซอร์จาก MQTT (ใช้ MQTT hub ของส่วน Utilities) — แทนตัวอ่าน Modbus RS485
    from app.purified_water.mqtt_ingest import ingest as pw_mqtt_ingest
    pw_mqtt_started = False
    try:
        await pw_mqtt_ingest.start()
        pw_mqtt_started = True
    except Exception:
        logger.exception("purified water MQTT ingest failed to start")

    yield

    if pw_mqtt_started:
        await pw_mqtt_ingest.stop()
    # เรียกเสมอ: ถ้ายังเริ่มไม่สำเร็จจะยกเลิกการลองใหม่ที่ค้างอยู่
    await stop_utilities()

    # Cancel backup scheduler on shutdown
    backup_task.cancel()
    try:
        await backup_task
    except asyncio.CancelledError:
        pass

    logger.info("Application shutting down...")


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url="/redoc",
)

# Configure CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ไฟล์ที่ผู้ใช้อัปโหลด (/static/... , /storage/...) เสิร์ฟได้เฉพาะรูป — ไฟล์ชนิดอื่น (เช่น .html ที่ค้างจากก่อนแก้) = 404
# และทุกคำตอบใส่ X-Content-Type-Options: nosniff (browser ไม่เดาชนิดไฟล์เอง)
UPLOAD_PATH_PREFIXES = ("/static/", "/storage/")
UPLOAD_SERVE_EXTS = (".jpg", ".jpeg", ".png", ".webp", ".gif")


class UploadSafetyMiddleware:
    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        path = scope.get("path", "")
        if path.startswith(UPLOAD_PATH_PREFIXES) and not path.lower().endswith(UPLOAD_SERVE_EXTS):
            await send({"type": "http.response.start", "status": 404,
                        "headers": [(b"content-type", b"text/plain"), (b"x-content-type-options", b"nosniff")]})
            return await send({"type": "http.response.body", "body": b"Not Found"})

        async def send_wrapper(message):
            if message["type"] == "http.response.start":
                headers = [h for h in message.get("headers", []) if h[0].lower() != b"x-content-type-options"]
                headers.append((b"x-content-type-options", b"nosniff"))
                message = {**message, "headers": headers}
            await send(message)

        return await self.app(scope, receive, send_wrapper)


app.add_middleware(UploadSafetyMiddleware)

from app.api.ws_sensor import router as ws_sensor_router
from app.api.ws_monitor import router as ws_monitor_router
from app.websocket.backup_ws import router as ws_backup_router

# Include WebSocket sensor endpoints at root level (/ws/sensor-data & /ws/sensor-ingest)
app.include_router(ws_sensor_router)

# Include system monitor WebSocket endpoint at root level (/ws/monitor)
app.include_router(ws_monitor_router)

# Include backup & restore WebSocket endpoint at root level (/ws/backup)
app.include_router(ws_backup_router)

# Utilities API (/api/utilities/*) + WebSocket (/ws/utilities/mqtt)
# ต้อง include ก่อน api_router ไม่มีผลกับ path เพราะ prefix ไม่ซ้ำกัน แต่ใส่ไว้ก่อนให้อ่านง่าย
for _r, _prefix in utilities_routers():
    app.include_router(_r, prefix=_prefix)

# Include main API router
app.include_router(api_router, prefix="/api")

# Serve uploaded static files if directory exists
if settings.UPLOAD_DIR.exists():
    app.mount("/static/uploads", StaticFiles(directory=str(settings.UPLOAD_DIR)), name="uploads")
if settings.UPLOAD_PROFILE_DIR.exists():
    app.mount("/static/profile", StaticFiles(directory=str(settings.UPLOAD_PROFILE_DIR)), name="profile_uploads")
if settings.SUPPORT_TEAM_DIR.exists():
    app.mount("/storage/support-team", StaticFiles(directory=str(settings.SUPPORT_TEAM_DIR)), name="support_team_storage")


@app.get("/")
async def root():
    return {
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "status": "online",
        "docs": "/docs",
    }


@app.get("/health")
async def health_check():
    """Root healthcheck endpoint."""
    return {"status": "ok", "service": settings.APP_NAME}
