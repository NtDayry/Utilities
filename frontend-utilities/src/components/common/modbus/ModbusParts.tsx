import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Network, Server } from 'lucide-react';
import { NumInput } from '@/components/water-supply/water-system/WaterSystemFormParts';
import { formatSpec, parseSpec, type ModbusDevice } from '@/lib/modbus/spec';
import { FN_LABEL, KIND_LABEL, fnsOf, isPlainType, joinRegType, regOptions, splitRegType, validFn, type ModbusFn, type RegKind, type RegType } from '@/lib/modbus/types';

/**
 * ส่วนประกอบฟอร์ม Modbus TCP ที่ใช้ร่วมกัน (ระบบประปา / บ่อประปา + ปั๊ม / Purified Water)
 *   SourceSwitch      เลือกแหล่งข้อมูล MQTT ↔ Modbus TCP
 *   ModbusDeviceInputs IP / Port / รอบการอ่าน / หมดเวลารอ
 *   RegFields         ช่อง register 5 ช่อง (Unit · Address · ชนิด · ลำดับ/บิต · FC) — ชนิดข้อมูล / Function code ชุดเดียวกันทุกระบบ (lib/modbus/types.ts)
 *   SpecInput         RegFields + Gain → ข้อความ "@unit:addr:type[:fn][/gain]" (เก็บในช่อง path / field เดิม)
 */

const cell =
  'h-9 w-full rounded-lg border border-gray-300 bg-transparent px-2 text-sm font-mono text-gray-800 outline-none focus:border-brand-300 focus:ring-2 focus:ring-brand-500/20 disabled:opacity-40 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90';
const bad = 'border-red-400 focus:border-red-500 focus:ring-red-500/10';
/** Unit · Address · ชนิด · ลำดับ/บิต · FC · Gain */
const SPEC_GRID = 'grid grid-cols-[3.5rem_5rem_6.75rem_5rem_4.75rem_4.5rem] gap-1.5';

export type DataSource = 'mqtt' | 'modbus';

