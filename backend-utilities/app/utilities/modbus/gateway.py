"""Modbus TCP เป็น "broker เสมือน" — ให้ระบบที่อ่านข้อมูลจาก MQTT (ระบบประปา/ถัง/บ่อ, บ่อประปา + ระบบปั๊ม, Purified Water)
ใช้อุปกรณ์ Modbus TCP ได้โดยไม่ต้องแก้ตรรกะการอ่านค่าเดิม

broker URL:  modbus://<host>[:<port>][?poll=<วินาที>&timeout=<วินาที>][&unit=<id>]   (ค่าเริ่มต้น port 502, poll 10, timeout 3 ; unit = Unit ID ตั้งต้นของหน้าเว็บ ไม่มีผลกับการอ่าน)
ตำแหน่งข้อมูล (path / field) ที่เป็น register:  @<unit>:<address>:<type>[:<fn>][/<gain>]
    type  ชนิดข้อมูลทั้งหมดใน app/utilities/modbus/datatypes.py (u16 i16 bcd16 u32 i32 f32 bcd32 ifrac u64 i64 f64
          + ลำดับ _ba / _cdab / _badc / _dcba, b0-b15, bit, r2)
    fn    1 = Coils, 2 = Discrete Inputs (ชนิด bit) ; 3 = Holding Registers (ค่าเริ่มต้น), 4 = Input Registers
    gain  ค่าที่ใช้ = ค่าที่อ่าน / gain (จำนวนเต็ม เช่น /10, /100 — ตามเอกสารของอุปกรณ์ ; ไม่ใช้กับ bit / b0-b15 / r2)
    เช่น  @1:0:u16/10   @0:32080:i32:3/1000   @2:100:f32_cdab:4   @1:0:ifrac   @1:5:bit:2   @1:10:b3

การทำงาน:
- ผู้ใช้ข้อมูลแต่ละส่วน (provider) บอกว่า (broker, topic) ไหนต้องอ่าน register อะไร และวางค่าไว้ที่ path ใดใน payload
  (path ธรรมดา เช่น "water_level.level_cm" = วางแบบซ้อน ; path ที่เป็น @... = ใช้ข้อความนั้นเป็น key ตรง ๆ)
- 1 task ต่ออุปกรณ์ (URL) อ่านทุก register ตามรอบ poll → สร้าง payload ของแต่ละ topic → hub.inject() ส่งให้ผู้ฟัง
  เหมือนข้อความ MQTT ทุกประการ (ingest / แจ้งเตือน / ขาดการสื่อสาร / WebSocket ค่าสดของหน้าเว็บ)
- อ่านอย่างเดียว (FC03 / FC04) — ไม่มีการเขียนค่าไปที่อุปกรณ์ (คำสั่ง publish ไป broker เสมือนจะถูกปฏิเสธ)
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any
from urllib.parse import parse_qs, urlsplit

from app.utilities.modbus.client import ModbusError, ModbusTcpClient, RegSpec, read_specs
from app.utilities.modbus.datatypes import default_fn, fns_of, is_plain_type, is_type

log = logging.getLogger("utilities.modbus.gateway")

SCHEME = "modbus"
SPEC_RE = re.compile(r"^@(\d{1,3}):(\d{1,5}):([a-z0-9_]{2,12})(?::([1-4]))?(?:/(\d{1,9}))?$")
HOST_RE = re.compile(r"^(?=.{1,253}$)[A-Za-z0-9]([A-Za-z0-9-]{0,62}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,62}[A-Za-z0-9])?)*$")
MIN_POLL = 1.0
STALL_MIN_SEC = 120.0  # watchdog: ไม่ครบรอบนานกว่านี้ (หรือ 10 เท่าของ poll) = ค้าง → เริ่ม task ใหม่
INJECT_TIMEOUT = 15.0
REPORT_SEC = 600.0  # log จำนวนรอบที่อ่านสำเร็จทุก 10 นาที (ใช้ดูว่าค่ายังอัปเดตอยู่)


@dataclass(frozen=True)
class Reg:
    unit: int
    addr: int
    type: str
    fn: int = 3
    gain: int = 1

    @property
    def key(self) -> str:
        return f"{self.unit}:{self.addr}:{self.type}:{self.fn}"


def parse_spec(spec: str) -> Reg | None:
    """"@1:40001:u16/10" → Reg ; ไม่ใช่รูปแบบ register = None"""
    m = SPEC_RE.match(spec.strip()) if isinstance(spec, str) else None
    if not m:
        return None
    unit, addr, typ = int(m.group(1)), int(m.group(2)), m.group(3)
    gain = int(m.group(5)) if m.group(5) else 1
    if unit > 255 or addr > 65535 or gain < 1 or not is_type(typ):
        return None
    fn = int(m.group(4)) if m.group(4) else default_fn(typ)
    if fn not in fns_of(typ):
        return None
    if gain > 1 and is_plain_type(typ):
        return None  # ค่า 0/1 / register ดิบ ไม่หาร gain
    return Reg(unit, addr, typ, fn, gain)


def is_spec(v: Any) -> bool:
    return isinstance(v, str) and v.startswith("@")


@dataclass(frozen=True)
class Device:
    host: str
    port: int
    poll: float
    timeout: float


def is_modbus_url(url: str | None) -> bool:
    return isinstance(url, str) and url.strip().lower().startswith(f"{SCHEME}://")


def parse_url(url: str) -> Device | None:
    """modbus://host[:port][?poll=&timeout=] → Device ; ผิดรูป = None"""
    if not is_modbus_url(url):
        return None
    try:
        u = urlsplit(url.strip())
        port = u.port or 502
    except ValueError:
        return None
    host = u.hostname or ""
    if not HOST_RE.match(host) or u.path not in ("", "/"):
        return None
    q = parse_qs(u.query)

    def num(k: str, d: float, lo: float, hi: float) -> float:
        try:
            v = float(q[k][0]) if k in q else d
        except ValueError:
            v = d
        return min(hi, max(lo, v))

    return Device(host, port, num("poll", 10, MIN_POLL, 3600), num("timeout", 3, 0.5, 30))


