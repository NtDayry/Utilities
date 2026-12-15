"""แจ้งเตือนของระบบประปา / ไฟฟ้า / บำบัดน้ำเสีย — ประเมินฝั่ง server ทุกข้อความ MQTT ตามกฎที่ตั้งในหน้าเว็บ

- รายการเซนเซอร์ (catalog) สร้างจากระบบ/จุดในฐานข้อมูล: services/alarm_catalog.py
- กฎ = ค่าตั้งต้นของเซนเซอร์ ทับด้วยค่าที่บันทึก (alarm_settings: system, 'rules')
- analog: HH / H / L / LL แยกกัน (deadband กันกระพริบ, delaySec = ต้องค้างเกินเวลานี้ก่อนแจ้ง)
- digital: ค่า = triggerOn → STATE (ความรุนแรงตามกฎ) ; ขาดการสื่อสาร (ไม่มีข้อความเกิน recording.commTimeoutSec ของระบบ/จุด,
  ไม่ตั้ง = COMM_TIMEOUT_SEC) → COMM — 1 เหตุการณ์ต่อการขาดการสื่อสาร 1 ครั้ง ปิดเมื่อมีข้อความเข้า

เขียนลงตาราง alarm_events ตามโครงสร้าง UtilityAlarmEvent ของ frontend และแจ้งผู้ฟัง (WebSocket) ทันที
"""

from __future__ import annotations

import asyncio
import logging
import time
import uuid
from collections.abc import Callable
from datetime import datetime, timezone
from typing import Any

from app.utilities.config import settings
from app.utilities.db import pool
from app.utilities.services.alarm_catalog import merge_rules

log = logging.getLogger("utilities.alarms")
# ค่าที่หายไปจากข้อความ (เช่น PF / กระแสไม่สมดุลตอนโหลด = 0) นานเกินนี้ → ปิด alarm ระดับเตือน (H / L / STATE warning) ให้เอง
# ระดับวิกฤต (HH / LL / STATE critical) ค้างไว้จนกว่าค่าจะกลับมาปกติ
METRIC_STALE_SEC = 300



def _ts(epoch: float) -> datetime:
    return datetime.fromtimestamp(epoch, tz=timezone.utc)


def event_row_to_dict(r: Any) -> dict:
    """แถวจากฐานข้อมูล → รูปแบบ UtilityAlarmEvent ของ frontend"""
    started, ended = r["started_at"], r["ended_at"]
    return {
        "id": r["id"],
        "system": r["system"],
        "groupId": r["group_id"],
        "sensorKey": r["sensor_key"],
        "deviceName": r["device_name"],
        "metricName": r["metric_name"],
        "deviceTh": r["device_th"],
        "deviceEn": r["device_en"],
        "th": r["th"],
        "en": r["en"],
        "unit": r["unit"],
        "dp": r["dp"],
        "level": r["level"],
        "severity": r["severity"],
        "value": r["value"],
        "limit": r["limit_value"],
        "startedAt": started.isoformat(),
        "endedAt": ended.isoformat() if ended else None,
        "durationSec": int((ended - started).total_seconds()) if ended else None,
        "acknowledged": r["acknowledged"],
        "notifyWeb": r["notify_web"] if "notify_web" in r.keys() else True,
        "ackBy": r["ack_by"],
        "ackAt": r["ack_at"].isoformat() if r["ack_at"] else None,
    }


HI_LEVELS = (("HH", "hh", "critical"), ("H", "h", "warning"))
LO_LEVELS = (("LL", "ll", "critical"), ("L", "l", "warning"))
SYSTEMS = ("water", "electrical", "wastewater", "boiler", "solar", "chiller")
ActiveKey = tuple[str, str, str]  # (system, sensorKey, level)


