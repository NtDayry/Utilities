/**
 * Modbus TCP แบบ "broker เสมือน" (ตรงกับ backend app/utilities/modbus/gateway.py — ถ้าแก้ฝั่งใดให้แก้อีกฝั่งด้วย)
 *
 * broker URL:  modbus://<host>[:<port>][?poll=<วินาที>&timeout=<วินาที>]
 * ตำแหน่งข้อมูลที่เป็น register:  @<unit>:<address>:<type>[:<fn>][/<gain>]   เช่น @1:0:u16/10  @1:100:f32_cdab:4  @1:5:bit:2
 *   type / fn: ชุดเดียวกันทุกระบบ — lib/modbus/types.ts (fn ไม่ระบุ = 3 ; ชนิด bit = 1)
 * ใช้กับระบบที่อ่านค่าแบบ MQTT (ระบบประปา / ถัง / บ่อ, บ่อประปา + ระบบปั๊ม, Purified Water)
 */
import { defaultFn, fnsOf, isPlainType, isRegType, type ModbusFn, type RegType } from '@/lib/modbus/types';

export type SpecType = RegType;
export interface RegSpec {
  unit: number;
  addr: number;
  type: SpecType;
  fn: ModbusFn;
  /** ค่าที่ใช้ = ค่าที่อ่าน / gain */
  gain: number;
}
export interface ModbusDevice {
  host: string;
  port: number;
  /** อ่านทุกกี่วินาที */
  poll: number;
  timeout: number;
  /** Unit ID (Slave ID) ตั้งต้นของอุปกรณ์ — เก็บใน URL (&unit=) ใช้เป็นค่าเริ่มต้นของ register ใหม่ ; ไม่กำหนด = ไม่ใส่ใน URL */
  unit?: number;
}

const SPEC_RE = /^@(\d{1,3}):(\d{1,5}):([a-z0-9_]{2,12})(?::([1-4]))?(?:\/(\d{1,9}))?$/;
export const HOST_RE = /^(?=.{1,253}$)[A-Za-z0-9]([A-Za-z0-9-]{0,62}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,62}[A-Za-z0-9])?)*$/;

export const isSpec = (s: unknown): s is string => typeof s === 'string' && s.startsWith('@');

export function parseSpec(s: string): RegSpec | null {
  const m = SPEC_RE.exec((s ?? '').trim());
  if (!m) return null;
  const unit = Number(m[1]);
  const addr = Number(m[2]);
  const gain = m[5] ? Number(m[5]) : 1;
  const type = m[3];
  if (unit > 255 || addr > 65535 || gain < 1 || !isRegType(type)) return null;
  const fn = (m[4] ? Number(m[4]) : defaultFn(type)) as ModbusFn;
  if (!fnsOf(type).includes(fn) || (gain > 1 && isPlainType(type))) return null;
  return { unit, addr, type, fn, gain };
}

/** fn = ค่าเริ่มต้นของชนิด → ไม่เขียน (รูปแบบเดิม @1:0:u16 ยังใช้ได้) ; bit เขียน fn เสมอ */
export const formatSpec = (r: RegSpec) =>
  `@${r.unit}:${r.addr}:${r.type}${r.fn !== 3 ? `:${r.fn}` : ''}${r.gain > 1 && !isPlainType(r.type) ? `/${r.gain}` : ''}`;

export const isModbusUrl = (url: string | null | undefined) => typeof url === 'string' && /^modbus:\/\//i.test(url.trim());

export const DEFAULT_DEVICE: ModbusDevice = { host: '', port: 502, poll: 10, timeout: 3 };

export function parseModbusUrl(url: string | null | undefined): ModbusDevice | null {
  if (!isModbusUrl(url)) return null;
  const m = /^modbus:\/\/([^/:?#\s]+)(?::(\d{1,5}))?\/?(?:\?(.*))?$/i.exec(url!.trim());
  if (!m || !HOST_RE.test(m[1])) return null;
  const q = new URLSearchParams(m[3] ?? '');
  const num = (k: string, d: number, lo: number, hi: number) => {
    const v = Number(q.get(k));
    return q.has(k) && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
  };
  const port = m[2] ? Number(m[2]) : 502;
  if (port < 1 || port > 65535) return null;
  const unit = Number(q.get('unit'));
  return {
    host: m[1],
    port,
    poll: num('poll', 10, 1, 3600),
    timeout: num('timeout', 3, 0.5, 30),
    ...(q.has('unit') && Number.isInteger(unit) && unit >= 0 && unit <= 255 ? { unit } : {}),
  };
}

export const modbusUrl = (d: ModbusDevice) =>
  `modbus://${d.host.trim()}:${d.port}?poll=${d.poll}&timeout=${d.timeout}${d.unit !== undefined ? `&unit=${d.unit}` : ''}`;
export const isValidDevice = (d: ModbusDevice) => HOST_RE.test(d.host.trim()) && d.port >= 1 && d.port <= 65535;
