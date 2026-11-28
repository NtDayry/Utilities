"""การตั้งค่าการบันทึกของแต่ละระบบ / จุดวัด (config["recording"]) — ใช้ร่วมกันทุก domain

    sampleSec       บันทึกค่าตามรอบทุกกี่วินาที (None = METRIC_SAMPLE_SEC ใน .env)
    commTimeoutSec  ไม่มีข้อความเกินกี่วินาที = ขาดการสื่อสาร (None = COMM_TIMEOUT_SEC ใน .env)
    logStateChange  ค่าเปิด/ปิด (onoff) บันทึกทันทีเมื่อสถานะเปลี่ยน (นอกเหนือจากรอบปกติ)
    stateHoldSec    สถานะใหม่ต้องค้างอย่างน้อยกี่วินาทีจึงนับว่าเปลี่ยนจริง (กันสัญญาณกระพริบ)

ถ้าแก้ ให้แก้ frontend (src/lib/recording.ts) ด้วย
"""
from __future__ import annotations

import math
from typing import Any

# ไฟล์นี้ต้อง import ได้โดยไม่มี config (water/model.py ใช้ และถูกทดสอบ parity แบบไม่มี dependency)

SAMPLE_MIN, SAMPLE_MAX = 1, 3600
COMM_MIN, COMM_MAX = 10, 86400
HOLD_MIN, HOLD_MAX = 0, 60
DEFAULT_HOLD = 2


def default_recording() -> dict:
    return {"sampleSec": None, "commTimeoutSec": None, "logStateChange": True, "stateHoldSec": DEFAULT_HOLD}


def _int_in(v: Any, lo: int, hi: int) -> int | None:
    """จำนวนเต็มในช่วง [lo, hi] — ว่าง / ไม่ใช่ตัวเลข = None ; เกินช่วง = ตัดให้อยู่ในช่วง"""
    if v is None or v == "" or isinstance(v, bool):
        return None
    if isinstance(v, str):
        try:
            v = float(v.strip())
        except ValueError:
            return None
    if not isinstance(v, (int, float)) or not math.isfinite(float(v)):
        return None
    return int(min(hi, max(lo, math.floor(float(v) + 0.5))))  # = Math.round ของ JS


def normalize_recording(inp: Any) -> dict:
    d = inp if isinstance(inp, dict) else {}
    hold = _int_in(d.get("stateHoldSec"), HOLD_MIN, HOLD_MAX)
    return {
        "sampleSec": _int_in(d.get("sampleSec"), SAMPLE_MIN, SAMPLE_MAX),
        "commTimeoutSec": _int_in(d.get("commTimeoutSec"), COMM_MIN, COMM_MAX),
        "logStateChange": d["logStateChange"] if isinstance(d.get("logStateChange"), bool) else True,
        "stateHoldSec": hold if hold is not None else DEFAULT_HOLD,
    }


def sample_sec(cfg: dict | None) -> float:
    from app.utilities.config import settings

    v = ((cfg or {}).get("recording") or {}).get("sampleSec")
    return float(v) if v else float(settings.METRIC_SAMPLE_SEC)


def comm_timeout_sec(cfg: dict | None) -> float:
    from app.utilities.config import settings

    v = ((cfg or {}).get("recording") or {}).get("commTimeoutSec")
    return float(v) if v else float(settings.COMM_TIMEOUT_SEC)


def log_state_change(cfg: dict | None) -> bool:
    r = (cfg or {}).get("recording") or {}
    return r.get("logStateChange") is not False


def state_hold_sec(cfg: dict | None) -> float:
    r = (cfg or {}).get("recording") or {}
    v = r.get("stateHoldSec")
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else float(DEFAULT_HOLD)
