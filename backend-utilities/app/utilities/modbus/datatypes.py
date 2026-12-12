"""ชนิดข้อมูล + Function code ของ Modbus — ชุดเดียวที่ทุกระบบใช้ร่วมกัน
(ระบบประปา / ถัง / บ่อ, บ่อประปา + ปั๊ม, Purified Water, ไฟฟ้า / น้ำเสีย / Boiler / โซลาร์)
ตรงกับ frontend src/lib/modbus/types.ts — ถ้าแก้ฝั่งใดให้แก้อีกฝั่งด้วย

ชื่อชนิด = <ชนิดหลัก>[<ลำดับ byte/word>]   (ไม่มีลำดับ = ABCD: big-endian, word แรกเป็น word สูง — มาตรฐาน Modbus)
    16 บิต (1 register)   u16 i16 bcd16                     ลำดับ: (AB) | _ba (สลับ byte)
    32 บิต (2 register)   u32 i32 f32 bcd32 ifrac bcdfrac pf4q  ลำดับ: (ABCD) | _cdab (สลับ word) | _badc (สลับ byte) | _dcba (สลับทั้งคู่)
    64 บิต (4 register)   u64 i64 f64                        ลำดับเหมือน 32 บิต (_cdab = กลับลำดับ word ทั้ง 4)
    บิตของ register        b0 … b15                            ค่า 0/1 ของบิตที่ n (b0 = บิตต่ำสุด) ใน 1 register
    ช่วงบิตของ register    b<s>_<e>  (0 ≤ s < e ≤ 15)          ค่าจำนวนเต็มของบิต s…e  เช่น b3_5 = (reg >> 3) & 0b111 (รหัสสถานะ ABB ATS022)
    coil / discrete input  bit                                ค่า 0/1 — ใช้กับ FC01 / FC02 เท่านั้น
    ดิบ                    r2                                 register 2 ตัว [hi, lo] ไม่ถอด (Purified Water: bcd_hex / float32_cdab / int_frac)

    bcd16  0x1234 → 1234           bcd32  0x1234 0x5678 → 12345678   (มีหลักที่ไม่ใช่ 0-9 = ไม่มีข้อมูล)
    ifrac  reg0 = จำนวนเต็ม, reg1 = ทศนิยม 4 หลัก (ฐาน 10)  [8793, 1912] → 8793.1912  (reg1 > 9999 = ไม่มีข้อมูล)
    bcdfrac  reg0 = จำนวนเต็ม BCD 4 หลัก, reg1 = ทศนิยม BCD 4 หลัก  0x2259 0x8373 → 2259.8373  (มิเตอร์น้ำ — เดิม decode bcd_hex)
    pf4q   Float32 แบบ 4Q FP PF ของ Schneider (PM2000 / PM5000 …) → PF จริง −1…+1
           0…+1 = ค่าเดิม (Q1) ; −1…0 = ค่าเดิม (Q3) ; +1…+2 → 2 − x (Q4, นำหน้า) ; −2…−1 → −2 − x (Q2)

Function code
    1 = Read Coils   2 = Read Discrete Inputs   (ชนิด bit เท่านั้น)
    3 = Read Holding Registers (ค่าเริ่มต้น)   4 = Read Input Registers   (ชนิดอื่นทั้งหมด)
"""
from __future__ import annotations

import math
import re
import struct
from typing import Any

ORDERS_16 = ("", "_ba")
ORDERS_32 = ("", "_cdab", "_badc", "_dcba")
BASE_SIZE: dict[str, int] = {
    "u16": 1, "i16": 1, "bcd16": 1,
    "u32": 2, "i32": 2, "f32": 2, "bcd32": 2, "ifrac": 2, "bcdfrac": 2, "pf4q": 2,
    "u64": 4, "i64": 4, "f64": 4,
}
_BITS_RE = re.compile(r"b(\d{1,2})(?:_(\d{1,2}))?")
BIT_FNS = (1, 2)
REG_FNS = (3, 4)
FUNCTIONS = BIT_FNS + REG_FNS


def _all_types() -> tuple[str, ...]:
    out: list[str] = []
    for base, size in BASE_SIZE.items():
        out += [base + o for o in (ORDERS_16 if size == 1 else ORDERS_32)]
    out += [f"b{i}" for i in range(16)]
    out += [f"b{s}_{e}" for s in range(16) for e in range(s + 1, 16)]
    out += ["bit", "r2"]
    return tuple(out)


ALL_TYPES: tuple[str, ...] = _all_types()
_TYPESET = frozenset(ALL_TYPES)

