"""/api/utilities/history/aggregate — ค่ารวมตามช่วงเวลา (รายงาน / กราฟย้อนหลัง) ของทุกระบบ

POST body:
  domain     water | electrical | wastewater | boiler | solar | chiller
  series     [{id, metric}]  (id ของระบบ/จุด — บ่อประปา + ปั๊ม = "__water_supply__")
  start/stop ISO 8601
  aggregate  5m | 15m | 30m | 1h | 1d | 1mo | 1y   (ช่วงแบ่งตามเขตเวลา tz)
  tz         เช่น Asia/Bangkok (ค่าเริ่มต้น)

ตอบ: buckets = เวลาเริ่มของทุกช่วง (เก่า → ใหม่, ไม่เกินเวลาปัจจุบัน) ;
     series[i] = {id, metric, avg, min, max, n} — array ยาวเท่า buckets (ช่วงที่ไม่มีข้อมูล = null)
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.utilities import db
from app.utilities.auth import User, current_user
from app.utilities.points import repository
from app.utilities.routes.points import tz_of

router = APIRouter(prefix="/history", tags=["history"])

Aggregate = Literal["5m", "15m", "30m", "1h", "1d", "1mo", "1y"]
STEP_MIN = {"5m": 5, "15m": 15, "30m": 30, "1h": 60}
TRUNC = {"1d": "day", "1mo": "month", "1y": "year"}
MAX_BUCKETS = 5000


class SeriesIn(BaseModel):
    id: str = Field(..., max_length=64)
    metric: str = Field(..., max_length=64)


class AggregateIn(BaseModel):
    domain: Literal["water", "electrical", "wastewater", "boiler", "solar", "chiller"]
    series: list[SeriesIn] = Field(..., min_length=1, max_length=80)
    start: datetime
    stop: datetime
    aggregate: Aggregate = "1h"
    tz: str | None = None


def _aware(t: datetime) -> datetime:
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


def _buckets(start: datetime, stop: datetime, agg: str, zone) -> list[datetime]:
    """เวลาเริ่มของทุกช่วง (ตามเขตเวลา) ที่ทับกับ [start, stop)"""
    s = start.astimezone(zone)
    out: list[datetime] = []
    if agg in STEP_MIN:
        step = timedelta(minutes=STEP_MIN[agg])
        midnight = s.replace(hour=0, minute=0, second=0, microsecond=0)
        b = midnight + ((s - midnight) // step) * step
        while b < stop and len(out) <= MAX_BUCKETS:
            out.append(b)
            b = (b.astimezone(timezone.utc) + step).astimezone(zone)
        return out
    if agg == "1d":
        b = s.replace(hour=0, minute=0, second=0, microsecond=0)
    elif agg == "1mo":
        b = s.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    else:
        b = s.replace(month=1, day=1, hour=0, minute=0, second=0, microsecond=0)
    while b < stop and len(out) <= MAX_BUCKETS:
        out.append(b)
        if agg == "1d":
            nxt = (b + timedelta(days=1)).replace(tzinfo=None)
        elif agg == "1mo":
            nxt = b.replace(tzinfo=None, year=b.year + (b.month == 12), month=b.month % 12 + 1)
        else:
            nxt = b.replace(tzinfo=None, year=b.year + 1)
        b = nxt.replace(tzinfo=zone)
    return out


@router.post("/aggregate")
async def aggregate(body: AggregateIn, _: User = Depends(current_user)) -> dict:
    zone = tz_of(body.tz)
    start = _aware(body.start)
    stop = min(_aware(body.stop), datetime.now(timezone.utc))
    if stop <= start:
        return {"tz": str(zone), "aggregate": body.aggregate, "buckets": [], "series": [
            {"id": s.id, "metric": s.metric, "avg": [], "min": [], "max": [], "n": []} for s in body.series]}
    buckets = _buckets(start, stop, body.aggregate, zone)
    if len(buckets) > MAX_BUCKETS:
        raise HTTPException(422, f"too many buckets (> {MAX_BUCKETS}) — use a larger aggregate")
    t = repository.TABLES[body.domain]
    q0 = buckets[0] if buckets else start

    # แหล่งข้อมูล: 5m/15m/30m = รายนาที, ตั้งแต่ 1h = รายชั่วโมง (TimescaleDB) ; ไม่มี TimescaleDB = ข้อมูลดิบ
    if db.timescale_enabled:
        src, tcol = (t["agg1m"] if body.aggregate in ("5m", "15m", "30m") else t["agg1h"]), "bucket"
        agg_sql = "sum(avg * cnt) / NULLIF(sum(cnt), 0), min(min), max(max), sum(cnt)"
    else:
        src, tcol = t["readings"], "time"
        agg_sql = "avg(value), min(value), max(value), count(*)"
    if body.aggregate in STEP_MIN:
        origin = q0.astimezone(zone).replace(hour=0, minute=0, second=0, microsecond=0)
        bucket_sql = f"date_bin(INTERVAL '{STEP_MIN[body.aggregate]} minutes', {tcol}, $6::timestamptz)"
        extra = [origin]
    else:
        bucket_sql = f"date_trunc('{TRUNC[body.aggregate]}', {tcol} AT TIME ZONE $6) AT TIME ZONE $6"
        extra = [str(zone)]

    ids = sorted({s.id for s in body.series})
    metrics = sorted({s.metric for s in body.series})
    rows = await db.pool().fetch(
        f"""SELECT {bucket_sql} AS b, system_id, metric, {agg_sql}
            FROM {src}
            WHERE system_id = ANY($1::text[]) AND metric = ANY($2::text[]) AND {tcol} >= $3 AND {tcol} < $4 AND $5::int >= 0
            GROUP BY 1, 2, 3""",
        ids, metrics, q0, stop, 0, *extra,
    )
    index = {b.astimezone(timezone.utc): i for i, b in enumerate(buckets)}
    want = {(s.id, s.metric): k for k, s in enumerate(body.series)}
    n = len(buckets)
    series = [{"id": s.id, "metric": s.metric, "avg": [None] * n, "min": [None] * n, "max": [None] * n, "n": [0] * n} for s in body.series]
    for r in rows:
        k = want.get((r["system_id"], r["metric"]))
        i = index.get(r["b"].astimezone(timezone.utc)) if r["b"] is not None else None
        if k is None or i is None:
            continue
        s = series[k]
        s["avg"][i], s["min"][i], s["max"][i], s["n"][i] = r[3], r[4], r[5], int(r[6] or 0)
    return {"tz": str(zone), "aggregate": body.aggregate, "buckets": [b.isoformat() for b in buckets], "series": series}
