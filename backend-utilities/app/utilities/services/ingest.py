"""รับข้อมูล MQTT ของทุกระบบ → อ่านค่าตาม path → บันทึก TimescaleDB + ประเมินแจ้งเตือน

แหล่งข้อมูล (ref = (domain, id)):
- ("water", id)         ถัง/บ่อ/มิเตอร์ใน water_systems                → water_supply.readings
- ("water", __water_supply__)  บ่อน้ำประปาโรงงาน + ระบบปั๊ม (supply_source) → water_supply.readings
- ("electrical", id)    จุดวัดไฟฟ้าใน el_points                       → electrical.el_readings
- ("wastewater", id)    หน่วยบำบัดใน ww_points                       → wastewater.ww_readings
- ("boiler", id) / ("solar", id)  bo_points / so_points               → boiler.bo_readings / solar.so_readings
  จุดที่ตั้ง source = "modbus" ไม่ subscribe MQTT — modbus/poller.py อ่านตามรอบแล้วส่งเข้า on_point_data()
+ MQTT_EXTRA_TOPICS (broker พื้นฐาน — เก็บเฉพาะข้อความดิบ)

- ค่าตาม path บันทึกตามรอบ recording.sampleSec ของแต่ละระบบ/จุด (ไม่ตั้ง = METRIC_SAMPLE_SEC)
- ค่าเปิด/ปิด (onoff) บันทึกทันทีเมื่อสถานะเปลี่ยน (recording.logStateChange) — สถานะใหม่ต้องค้างครบ
  recording.stateHoldSec ก่อน ; เวลาที่บันทึก = เวลาที่เห็นสถานะใหม่ครั้งแรก ; ค่าแรกหลังเริ่มระบบ / หลังกลับมาออนไลน์
  เป็นสถานะตั้งต้น (ไม่นับเป็นการเปลี่ยน)
- ขาดการสื่อสาร = ไม่มีข้อความเกิน recording.commTimeoutSec (ไม่ตั้ง = COMM_TIMEOUT_SEC) → ล้างสถานะ onoff ที่จำไว้
  และบันทึกค่าทันทีเมื่อกลับมาออนไลน์
- ข้อความทั้งก้อนบันทึกทุก RAW_MESSAGE_SAMPLE_SEC ต่อ topic (ตาราง mqtt_messages)
- เขียนฐานข้อมูลแบบรวมเป็นชุด (ไม่ถ่วงการรับข้อความ)
"""
from __future__ import annotations

import asyncio
import logging
import time
from datetime import datetime, timezone
from typing import Any, Callable

from app.utilities.config import settings
from app.utilities.db import pool
from app.utilities.modbus.gateway import gateway as modbus_gateway, is_modbus_url, is_spec
from app.utilities.modbus.poller import poller as modbus_poller
from app.utilities.mqtt.hub import Broker, default_broker, hub, resolve_broker
from app.utilities.points import repository as points_repo
from app.utilities.points.model import DOMAINS as POINT_DOMAINS, onoff_metrics as point_onoff, point_metrics
from app.utilities.recording import comm_timeout_sec, log_state_change, sample_sec, state_hold_sec
from app.utilities.services import alarm_catalog
from app.utilities.services.alarms import engine
from app.utilities.services.gen_events import gen_events
from app.utilities.water import repository
from app.utilities.water.model import onoff_metrics as water_onoff, system_metrics
from app.utilities.water.supply_source import ONOFF_METRICS as SUPPLY_ONOFF, SYSTEM_ID as SUPPLY_ID, metrics as supply_metrics, source as supply_source

log = logging.getLogger("utilities.ingest")

FLUSH_SEC = 2.0
QUEUE_MAX = 50_000
READINGS_TABLE = {"water": ("water_supply", "readings"), "electrical": ("electrical", "el_readings"), "wastewater": ("wastewater", "ww_readings"),
                 "boiler": ("boiler", "bo_readings"), "solar": ("solar", "so_readings"),
                 "chiller": ("chiller", "ch_readings")}
Ref = tuple[str, str]  # (domain, id)
# ผู้ฟังค่าล่าสุดของจุดวัด (WebSocket): (domain, id) = จุดนั้นเปลี่ยน ; (domain, None) = รายการจุดของ domain เปลี่ยน (ส่ง snapshot ใหม่)
PointListener = Callable[[str, "str | None"], None]


