"""อ่านค่าจากอุปกรณ์ Modbus TCP ตามรอบ แล้วส่งเข้า ingestor แบบเดียวกับข้อความ MQTT

- 1 task ต่อ 1 จุด (point) ที่ตั้ง source = "modbus" ; 1 การเชื่อมต่อ TCP ต่ออุปกรณ์ (host:port) ใช้ร่วมกันทุกจุด
- อ่านทุก field ที่เปิดใช้ → {key: ค่าที่ถอดแล้ว} → ingestor.on_point_data() (คูณ scale + offset / บันทึก / แจ้งเตือน ที่นั่น)
- อ่านไม่ได้เลย (ต่อไม่ติด / หมดเวลา) = ไม่ส่งข้อมูล → ingestor ถือว่าขาดการสื่อสารเมื่อเกิน commTimeoutSec ตามปกติ
- sync() เรียกจาก ingestor.resync() ทุกครั้งที่รายการจุดเปลี่ยน — จุดที่ config เปลี่ยนเริ่ม task ใหม่
"""
from __future__ import annotations

import asyncio
import json
import logging
import time
from collections.abc import Awaitable, Callable
from typing import Any

from app.utilities.modbus.client import ModbusError, ModbusTcpClient, RegSpec, read_specs

log = logging.getLogger("utilities.modbus")

Ref = tuple[str, str]
Handler = Callable[[Ref, dict[str, Any], float], Awaitable[None]]
MIN_POLL_SEC = 1.0


def specs_of(cfg: dict, only_enabled: bool = True) -> list[RegSpec]:
    dev = cfg.get("modbus") or {}
    default_unit = int(dev.get("unitId") or 0)
    out: list[RegSpec] = []
    for f in cfg.get("fields", []):
        r = f.get("reg")
        if not r or (only_enabled and not f.get("enabled")):
            continue
        out.append(RegSpec(f["key"], int(r.get("unit", default_unit)), int(r.get("fn") or 3), int(r["addr"]), r["type"]))
    return out


class ModbusPoller:
    def __init__(self) -> None:
        self._handler: Handler | None = None
        self._tasks: dict[Ref, tuple[str, asyncio.Task]] = {}
        self._clients: dict[tuple[str, int], ModbusTcpClient] = {}
        self._users: dict[tuple[str, int], set[Ref]] = {}
        self.status: dict[Ref, dict] = {}

    def set_handler(self, handler: Handler) -> None:
        self._handler = handler

    def _client(self, host: str, port: int, timeout: float) -> ModbusTcpClient:
        key = (host, port)
        c = self._clients.get(key)
        if c is None:
            c = self._clients[key] = ModbusTcpClient(host, port, timeout)
        c.timeout = timeout
        return c

    async def sync(self, points: dict[str, dict[str, dict]]) -> None:
        """points = {domain: {id: config}} — เริ่ม/หยุด/เริ่มใหม่ task ให้ตรงกับ config ปัจจุบัน"""
        want: dict[Ref, tuple[str, dict]] = {}
        for domain, items in points.items():
            for pid, cfg in items.items():
                dev = cfg.get("modbus") or {}
                if cfg.get("source") == "modbus" and dev.get("host") and specs_of(cfg):
                    want[(domain, pid)] = (json.dumps([dev, cfg.get("fields")], sort_keys=True, default=str), cfg)
        for ref in list(self._tasks):
            sig, task = self._tasks[ref]
            if ref not in want or want[ref][0] != sig:
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)
                del self._tasks[ref]
                self.status.pop(ref, None)
                for users in self._users.values():
                    users.discard(ref)
        for ref, (sig, cfg) in want.items():
            if ref in self._tasks:
                continue
            dev = cfg["modbus"]
            key = (dev["host"], int(dev.get("port") or 502))
            self._users.setdefault(key, set()).add(ref)
            self._tasks[ref] = (sig, asyncio.create_task(self._run(ref, cfg), name=f"modbus:{ref[0]}:{ref[1]}"))
        # ปิดการเชื่อมต่อที่ไม่มีจุดใช้แล้ว
        for key in [k for k, users in self._users.items() if not users]:
            del self._users[key]
            c = self._clients.pop(key, None)
            if c is not None:
                await c.close()
        if want or self._tasks:
            log.info("modbus: %d point(s) polling", len(self._tasks))

    def client(self, host: str, port: int, timeout: float) -> ModbusTcpClient:
        """การเชื่อมต่อเดียวกับที่ poller ใช้อ่าน (ส่งคำขอทีละคำขอ ไม่ชนกับรอบอ่าน) — ใช้สั่งงาน"""
        return self._client(host, port, timeout)

    async def stop(self) -> None:
        tasks = [t for _, t in self._tasks.values()]
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        self._tasks.clear()
        self._users.clear()
        for c in self._clients.values():
            await c.close()
        self._clients.clear()

    async def _run(self, ref: Ref, cfg: dict) -> None:
        dev = cfg["modbus"]
        poll = max(MIN_POLL_SEC, float(dev.get("pollSec") or 10))
        client = self._client(dev["host"], int(dev.get("port") or 502), float(dev.get("timeoutSec") or 3))
        specs = specs_of(cfg)
        # ชิลเลอร์ TICA ใช้ทั้ง 32767 และ 32768 (int16 = −32768) แทน "ไม่มีเซนเซอร์" — 32767 ตัดใน datatypes อยู่แล้ว ; −32768 ตัดเฉพาะระบบนี้
        na_min16 = {s.key for s in specs if s.dtype == "i16"} if ref[0] == "chiller" else set()
        split: set = set()
        failures = 0
        st = self.status[ref] = {"ok": None, "error": None, "at": None, "fieldErrors": {}}
        while True:
            started = time.monotonic()
            try:
                values, errors = await read_specs(client, specs, split)
                at = time.time()
                st.update(ok=True, error=None, at=at, fieldErrors=errors)
                if failures:
                    log.info("modbus %s:%s back online (%s:%s)", *ref, client.host, client.port)
                failures = 0
                data = {k: v for k, v in values.items() if v is not None and not (k in na_min16 and v == -32768)}
                if data and self._handler is not None:
                    await self._handler(ref, data, at)
            except asyncio.CancelledError:
                raise
            except ModbusError as exc:
                failures += 1
                st.update(ok=False, error=str(exc))
                if failures == 1 or failures % 60 == 0:
                    log.warning("modbus %s:%s %s (x%d)", ref[0], ref[1], exc, failures)
            except Exception as exc:  # ป้องกัน task ตาย
                failures += 1
                st.update(ok=False, error=str(exc))
                log.exception("modbus %s:%s poll failed", *ref)
            # ล้มเหลวติดกัน → เว้นช่วงนานขึ้น (สูงสุด 60 วินาที) ไม่ถล่มอุปกรณ์
            delay = poll if failures == 0 else min(60.0, poll * min(failures, 6))
            await asyncio.sleep(max(0.0, delay - (time.monotonic() - started)))


poller = ModbusPoller()
