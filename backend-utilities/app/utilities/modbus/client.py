"""Modbus TCP client แบบเบา (asyncio ล้วน ไม่ต้องพึ่งไลบรารีภายนอก) — อ่าน + เขียน (FC16 register, FC05 coil) สำหรับสั่งงาน

รองรับ FC01 (Coils) FC02 (Discrete Inputs) FC03 (Holding Registers) FC04 (Input Registers)
ใช้ 1 การเชื่อมต่อ TCP ต่ออุปกรณ์ (host:port) ส่งคำขอทีละคำขอ (อุปกรณ์อย่าง Huawei SmartLogger ไม่รองรับคำขอซ้อน)

ชนิดข้อมูล / การถอดค่า / Function code ที่ใช้ได้: app/utilities/modbus/datatypes.py (ชุดเดียวกันทุกระบบ)
"""
from __future__ import annotations

import asyncio
import logging
import struct
from dataclasses import dataclass
from typing import Any

from app.utilities.modbus.datatypes import ALL_TYPES, FUNCTIONS, decode, size_of

log = logging.getLogger("utilities.modbus")

__all__ = ["ALL_TYPES", "FUNCTIONS", "ModbusError", "ModbusException", "ModbusTcpClient", "RegSpec", "decode", "plan", "read_specs"]

