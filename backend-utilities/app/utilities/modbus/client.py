"""Modbus TCP client แบบเบา (asyncio ล้วน ไม่ต้องพึ่งไลบรารีภายนอก) — อ่านอย่างเดียว

รองรับ FC01 (Coils) FC02 (Discrete Inputs) FC03 (Holding Registers) FC04 (Input Registers)
ใช้ 1 การเชื่อมต่อ TCP ต่ออุปกรณ์ (host:port) ส่งคำขอทีละคำขอ (อุปกรณ์อย่าง Huawei SmartLogger ไม่รองรับคำขอซ้อน)

ชนิดข้อมูล / การถอดค่า / Function code ที่ใช้ได้: app/utilities/modbus/datatypes.py (ชุดเดียวกันทุกระบบ)
"""
from __future__ import annotations

import asyncio
import struct
from dataclasses import dataclass
from typing import Any

from app.utilities.modbus.datatypes import ALL_TYPES, FUNCTIONS, decode, size_of

__all__ = ["ALL_TYPES", "FUNCTIONS", "ModbusError", "ModbusException", "ModbusTcpClient", "RegSpec", "decode", "plan", "read_specs"]

MAX_REGS = 120  # ต่อ 1 คำขอ (มาตรฐานกำหนดไม่เกิน 125 register / 2000 บิต)
EXCEPTIONS = {
    1: "illegal_function",
    2: "illegal_data_address",
    3: "illegal_data_value",
    4: "slave_device_failure",
    6: "slave_device_busy",
    10: "gateway_path_unavailable",
    11: "gateway_target_no_response",
}


class ModbusError(Exception):
    """การสื่อสารล้มเหลว (เชื่อมต่อไม่ได้ / หมดเวลา / ข้อมูลผิดรูป) — ต้องต่อใหม่"""


class ModbusException(Exception):
    """อุปกรณ์ตอบกลับเป็น exception (เช่น address ไม่มีอยู่) — การเชื่อมต่อยังใช้ได้"""

    def __init__(self, code: int) -> None:
        self.code = code
        super().__init__(EXCEPTIONS.get(code, f"exception_{code}"))