class Ingestor:
    def __init__(self) -> None:
        self.systems: dict[str, dict] = {}  # ระบบน้ำ (water_systems)
        self.points: dict[str, dict[str, dict]] = {d: {} for d in POINT_DOMAINS}
        # (broker.key, topic) → [ref]
        self.by_feed: dict[tuple[str, str], list[Ref]] = {}
        self.feeds: set[tuple[Broker, str]] = set()
        self.state: dict[str, dict] = {}  # id ระบบน้ำ → ค่าล่าสุดที่คำนวณแล้ว (ใช้กับ /water-systems/{id}/latest)
        self.point_state: dict[Ref, dict] = {}  # ref → {"at", "metrics"} (จุดไฟฟ้า / น้ำเสีย / บ่อประปา)
        self.last_msg: dict[Ref, float] = {}
        self._last_metric: dict[Ref, float] = {}
        self._last_raw: dict[tuple[str, str], float] = {}
        # สถานะ onoff ที่ยืนยันแล้ว: ref → metric → {"v": ค่า, "cand": ค่าใหม่ที่รอครบเวลา | None, "since": เวลาที่เห็นค่าใหม่}
        self._states: dict[Ref, dict[str, dict]] = {}
        self._offline: set[Ref] = set()
        self._readings: dict[str, list[tuple]] = {d: [] for d in READINGS_TABLE}
        self._messages: list[tuple] = []
        self._tasks: list[asyncio.Task] = []
        self._sync_lock = asyncio.Lock()
        self.dropped = 0
        self.point_listeners: set[PointListener] = set()

    async def start(self) -> None:
        modbus_poller.set_handler(self.on_point_data)
        modbus_gateway.add_provider(self._modbus_jobs)
        await self.resync()
        self._tasks = [asyncio.create_task(self._flush_loop(), name="ingest-flush"),
                       asyncio.create_task(self._comm_loop(), name="ingest-comm")]

    async def stop(self) -> None:
        await modbus_poller.stop()
        await modbus_gateway.stop()
        for t in self._tasks:
            t.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)
        await self._flush()

    # ------------------------------------------------------------ lookup (ใช้กับ WebSocket / probe)
    def config_of(self, domain: str, pid: str) -> dict | None:
        return self.systems.get(pid) if domain == "water" else self.points.get(domain, {}).get(pid)

    def latest(self, domain: str, pid: str) -> dict | None:
        return self.point_state.get((domain, pid))

    def last_seen(self, domain: str, pid: str) -> float | None:
        return self.last_msg.get((domain, pid))

    def cfg_of(self, domain: str, pid: str) -> dict | None:
        """config ที่มี recording (บ่อประปา + ปั๊ม = ค่าของ supply_source)"""
        if domain == "water" and pid == SUPPLY_ID:
            return supply_source.cfg
        return self.config_of(domain, pid)

    def comm_timeout(self, domain: str, pid: str) -> float:
        return comm_timeout_sec(self.cfg_of(domain, pid))

    def refs(self, domain: str) -> list[str]:
        """id ของทุกจุดใน domain (water = บ่อประปา + ทุกระบบน้ำ)"""
        if domain == "water":
            return [SUPPLY_ID, *self.systems]
        return list(self.points.get(domain, {}))

    def latest_view(self, domain: str, pid: str, now: float) -> dict:
        """ค่าล่าสุดของจุดในรูปแบบที่ส่งให้หน้าเว็บ (ใช้ร่วมกันทั้ง GET /points/{domain}/latest และ WebSocket)"""
        st = self.point_state.get((domain, pid))
        if st is None:
            return {"at": None, "stale": True, "metrics": {}}
        return {
            "at": datetime.fromtimestamp(st["at"], tz=timezone.utc).isoformat(),
            "stale": now - st["at"] > self.comm_timeout(domain, pid),
            "metrics": st["metrics"],
        }

    def _emit(self, domain: str, pid: str | None) -> None:
        for fn in list(self.point_listeners):
            try:
                fn(domain, pid)
            except Exception:
                log.exception("point listener failed")

    def is_stale(self, domain: str, pid: str, now: float) -> bool:
        last = self.last_msg.get((domain, pid))
        return last is None or now - last > self.comm_timeout(domain, pid)

    def _onoff(self, ref: Ref, cfg: dict) -> set[str]:
        domain, pid = ref
        if domain == "water":
            return SUPPLY_ONOFF if pid == SUPPLY_ID else water_onoff(cfg)
        return point_onoff(cfg)

    # ------------------------------------------------------------ sync
    async def resync(self) -> None:
        """โหลดรายการระบบ/จุดใหม่จากฐานข้อมูล แล้วปรับ subscription ให้ตรง (เรียกหลังเพิ่ม/แก้/ลบ)"""
        async with self._sync_lock:
            systems = {s["id"]: s for s in await repository.list_systems()}
            points = {d: {p["id"]: p for p in await points_repo.list_points(d)} for d in POINT_DOMAINS}
            want: set[tuple[Broker, str]] = set()
            by_feed: dict[tuple[str, str], list[Ref]] = {}

            def add(ref: Ref, cfg: dict) -> None:
                if not cfg.get("topic") or cfg.get("source") == "modbus":
                    return
                b = resolve_broker(cfg.get("broker"))
                want.add((b, cfg["topic"]))
                by_feed.setdefault((b.key, cfg["topic"]), []).append(ref)

            for sid, cfg in systems.items():
                add(("water", sid), cfg)
            for d in POINT_DOMAINS:
                for pid, cfg in points[d].items():
                    add((d, pid), cfg)
            # บ่อน้ำประปาโรงงาน + ระบบปั๊ม: topic / broker ที่ตั้งในหน้าเว็บ (water/supply_source.py)
            sb = supply_source.broker()
            for topic in supply_source.topics():
                want.add((sb, topic))
            by_feed.setdefault((sb.key, supply_source.topic), []).append(("water", SUPPLY_ID))
            for topic in settings.extra_topics:
                want.add((default_broker(), topic))

            old_refs = {("water", s) for s in self.systems} | {(d, p) for d in POINT_DOMAINS for p in self.points[d]}
            new_refs = {("water", s) for s in systems} | {(d, p) for d in POINT_DOMAINS for p in points[d]}
            self.systems = systems
            self.points = points
            self.by_feed = by_feed
            for b, topic in want - self.feeds:
                await hub.subscribe(b, topic, self.on_message)
            for b, topic in self.feeds - want:
                await hub.unsubscribe(b, topic, self.on_message)
            self.feeds = want
            now = time.time()
            for ref in old_refs - new_refs:
                if ref[0] == "water":
                    self.state.pop(ref[1], None)
                self.point_state.pop(ref, None)
                self.last_msg.pop(ref, None)
                self._states.pop(ref, None)
                self._offline.discard(ref)
                self._last_metric.pop(ref, None)
                if settings.ALARM_ENGINE_ENABLED:
                    engine.close_ref(ref[0], ref[1], now)
            self._rebuild_catalogs(now)
            await modbus_poller.sync(points)
            await modbus_gateway.sync()
            # รายการจุดเปลี่ยน → หน้าเว็บที่ฟังอยู่ได้ snapshot ใหม่ (จุดที่ถูกลบหายไปด้วย)
            for d in ("water", *POINT_DOMAINS):
                self._emit(d, None)
            log.info("ingest: %d water system(s), %s point(s), %d feed(s)", len(systems),
                     {d: len(points[d]) for d in POINT_DOMAINS}, len(want))

    def _modbus_jobs(self) -> list[tuple[str, str, dict[str, str]]]:
        """register ที่ต้องอ่านจากอุปกรณ์ Modbus TCP (broker = modbus://...) — ระบบน้ำ: ทุก path ที่เป็น @... ; บ่อประปา + ปั๊ม: registers"""
        jobs: list[tuple[str, str, dict[str, str]]] = []
        for cfg in self.systems.values():
            url = (cfg.get("broker") or {}).get("url")
            if not is_modbus_url(url) or not cfg.get("topic"):
                continue
            paths = [s["path"] for s in cfg["sensors"].values() if s.get("enabled")]
            paths += [p for pump in cfg.get("pumps") or [] for p in (pump.get("path"), pump.get("faultPath"))]
            jobs.append((url, cfg["topic"], {p: p for p in paths if is_spec(p)}))
        url = (supply_source.cfg.get("broker") or {}).get("url")
        if is_modbus_url(url):
            jobs.append((url, supply_source.topic, dict(supply_source.cfg.get("registers") or {})))
        return jobs

    def _rebuild_catalogs(self, at: float) -> None:
        engine.set_catalog("water", *alarm_catalog.water_catalog(self.systems, supply_source.topic), at=at)
        engine.set_catalog("electrical", *alarm_catalog.electrical_catalog(self.points["electrical"]), at=at)
        for d in alarm_catalog.FREE_SYSTEMS:
            engine.set_catalog(d, *alarm_catalog.free_catalog(d, self.points[d]), at=at)

    # ------------------------------------------------------------ messages
    async def on_message(self, broker_key: str, topic: str, data: Any, at: float) -> None:
        feed = (broker_key, topic)
        if settings.RAW_MESSAGE_SAMPLE_SEC > 0 and at - self._last_raw.get(feed, 0) >= settings.RAW_MESSAGE_SAMPLE_SEC:
            self._last_raw[feed] = at
            self._push(self._messages, (datetime.fromtimestamp(at, tz=timezone.utc), broker_key, topic, data))

        for ref in self.by_feed.get(feed, ()):
            await self._handle(ref, data, at)

    async def on_point_data(self, ref: Ref, data: dict, at: float) -> None:
        """ข้อมูลจากแหล่งที่ไม่ใช่ MQTT (Modbus TCP) — data = {key ของ field: ค่าที่อ่าน}"""
        if ref[0] in self.points and ref[1] in self.points[ref[0]]:
            await self._handle(ref, data, at)

    async def _handle(self, ref: Ref, data: Any, at: float) -> None:
        domain, pid = ref
        try:
            if domain == "water" and pid == SUPPLY_ID:
                metrics = supply_metrics(data)
            elif domain == "water":
                cfg = self.systems.get(pid)
                if cfg is None:
                    return
                reading, calc, metrics = system_metrics(cfg, data)
                self.state[pid] = {"at": at, "raw": data, "reading": reading, "calc": calc, "metrics": metrics}
            else:
                cfg = self.points[domain].get(pid)
                if cfg is None:
                    return
                metrics = point_metrics(domain, cfg, data)
        except Exception:
            log.exception("cannot read %s %s", domain, pid)
            return
        self.last_msg[ref] = at
        self._offline.discard(ref)
        self.point_state[ref] = {"at": at, "metrics": metrics}
        self._emit(domain, pid)
        if settings.ALARM_ENGINE_ENABLED:
            engine.evaluate(domain, pid, metrics, at)
        if domain == "electrical" and metrics:
            try:
                gen_events.on_metrics(pid, self.cfg_of(domain, pid), metrics, at, self.comm_timeout(domain, pid))
            except Exception:
                log.exception("generator event tracking failed (%s)", pid)
        if not metrics:
            return
        cfg = self.cfg_of(domain, pid)
        if at - self._last_metric.get(ref, 0) >= sample_sec(cfg):
            self._last_metric[ref] = at
            ts = datetime.fromtimestamp(at, tz=timezone.utc)
            buf = self._readings[domain]
            for name, value in metrics.items():
                self._push(buf, (ts, pid, name, float(value)))
        if log_state_change(cfg):
            hold = state_hold_sec(cfg)
            for name in self._onoff(ref, cfg or {}):
                if name in metrics:
                    self._track(ref, name, float(metrics[name]), at, hold)

    # ------------------------------------------------------------ สถานะเปิด/ปิด
    def _track(self, ref: Ref, name: str, v: float, at: float, hold: float) -> None:
        states = self._states.setdefault(ref, {})
        st = states.get(name)
        if st is None:  # ค่าแรก (เพิ่งเริ่ม / เพิ่งกลับมาออนไลน์) = สถานะตั้งต้น
            states[name] = {"v": v, "cand": None, "since": at}
            return
        if v == st["v"]:
            st["cand"] = None  # กลับมาค่าเดิมก่อนครบเวลา = กระพริบ ไม่นับ
            return
        if st["cand"] != v:
            st["cand"], st["since"] = v, at
        if at - st["since"] >= hold:
            self._confirm(ref, name, st)

    def _confirm(self, ref: Ref, name: str, st: dict) -> None:
        st["v"], value, st["cand"] = st["cand"], st["cand"], None
        self._push(self._readings[ref[0]], (datetime.fromtimestamp(st["since"], tz=timezone.utc), ref[1], name, float(value)))
        log.debug("state %s %s %s → %s", ref[0], ref[1], name, value)

    def _confirm_due(self, now: float) -> None:
        """สถานะใหม่ที่ค้างครบเวลาแล้วแต่ยังไม่มีข้อความถัดไป (อุปกรณ์ที่ส่งเฉพาะตอนเปลี่ยน)"""
        for ref, states in self._states.items():
            hold = state_hold_sec(self.cfg_of(*ref))
            for name, st in states.items():
                if st["cand"] is not None and now - st["since"] >= hold:
                    self._confirm(ref, name, st)

    def _push(self, buf: list, row: tuple) -> None:
        if sum(len(b) for b in self._readings.values()) + len(self._messages) >= QUEUE_MAX:
            self.dropped += 1
            return
        buf.append(row)

    async def _flush(self) -> None:
        self._confirm_due(time.time())
        readings = {d: b for d, b in self._readings.items() if b}
        self._readings = {d: [] for d in READINGS_TABLE}
        messages, self._messages = self._messages, []
        if not readings and not messages:
            return
        try:
            async with pool().acquire() as conn:
                for d, rows in readings.items():
                    schema, table = READINGS_TABLE[d]
                    # ผ่านตารางพัก + ON CONFLICT DO NOTHING: แถวซ้ำ (เวลา/จุด/metric เดียวกัน เช่น ค่าตามรอบกับค่าที่เปลี่ยนสถานะ
                    # ในข้อความเดียวกัน) ไม่ทำให้ทั้งชุดล้ม
                    async with conn.transaction():
                        await conn.execute(
                            "CREATE TEMP TABLE IF NOT EXISTS _ingest_buf (time TIMESTAMPTZ, system_id TEXT, metric TEXT, value DOUBLE PRECISION) ON COMMIT DELETE ROWS"
                        )
                        await conn.copy_records_to_table("_ingest_buf", records=rows, columns=["time", "system_id", "metric", "value"])
                        await conn.execute(
                            f"INSERT INTO {schema}.{table} (time, system_id, metric, value) SELECT time, system_id, metric, value FROM _ingest_buf ON CONFLICT DO NOTHING"
                        )
                if messages:
                    await conn.executemany("INSERT INTO mqtt_messages (time, broker, topic, payload) VALUES ($1, $2, $3, $4)", messages)
        except Exception:
            n = sum(len(r) for r in readings.values())
            log.exception("flush failed — %d reading(s), %d message(s) put back", n, len(messages))
            # ใส่กลับไว้ลองใหม่รอบหน้า (ถ้าฐานข้อมูลล่มนานจะถูกจำกัดที่ QUEUE_MAX)
            for d, rows in readings.items():
                self._readings[d][:0] = rows[: QUEUE_MAX // 4]
            self._messages[:0] = messages[: QUEUE_MAX // 10]

    async def _flush_loop(self) -> None:
        while True:
            await asyncio.sleep(FLUSH_SEC)
            await self._flush()

    def _mark_offline(self, now: float) -> None:
        """เกิน timeout → ลืมสถานะ onoff (ค่าแรกหลังกลับมา = สถานะตั้งต้น) และบันทึกค่าทันทีเมื่อกลับมาออนไลน์"""
        for ref, last in self.last_msg.items():
            if ref not in self._offline and now - last > self.comm_timeout(*ref):
                self._offline.add(ref)
                self._states.pop(ref, None)
                self._last_metric.pop(ref, None)
                self._emit(*ref)  # หน้าเว็บเห็นสถานะ "ขาดการสื่อสาร" ทันที (stale = true)
                if ref[0] == "electrical":
                    gen_events.on_offline(ref[1], self.cfg_of(*ref), last)
                log.info("comm lost: %s %s (no message for %.0fs)", ref[0], ref[1], now - last)

    async def _comm_loop(self) -> None:
        while True:
            await asyncio.sleep(5)
            now = time.time()
            try:
                self._mark_offline(now)
            except Exception:
                log.exception("offline check failed")
            if not settings.ALARM_ENGINE_ENABLED:
                continue
            for domain in ("water", *POINT_DOMAINS):
                try:
                    last = {pid: t for (d, pid), t in self.last_msg.items() if d == domain}
                    refs = [SUPPLY_ID, *self.systems] if domain == "water" else list(self.points[domain])
                    timeouts = {pid: self.comm_timeout(domain, pid) for pid in refs}
                    engine.check_comm(domain, last, now, timeouts)
                except Exception:
                    log.exception("comm check failed (%s)", domain)


ingestor = Ingestor()