MAX_REGS = 120  # ต่อ 1 คำขอ (มาตรฐานกำหนดไม่เกิน 125 register / 2000 บิต)
# gateway RS-485 → Modbus TCP บางรุ่น (USR ที่ packing time สั้น) ตัดคำตอบ RTU ที่ยาวเกิน ~13 byte เป็นหลายเฟรมและทำข้อมูลหาย
#   → คำตอบผิดรูปครั้งแรก = ลดขนาดคำขอของอุปกรณ์นั้นเหลือ SAFE_REGS ไปตลอด (ตรวจกับ PM2230 ผ่าน 192.168.50.80:8899 เมื่อ 2026-12-10:
#   4 register ได้เฟรมเดียวครบทุกครั้ง, 8 = 19/20, 10 = 8/20, ≥ 12 = ตัดทุกครั้ง)
SAFE_REGS = 4
# host:port ที่ต้องอ่านทีละ SAFE_REGS — จำร่วมกันทุก client (poller + ปุ่ม "ทดสอบอ่าน") จนกว่า api จะ restart
_SMALL_READS: set[tuple[str, int]] = set()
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
    def max_regs(self) -> int:
        """ลดเหลือ SAFE_REGS เมื่ออุปกรณ์ (host:port นี้) เคยตอบคำขอยาว ๆ ผิดรูป (ดู read)"""
        return SAFE_REGS if (self.host, self.port) in _SMALL_READS else MAX_REGS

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

    async def read(self, unit: int, address: int, count: int, fn: int = 3) -> list[int]:
        """อ่าน `count` ค่าต่อเนื่อง เริ่มที่ `address` (0-based ตามที่อยู่ในเอกสารของอุปกรณ์)
        FC03 / FC04 → ค่า U16 ต่อ register ; FC01 / FC02 → 0/1 ต่อบิต
        คำตอบผิดรูปของคำขอที่ยาวเกิน SAFE_REGS → ลด max_regs แล้วอ่านช่วงเดิมเป็นท่อนละ SAFE_REGS แทน"""
        try:
            return await self._read(unit, address, count, fn)
        except ModbusError as exc:
            if (self.host, self.port) in _SMALL_READS and count <= SAFE_REGS and not str(exc).startswith("connect"):
                # gateway อาจทิ้งคำขอที่ชนกับคำขอของ connection อื่น (poller + ปุ่มทดสอบอ่าน ใช้ RS-485 เส้นเดียวกัน) — ลองอีกครั้ง
                return await self._read(unit, address, count, fn)
            if str(exc) != "unexpected response" or fn in (1, 2) or count <= SAFE_REGS:
                raise
        _SMALL_READS.add((self.host, self.port))
        out: list[int] = []
        for a in range(address, address + count, SAFE_REGS):
            n = min(SAFE_REGS, address + count - a)
            try:
                out += await self._read(unit, a, n, fn)
            except ModbusError:  # gateway อาจทิ้งคำขอที่มาตอนกำลังส่งท่อนที่เหลือของคำตอบเดิม — ลองอีกครั้ง
                out += await self._read(unit, a, n, fn)
        return out

    async def _read(self, unit: int, address: int, count: int, fn: int) -> list[int]:
        if fn not in FUNCTIONS:
            raise ValueError(f"unsupported function {fn}")
        bits = fn in (1, 2)
        if not 1 <= count <= (2000 if bits else 125) or not 0 <= address <= 0xFFFF or address + count > 0x10000:
            raise ValueError("register range out of bounds")
        async with self._lock:
            await self.connect()
            self._tid = (self._tid % 0xFFFF) + 1  # 1…65535 — gateway บางรุ่นส่งท่อนต่อด้วย tid 0
            tid = self._tid
            pdu = struct.pack(">BHH", fn, address, count)
            frame = struct.pack(">HHHB", tid, 0, len(pdu) + 1, unit & 0xFF) + pdu
            try:
                if self._writer is None or self._reader is None:
                    raise ModbusError("not connected")
                # ทั้งคำขอ (ส่ง + รอคำตอบที่ tid ตรง) ต้องจบใน timeout เดียว — เดิมจับเวลาทีละท่อน
                #   gateway ที่ส่งเศษคำตอบเก่ามาเรื่อย ๆ (tid ไม่ตรง) ทำให้วนรอได้ไม่รู้จบ → ปุ่ม "ทดสอบอ่าน" ค้าง
                body = await asyncio.wait_for(self._exchange(frame, tid), self.timeout)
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

    async def write_registers(self, unit: int, address: int, values: list[int]) -> None:
        """FC16 Write Multiple Registers — ใช้สั่งงาน (เช่น control key ของ Deep Sea GenComm ที่ต้องเขียน 2 register ในคำขอเดียว)
        อุปกรณ์ตอบ exception → ModbusException ; การเชื่อมต่อเสีย / หมดเวลา → ModbusError"""
        if not 1 <= len(values) <= 123 or not 0 <= address <= 0xFFFF or address + len(values) > 0x10000:
            raise ValueError("register range out of bounds")
        async with self._lock:
            await self.connect()
            self._tid = (self._tid % 0xFFFF) + 1
            tid = self._tid
            pdu = struct.pack(f">BHHB{len(values)}H", 16, address, len(values), len(values) * 2, *[v & 0xFFFF for v in values])
            frame = struct.pack(">HHHB", tid, 0, len(pdu) + 1, unit & 0xFF) + pdu
            try:
                body = await asyncio.wait_for(self._exchange(frame, tid), self.timeout)
            except (OSError, asyncio.TimeoutError, asyncio.IncompleteReadError) as exc:
                await self.close()
                raise ModbusError(f"write {self.host}:{self.port} unit {unit} @{address} failed: {exc.__class__.__name__}") from exc
            except ModbusError:
                await self.close()
                raise
        if body[0] == 16 | 0x80:
            raise ModbusException(body[1] if len(body) > 1 else 0)
        # คำตอบ FC16 ปกติ = echo address + quantity ; ชิลเลอร์ Carrier / TICA ตอบ quantity ผิด (เช่น 30 แทน 1) ทั้งที่เขียนค่าเข้าแล้ว
        #   (เดิมถือว่าล้มเหลว → หน้าเว็บขึ้น "เขียนค่าไม่สำเร็จ" แต่ setpoint เปลี่ยนจริง) → ตรวจแค่ function + address ; ผู้เรียกยืนยันด้วยการอ่านกลับ
        if body[0] != 16 or len(body) < 3 or struct.unpack(">H", body[1:3])[0] != address:
            raise ModbusError("unexpected response")
        if len(body) >= 5 and struct.unpack(">H", body[3:5])[0] != len(values):
            log.info("modbus %s:%s unit %s FC16 @%s: reply quantity %s != %s (accepted)",
                     self.host, self.port, unit, address, struct.unpack(">H", body[3:5])[0], len(values))

    async def write_coil(self, unit: int, address: int, value: int) -> None:
        """FC05 Write Single Coil — value 16 บิตส่งตรง (มาตรฐาน: 0xFF00 = ON, 0x0000 = OFF)
        Waveshare Modbus RTU Relay (D) ใช้ FC05 กับ address พิเศษด้วย: 0x0200+ch = flash-on (value = เวลา × 100 ms),
        0x0400+ch = flash-off, 0x00FF = ทุกช่อง, value 0x5500 = toggle → ส่ง value ตามที่ผู้เรียกกำหนด
        อุปกรณ์ตอบ exception → ModbusException ; การเชื่อมต่อเสีย / หมดเวลา → ModbusError"""
        if not 0 <= address <= 0xFFFF or not 0 <= value <= 0xFFFF:
            raise ValueError("coil address/value out of bounds")
        async with self._lock:
            await self.connect()
            self._tid = (self._tid % 0xFFFF) + 1
            tid = self._tid
            pdu = struct.pack(">BHH", 5, address, value)
            frame = struct.pack(">HHHB", tid, 0, len(pdu) + 1, unit & 0xFF) + pdu
            try:
                body = await asyncio.wait_for(self._exchange(frame, tid), self.timeout)
            except (OSError, asyncio.TimeoutError, asyncio.IncompleteReadError) as exc:
                await self.close()
                raise ModbusError(f"write coil {self.host}:{self.port} unit {unit} @{address} failed: {exc.__class__.__name__}") from exc
            except ModbusError:
                await self.close()
                raise
        if body[0] == 5 | 0x80:
            raise ModbusException(body[1] if len(body) > 1 else 0)
        if body[0] != 5 or len(body) < 5 or struct.unpack(">HH", body[1:5]) != (address, value):
            raise ModbusError("unexpected response")

    async def _exchange(self, frame: bytes, tid: int) -> bytes:
        """ส่งคำขอแล้วอ่านจนเจอคำตอบที่ tid ตรง (ทิ้งคำตอบค้างของคำขอเก่า) — ผู้เรียกครอบด้วย timeout"""
        assert self._writer is not None and self._reader is not None
        self._writer.write(frame)
        await self._writer.drain()
        while True:
            head = await self._reader.readexactly(7)
            r_tid, proto, length, _unit = struct.unpack(">HHHB", head)
            if proto != 0 or not 2 <= length <= 260:
                raise ModbusError("bad MBAP header")
            body = await self._reader.readexactly(length - 1)
            if r_tid == tid:
                return body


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


