"""บันทึกเหตุการณ์ของเครื่องปั่นไฟ (electrical.gen_events) — แยกจากค่าที่วัดได้ (el_readings) ไม่ปนกราฟ / ค่าเฉลี่ย

DSE7320 (GenComm) ไม่มี register ของ Event log ให้อ่านผ่าน Modbus (log ในเครื่องอ่านได้เฉพาะ DSE Configuration Suite)
จึงบันทึกเองจากค่าที่อ่านได้:
    ออนไลน์อยู่      start / stop (running 0↔1), alarm_on / alarm_off (Shutdown / Trip / Warning), mode (โหมดคอนโทรลเลอร์)
    ขาดการเชื่อมต่อ   comm_lost (เวลาที่ได้ข้อมูลล่าสุด) / comm_restored
    ช่วงที่ไม่มีข้อมูล  offline_summary = ผลต่างตัวนับในเครื่อง (จำนวนครั้งสตาร์ท / ชั่วโมงเดิน / kWh) ระหว่างก่อนขาดกับตอนกลับมา
                     — ไฟดับทั้งโรงงานจนเซิร์ฟเวอร์ดับก็ยังรู้ว่าเครื่องทำงานไปเท่าไร (แต่ไม่รู้เวลาสตาร์ท/ดับที่แน่นอนของช่วงนั้น)
สถานะล่าสุด (ตัวนับ / เวลา) เก็บใน electrical.gen_event_state → เซิร์ฟเวอร์รีสตาร์ทแล้วยังเทียบต่อได้
กันซ้ำด้วย UNIQUE (point_id, time, kind, data)
เหตุการณ์ที่เห็นตอนเพิ่งกลับมาออนไลน์ (เช่น stop / alarm_off) เกิดระหว่างช่วงที่ขาด → data.approx = true (เวลาไม่แน่นอน)
"""
from __future__ import annotations

import asyncio
import logging
import time
from datetime import datetime, timezone
from typing import Any

from app.utilities.db import pool

log = logging.getLogger("utilities.gen_events")

SCHEMA = """
CREATE TABLE IF NOT EXISTS electrical.gen_events (
    id        BIGSERIAL PRIMARY KEY,
    time      TIMESTAMPTZ NOT NULL,
    point_id  TEXT NOT NULL,
    kind      TEXT NOT NULL,
    data      JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (point_id, time, kind, data)
);
CREATE INDEX IF NOT EXISTS gen_events_point_time_idx ON electrical.gen_events (point_id, time DESC);
CREATE TABLE IF NOT EXISTS electrical.gen_event_state (
    point_id   TEXT PRIMARY KEY,
    data       JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
"""

COUNTERS = ("starts", "run_hours", "kwh")
ALARMS = ("gen_fault", "gen_trip", "gen_warning")
SAVE_EVERY_SEC = 60.0
# ขาดข้อมูลนานกว่านี้ = ถือว่าขาดการเชื่อมต่อ (เผื่อกรณีเซิร์ฟเวอร์ดับ — ingestor ไม่ได้แจ้ง offline)
MIN_GAP_SEC = 60.0


def _ts(epoch: float) -> datetime:
    return datetime.fromtimestamp(epoch, tz=timezone.utc)


def _on(v: Any) -> bool | None:
    return None if v is None else float(v) >= 0.5


