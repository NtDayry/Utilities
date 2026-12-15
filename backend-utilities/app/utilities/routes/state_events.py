"""/api/utilities/state-events — ประวัติการเปลี่ยนสถานะเปิด/ปิด (ปั๊มเดิน/หยุด, วาล์ว, burner, fault ...)

คำนวณจากข้อมูลดิบในตาราง readings (เก็บ RAW_RETENTION_DAYS วัน) — ค่า onoff บันทึกทันทีเมื่อสถานะเปลี่ยน
(recording.logStateChange) และบันทึกตามรอบปกติด้วย

POST body:
  domain   water | electrical | wastewater | boiler | solar | chiller
  series   [{id, metric}]  เช่น {"id": "__water_supply__", "metric": "pump1_running"}
  start/stop ISO 8601 (ช่วงไม่เกิน MAX_RANGE_DAYS วัน)

ตอบ series[i]:
  periods   ช่วงที่ค่า = 1 (เดิน/เปิด) [{start, end, durationSec, startExact, endExact, ongoing}]
            startExact / endExact = false เมื่อขอบของช่วงเป็นขอบของช่วงที่ค้นหา หรือขอบของช่วงขาดข้อมูล (ไม่ทราบเวลาจริง)
  unknown   ช่วงที่ไม่มีข้อมูล (ห่างกันเกิน gapSec) [{start, end, durationSec}] — สถานะไม่ทราบ ไม่นับเป็นเดินหรือหยุด
  onSec     เวลารวมที่ค่า = 1 ในช่วงที่ค้นหา
  starts / stops  จำนวนครั้งที่เปลี่ยน 0→1 / 1→0 (ค่าแรกหลังขาดข้อมูลเป็นสถานะตั้งต้น ไม่นับ)
  gapSec    ข้อมูลห่างกันเกินนี้ = ขาดข้อมูล (= 2 × max(รอบบันทึก, timeout ขาดการสื่อสาร) ของระบบ/จุด)
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.utilities import db
from app.utilities.auth import User, current_user
from app.utilities.points import repository
from app.utilities.recording import comm_timeout_sec, sample_sec
from app.utilities.services.ingest import ingestor

router = APIRouter(prefix="/state-events", tags=["state-events"])

MAX_RANGE_DAYS = 93
MAX_PERIODS = 5000


class SeriesIn(BaseModel):
    id: str = Field(..., max_length=64)
    metric: str = Field(..., max_length=64)


class StateEventsIn(BaseModel):
    domain: Literal["water", "electrical", "wastewater", "boiler", "solar", "chiller"]
    series: list[SeriesIn] = Field(..., min_length=1, max_length=20)
    start: datetime
    stop: datetime


def _aware(t: datetime) -> datetime:
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


def _iso(t: datetime) -> str:
    return t.astimezone(timezone.utc).isoformat()


def build(rows: list[tuple[datetime, float]], before: tuple[datetime, float] | None, start: datetime, stop: datetime,
          now: datetime, gap: float) -> dict:
    """rows = (เวลา, ค่า) ในช่วง [start, stop) เรียงตามเวลา ; before = แถวล่าสุดก่อน start (ถ้ามี)"""
    periods: list[dict] = []
    unknown: list[dict] = []
    starts = stops = 0
    on_since: datetime | None = None  # เวลาเริ่มของช่วงเดินที่ยังไม่จบ
    on_exact = False
    state: float | None = None
    last: datetime | None = None

    def close(at: datetime, exact: bool) -> None:
        nonlocal on_since
        if on_since is not None and len(periods) < MAX_PERIODS:
            periods.append({"start": _iso(on_since), "end": _iso(at), "durationSec": max(0.0, (at - on_since).total_seconds()),
                            "startExact": on_exact, "endExact": exact, "ongoing": False})
        on_since = None

    def gap_to(a: datetime, b: datetime) -> None:
        if (b - a).total_seconds() > 0:
            unknown.append({"start": _iso(a), "end": _iso(b), "durationSec": (b - a).total_seconds()})

    if before is not None and (start - before[0]).total_seconds() <= gap:
        state, last = before[1], start
        if state >= 0.5:
            on_since, on_exact = start, False
    for t, v in rows:
        on = v >= 0.5
        if last is None or (t - last).total_seconds() > gap:
            # เริ่มต้น / หลังขาดข้อมูล → สถานะตั้งต้น
            if last is None:
                gap_to(start, t)
            else:
                close(last, False)
                gap_to(last, t)
            state = v
            if on:
                on_since, on_exact = t, False
        elif on != (state is not None and state >= 0.5):
            if on:
                starts += 1
                on_since, on_exact = t, True
            else:
                stops += 1
                close(t, True)
            state = v
        last = t

    end = min(stop, now)
    if last is None:
        gap_to(start, end)
    elif (end - last).total_seconds() > gap:
        close(last, False)
        gap_to(last, end)
    elif on_since is not None:
        ongoing = stop >= now
        if len(periods) < MAX_PERIODS:
            periods.append({"start": _iso(on_since), "end": None if ongoing else _iso(end),
                            "durationSec": max(0.0, (end - on_since).total_seconds()),
                            "startExact": on_exact, "endExact": False, "ongoing": ongoing})
    on_sec = sum(p["durationSec"] for p in periods)
    return {"periods": periods, "unknown": unknown, "onSec": on_sec, "starts": starts, "stops": stops, "gapSec": gap}


@router.post("")
async def state_events(body: StateEventsIn, _: User = Depends(current_user)) -> dict:
    now = datetime.now(timezone.utc)
    start, stop = _aware(body.start), _aware(body.stop)
    if stop <= start:
        raise HTTPException(422, "stop must be after start")
    if stop - start > timedelta(days=MAX_RANGE_DAYS):
        raise HTTPException(422, f"range too long (> {MAX_RANGE_DAYS} days)")
    table = repository.TABLES[body.domain]["readings"]
    out = []
    async with db.pool().acquire() as conn:
        for s in body.series:
            cfg = ingestor.cfg_of(body.domain, s.id)
            gap = 2 * max(sample_sec(cfg), comm_timeout_sec(cfg))
            rows = await conn.fetch(
                f"SELECT time, value FROM {table} WHERE system_id = $1 AND metric = $2 AND time >= $3 AND time < $4 ORDER BY time",
                s.id, s.metric, start, min(stop, now),
            )
            before = await conn.fetchrow(
                f"SELECT time, value FROM {table} WHERE system_id = $1 AND metric = $2 AND time < $3 AND time >= $4 ORDER BY time DESC LIMIT 1",
                s.id, s.metric, start, start - timedelta(seconds=gap),
            )
            res = build([(r["time"], r["value"]) for r in rows], (before["time"], before["value"]) if before else None, start, stop, now, gap)
            out.append({"id": s.id, "metric": s.metric, **res})
    return {"start": _iso(start), "stop": _iso(stop), "series": out}