def plan(specs: list[RegSpec], max_gap: int = 8, max_regs: int = MAX_REGS) -> list[Batch]:
    """รวม register ที่อยู่ใกล้กัน (unit / function เดียวกัน) เป็นคำขอเดียว — ห่างกันไม่เกิน max_gap และยาวไม่เกิน max_regs"""
    out: list[Batch] = []
    groups: dict[tuple[int, int], list[RegSpec]] = {}
    for s in specs:
        groups.setdefault((s.unit, s.fn), []).append(s)
    for (unit, fn), items in sorted(groups.items()):
        items.sort(key=lambda s: s.addr)
        cur: Batch | None = None
        for s in items:
            end = s.addr + s.size
            if cur is not None and s.addr - (cur.start + cur.count) <= max_gap and max(end, cur.start + cur.count) - cur.start <= max_regs:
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
    # Unit ที่หมดเวลา / ตอบผิดรูปในรอบนี้ — ข้ามคำขอที่เหลือของ unit นั้น แต่ยังอ่าน unit อื่นต่อ
    # (gateway RS485 หนึ่งตัวมีหลาย unit: unit เดียวช้าไม่ควรทำให้ค่าของทุก unit หายทั้งรอบ)
    dead: dict[int, ModbusError] = {}
    last_err: ModbusError | None = None

    def fail(items: list[RegSpec], exc: Exception) -> None:
        for s in items:
            values[s.key] = None
            errors[s.key] = str(exc)

    for b in plan(specs, max_regs=client.max_regs):
        if b.unit in dead:
            fail(b.items, dead[b.unit])
            continue
        try:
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
        except ModbusError as exc:
            # เชื่อมต่ออุปกรณ์ไม่ได้เลย = ทุกคำขอจะล้มเหลวเหมือนกัน → ส่งต่อทันที
            if str(exc).startswith("connect "):
                raise
            dead[b.unit] = last_err = exc
            fail([s for s in b.items if s.key not in values], exc)
    # ไม่ได้ค่าเลยสักตัวเพราะการสื่อสาร = อุปกรณ์ออฟไลน์ (ผู้เรียกใช้ ModbusError เป็นสถานะขาดการสื่อสาร)
    if last_err is not None and not any(v is not None for v in values.values()):
        raise last_err
    return values, errors