# ---------------------------------------------------------------- payload
def set_path(root: dict, path: str, value: Any) -> None:
    """วางค่าตาม path — @... = key ตรง ๆ ; อื่น ๆ = ซ้อนตามจุด"""
    if is_spec(path) or "." not in path:
        root[path] = value
        return
    parts = path.split(".")
    cur = root
    for p in parts[:-1]:
        nxt = cur.get(p)
        if not isinstance(nxt, dict):
            nxt = cur[p] = {}
        cur = nxt
    cur[parts[-1]] = value


def scaled(v: Any, reg: Reg) -> Any:
    if v is None or reg.gain == 1 or isinstance(v, list):
        return v
    return v / reg.gain


async def read_items(dev: Device, items: dict[str, Reg], client: ModbusTcpClient | None = None,
                     split: set | None = None) -> tuple[dict[str, Any], dict[str, str]]:
    """อ่าน {key: Reg} ครั้งเดียว → ({key: ค่าที่หาร gain แล้ว}, {key: ข้อผิดพลาด}) — ModbusError ส่งต่อให้ผู้เรียก"""
    regs = {r.key: r for r in items.values()}
    specs = [RegSpec(k, r.unit, r.fn, r.addr, r.type) for k, r in regs.items()]
    own = client is None
    c = client or ModbusTcpClient(dev.host, dev.port, dev.timeout)
    try:
        values, errs = await read_specs(c, specs, split)
    finally:
        if own:
            await c.close()
    out: dict[str, Any] = {}
    errors: dict[str, str] = {}
    for k, r in items.items():
        v = scaled(values.get(r.key), r)
        if v is not None:
            out[k] = v
        elif r.key in errs:
            errors[k] = errs[r.key]
    return out, errors