# ค่าที่อุปกรณ์ใช้แทน "ไม่มีข้อมูล" (Huawei: 0x7FFF / 0xFFFF / 0x7FFFFFFF / 0xFFFFFFFF ...) → None — เฉพาะชนิดจำนวนเต็ม
# Deep Sea GenComm ใช้ 8 ค่าบนสุดเป็น sentinel (ไม่มี/เกินช่วง/ต่ำกว่าช่วง/เซนเซอร์เสีย/ข้อมูลเสีย ...)
# เช่น อุณหภูมิน้ำหล่อเย็น / PF ตอนไม่มีโหลด = 0x7FFD (32765) — ชนิดมีเครื่องหมายและ 32 บิตไม่มีค่าจริงช่วงนี้ จึงตัดทั้ง 8 ค่า
# (u16 ตัดเฉพาะ 0xFFFF เพราะมิเตอร์บางรุ่นนับค่า u16 ได้ถึง 65535)
_NA: dict[str, set[int]] = {
    "u16": {0xFFFF}, "i16": set(range(0x7FF8, 0x8000)),
    "u32": set(range(0xFFFFFFF8, 0x100000000)), "i32": set(range(0x7FFFFFF8, 0x80000000)),
    "u64": {0xFFFFFFFFFFFFFFFF}, "i64": {0x7FFFFFFFFFFFFFFF},
}


def is_type(t: Any) -> bool:
    return isinstance(t, str) and t in _TYPESET


def split_type(t: str) -> tuple[str, str]:
    """"f32_cdab" → ("f32", "_cdab") ; "b3" → ("b3", "") ; ชนิดที่ไม่มีลำดับ → (t, "")"""
    for o in ("_cdab", "_badc", "_dcba", "_ba"):
        if t.endswith(o) and t[: -len(o)] in BASE_SIZE:
            return t[: -len(o)], o
    return t, ""


def bit_range(t: str) -> tuple[int, int] | None:
    """"b3" → (3, 3) ; "b3_5" → (3, 5) ; ชนิดอื่น = None"""
    m = _BITS_RE.fullmatch(t) if isinstance(t, str) else None
    return (int(m.group(1)), int(m.group(2) or m.group(1))) if m else None


def is_plain_type(t: str) -> bool:
    """ค่า 0/1 / ช่วงบิต / register ดิบ — ไม่หาร gain"""
    return t in ("bit", "r2") or bit_range(t) is not None


def is_bit_type(t: str) -> bool:
    return t == "bit"


def size_of(t: str) -> int:
    """จำนวน register (หรือจำนวนบิตสำหรับ bit) ที่ต้องอ่าน"""
    base, _ = split_type(t)
    if base in BASE_SIZE:
        return BASE_SIZE[base]
    return 2 if t == "r2" else 1


def fns_of(t: str) -> tuple[int, ...]:
    """Function code ที่ใช้กับชนิดนี้ได้"""
    return BIT_FNS if is_bit_type(t) else REG_FNS


def default_fn(t: str) -> int:
    return 1 if is_bit_type(t) else 3


def valid_fn(t: str, fn: Any) -> int:
    """fn ที่ใช้ได้ของชนิดนี้ (ไม่ถูก = ค่าเริ่มต้นของชนิด)"""
    try:
        n = int(fn)
    except (TypeError, ValueError):
        return default_fn(t)
    return n if n in fns_of(t) else default_fn(t)


def _ordered_bytes(regs: list[int], order: str) -> bytes:
    """register (word แรกก่อน) → bytes แบบ big-endian ของค่า ตามลำดับที่อุปกรณ์ใช้"""
    words = [r & 0xFFFF for r in regs]
    if order in ("_cdab", "_dcba"):
        words = words[::-1]
    raw = b"".join(struct.pack(">H", w) for w in words)
    if order in ("_badc", "_dcba", "_ba"):
        raw = b"".join(raw[i : i + 2][::-1] for i in range(0, len(raw), 2))
    return raw


def _bcd(raw: bytes) -> float | None:
    digits = raw.hex()
    return float(int(digits)) if digits.isdigit() else None


def decode(regs: list[int], t: str) -> Any:
    """ค่าดิบ (U16 ต่อ register หรือ 0/1 ต่อบิต) → ค่าตัวเลข ; ไม่มีข้อมูล = None ; r2 → [hi, lo]"""
    n = size_of(t)
    if len(regs) < n:
        return None
    regs = regs[:n]
    if t == "bit":
        return float(1 if regs[0] else 0)
    if t == "r2":
        return [int(r) & 0xFFFF for r in regs]
    br = bit_range(t)
    if br is not None:
        return float((int(regs[0]) >> br[0]) & ((1 << (br[1] - br[0] + 1)) - 1))
    base, order = split_type(t)
    raw = _ordered_bytes(regs, order)
    if base in ("f32", "f64"):
        v = struct.unpack(">f" if base == "f32" else ">d", raw)[0]
        return v if math.isfinite(v) else None
    if base == "pf4q":
        v = struct.unpack(">f", raw)[0]
        if not math.isfinite(v) or abs(v) > 2:
            return None
        return 2 - v if v > 1 else -2 - v if v < -1 else v
    if base in ("bcd16", "bcd32"):
        return _bcd(raw)
    if base == "bcdfrac":
        hi, lo = _bcd(raw[:2]), _bcd(raw[2:])
        return round(hi + lo / 10000, 4) if hi is not None and lo is not None else None
    if base == "ifrac":
        hi, lo = struct.unpack(">HH", raw)
        return round(hi + lo / 10000, 4) if lo <= 9999 else None
    unsigned = int.from_bytes(raw, "big", signed=False)
    if unsigned in _NA.get(base, ()):
        return None
    if base.startswith("i"):
        return float(int.from_bytes(raw, "big", signed=True))
    return float(unsigned)
