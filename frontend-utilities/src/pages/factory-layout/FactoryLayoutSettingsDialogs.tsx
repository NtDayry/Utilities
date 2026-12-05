import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Building2, Gauge, ListPlus, PencilLine, Plus, Ruler, RotateCcw, Search, Tag, X, Zap } from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import Button from '@/components/ui/button/Button';
import { sensorKeys, TR_PF, type DetailField, type DetailId, type SensorInfo } from '@/lib/factorySensors';
import {
  BUILDING_SIZE_LIMIT,
  DETAIL_MAX,
  KVA_MAX,
  KVA_MIN,
  NAME_MAX,
  cleanKva,
  cleanSizeValue,
  type BuildingSize,
  type BuildingText,
  type LocName,
} from '@/store/factorySensorSettings';
import type { FactoryBuilding } from '@/lib/factoryBuildings';

// ===== ส่วนประกอบร่วมของหน้าต่างแก้ไข (หน้าตั้งค่าแผนผังโรงงาน) =====

/** ปุ่มแก้ไขในแถวตาราง */
export function EditButton({ onClick, label, disabled }: { onClick: () => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-500 shadow-theme-xs transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-400 dark:hover:border-sky-500/50 dark:hover:bg-sky-500/10 dark:hover:text-sky-300"
    >
      <PencilLine className="h-5 w-5" />
    </button>
  );
}

const inputBase =
  'h-10 w-full min-w-0 rounded-lg border bg-white text-sm text-gray-800 shadow-theme-xs transition placeholder:text-gray-400 focus:outline-none focus:ring-3 dark:bg-gray-900 dark:text-white/90 dark:placeholder:text-white/30';
const inputTone = (set: boolean) =>
  set
    ? 'border-sky-300 focus:border-sky-400 focus:ring-sky-500/15 dark:border-sky-500/50'
    : 'border-gray-300 focus:border-sky-300 focus:ring-sky-500/15 dark:border-gray-700';