def build_payload(values: dict[str, Any]) -> dict:
    payload: dict = {}
    for path, v in values.items():
        set_path(payload, path, v)
    return payload


async def probe(url: str, items: dict[str, str]) -> dict:
    """อ่าน 1 ครั้ง (ปุ่ม "ทดสอบ" ของหน้าเว็บ) — items = {path ใน payload: "@spec"}"""
    dev = parse_url(url)
    if dev is None:
        return {"ok": False, "stage": "connect", "error": "modbus_url_invalid"}
    regs = {p: r for p, s in items.items() if (r := parse_spec(s)) is not None}
    if not regs:
        return {"ok": False, "stage": "message", "error": "no_registers"}
    started = time.monotonic()
    try:
        values, errors = await read_items(dev, regs)
    except ModbusError as exc:
        return {"ok": False, "stage": "connect", "error": str(exc)}
    return {"ok": True, "connectedMs": int((time.monotonic() - started) * 1000), "payload": build_payload(values), "errors": errors}


# ---------------------------------------------------------------- service
# provider() → [(url, topic, {path: "@spec"})]
Provider = Callable[[], list[tuple[str, str, dict[str, str]]]]


class Gateway:
    def __init__(self) -> None:
        self._providers: list[Provider] = []
        self._tasks: dict[str, tuple[str, asyncio.Task]] = {}
        self.status: dict[str, dict] = {}
        # sync() ถูกเรียกพร้อมกันจากหลายที่ (Purified Water ทุก 5 วินาที + ingest ของ Utilities) — ทำทีละครั้ง
        self._sync_lock = asyncio.Lock()

    def add_provider(self, fn: Provider) -> None:
        if fn not in self._providers:
            self._providers.append(fn)

    def _jobs(self) -> dict[str, dict[str, dict[str, Reg]]]:
        """url → topic → {path: Reg}"""
        out: dict[str, dict[str, dict[str, Reg]]] = {}
        for fn in self._providers:
            try:
                jobs = fn()
            except Exception:
                log.exception("modbus provider failed")
                continue
            for url, topic, items in jobs:
                if parse_url(url) is None:
                    continue
                regs = {p: r for p, s in items.items() if (r := parse_spec(s)) is not None}
                if regs:
                    out.setdefault(url, {}).setdefault(topic, {}).update(regs)
        return out

    async def sync(self) -> None:
        """เริ่ม/หยุด/เริ่มใหม่ task ต่ออุปกรณ์ให้ตรงกับ provider ปัจจุบัน (เรียกซ้ำได้บ่อย — ไม่มีอะไรเปลี่ยน = ไม่ทำอะไร)
        + watchdog: task ที่จบไปแล้ว หรือไม่ครบรอบนานเกิน (ค้าง) → เริ่มใหม่"""
        async with self._sync_lock:
            jobs = self._jobs()
            now = time.monotonic()
            for url in list(self._tasks):
                sig, task = self._tasks[url]
                reason = None
                if url not in jobs or self._sig(jobs[url]) != sig:
                    reason = "changed"
                elif task.done():
                    exc = None if task.cancelled() else task.exception()
                    log.error("modbus gateway %s: poll task ended (%r) — restarting", url, exc)
                    reason = "ended"
                else:
                    st = self.status.get(url) or {}
                    beat = st.get("beat")
                    dev = parse_url(url)
                    limit = max(STALL_MIN_SEC, (dev.poll if dev else 10) * 10)
                    if beat is not None and now - beat > limit:
                        where = " <- ".join(f"{f.f_code.co_name}:{f.f_lineno}" for f in task.get_stack(limit=12))
                        log.error("modbus gateway %s: no poll cycle for %.0fs (stuck at %s: %s) — restarting", url, now - beat, st.get("stage"), where)
                        reason = "stalled"
                if reason is None:
                    continue
                task.cancel()
                await asyncio.wait({task}, timeout=5)
                self._tasks.pop(url, None)
                self.status.pop(url, None)
            for url, topics in jobs.items():
                if url not in self._tasks:
                    self._tasks[url] = (self._sig(topics), asyncio.create_task(self._run(url, topics), name=f"modbus-gw:{url}"))
                    log.info("modbus gateway: %s → %d topic(s), %d register(s)", url, len(topics), sum(len(v) for v in topics.values()))

    @staticmethod
    def _sig(topics: dict[str, dict[str, Reg]]) -> str:
        return json.dumps({t: {p: r.__dict__ for p, r in items.items()} for t, items in topics.items()}, sort_keys=True)

    async def stop(self) -> None:
        tasks = [t for _, t in self._tasks.values()]
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        self._tasks.clear()

    async def _run(self, url: str, topics: dict[str, dict[str, Reg]]) -> None:
        from app.utilities.mqtt.hub import Broker, hub

        dev = parse_url(url)
        assert dev is not None
        broker = Broker(url)
        client = ModbusTcpClient(dev.host, dev.port, dev.timeout)
        split: set = set()
        failures = 0
        st = self.status[url] = {"ok": None, "error": None, "at": None, "errors": {}, "beat": time.monotonic(), "stage": "start"}
        # รวม register ของทุก topic เป็นชุดเดียว (อ่านครั้งเดียวต่อรอบ)
        merged: dict[str, Reg] = {f"{t}\x00{p}": r for t, items in topics.items() for p, r in items.items()}
        # เวลาสูงสุดของการอ่าน 1 รอบ (ทุกคำขอหมดเวลา + เผื่อ) — เกินนี้ถือว่าค้าง ตัดการเชื่อมต่อแล้วเริ่มรอบใหม่
        cycle_limit = min(300.0, dev.timeout * (len(merged) + 2))
        cycles = 0
        report_at = time.monotonic()
        try:
            while True:
                started = time.monotonic()
                st.update(beat=started, stage="read")
                if started - report_at >= REPORT_SEC:
                    log.info("modbus %s: %d poll cycle(s) ok in last %.0f min", url, cycles, (started - report_at) / 60)
                    cycles, report_at = 0, started
                try:
                    try:
                        values, errors = await asyncio.wait_for(read_items(dev, merged, client, split), cycle_limit)
                    except asyncio.TimeoutError:
                        await client.close()
                        raise ModbusError(f"poll cycle stalled > {cycle_limit:.0f}s") from None
                    at = time.time()
                    if failures:
                        log.info("modbus %s back online", url)
                    failures = 0
                    st.update(ok=True, error=None, at=at, errors=errors)
                    hub.set_virtual_status(broker, True)
                    cycles += 1
                    st["stage"] = "inject"
                    for topic in topics:
                        prefix = f"{topic}\x00"
                        data = build_payload({k[len(prefix):]: v for k, v in values.items() if k.startswith(prefix)})
                        if data:
                            try:
                                await asyncio.wait_for(hub.inject(broker, topic, data, at), INJECT_TIMEOUT)
                            except asyncio.TimeoutError:
                                log.warning("modbus %s: delivering %s took > %.0fs — skipped", url, topic, INJECT_TIMEOUT)
                except asyncio.CancelledError:
                    raise
                except ModbusError as exc:
                    failures += 1
                    st.update(ok=False, error=str(exc))
                    hub.set_virtual_status(broker, False, str(exc))
                    if failures == 1 or failures % 60 == 0:
                        log.warning("modbus %s: %s (x%d)", url, exc, failures)
                except Exception as exc:
                    failures += 1
                    st.update(ok=False, error=str(exc))
                    log.exception("modbus %s poll failed", url)
                st["stage"] = "sleep"
                delay = dev.poll if failures == 0 else min(60.0, dev.poll * min(failures, 6))
                await asyncio.sleep(max(0.0, delay - (time.monotonic() - started)))
        finally:
            await client.close()


gateway = Gateway()
