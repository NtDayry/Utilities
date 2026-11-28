"""/api/utilities/mqtt — ทดสอบการเชื่อมต่อ + สแกนข้อความ (หน้าต่าง "เพิ่มระบบ") และสถานะการเชื่อมต่อ"""
import asyncio
import json
import time
import uuid

import aiomqtt
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.utilities.auth import ANY_SETTINGS_PERMS, User, require_perm
from app.utilities.config import settings
from app.utilities.modbus import gateway as modbus_gateway
from app.utilities.mqtt.hub import Broker, client_kwargs, default_broker, hub
from app.utilities.routes.water_systems import PASSWORD_MASK
from app.utilities.points import repository as points_repo
from app.utilities.points.model import DOMAINS as POINT_DOMAINS
from app.utilities.water import repository
from app.utilities.water.supply_source import SYSTEM_ID as SUPPLY_SYSTEM_ID, source as supply_source
from app.utilities.water.model import guess_level_path, is_valid_topic, scan_payload

router = APIRouter(prefix="/mqtt", tags=["mqtt"])


class BrokerIn(BaseModel):
    url: str = ""
    username: str = ""
    password: str = ""


class ProbeIn(BaseModel):
    broker: BrokerIn | None = None
    topic: str
    timeout_sec: float = Field(10, ge=1, le=30)
    # แก้ระบบเดิม: ไม่ส่งรหัสผ่านมา = ใช้รหัสผ่านที่บันทึกไว้ของระบบนี้ (จุดไฟฟ้า/น้ำเสีย = "<domain>:<id>")
    system_id: str | None = None
    # broker = modbus://... (อุปกรณ์ Modbus TCP): อ่าน register 1 ครั้งแทนการรอข้อความ — {ตำแหน่งใน payload: "@unit:addr:type[:fn][/gain]"}
    registers: dict[str, str] | None = None


@router.post("/probe")
async def probe(body: ProbeIn, _: User = Depends(require_perm(*ANY_SETTINGS_PERMS))) -> dict:
    """เชื่อมต่อ broker → รอข้อความแรกของ topic → คืนข้อความ + รายการตำแหน่งข้อมูลที่เลือกได้"""
    if not is_valid_topic(body.topic):
        raise HTTPException(422, detail={"errors": {"topic": "topic_invalid"}})
    if body.broker and modbus_gateway.is_modbus_url(body.broker.url):
        res = await modbus_gateway.probe(body.broker.url.strip(), body.registers or {})
        if res["ok"]:
            points = scan_payload(res["payload"])
            res.update(topic=body.topic, points=points, guessedLevelPath=guess_level_path(points))
        return res
    if body.broker and body.broker.url:
        password = body.broker.password
        # ไม่ส่งรหัสผ่าน / ส่งค่าที่ปิดบังไว้ = ใช้รหัสผ่านที่บันทึกไว้ของระบบนี้
        if password == PASSWORD_MASK:
            password = ""
        if not password and body.system_id == SUPPLY_SYSTEM_ID:
            saved_b = supply_source.cfg.get("broker") or {}
            if saved_b.get("url") == body.broker.url:
                password = saved_b.get("password") or ""
        elif not password and body.system_id and body.system_id.split(":", 1)[0] in POINT_DOMAINS:
            domain, pid = body.system_id.split(":", 1)
            saved = await points_repo.get_point(domain, pid)
            if saved and saved.get("broker") and saved["broker"].get("url") == body.broker.url:
                password = saved["broker"].get("password") or ""
        elif not password and body.system_id:
            saved = await repository.get_system(body.system_id)
            if saved and saved.get("broker") and saved["broker"].get("url") == body.broker.url:
                password = saved["broker"].get("password") or ""
        broker = Broker(body.broker.url, body.broker.username, password)
    else:
        broker = default_broker()
    try:
        kwargs = client_kwargs(broker)
    except ValueError as exc:
        return {"ok": False, "stage": "connect", "error": str(exc)}

    started = time.monotonic()
    try:
        async with aiomqtt.Client(identifier=f"{settings.MQTT_CLIENT_PREFIX}-probe-{uuid.uuid4().hex[:6]}", **kwargs) as client:
            await client.subscribe(body.topic, qos=0)
            connected_ms = int((time.monotonic() - started) * 1000)
            try:
                async with asyncio.timeout(body.timeout_sec):
                    async for msg in client.messages:
                        try:
                            data = json.loads(msg.payload.decode("utf-8"))
                        except (ValueError, UnicodeDecodeError, AttributeError):
                            continue
                        if isinstance(data, dict):
                            points = scan_payload(data)
                            return {
                                "ok": True,
                                "connectedMs": connected_ms,
                                "topic": str(msg.topic),
                                "payload": data,
                                "points": points,
                                "guessedLevelPath": guess_level_path(points),
                            }
            except TimeoutError:
                return {"ok": False, "stage": "message", "connectedMs": connected_ms, "error": "no_message"}
    except aiomqtt.MqttError as exc:
        return {"ok": False, "stage": "connect", "error": str(exc)}
    except OSError as exc:
        return {"ok": False, "stage": "connect", "error": str(exc)}
    return {"ok": False, "stage": "message", "error": "no_message"}


@router.get("/status")
async def status(_: User = Depends(require_perm(*ANY_SETTINGS_PERMS))) -> list[dict]:
    return hub.status()