export function SourceSwitch({ value, onChange, mqttLabel = 'MQTT' }: { value: DataSource; onChange: (v: DataSource) => void; mqttLabel?: string }) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-2 sm:grid-cols-2" role="radiogroup">
      {(['mqtt', 'modbus'] as DataSource[]).map((k) => {
        const on = value === k;
        return (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(k)}
            className={`flex items-start gap-3 rounded-xl border px-3.5 py-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
              on ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10' : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-white/5'
            }`}
          >
            <span className={`mt-0.5 ${on ? 'text-brand-600 dark:text-brand-400' : 'text-gray-400'}`}>{k === 'mqtt' ? <Server className="h-4 w-4" /> : <Network className="h-4 w-4" />}</span>
            <span>
              <span className={`block text-sm font-semibold ${on ? 'text-brand-700 dark:text-brand-300' : 'text-gray-800 dark:text-gray-100'}`}>{k === 'mqtt' ? mqttLabel : 'Modbus TCP'}</span>
              <span className="block text-xs text-gray-500 dark:text-gray-400">{t(`points.source_desc.${k}`)}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function ModbusDeviceInputs({ value, onChange, invalid = false }: { value: ModbusDevice; onChange: (d: ModbusDevice) => void; invalid?: boolean }) {
  const { t } = useTranslation();
  const clamp = (n: number, lo: number, hi: number, d: number) => (Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d);
  return (
    <div className="grid gap-3 sm:grid-cols-6">
      <label className="block sm:col-span-3">
        <span className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">{t('points.modbus.host')} *</span>
        <input className={`${cell} ${invalid ? bad : ''}`} value={value.host} onChange={(e) => onChange({ ...value, host: e.target.value.trim() })} placeholder="192.168.1.50" spellCheck={false} />
        {invalid && <span className="mt-1 block text-xs text-red-600 dark:text-red-400">{t(value.host ? 'points.error.modbus_host_invalid' : 'points.error.modbus_host_required')}</span>}
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">Port</span>
        <NumInput className={cell} value={value.port} min={1} onChange={(n) => onChange({ ...value, port: Math.round(clamp(n, 1, 65535, 502)) })} />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">
          {t('points.modbus.poll')} ({t('points.modbus.sec')})
        </span>
        <NumInput className={cell} value={value.poll} min={1} onChange={(n) => onChange({ ...value, poll: clamp(n, 1, 3600, 10) })} />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">
          {t('points.modbus.timeout')} ({t('points.modbus.sec')})
        </span>
        <NumInput className={cell} value={value.timeout} min={0.5} onChange={(n) => onChange({ ...value, timeout: clamp(n, 0.5, 30, 3) })} />
      </label>
    </div>
  );
}

/** ตำแหน่ง register ของ 1 ค่า (ไม่มี gain) — ใช้ร่วมกันทุกระบบ (spec string ของระบบน้ำ / reg ของจุดวัดไฟฟ้า-น้ำเสีย-Boiler-โซลาร์) */
export interface RegValue {
  unit: number;
  addr: number;
  type: RegType;
  fn: ModbusFn;
}

const KIND_GROUPS: { key: string; kinds: RegKind[] }[] = [
  { key: 'g16', kinds: ['u16', 'i16', 'bcd16'] },
  { key: 'g32', kinds: ['u32', 'i32', 'f32', 'bcd32', 'ifrac', 'bcdfrac', 'pf4q'] },
  { key: 'g64', kinds: ['u64', 'i64', 'f64'] },
  { key: 'gbit', kinds: ['bN', 'bR', 'bit'] },
  { key: 'graw', kinds: ['r2'] },
];

/**
 * ช่องกรอก register 5 ช่อง: Unit ID · Address · ชนิดข้อมูล · ลำดับ byte/word หรือเลขบิต · Function code
 * render เป็น fragment — ผู้เรียกกำหนด grid เอง (5 คอลัมน์ ; SpecInput เพิ่ม Gain เป็นคอลัมน์ที่ 6)
 * address ว่าง → onChange(null)
 */
export function RegFields({
  value,
  onChange,
  defaultUnit = 1,
  cellClass,
  disabled = false,
  allowRaw = false,
}: {
  value: RegValue | null;
  onChange: (r: RegValue | null) => void;
  defaultUnit?: number;
  cellClass: string;
  disabled?: boolean;
  allowRaw?: boolean;
}) {
  const { t } = useTranslation();
  // ยังไม่มี address: จำ Unit / ชนิด / FC ที่เลือกไว้ก่อน (ไม่หายเมื่อกรอก address ทีหลัง)
  const [draft, setDraft] = useState<RegValue | null>(null);
  const r: RegValue = value ?? draft ?? { unit: defaultUnit, addr: NaN, type: 'u16', fn: 3 };
  const { kind, opt } = splitRegType(r.type);
  const opts = regOptions(kind);
  // ตัวหนังสือกึ่งกลางทุกช่อง (select ใช้ text-align-last) ; padding แคบให้ข้อความยาวสุด เช่น BCD.FRAC ไม่ถูกตัด
  const num = `${cellClass} px-1.5 text-center`;
  const sel = `${cellClass} px-1 text-center [text-align-last:center]`;
  const patch = (p: Partial<RegValue>) => {
    const n = { ...r, ...p };
    n.fn = validFn(n.type, n.fn);
    if (Number.isFinite(n.addr)) {
      setDraft(null);
      onChange(n);
    } else {
      setDraft(n);
      onChange(null);
    }
  };
  return (
    <>
      <NumInput className={num} value={r.unit} min={0} disabled={disabled} title={t('points.modbus.unit')} aria-label={t('points.modbus.unit')} onChange={(n) => patch({ unit: Number.isFinite(n) ? Math.max(0, Math.min(255, Math.round(n))) : 0 })} />
      <NumInput className={num} value={r.addr} min={0} disabled={disabled} placeholder={t('points.modbus.addr')} title={t('points.modbus.addr')} aria-label={t('points.modbus.addr')} onChange={(n) => patch({ addr: Number.isFinite(n) ? Math.max(0, Math.min(65535, Math.round(n))) : NaN })} />
      <select className={`custom-scrollbar ${sel}`} value={kind} disabled={disabled} title={t(`points.modbus.kind_desc.${kind}`)} aria-label={t('points.modbus.type')} onChange={(e) => patch({ type: joinRegType(e.target.value as RegKind, opt) })}>
        {KIND_GROUPS.filter((g) => allowRaw || g.key !== 'graw' || kind === 'r2').map((g) => (
          <optgroup key={g.key} label={t(`points.modbus.${g.key}`)}>
            {g.kinds.map((k) => (
              <option key={k} value={k} title={t(`points.modbus.kind_desc.${k}`)}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <select className={`custom-scrollbar ${sel}`} value={opt} disabled={disabled || opts.length === 0} title={t(kind === 'bN' || kind === 'bR' ? 'points.modbus.bit_no' : 'points.modbus.order_hint')} aria-label={t('points.modbus.order')} onChange={(e) => patch({ type: joinRegType(kind, e.target.value) })}>
        {opts.length === 0 ? <option value="">—</option> : opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <select className={`custom-scrollbar ${sel}`} value={r.fn} disabled={disabled} title={t(`points.modbus.fn_desc.${r.fn}`)} aria-label={t('points.modbus.fn')} onChange={(e) => patch({ fn: Number(e.target.value) as ModbusFn })}>
        {fnsOf(r.type).map((f) => (
          <option key={f} value={f} title={t(`points.modbus.fn_desc.${f}`)}>
            {FN_LABEL[f]}
          </option>
        ))}
      </select>
    </>
  );
}

/**
 * ตำแหน่ง register แบบ spec string: Unit · Address · ชนิด · ลำดับ/บิต · FC · ÷Gain — address ว่าง = ยังไม่กำหนด (onChange(''))
 * allowRaw = ให้เลือก RAW×2 (register ดิบ 2 ตัว) ได้ — Purified Water ที่ถอดค่าเองด้วย bcd_hex / float32_cdab / int_frac
 */
export function SpecInput({
  value,
  onChange,
  invalid = false,
  disabled = false,
  allowRaw = false,
  defaultUnit = 1,
  preview,
}: {
  value: string;
  onChange: (spec: string) => void;
  invalid?: boolean;
  disabled?: boolean;
  allowRaw?: boolean;
  defaultUnit?: number;
  /** ค่าที่อ่านได้ล่าสุด (แสดงท้ายช่อง) */
  preview?: string | null;
}) {
  const { t } = useTranslation();
  const spec = parseSpec(value);
  const gain = spec?.gain ?? 1;
  const c = `${cell} ${invalid ? bad : ''}`;
  const plain = spec ? isPlainType(spec.type) : false;
  return (
    <div>
      <div className={SPEC_GRID}>
        <RegFields
          value={spec}
          defaultUnit={defaultUnit}
          cellClass={c}
          disabled={disabled}
          allowRaw={allowRaw}
          onChange={(r) => onChange(r ? formatSpec({ ...r, gain: isPlainType(r.type) ? 1 : gain }) : '')}
        />
        <div className="relative" title={t('points.modbus.gain_hint')}>
          <span className="pointer-events-none absolute inset-y-0 left-2 flex items-center text-xs text-gray-400">÷</span>
          <NumInput className={`${c} pl-5 pr-1.5 text-center`} value={plain ? 1 : gain} min={1} disabled={disabled || !spec || plain} aria-label="Gain" onChange={(n) => spec && onChange(formatSpec({ ...spec, gain: Number.isFinite(n) && n >= 1 ? Math.round(n) : 1 }))} />
        </div>
      </div>
      {preview !== undefined && preview !== null && (
        <span className="mt-1 inline-flex items-center gap-1.5 rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-xs text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          {preview}
        </span>
      )}
    </div>
  );
}

/** หัวคอลัมน์ของ SpecInput */
export function SpecHeader() {
  const { t } = useTranslation();
  return (
    <div className={`${SPEC_GRID} text-[11px] font-semibold text-gray-500 dark:text-gray-400`}>
      <span className="text-center">Unit</span>
      <span className="text-center">{t('points.modbus.addr')}</span>
      <span className="text-center">{t('points.modbus.type')}</span>
      <span className="text-center" title={t('points.modbus.order_hint')}>{t('points.modbus.order_short')}</span>
      <span className="text-center">FC</span>
      <span className="text-center">Gain</span>
    </div>
  );
}