class GenEventTracker:
    def __init__(self) -> None:
        self.state: dict[str, dict] = {}
        self._events: list[tuple] = []
        self._dirty: set[str] = set()
        self._saved_at: dict[str, float] = {}
        self._task: asyncio.Task | None = None

    async def start(self) -> None:
        await pool().execute(SCHEMA)
        rows = await pool().fetch("SELECT point_id, data FROM electrical.gen_event_state")
        self.state = {r["point_id"]: dict(r["data"]) for r in rows}
        self._task = asyncio.create_task(self._loop(), name="gen-events")

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)
        await self.flush()

    # ------------------------------------------------------------ จาก ingestor
    def on_metrics(self, pid: str, cfg: dict | None, metrics: dict[str, float], at: float, gap_sec: float) -> None:
        if not cfg or cfg.get("type") != "generator":
            return
        prev = self.state.get(pid)
        cur = dict(prev or {})
        if prev is not None:
            last = float(prev.get("at") or 0)
            if prev.get("offline") or at - last > max(MIN_GAP_SEC, gap_sec):
                self._restored(pid, prev, metrics, at)
            else:
                self._transitions(pid, prev, metrics, at)
        for k in COUNTERS:
            if metrics.get(k) is not None:
                cur[k] = float(metrics[k])
        for k in ("running", *ALARMS):
            if metrics.get(k) is not None:
                cur[k] = 1 if _on(metrics[k]) else 0
        if metrics.get("control_mode") is not None:
            cur["mode"] = int(metrics["control_mode"])
        cur["at"] = at
        cur["offline"] = False
        self.state[pid] = cur
        if prev is None or prev.get("offline") or at - self._saved_at.get(pid, 0) >= SAVE_EVERY_SEC:
            self._dirty.add(pid)

    def on_offline(self, pid: str, cfg: dict | None, last_at: float) -> None:
        if not cfg or cfg.get("type") != "generator":
            return
        st = self.state.get(pid)
        if st is None or st.get("offline"):
            return
        st["offline"] = True
        self._event(pid, last_at, "comm_lost", {"running": st.get("running")})
        self._dirty.add(pid)

    # ------------------------------------------------------------ ตัดสินเหตุการณ์
    def _restored(self, pid: str, prev: dict, m: dict[str, float], at: float) -> None:
        last = float(prev.get("at") or at)
        if not prev.get("offline"):  # เซิร์ฟเวอร์ดับ / รีสตาร์ท — ไม่ได้บันทึกตอนขาด
            self._event(pid, last, "comm_lost", {"running": prev.get("running")})
        self._event(pid, at, "comm_restored", {"offlineSec": round(at - last)})
        delta: dict[str, float] = {}
        for k in COUNTERS:
            a, b = prev.get(k), m.get(k)
            if a is not None and b is not None and float(b) - float(a) > 0:
                delta[k] = round(float(b) - float(a), 3)
        if delta:
            self._event(pid, at, "offline_summary", {
                "from": _ts(last).isoformat(), "to": _ts(at).isoformat(),
                "starts": int(delta.get("starts", 0)), "runHours": delta.get("run_hours", 0), "kwh": delta.get("kwh", 0),
                "runningNow": _on(m.get("running")),
            })
        self._transitions(pid, prev, m, at, approx=True)

    def _transitions(self, pid: str, prev: dict, m: dict[str, float], at: float, approx: bool = False) -> None:
        extra = {"approx": True} if approx else {}
        run = _on(m.get("running"))
        if run is not None and prev.get("running") is not None and bool(prev["running"]) != run:
            self._event(pid, at, "start" if run else "stop", {
                "mode": int(m["control_mode"]) if m.get("control_mode") is not None else None,
                "mainsV": m.get("mains_v"), **extra,
            })
        for k in ALARMS:
            v = _on(m.get(k))
            if v is not None and prev.get(k) is not None and bool(prev[k]) != v:
                self._event(pid, at, "alarm_on" if v else "alarm_off", {"alarm": k, **extra})
        mode = m.get("control_mode")
        if mode is not None and prev.get("mode") is not None and int(mode) != int(prev["mode"]):
            self._event(pid, at, "mode", {"from": int(prev["mode"]), "to": int(mode), **extra})

    def _event(self, pid: str, at: float, kind: str, data: dict) -> None:
        self._events.append((_ts(at), pid, kind, data))
        self._dirty.add(pid)
        log.info("generator %s: %s %s", pid, kind, data)

    # ------------------------------------------------------------ เขียนลงฐานข้อมูล
    async def flush(self) -> None:
        events, self._events = self._events, []
        dirty, self._dirty = self._dirty, set()
        if not events and not dirty:
            return
        try:
            async with pool().acquire() as conn:
                if events:
                    await conn.executemany(
                        "INSERT INTO electrical.gen_events (time, point_id, kind, data) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
                        events,
                    )
                now = time.time()
                for pid in dirty:
                    st = self.state.get(pid)
                    if st is None:
                        continue
                    await conn.execute(
                        """INSERT INTO electrical.gen_event_state (point_id, data, updated_at) VALUES ($1, $2, now())
                           ON CONFLICT (point_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()""",
                        pid, st,
                    )
                    self._saved_at[pid] = now
        except Exception:
            log.exception("cannot save generator events")
            self._events = events + self._events
            self._dirty |= dirty

    async def _loop(self) -> None:
        while True:
            await asyncio.sleep(5)
            await self.flush()


async def list_events(pid: str, start: datetime | None, stop: datetime | None, limit: int) -> list[dict]:
    rows = await pool().fetch(
        """SELECT id, time, kind, data FROM electrical.gen_events
           WHERE point_id = $1 AND ($2::timestamptz IS NULL OR time >= $2) AND ($3::timestamptz IS NULL OR time < $3)
           ORDER BY time DESC, id DESC LIMIT $4""",
        pid, start, stop, limit,
    )
    return [{"id": r["id"], "time": r["time"].isoformat(), "kind": r["kind"], "data": r["data"]} for r in rows]


gen_events = GenEventTracker()
