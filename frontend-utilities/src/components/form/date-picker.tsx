import { useMemo } from 'react';
import DateField from './DateField';

/**
 * ช่องเลือกวันที่ของหน้ารายงาน (รายงานทุกระบบ, รายงานการแจ้งเตือน Purified Water, Audit Log)
 * ใช้ปฏิทิน DateField (react-day-picker) — ภาษาไทย/อังกฤษตามภาษาของระบบ ปี ค.ศ.
 * props เหมือนเดิม: value / onChange เป็นข้อความ "DD/MM/YYYY" ; options.minDate / maxDate เป็น Date หรือข้อความ ISO
 */
type PropsType = {
  id: string;
  label?: string;
  placeholder?: string;
  options?: { minDate?: string | Date; maxDate?: string | Date };
  value?: string;
  onChange: (id: string, label: string) => void;
};

const pad = (n: number) => String(n).padStart(2, '0');

/** "DD/MM/YYYY" → Date (00:00 เวลาท้องถิ่น) */
function parseDmy(s?: string): Date | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec((s ?? '').trim());
  if (!m) return null;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return d.getDate() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 ? d : null;
}
const toDmy = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
const toDate = (x?: string | Date) => {
  if (!x) return null;
  const d = x instanceof Date ? x : new Date(x);
  return Number.isNaN(d.getTime()) ? null : d;
};

export default function DatePicker({ id, label, placeholder, options, value, onChange }: PropsType) {
  const selected = useMemo(() => parseDmy(value), [value]);
  const min = useMemo(() => toDate(options?.minDate), [options?.minDate]);
  const max = useMemo(() => toDate(options?.maxDate), [options?.maxDate]);
  return <DateField id={id} label={label} placeholder={placeholder} value={selected} min={min} max={max} onChange={(d) => onChange(id, toDmy(d))} />;
}