/** ช่องกรอกที่มีป้ายภาษา (TH/EN) ด้านหน้า + ปุ่มล้างค่า ; placeholder = ค่าตั้งต้น */
function LangInput({
  lang,
  value,
  placeholder,
  onChange,
  multiline,
  max,
  autoFocus,
  clearLabel,
}: {
  lang: 'th' | 'en';
  value: string;
  placeholder: string;
  onChange: (v: string) => void;
  multiline?: boolean;
  max: number;
  autoFocus?: boolean;
  clearLabel: string;
}) {
  const set = value.trim() !== '';
  const badge = (
    <span
      className={`pointer-events-none absolute left-2 top-2.5 rounded px-1.5 py-0.5 text-[10px] font-bold leading-none tracking-wide ${
        set ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300' : 'bg-gray-100 text-gray-500 dark:bg-white/5 dark:text-gray-400'
      }`}
    >
      {lang.toUpperCase()}
    </span>
  );
  const common = {
    value,
    maxLength: max,
    placeholder,
    lang,
    autoFocus,
    'aria-label': `${placeholder} (${lang.toUpperCase()})`,
  };
  return (
    <div className="relative min-w-0">
      {badge}
      {multiline ? (
        <textarea
          {...common}
          rows={3}
          onChange={(e) => onChange(e.target.value)}
          className={`custom-scrollbar ${inputBase} ${inputTone(set)} h-auto resize-y py-2 pl-11 pr-8 leading-relaxed`}
        />
      ) : (
        <input {...common} onChange={(e) => onChange(e.target.value)} className={`${inputBase} ${inputTone(set)} pl-11 pr-8`} />
      )}
      {set && (
        <button
          type="button"
          onClick={() => onChange('')}
          title={clearLabel}
          aria-label={clearLabel}
          className="absolute right-2 top-2.5 rounded p-0.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-white/10 dark:hover:text-gray-200"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/** ช่องชื่อสองภาษา: หัวข้อ (ค่าตั้งต้น/หน่วย) + ช่อง TH และ EN */
function BilingualField({
  label,
  unit,
  value,
  dflt,
  onChange,
  multiline,
  max = NAME_MAX,
  autoFocus,
}: {
  label: ReactNode;
  unit?: string;
  value: LocName;
  dflt: { th: string; en: string };
  onChange: (v: LocName) => void;
  multiline?: boolean;
  max?: number;
  autoFocus?: boolean;
}) {
  const { t } = useTranslation();
  const edited = !!(value.th?.trim() || value.en?.trim());
  return (
    <div className="py-3 first:pt-0 last:pb-0">
      <div className="mb-1.5 flex items-center gap-2">
        <span className="text-xs font-semibold text-gray-700 dark:text-gray-200">{label}</span>
        {unit && (
          <span className="rounded bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-700 dark:text-amber-300">{unit}</span>
        )}
        {edited && (
          <span className="rounded-full bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-600 dark:text-sky-400">
            {t('factory_layout3d.settings_page.renamed')}
          </span>
        )}
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <LangInput
          lang="th"
          value={value.th ?? ''}
          placeholder={dflt.th}
          onChange={(th) => onChange({ ...value, th })}
          multiline={multiline}
          max={max}
          autoFocus={autoFocus}
          clearLabel={t('factory_layout3d.settings_page.clear_field')}
        />
        <LangInput
          lang="en"
          value={value.en ?? ''}
          placeholder={dflt.en}
          onChange={(en) => onChange({ ...value, en })}
          multiline={multiline}
          max={max}
          clearLabel={t('factory_layout3d.settings_page.clear_field')}
        />
      </div>
    </div>
  );
}

/** กลุ่มในหน้าต่าง: ไอคอน + หัวข้อ + คำอธิบาย + เนื้อหาในกรอบ */
function Section({ icon, title, hint, children }: { icon: ReactNode; title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-gray-200 bg-gray-50/60 p-4 dark:border-gray-700 dark:bg-white/[0.02]">
      <div className="mb-3 flex items-start gap-2.5">
        <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white text-sky-600 shadow-theme-xs dark:bg-gray-900 dark:text-sky-400">
          {icon}
        </span>
        <div className="min-w-0">
          <h4 className="text-sm font-semibold text-gray-800 dark:text-white/90">{title}</h4>
          {hint && <p className="text-[11px] text-gray-500 dark:text-gray-400">{hint}</p>}
        </div>
      </div>
      <div className="divide-y divide-gray-200/70 dark:divide-gray-700">{children}</div>
    </section>
  );
}

/** โครงหน้าต่าง: หัว (ไอคอน/ชื่อ/รหัส) · เนื้อหาเลื่อนได้ · ท้าย (คืนค่าตั้งต้น | ยกเลิก บันทึก) */
function EditDialog({
  icon,
  title,
  subtitle,
  onClose,
  onSubmit,
  onResetAll,
  canSave = true,
  children,
}: {
  icon: ReactNode;
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  onSubmit: () => void;
  onResetAll: () => void;
  canSave?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Modal isOpen onClose={onClose} size="2xl" className="overflow-hidden">
      <form
        className="flex max-h-[88vh] flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSave) onSubmit();
        }}
      >
        <header className="flex items-center gap-3 border-b border-gray-100 px-6 pb-4 pt-6 pr-14 dark:border-gray-700">
          <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
            {icon}
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-lg font-bold text-gray-900 dark:text-white">{title}</h3>
            {subtitle && <div className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{subtitle}</div>}
          </div>
        </header>

        <div className="custom-scrollbar flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <p className="text-xs text-gray-500 dark:text-gray-400">{t('factory_layout3d.settings_page.rename_hint')}</p>
          {children}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 bg-gray-50/70 px-6 py-4 dark:border-gray-700 dark:bg-white/[0.02]">
          <button
            type="button"
            onClick={onResetAll}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-gray-500 transition hover:bg-gray-100 hover:text-gray-700 dark:text-gray-400 dark:hover:bg-white/5 dark:hover:text-gray-200"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {t('factory_layout3d.settings_page.use_default_names')}
          </button>
          <div className="flex gap-2">
            <Button
              type="button"
              variant={{ light: 'neutral-soft', dark: 'neutral-soft-outline' }}
              className="min-w-[90px] text-xs"
              onClick={onClose}
            >
              {t('factory_layout3d.settings_page.cancel')}
            </Button>
            <Button type="submit" variant={{ light: 'primary', dark: 'primary' }} className="min-w-[90px] text-xs" disabled={!canSave}>
              {t('factory_layout3d.settings_page.save')}
            </Button>
          </div>
        </footer>
      </form>
    </Modal>
  );
}

// ===== แก้ไขเซ็นเซอร์: ชื่อ · ชื่อช่องรายละเอียด · ขนาดหม้อแปลง =====
const STD_KVA = [50, 100, 160, 250, 315, 400, 500, 630, 800, 1000, 1250, 1500, 1600, 2000, 2500, 3150];

export function SensorEditDialog({
  sensor,
  fields,
  name,
  fieldNames,
  kva,
  defaultKva,
  onSave,
  onClose,
}: {
  sensor: SensorInfo;
  fields: DetailField[];
  name: LocName;
  fieldNames: Partial<Record<DetailId, LocName>>;
  /** ขนาดหม้อแปลงที่ตั้งไว้ (undefined = ค่าตั้งต้น) — ส่ง defaultKva เฉพาะหม้อแปลง */
  kva?: number;
  defaultKva?: number;
  onSave: (name: LocName, fields: Partial<Record<DetailId, LocName>>, kva: number | undefined) => void;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const isTh = i18n.language?.startsWith('th');
  const [n, setN] = useState<LocName>(name);
  const [fn, setFn] = useState<Partial<Record<DetailId, LocName>>>(fieldNames);
  const [kvaText, setKvaText] = useState(kva !== undefined ? String(kva) : '');
  const isTr = defaultKva !== undefined;
  const kvaVal = cleanKva(kvaText);
  const kvaBad = isTr && kvaText.trim() !== '' && kvaVal === undefined;
  const effKva = kvaVal ?? defaultKva ?? 0;

  return (
    <EditDialog
      icon={isTr ? <Zap className="h-5 w-5" /> : <Gauge className="h-5 w-5" />}
      title={`${t('factory_layout3d.settings_page.edit_sensor')} · ${n[isTh ? 'th' : 'en']?.trim() || (isTh ? sensor.th : sensor.en)}`}
      subtitle={<span className="font-mono">{sensorKeys(sensor).join(' + ')}</span>}
      onClose={onClose}
      canSave={!kvaBad}
      onResetAll={() => {
        setN({});
        setFn({});
        setKvaText('');
      }}
      onSubmit={() => {
        onSave(n, fn, isTr ? kvaVal : undefined);
        onClose();
      }}
    >
      <Section icon={<Tag className="h-4 w-4" />} title={t('factory_layout3d.settings_page.sensor_name')}>
        <BilingualField
          label={t('factory_layout3d.settings_page.display_name')}
          unit={sensor.unit}
          value={n}
          dflt={sensor}
          onChange={setN}
          autoFocus
        />
      </Section>

      {isTr && (
        <Section
          icon={<Zap className="h-4 w-4" />}
          title={t('factory_layout3d.settings_page.transformer_size')}
          hint={t('factory_layout3d.settings_page.transformer_size_hint')}
        >
          <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
            <div>
              <div className="relative">
                <input
                  type="number"
                  inputMode="decimal"
                  min={KVA_MIN}
                  max={KVA_MAX}
                  step="any"
                  list="std-kva"
                  value={kvaText}
                  placeholder={String(defaultKva)}
                  onChange={(e) => setKvaText(e.target.value)}
                  aria-label={t('factory_layout3d.settings_page.transformer_size')}
                  className={`${inputBase} ${kvaBad ? 'border-red-400 focus:border-red-400 focus:ring-red-500/15' : inputTone(kvaText.trim() !== '')} pl-3 pr-14 font-mono`}
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-gray-400">kVA</span>
                <datalist id="std-kva">
                  {STD_KVA.map((v) => (
                    <option key={v} value={v} />
                  ))}
                </datalist>
              </div>
              {kvaBad ? (
                <p className="mt-1 text-[11px] text-red-500">
                  {t('factory_layout3d.settings_page.kva_invalid', { min: KVA_MIN, max: KVA_MAX.toLocaleString('en-US') })}
                </p>
              ) : (
                <p className="mt-1 text-[11px] text-gray-400">
                  {t('factory_layout3d.settings_page.default_value', { value: `${defaultKva?.toLocaleString('en-US')} kVA` })}
                </p>
              )}
            </div>
            <div className="rounded-xl border border-dashed border-gray-300 bg-white px-3 py-2 dark:border-gray-700 dark:bg-gray-900">
              <div className="text-[11px] text-gray-500 dark:text-gray-400">{t('factory_layout3d.settings_page.rated_power', { pf: TR_PF })}</div>
              <div className="font-mono text-base font-bold text-gray-800 dark:text-white/90">
                ≈ {(effKva * TR_PF).toLocaleString('en-US', { maximumFractionDigits: 1 })}{' '}
                <span className="text-xs font-semibold text-gray-400">kW</span>
              </div>
            </div>
          </div>
        </Section>
      )}

      {fields.length > 0 && (
        <Section
          icon={<PencilLine className="h-4 w-4" />}
          title={t('factory_layout3d.settings_page.detail_names')}
          hint={t('factory_layout3d.settings_page.detail_names_hint')}
        >
          {fields.map((f) => (
            <BilingualField
              key={f.id}
              label={isTh ? f.th : f.en}
              unit={f.u || undefined}
              value={fn[f.id] ?? {}}
              dflt={f}
              onChange={(v) => setFn((x) => ({ ...x, [f.id]: v }))}
            />
          ))}
        </Section>
      )}
    </EditDialog>
  );
}

// ===== แก้ไขอาคาร: ชื่อ · ขนาด · รายละเอียด (ข้อความที่แสดงเท่านั้น — ไม่เปลี่ยนโมเดล 3 มิติ) =====
type SizeKey = keyof BuildingSize;
const SIZE_KEYS: SizeKey[] = ['w', 'l', 'h', 'fl'];

export function BuildingEditDialog({
  place,
  building,
  text,
  onSave,
  onClose,
}: {
  /** อาคาร / ห้อง / จุดอื่นบนแผนผัง (ชื่อตั้งต้น) */
  place: { id: string; name: string; en: string };
  /** มีเฉพาะอาคาร → แก้ขนาดได้ ; ห้อง/จุดอื่นแก้ชื่อและรายละเอียดอย่างเดียว */
  building?: FactoryBuilding;
  text: BuildingText;
  onSave: (text: BuildingText) => void;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const isTh = i18n.language?.startsWith('th');
  const [name, setName] = useState<LocName>(text.name ?? {});
  const [detail, setDetail] = useState<LocName>(text.detail ?? {});
  const [size, setSize] = useState<Record<SizeKey, string>>(() => ({
    w: text.size?.w !== undefined ? String(text.size.w) : '',
    l: text.size?.l !== undefined ? String(text.size.l) : '',
    h: text.size?.h !== undefined ? String(text.size.h) : '',
    fl: text.size?.fl !== undefined ? String(text.size.fl) : '',
  }));
  const noDetail = {
    th: i18n.getFixedT('th')('factory_layout3d.settings_page.no_detail'),
    en: i18n.getFixedT('en')('factory_layout3d.settings_page.no_detail'),
  };

  // ค่าที่ใช้ = ค่าที่กรอก (ถูกต้อง) หรือขนาดของโมเดล
  const parsed = Object.fromEntries(SIZE_KEYS.map((k) => [k, cleanSizeValue(k, size[k])])) as BuildingSize;
  const bad = SIZE_KEYS.filter((k) => size[k].trim() !== '' && parsed[k] === undefined);
  const eff = building ? { w: parsed.w ?? building.w, l: parsed.l ?? building.l, h: parsed.h ?? building.h, fl: parsed.fl ?? building.fl } : null;
  const fmt = (n: number, d = 2) => n.toLocaleString('en-US', { maximumFractionDigits: d });
  const unitOf = (k: SizeKey) => (k === 'fl' ? t('factory_layout3d.settings_page.floors') : t('factory_layout3d.unit_m'));
  const sizeOut = (): BuildingSize | undefined => {
    const o: BuildingSize = {};
    if (!building) return undefined;
    for (const k of SIZE_KEYS) if (parsed[k] !== undefined) o[k] = parsed[k];
    return Object.keys(o).length ? o : undefined;
  };

  return (
    <EditDialog
      icon={<Building2 className="h-5 w-5" />}
      title={`${t(building ? 'factory_layout3d.settings_page.edit_building' : 'factory_layout3d.settings_page.edit_place')} · ${name[isTh ? 'th' : 'en']?.trim() || (isTh ? place.name : place.en)}`}
      subtitle={<span className="font-mono">{place.id}</span>}
      onClose={onClose}
      canSave={bad.length === 0}
      onResetAll={() => {
        setName({});
        setDetail({});
        setSize({ w: '', l: '', h: '', fl: '' });
      }}
      onSubmit={() => {
        onSave({ name, detail, size: sizeOut() });
        onClose();
      }}
    >
      <Section
        icon={<Tag className="h-4 w-4" />}
        title={t('factory_layout3d.settings_page.building_name')}
        hint={t('factory_layout3d.settings_page.building_model_note')}
      >
        <BilingualField
          label={t('factory_layout3d.settings_page.display_name')}
          value={name}
          dflt={{ th: place.name, en: place.en }}
          onChange={setName}
          autoFocus
        />
      </Section>

      {building && eff && (
      <Section
        icon={<Ruler className="h-4 w-4" />}
        title={t('factory_layout3d.settings_page.building_size')}
        hint={t('factory_layout3d.settings_page.building_size_hint')}
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {SIZE_KEYS.map((k) => {
            const isBad = bad.includes(k);
            const [min, max] = BUILDING_SIZE_LIMIT[k];
            return (
              <label key={k} className="block min-w-0">
                <span className="mb-1 block text-xs font-semibold text-gray-700 dark:text-gray-200">
                  {t(`factory_layout3d.settings_page.size_${k}`)}
                </span>
                <div className="relative">
                  <input
                    type="number"
                    inputMode="decimal"
                    min={min}
                    max={max}
                    step={k === 'fl' ? 1 : 'any'}
                    value={size[k]}
                    placeholder={fmt(building[k])}
                    onChange={(e) => setSize((x) => ({ ...x, [k]: e.target.value }))}
                    className={`${inputBase} ${isBad ? 'border-red-400 focus:border-red-400 focus:ring-red-500/15' : inputTone(size[k].trim() !== '')} pl-3 pr-12 font-mono`}
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-gray-400">
                    {unitOf(k)}
                  </span>
                </div>
                {isBad && (
                  <span className="mt-1 block text-[11px] text-red-500">
                    {t('factory_layout3d.settings_page.size_invalid', { min, max: max.toLocaleString('en-US') })}
                  </span>
                )}
              </label>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 rounded-xl border border-dashed border-gray-300 bg-white px-3 py-2 text-xs tabular-nums dark:border-gray-700 dark:bg-gray-900">
          <span className="text-gray-500 dark:text-gray-400">
            {t('factory_layout3d.settings_page.footprint')} <b className="font-mono text-gray-800 dark:text-white/90">{fmt(eff.w * eff.l)}</b>{' '}
            {t('factory_layout3d.unit_sqm')}
          </span>
          <span className="text-gray-500 dark:text-gray-400">
            {t('factory_layout3d.settings_page.gross_floor_area')}{' '}
            <b className="font-mono text-gray-800 dark:text-white/90">{fmt(eff.w * eff.l * eff.fl)}</b> {t('factory_layout3d.unit_sqm')}
          </span>
          <span className="text-gray-400">
            {t('factory_layout3d.settings_page.model_size')} {fmt(building.w)} × {fmt(building.l)} × {fmt(building.h)} {t('factory_layout3d.unit_m')}{' '}
            · {building.fl} {t('factory_layout3d.settings_page.floors')}
          </span>
        </div>
      </Section>
      )}

      <Section
        icon={<PencilLine className="h-4 w-4" />}
        title={t('factory_layout3d.settings_page.building_detail')}
        hint={t('factory_layout3d.settings_page.building_detail_hint')}
      >
        <BilingualField
          label={t('factory_layout3d.settings_page.building_detail')}
          value={detail}
          dflt={noDetail}
          onChange={setDetail}
          multiline
          max={DETAIL_MAX}
        />
      </Section>
    </EditDialog>
  );
}

// ===== เพิ่ม/ลบรายการช่องรายละเอียด (super admin) =====
/** ค่าที่เลือกเพิ่มได้ (มาจาก useFactoryMetricCatalog) */
export type AddOption = { metric: string; th: string; en: string; u: string; dp: number };

export function FieldAddDialog({
  title,
  options,
  existing,
  removed,
  onAdd,
  onRestore,
  onClose,
}: {
  title: string;
  options: AddOption[];
  /** metric ที่เพิ่มไว้แล้ว */
  existing: string[];
  /** ช่องตั้งต้นที่ลบไว้ (คืนได้) */
  removed: DetailField[];
  onAdd: (list: AddOption[]) => void;
  onRestore: (id: DetailId) => void;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const isTh = i18n.language?.startsWith('th');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Record<string, AddOption>>({});
  const [custom, setCustom] = useState<AddOption>({ metric: '', th: '', en: '', u: '', dp: 2 });
  const metricOk = /^[A-Za-z0-9_.-]{1,64}$/.test(custom.metric.trim());
  const ql = q.trim().toLowerCase();
  // แสดงเฉพาะค่าที่จุดนี้ยังไม่มี
  const free = options.filter((o) => !existing.includes(o.metric));
  const shown = free.filter((o) => !ql || [o.metric, o.th, o.en].some((x) => x.toLowerCase().includes(ql)));
  const customTaken = existing.includes(custom.metric.trim()) || !!picked[custom.metric.trim()];
  const toggle = (o: AddOption) =>
    setPicked((p) => {
      const n = { ...p };
      if (n[o.metric]) delete n[o.metric];
      else n[o.metric] = o;
      return n;
    });
  const count = Object.keys(picked).length;
  const addCustom = () => {
    const m = custom.metric.trim();
    if (!metricOk || customTaken) return;
    setPicked((p) => ({ ...p, [m]: { ...custom, metric: m, th: custom.th.trim() || custom.en.trim() || m, en: custom.en.trim() || custom.th.trim() || m } }));
    setCustom({ metric: '', th: '', en: '', u: '', dp: 2 });
  };
  const small = 'h-9 rounded-lg border border-gray-300 bg-white px-2.5 text-xs text-gray-800 shadow-theme-xs focus:border-sky-300 focus:outline-none focus:ring-3 focus:ring-sky-500/15 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90';

  return (
    <Modal isOpen onClose={onClose} size="2xl" className="overflow-hidden">
      <div className="flex max-h-[88vh] flex-col">
        <header className="flex items-center gap-3 border-b border-gray-100 px-6 pb-4 pt-6 pr-14 dark:border-gray-700">
          <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
            <Plus className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-lg font-bold text-gray-900 dark:text-white">{t('factory_layout3d.settings_page.add_item_title', { name: title })}</h3>
            <div className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{t('factory_layout3d.settings_page.super_admin_only')}</div>
          </div>
        </header>

        <div className="custom-scrollbar flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <Section icon={<ListPlus className="h-4 w-4" />} title={t('factory_layout3d.settings_page.available_values')} hint={t('factory_layout3d.settings_page.available_values_hint')}>
            <div className="pb-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('factory_layout3d.settings_page.search_value')} className={`${small} w-full pl-8`} />
              </div>
            </div>
            {shown.length === 0 ? (
              <p className="py-3 text-xs text-gray-400">
                {options.length > 0 && free.length === 0 ? t('factory_layout3d.settings_page.all_values_added') : t('factory_layout3d.settings_page.no_values')}
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-1.5 py-3 sm:grid-cols-2">
                {shown.map((o) => {
                  const on = !!picked[o.metric];
                  return (
                    <label
                      key={o.metric}
                      className={`flex cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 text-xs transition ${
                        on ? 'border-sky-400 bg-sky-500/10 dark:border-sky-500/60' : 'border-gray-200 hover:border-sky-300 dark:border-gray-700'
                      }`}
                    >
                      <input type="checkbox" className="mt-0.5 accent-sky-600" checked={on} onChange={() => toggle(o)} />
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold text-gray-700 dark:text-gray-200">
                          {isTh ? o.th : o.en}
                          {o.u && <span className="ml-1 font-mono font-normal text-gray-400">{o.u}</span>}
                        </span>
                        <span className="block truncate font-mono text-[10px] text-gray-400">{o.metric}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </Section>

          <Section icon={<PencilLine className="h-4 w-4" />} title={t('factory_layout3d.settings_page.custom_value')} hint={t('factory_layout3d.settings_page.custom_value_hint')}>
            <div className="grid grid-cols-2 gap-2 py-3 sm:grid-cols-6">
              <input value={custom.metric} onChange={(e) => setCustom({ ...custom, metric: e.target.value })} placeholder={t('factory_layout3d.settings_page.metric_key')} className={`${small} col-span-2 font-mono`} />
              <input value={custom.th} maxLength={NAME_MAX} onChange={(e) => setCustom({ ...custom, th: e.target.value })} placeholder={`${t('factory_layout3d.settings_page.display_name')} (TH)`} className={`${small} col-span-2 sm:col-span-2`} />
              <input value={custom.en} maxLength={NAME_MAX} onChange={(e) => setCustom({ ...custom, en: e.target.value })} placeholder={`${t('factory_layout3d.settings_page.display_name')} (EN)`} className={`${small} col-span-2 sm:col-span-2`} />
              <input value={custom.u} maxLength={16} onChange={(e) => setCustom({ ...custom, u: e.target.value })} placeholder={t('factory_layout3d.settings_page.unit')} className={small} />
              <input type="number" min={0} max={6} value={custom.dp} onChange={(e) => setCustom({ ...custom, dp: Math.min(6, Math.max(0, Math.round(Number(e.target.value) || 0))) })} title={t('factory_layout3d.settings_page.decimals')} aria-label={t('factory_layout3d.settings_page.decimals')} className={small} />
              <Button type="button" size="sm" variant={{ light: 'primary-soft', dark: 'primary-soft-outline' }} className="col-span-2 text-xs sm:col-span-4" disabled={!metricOk || customTaken} onClick={addCustom}>
                {t('factory_layout3d.settings_page.add_to_selection')}
              </Button>
              {custom.metric.trim() !== '' && existing.includes(custom.metric.trim()) && (
                <p className="col-span-2 text-[11px] text-red-500 sm:col-span-6">{t('factory_layout3d.settings_page.value_exists', { key: custom.metric.trim() })}</p>
              )}
            </div>
          </Section>

          {count > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {Object.values(picked).map((o) => (
                <span key={o.metric} className="inline-flex items-center gap-1 rounded-lg border border-sky-400/50 bg-sky-500/10 px-2 py-1 text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                  {isTh ? o.th : o.en}
                  <button type="button" onClick={() => toggle(o)} aria-label={t('factory_layout3d.settings_page.remove_item')} className="rounded p-0.5 hover:bg-sky-500/20">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          {removed.length > 0 && (
            <Section icon={<RotateCcw className="h-4 w-4" />} title={t('factory_layout3d.settings_page.removed_items')} hint={t('factory_layout3d.settings_page.removed_items_hint')}>
              <div className="flex flex-wrap gap-1.5 py-3">
                {removed.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onRestore(f.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-2.5 py-1.5 text-[11px] text-gray-600 transition hover:border-emerald-400 hover:text-emerald-700 dark:border-gray-700 dark:text-gray-300"
                  >
                    <RotateCcw className="h-3 w-3" />
                    {isTh ? f.th : f.en}
                    {f.u && <span className="font-mono opacity-70">{f.u}</span>}
                  </button>
                ))}
              </div>
            </Section>
          )}
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-gray-100 bg-gray-50/70 px-6 py-4 dark:border-gray-700 dark:bg-white/[0.02]">
          <Button type="button" variant={{ light: 'neutral-soft', dark: 'neutral-soft-outline' }} className="min-w-[90px] text-xs" onClick={onClose}>
            {t('factory_layout3d.settings_page.cancel')}
          </Button>
          <Button
            type="button"
            variant={{ light: 'primary', dark: 'primary' }}
            className="min-w-[90px] text-xs"
            disabled={count === 0}
            onClick={() => {
              onAdd(Object.values(picked));
              onClose();
            }}
          >
            {t('factory_layout3d.settings_page.add_selected', { count })}
          </Button>
        </footer>
      </div>
    </Modal>
  );
}