@dataclass
class ModbusTcpClient:
    host: str
    port: int = 502
    timeout: float = 3.0

    def __post_init__(self) -> None:
        self._reader: asyncio.StreamReader | None = None
        self._writer: asyncio.StreamWriter | None = None
        self._tid = 0
        self._lock = asyncio.Lock()

    @property
    def connected(self) -> bool:
        return self._writer is not None and not self._writer.is_closing()

    async def connect(self) -> None:
        if self.connected:
            return
        try:
            self._reader, self._writer = await asyncio.wait_for(asyncio.open_connection(self.host, self.port), self.timeout)
        except (OSError, asyncio.TimeoutError) as exc:
            self._reader = self._writer = None
            raise ModbusError(f"connect {self.host}:{self.port} failed: {exc or exc.__class__.__name__}") from exc

    async def close(self) -> None:
        w, self._reader, self._writer = self._writer, None, None
        if w is not None:
            w.close()
            try:
                await asyncio.wait_for(w.wait_closed(), 1)
            except Exception:
                pass

    async def _rest(self, body: bytes, fn: int, count: int) -> bytes:
        """gateway RS-485 → Modbus TCP บางรุ่น (USR ที่ packing time สั้น) ตัดคำตอบ RTU ยาว ๆ เป็นท่อนละ ~13 byte
        แล้วส่งแต่ละท่อนเป็นเฟรม MBAP แยก — ท่อนแรกใช้ tid จริง ท่อนต่อใช้ tid 0 และ byte หลัง length (ช่อง unit) เป็นข้อมูล
        → อ่านท่อน tid 0 มาต่อจนครบตาม byte count (ตรวจกับ PM2230 ผ่าน gateway 192.168.50.80:8899 เมื่อ 2026-12-10)
        เฟรมของ tid อื่นที่แทรกมา (gateway ส่งคำตอบให้ทุก connection) — ทิ้ง"""
        if len(body) < 2 or body[0] != fn:
            return body
        need = 2 + ((count + 7) // 8 if fn in (1, 2) else count * 2)
        if body[1] != need - 2:
            return body
        buf = bytearray(body)
        while len(buf) < need:
            if self._reader is None:
                raise ModbusError("not connected")
            head = await asyncio.wait_for(self._reader.readexactly(7), self.timeout)
            r_tid, proto, length = struct.unpack(">HHH", head[:6])
            if proto != 0 or not 2 <= length <= 260:
                raise ModbusError("bad MBAP header")
            chunk = await asyncio.wait_for(self._reader.readexactly(length - 1), self.timeout)
            if r_tid == 0:
                buf += head[6:7] + chunk
        return bytes(buf)

    async def read(self, unit: int, address: int, count: int, fn: int = 3) -> list[int]:
        """อ่าน `count` ค่าต่อเนื่อง เริ่มที่ `address` (0-based ตามที่อยู่ในเอกสารของอุปกรณ์)
        FC03 / FC04 → ค่า U16 ต่อ register ; FC01 / FC02 → 0/1 ต่อบิต"""
        if fn not in FUNCTIONS:
            raise ValueError(f"unsupported function {fn}")
        bits = fn in (1, 2)
        if not 1 <= count <= (2000 if bits else 125) or not 0 <= address <= 0xFFFF or address + count > 0x10000:
            raise ValueError("register range out of bounds")
        async with self._lock:
            await self.connect()
            self._tid = (self._tid % 0xFFFF) + 1  # 1…65535 — tid 0 = ท่อนต่อของ gateway บางรุ่น (ดู _rest)
            tid = self._tid
            pdu = struct.pack(">BHH", fn, address, count)
            frame = struct.pack(">HHHB", tid, 0, len(pdu) + 1, unit & 0xFF) + pdu
            try:
                if self._writer is None or self._reader is None:
                    raise ModbusError("not connected")
                self._writer.write(frame)
                await asyncio.wait_for(self._writer.drain(), self.timeout)
                while True:
                    head = await asyncio.wait_for(self._reader.readexactly(7), self.timeout)
                    r_tid, proto, length, _unit = struct.unpack(">HHHB", head)
                    if proto != 0 or not 2 <= length <= 260:
                        raise ModbusError("bad MBAP header")
                    body = await asyncio.wait_for(self._reader.readexactly(length - 1), self.timeout)
                    if r_tid == tid:
                        break
                    # คำตอบค้างของคำขอเก่า (หมดเวลาไปแล้ว) / ของ connection อื่น / ท่อนต่อที่ไม่ใช่ของเรา — ทิ้ง
                body = await self._rest(body, fn, count)
            except (OSError, asyncio.TimeoutError, asyncio.IncompleteReadError) as exc:
                await self.close()
                raise ModbusError(f"read {self.host}:{self.port} unit {unit} @{address} failed: {exc.__class__.__name__}") from exc
            except ModbusError:
                await self.close()
                raise
        r_fn = body[0]
        if r_fn == fn | 0x80:
            raise ModbusException(body[1] if len(body) > 1 else 0)
        nbytes = (count + 7) // 8 if bits else count * 2
        if r_fn != fn or len(body) < 2 or body[1] != nbytes or len(body) < 2 + nbytes:
            await self.close()
            raise ModbusError("unexpected response")
        if bits:
            data = body[2 : 2 + nbytes]
            return [(data[i // 8] >> (i % 8)) & 1 for i in range(count)]
        return list(struct.unpack(f">{count}H", body[2 : 2 + count * 2]))


# ---------------------------------------------------------------- แบ่งคำขอ
@dataclass(frozen=True)
class RegSpec:
    key: str
    unit: int
    fn: int
    addr: int
    dtype: str

    @property
    def size(self) -> int:
        return size_of(self.dtype)


@dataclass
class Batch:
    unit: int
    fn: int
    start: int
    count: int
    items: list[RegSpec]

    @property
    def ident(self) -> tuple[int, int, int, int]:
        return (self.unit, self.fn, self.start, self.count)


def plan(specs: list[RegSpec], max_gap: int = 8) -> list[Batch]:
    """รวม register ที่อยู่ใกล้กัน (unit / function เดียวกัน) เป็นคำขอเดียว — ห่างกันไม่เกิน max_gap และยาวไม่เกิน MAX_REGS"""
    out: list[Batch] = []
    groups: dict[tuple[int, int], list[RegSpec]] = {}
    for s in specs:
        groups.setdefault((s.unit, s.fn), []).append(s)
    for (unit, fn), items in sorted(groups.items()):
        items.sort(key=lambda s: s.addr)
        cur: Batch | None = None
        for s in items:
            end = s.addr + s.size
            if cur is not None and s.addr - (cur.start + cur.count) <= max_gap and max(end, cur.start + cur.count) - cur.start <= MAX_REGS:
                cur.count = max(cur.count, end - cur.start)
                cur.items.append(s)
            else:
                cur = Batch(unit, fn, s.addr, s.size, [s])
                out.append(cur)
    return out


async def read_specs(client: ModbusTcpClient, specs: list[RegSpec], split: set[tuple[int, int, int, int]] | None = None) -> tuple[dict[str, Any], dict[str, str]]:
    """อ่านทุก spec → ({key: ค่าที่ถอดแล้ว (ยังไม่คูณ scale)}, {key: ข้อผิดพลาด})

    คำขอรวมที่อุปกรณ์ตอบ exception (เช่นมี address ที่ไม่มีอยู่ปนในช่วง) → อ่านทีละค่าแทน และจำไว้ใน `split`
    ModbusError (การเชื่อมต่อเสีย) ส่งต่อให้ผู้เรียก
    """
    values: dict[str, Any] = {}
    errors: dict[str, str] = {}
    split = split if split is not None else set()
    for b in plan(specs):
        if b.ident not in split and len(b.items) > 1:
            try:
                regs = await client.read(b.unit, b.start, b.count, b.fn)
                for s in b.items:
                    off = s.addr - b.start
                    values[s.key] = decode(regs[off : off + s.size], s.dtype)
                continue
            except ModbusException:
                split.add(b.ident)
        for s in b.items:
            try:
                values[s.key] = decode(await client.read(s.unit, s.addr, s.size, s.fn), s.dtype)
            except ModbusException as exc:
                values[s.key] = None
                errors[s.key] = str(exc)
    return values, errors