class AlarmEngine:
    def __init__(self) -> None:
        # (system, sensorKey, level) → event id ที่ยังไม่จบ
        self.active: dict[ActiveKey, str] = {}
        self.pending: dict[ActiveKey, float] = {}
        # ระดับใน (H/L) ที่ถูกระดับนอก (HH/LL) ข่มไว้ — เมื่อระดับนอกหายจะเกิดต่อโดยเริ่มนับเวลาตอนนั้น (ไม่ย้อนไปซ้อนช่วงระดับนอก)
        self._suppressed: set[ActiveKey] = set()
        self.listeners: set[Callable[[dict], None]] = set()
        self.groups: dict[str, list[dict]] = {}
        self.sensors: dict[str, list[dict]] = {}
        self.by_ref: dict[str, dict[str, list[dict]]] = {}
        self.saved: dict[str, dict] = {}
        self.rules: dict[str, dict[str, dict]] = {}
        self._queue: asyncio.Queue = asyncio.Queue()
        self._worker: asyncio.Task | None = None
        self._started = time.time()
        # (system, ref, metric สัญญาณเดินเครื่อง) → เวลาที่เริ่มเป็น 1 ; None = ไม่ได้เดิน — ใช้กับ sensor ที่มี whenOn
        self._gate_since: dict[tuple[str, str, str], float | None] = {}
        # (system, sensorKey) → เวลาล่าสุดที่ได้ค่าของ metric นี้
        self._metric_seen: dict[tuple[str, str], float] = {}

    async def start(self) -> None:
        rows = await pool().fetch("SELECT id, system, sensor_key, level FROM alarm_events WHERE ended_at IS NULL")
        for r in rows:
            self.active[(r["system"], r["sensor_key"], r["level"])] = r["id"]
        for system in SYSTEMS:
            await self.load_saved(system)
        self._started = time.time()
        self._worker = asyncio.create_task(self._write_loop(), name="alarm-writer")
        log.info("alarm engine started, %d active alarm(s) restored", len(self.active))

    async def stop(self) -> None:
        if self._worker:
            self._worker.cancel()
            await asyncio.gather(self._worker, return_exceptions=True)

    # ------------------------------------------------------------ catalog / rules
    async def load_saved(self, system: str) -> None:
        data = await pool().fetchval("SELECT data FROM alarm_settings WHERE system = $1 AND kind = 'rules'", system)
        self.set_saved(system, data if isinstance(data, dict) else {})

    def set_saved(self, system: str, saved: dict) -> None:
        self.saved[system] = saved
        self._merge(system)

    def set_catalog(self, system: str, groups: list[dict], sensors: list[dict], at: float | None = None) -> None:
        """รายการเซนเซอร์ใหม่ (หลังเพิ่ม/แก้/ลบระบบ) — ปิด alarm ของเซนเซอร์ที่ไม่มีแล้ว"""
        self.groups[system] = groups
        self.sensors[system] = sensors
        by_ref: dict[str, list[dict]] = {}
        for s in sensors:
            by_ref.setdefault(s["ref"], []).append(s)
        self.by_ref[system] = by_ref
        self._merge(system, at)

    def _merge(self, system: str, at: float | None = None) -> None:
        if system not in self.sensors:
            return
        self.rules[system] = merge_rules(self.sensors[system], self.saved.get(system, {}))
        rules = self.rules[system]
        now = at or time.time()
        for key in [k for k in self.active if k[0] == system]:
            r = rules.get(key[1])
            if r is None or not r["enabled"] or not r["saveAlarm"]:
                self._clear(key, now, None)
        for key in [k for k in self.pending if k[0] == system and k[1] not in rules]:
            self.pending.pop(key, None)

    def catalog(self, system: str) -> dict:
        return {"system": system, "groups": self.groups.get(system, []), "sensors": self.sensors.get(system, [])}

    # ------------------------------------------------------------ evaluate
    def evaluate(self, system: str, ref: str, metrics: dict[str, float], at: float) -> None:
        sensors = self.by_ref.get(system, {}).get(ref)
        if not sensors:
            return
        rules = self.rules.get(system, {})
        for s in sensors:
            gate = s.get("whenOn")
            if gate and (g := metrics.get(gate)) is not None:
                gk = (system, ref, gate)
                if g >= 0.5:
                    if self._gate_since.get(gk) is None:
                        self._gate_since[gk] = at
                else:
                    self._gate_since[gk] = None
        for s in sensors:
            r = rules.get(s["key"])
            if r is None:
                continue
            if s.get("whenOn") and not self._gate_open(system, ref, s, at):
                # ตรวจเฉพาะตอนเครื่องเดิน (พ้นช่วงเร่งเครื่องแล้ว) — เครื่องหยุดอยู่ = ถือว่าปกติ ปิด alarm ที่ค้าง
                self._idle(system, s, at, metrics.get(s["metricName"]))
                continue
            if s.get("comm"):
                self._digital(system, s, r, 0.0, at)  # มีข้อความเข้า = สื่อสารได้
                continue
            v = metrics.get(s["metricName"])
            if v is None:
                self._stale_warning(system, s, r, at)
                continue
            self._metric_seen[(system, s["key"])] = at
            if s["kind"] == "digital":
                self._digital(system, s, r, v, at)
            else:
                self._analog(system, s, r, v, at)

    def check_comm(self, system: str, last_msg: dict[str, float], now: float, timeouts: dict[str, float] | None = None) -> None:
        """timeouts: ref → วินาที (ไม่มี = COMM_TIMEOUT_SEC)"""
        rules = self.rules.get(system, {})
        for ref, sensors in self.by_ref.get(system, {}).items():
            timeout = (timeouts or {}).get(ref) or settings.COMM_TIMEOUT_SEC
            if now - self._started < timeout:
                continue  # เพิ่งเริ่ม — ให้เวลาเชื่อมต่อก่อน
            for s in sensors:
                if not s.get("comm") or (r := rules.get(s["key"])) is None:
                    continue
                last = last_msg.get(ref, self._started)
                if now - last > timeout:
                    self._digital(system, s, r, 1.0, now, value=round(now - last), limit=timeout, started=last)

    def _stale_warning(self, system: str, s: dict, r: dict, at: float) -> None:
        """metric ไม่มาในข้อความนานเกิน METRIC_STALE_SEC → ปิด alarm ระดับเตือนที่ค้าง (ระดับวิกฤตคงไว้)"""
        if at - self._metric_seen.get((system, s["key"]), self._started) < METRIC_STALE_SEC:
            return
        if s["kind"] == "analog":
            levels = ["H", "L"]
        elif (r.get("stateSeverity") or "critical") != "critical":
            levels = ["STATE"]
        else:
            return
        for level in levels:
            key = (system, s["key"], level)
            self.pending.pop(key, None)
            self._suppressed.discard(key)
            self._clear(key, at, None)

    def _gate_open(self, system: str, ref: str, s: dict, at: float) -> bool:
        since = self._gate_since.get((system, ref, s["whenOn"]))
        return since is not None and at - since >= float(s.get("settleSec") or 0)

    def _idle(self, system: str, s: dict, at: float, v: float | None) -> None:
        levels = [lv for lv, _f, _s in HI_LEVELS + LO_LEVELS] if s["kind"] == "analog" else ["STATE"]
        for level in levels:
            key = (system, s["key"], level)
            self.pending.pop(key, None)
            self._suppressed.discard(key)
            self._clear(key, at, v)

    def _ok(self, r: dict) -> bool:
        return bool(r["enabled"]) and bool(r["saveAlarm"])

    def _analog(self, system: str, s: dict, r: dict, v: float, at: float) -> None:
        """ระดับนอกเป็นหลัก: ขณะ HH / LL เกิดอยู่ จะไม่มี H / L ของทิศเดียวกันซ้อน
        (ไล่ HH → H และ LL → L ตามลำดับใน HI_LEVELS / LO_LEVELS)
          ค่าเลยเข้า HH/LL → ปิด H/L ที่เกิดอยู่ (ยกระดับเป็น HH/LL)
          HH/LL หายแต่ค่ายังอยู่ในช่วง H/L → H/L เกิดใหม่ทันที (นับเวลาหน่วงต่อจากตอนที่ค่าเข้าช่วง H/L ครั้งแรก)"""
        on = self._ok(r)
        db = max(0.0, float(r.get("deadband") or 0))
        outer_active = {"hi": False, "lo": False}
        for level, field, sev in HI_LEVELS + LO_LEVELS:
            key = (system, s["key"], level)
            lim = r.get(field)
            hi = level in ("HH", "H")
            side = "hi" if hi else "lo"
            outer = level in ("HH", "LL")
            if not on or lim is None:
                self.pending.pop(key, None)
                self._clear(key, at, v)
                continue
            alarm = v >= lim if hi else v <= lim
            normal = v < lim - db if hi else v > lim + db
            if not outer and outer_active[side]:
                # ระดับนอกเกิดอยู่ → ไม่แสดงระดับในซ้อน ; จำเวลาที่ค่าเข้าช่วงไว้ (ระดับนอกหายแล้วเกิดต่อได้ทันที)
                if alarm:
                    if key in self.active:
                        # ระดับในเกิดอยู่ก่อนแล้ว (ผ่านเวลาหน่วงมาแล้ว) → ระดับนอกหายเมื่อไรให้เกิดต่อได้ทันที
                        self.pending[key] = min(self.pending.get(key, at), at - max(0.0, float(r.get("delaySec") or 0)))
                    else:
                        self.pending.setdefault(key, at)
                    self._suppressed.add(key)
                else:
                    self.pending.pop(key, None)
                    self._suppressed.discard(key)
                self._clear(key, at, v)
                continue
            if key in self._suppressed:
                self._suppressed.discard(key)
                first = self.pending.get(key)
                if alarm and first is not None and key not in self.active and at - first >= max(0.0, float(r.get("delaySec") or 0)):
                    # ระดับนอกเพิ่งหาย ค่ายังอยู่ในช่วงระดับใน (เกินเวลาหน่วงแล้ว) → เกิดต่อทันที เริ่มนับตอนนี้
                    self.pending.pop(key, None)
                    self._raise(system, s, key, sev, v, float(lim), at)
                    continue
            if alarm:
                self._raise_after(system, s, r, key, sev, v, float(lim), at)
            else:
                self.pending.pop(key, None)
                if normal:
                    self._clear(key, at, v)
            if outer:
                outer_active[side] = key in self.active

    def _digital(self, system: str, s: dict, r: dict, v: float, at: float, value: float | None = None,
                 limit: float | None = None, started: float | None = None) -> None:
        level = "COMM" if s.get("comm") else "STATE"
        key = (system, s["key"], level)
        trig = 1 if s.get("comm") else (1 if r.get("triggerOn", 1) else 0)
        if self._ok(r) and (v >= 0.5) == bool(trig):
            sev = "warning" if s.get("comm") else (r.get("stateSeverity") or "critical")
            self._raise_after(system, s, r, key, sev, value if value is not None else v, limit, at, started)
        else:
            self.pending.pop(key, None)
            self._clear(key, at, v)

    def _raise_after(self, system: str, s: dict, r: dict, key: ActiveKey, sev: str, v: float | None, limit: float | None,
                     at: float, started: float | None = None) -> None:
        if key in self.active:
            return
        first = self.pending.setdefault(key, started or at)
        if at - first < max(0.0, float(r.get("delaySec") or 0)):
            return
        self.pending.pop(key, None)
        self._raise(system, s, key, sev, v, limit, first)

    def close_ref(self, system: str, ref: str, at: float) -> None:
        """ระบบ/จุดถูกลบ → ปิด alarm ที่ค้างอยู่ทั้งหมดของมัน"""
        prefix = f"{ref}."
        for key in [k for k in self.active if k[0] == system and k[1].startswith(prefix)]:
            self._clear(key, at, None)

    # ------------------------------------------------------------ state changes
    def _raise(self, system: str, s: dict, key: ActiveKey, severity: str, value: float | None, limit: float | None, started: float) -> None:
        rule = self.rules.get(system, {}).get(s["key"]) or {}
        ev = {
            "id": uuid.uuid4().hex,
            "system": system,
            "groupId": s["groupId"],
            "sensorKey": s["key"],
            "deviceName": s["deviceName"],
            "metricName": s["metricName"],
            "deviceTh": s["deviceTh"],
            "deviceEn": s["deviceEn"],
            "th": s["th"],
            "en": s["en"],
            "unit": "s" if s.get("comm") else s["unit"],
            "dp": s["dp"],
            "level": key[2],
            "severity": severity,
            "value": value,
            "limit": limit,
            "startedAt": _ts(started).isoformat(),
            "endedAt": None,
            "durationSec": None,
            "acknowledged": False,
            "notifyWeb": bool(rule.get("notifyWeb", True)),
            "ackBy": None,
            "ackAt": None,
        }
        self.active[key] = ev["id"]
        log.info("ALARM %s %s %s value=%s limit=%s", system, s["key"], key[2], value, limit)
        self._queue.put_nowait(("raise", ev))

    def _clear(self, key: ActiveKey, at: float, value: float | None) -> None:
        ev_id = self.active.pop(key, None)
        if ev_id is None:
            return
        log.info("CLEAR %s %s %s", *key)
        self._queue.put_nowait(("clear", {"id": ev_id, "endedAt": _ts(at)}))

    # ------------------------------------------------------------ persistence
    async def _write_loop(self) -> None:
        while True:
            op, ev = await self._queue.get()
            try:
                if op == "raise":
                    await pool().execute(
                        """INSERT INTO alarm_events (id, system, group_id, sensor_key, device_name, metric_name, device_th, device_en,
                               th, en, unit, dp, level, severity, value, limit_value, started_at, notify_web)
                           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)""",
                        ev["id"], ev["system"], ev["groupId"], ev["sensorKey"], ev["deviceName"], ev["metricName"], ev["deviceTh"],
                        ev["deviceEn"], ev["th"], ev["en"], ev["unit"], ev["dp"], ev["level"], ev["severity"], ev["value"],
                        ev["limit"], datetime.fromisoformat(ev["startedAt"]), ev["notifyWeb"],
                    )
                    self._notify({"action": "raised", "event": ev})
                else:
                    row = await pool().fetchrow(
                        "UPDATE alarm_events SET ended_at = $2 WHERE id = $1 AND ended_at IS NULL RETURNING *", ev["id"], ev["endedAt"]
                    )
                    if row:
                        self._notify({"action": "cleared", "event": event_row_to_dict(row)})
            except Exception:
                log.exception("cannot write alarm event")

    def _notify(self, msg: dict) -> None:
        for fn in list(self.listeners):
            try:
                fn(msg)
            except Exception:
                log.exception("alarm listener failed")


engine = AlarmEngine()
