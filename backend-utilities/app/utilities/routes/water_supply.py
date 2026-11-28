"""/api/utilities/water-supply — แหล่งข้อมูล MQTT ของบ่อน้ำประปาโรงงาน + ระบบปั๊ม (คอนโทรลเลอร์ WaterLevel)

GET /water-supply/source   (login)  topic + broker ที่ใช้ (ไม่มีชื่อผู้ใช้/รหัสผ่าน) — หน้าเว็บใช้ subscribe ผ่าน /ws/utilities/mqtt
GET /water-supply/mqtt     (admin)  ค่าที่ตั้งไว้ (รหัสผ่านปิดบัง)
PUT /water-supply/mqtt     (admin)  บันทึก — broker = null : ใช้ broker พื้นฐานของ backend ; รหัสผ่าน "********" = ใช้รหัสผ่านเดิม
                                    recording / registers ไม่ส่ง = ใช้ค่าเดิม
                                    broker modbus://host:port = อุปกรณ์ Modbus TCP — registers = {ตำแหน่ง: "@unit:addr:type[:fn][/gain]"}
ทดสอบก่อนบันทึก: POST /mqtt/probe {broker, topic, system_id: "__water_supply__"}
"""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.utilities.auth import User, current_user, require_perm
from app.utilities.modbus.gateway import is_modbus_url
from app.utilities.mqtt.hub import check_broker_url
from app.utilities.recording import normalize_recording
from app.utilities.routes.water_systems import PASSWORD_MASK
from app.utilities.services.ingest import ingestor
from app.utilities.water.model import is_valid_topic
from app.utilities.water.supply_source import REGISTER_PATHS, SYSTEM_ID, normalize_registers, source

router = APIRouter(prefix="/water-supply", tags=["water-supply"])


class BrokerIn(BaseModel):
    url: str = Field("", max_length=255)
    username: str = Field("", max_length=100)
    password: str = Field("", max_length=255)


class SourceIn(BaseModel):
    topic: str = Field(..., max_length=200)
    broker: BrokerIn | None = None
    recording: dict | None = None
    registers: dict[str, str] | None = None


def _masked(cfg: dict) -> dict:
    b = cfg.get("broker")
    return {
        "topic": cfg["topic"],
        "broker": None if not b else {"url": b["url"], "username": b["username"], "password": PASSWORD_MASK if b.get("password") else ""},
        "recording": normalize_recording(cfg.get("recording")),
        "registers": cfg.get("registers") or {},
        "registerPaths": list(REGISTER_PATHS),
    }


@router.get("/source")
async def get_source(_: User = Depends(current_user)) -> dict:
    b = source.broker()
    return {"systemId": SYSTEM_ID, "topic": source.topic, "brokerUrl": b.url, "customBroker": source.cfg.get("broker") is not None}


@router.get("/mqtt")
async def get_mqtt(_: User = Depends(require_perm("water:settings"))) -> dict:
    return _masked(source.cfg)


@router.put("/mqtt")
async def put_mqtt(body: SourceIn, user: User = Depends(require_perm("water:settings"))) -> dict:
    topic = body.topic.strip()
    errors: dict[str, str] = {}
    if not is_valid_topic(topic) or topic.endswith(("/set", "/settings", "/configs")):
        errors["topic"] = "topic_invalid"
    broker = None
    if body.broker and body.broker.url.strip():
        url = body.broker.url.strip()
        try:
            check_broker_url(url)
        except ValueError:
            errors["url"] = "broker_url_invalid"
        password = body.broker.password
        old = source.cfg.get("broker") or {}
        if password == PASSWORD_MASK:
            password = old.get("password", "") if old.get("url") == url else ""
        broker = {"url": url, "username": body.broker.username.strip(), "password": password}
    if errors:
        raise HTTPException(422, detail={"errors": errors})
    recording = normalize_recording(body.recording if body.recording is not None else source.cfg.get("recording"))
    registers = normalize_registers(body.registers) if body.registers is not None else source.cfg.get("registers") or {}
    if broker and is_modbus_url(broker["url"]) and not registers:
        errors["registers"] = "registers_required"
        raise HTTPException(422, detail={"errors": errors})
    await source.save({"topic": topic, "broker": broker, "recording": recording, "registers": registers}, user.username)
    await ingestor.resync()
    return _masked(source.cfg)
