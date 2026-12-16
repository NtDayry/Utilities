import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import PageMeta from '@/components/common/page/PageMeta';
import PageBreadcrumb from '@/components/common/navigation/PageBreadCrumb';
import { SectionHeader } from '@/components/ui/widget';
import { Table, TableBody, TableCell, TableHeader, TableRow } from '@/components/ui/table';
import Button from '@/components/ui/button/Button';
import { DuoSettingsIcon } from '@/icons';
import { URL } from '@/api';
import { QLABEL, QUALITIES, useSceneQuality } from '@/lib/scene3d/quality';
import { useFactorySensorSettings, useIsSuperAdmin, type SceneView, type SceneTone, TONE_PRESETS, buildingDims, cleanLocName, locNameOf } from '@/store/factorySensorSettings';
import { builtinMetrics, pointsByKey, useFactoryMetricCatalog, useSensorNames } from '@/lib/factoryLive';
import { usePointsStore } from '@/store/points';
import { Boxes, Building2, Camera, Check, Factory, Gauge, Mountain, Palette, Plus, RotateCw, SlidersHorizontal, Sun, Sunrise, Sunset, Trees, X } from 'lucide-react';
import { flushSharedSettings, retrySharedSettings, useSharedSettingsStatus } from '@/lib/sharedSettings';
import {
  SENSORS,
  SENSOR_GROUPS,
  sensorFields,
  sensorKeys,
  fieldsWithCustom,
  extraFieldId,
  hiddenOf,
  mainValueName,
  type DetailField,
  type SensorGroup,
  type SensorInfo,
} from '@/lib/factorySensors';
import { BUILDINGS, N, OBJECTS, ROOMS, type FactoryBuilding } from '@/lib/factoryBuildings';

/** รายการในตาราง "อาคาร": อาคาร (แก้ขนาดได้) + ห้อง/แผนก + ระบบ/สิ่งปลูกสร้างอื่น (ป้อม รปภ. ฯลฯ) — id เดียวกับที่คลิกบนแผนผัง */
type Place = { id: string; name: string; en: string; parent?: string; building?: FactoryBuilding };
const PLACE_GROUPS: { key: 'group_buildings' | 'group_rooms' | 'group_objects'; items: Place[] }[] = [
  { key: 'group_buildings', items: BUILDINGS.map((b) => ({ id: b.id, name: b.name, en: b.en, building: b })) },
  { key: 'group_rooms', items: ROOMS.map((r) => ({ id: r.id, name: r.name, en: r.en, parent: r.parent })) },
  { key: 'group_objects', items: OBJECTS.map((o) => ({ id: o.id, name: o.name, en: o.en, parent: o.parent })) },
];
import { TR_KVA_DEFAULT } from '@/lib/electricalPoints';
import { BuildingEditDialog, EditButton, FieldAddDialog, SensorEditDialog } from './FactoryLayoutSettingsDialogs';
import HoverMarquee from '@/components/common/HoverMarquee';
import { defaultDetailPath } from '@/lib/factoryDetailLinks';
import { electricalDetailPath } from '@/lib/points/electrical';
import { wwUnitPath } from '@/lib/points/wastewater';
import { boilerUnitPath, solarUnitPath } from '@/lib/points/freeSystems';
import { chillerUnitPath } from '@/lib/chiller';
import { pointName } from '@/lib/points/model';
import { usePoints } from '@/hooks/usePoints';
import { waterSystemPath } from '@/lib/waterSystems/paths';
import { useWaterSystems } from '@/store/waterSystems';
import { usePwFactoryFields } from '@/store/pwFactoryFields';
import { useHasPermission } from '@/hooks/usePermission';

// ค่าพิเศษใน <select> ปลายทางปุ่ม "ดูรายละเอียด"
const LINK_DEFAULT = '__default';
const LINK_NONE = '__none';
type LinkGroup = { label: string; options: { value: string; label: string }[] };

// สีแถบหัวการ์ดของแต่ละกลุ่ม (โทนเดียวกับหน้า Sensor Calibration)
const GROUP_COLOR: Record<SensorGroup, string> = { power: '#f59e0b', transformer: '#f97316', water: '#60a5fa', pw: '#818cf8', wastewater: '#7c9a2e', boiler: '#ef5a2f', solar: '#eab308', chiller: '#06b6d4' };

// สวิตช์แบบเดียวกับหน้า Sensor Calibration (checkbox + peer) — tone: เขียว = แสดงผล, แดง = alarm
const hhmm = (h: number) => {
  const m = Math.round(h * 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
const fromHhmm = (v: string) => {
  const [h, m] = v.split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h + m / 60 : NaN;
};

/** มุมมองฉาก 3 มิติ: ภูมิทัศน์รอบโรงงาน + แสงอาทิตย์ (ความแรง, เวลาขึ้น-ตก) + ความเร็วหมุนอัตโนมัติ */
function SceneViewCard() {
  const { t, i18n } = useTranslation();
  const scene = useFactorySensorSettings((s) => s.scene);
  const setScene = useFactorySensorSettings((s) => s.setScene);
  const k = (x: string) => t(`factory_layout3d.settings_page.scene_view.${x}`);
  const quality = useSceneQuality((s) => s.q), qAuto = useSceneQuality((s) => s.auto), setQuality = useSceneQuality((s) => s.set);
  const en = !!i18n.language?.startsWith('en');
  const QHINT = {
    low: en ? 'For slower PCs / HMI screens: no shadows, fewer trees, 30 fps' : 'เครื่องสเปคต่ำ / จอ HMI: ไม่มีเงา ต้นไม้น้อยลง 30 fps',
    standard: en ? 'Balanced: simpler shadows, about half the forest' : 'สมดุล: เงาแบบเรียบ ต้นไม้ป่าประมาณครึ่งหนึ่ง',
    high: en ? 'Full detail: soft shadows, full forest' : 'ละเอียดเต็มที่: เงานุ่ม ต้นไม้ครบ',
  };
  const opts: { id: SceneView['landscape']; label: string; hint: string; Icon: typeof Building2 }[] = [
    { id: 'city', label: k('city'), hint: k('city_hint'), Icon: Building2 },
    { id: 'nature', label: k('nature'), hint: k('nature_hint'), Icon: Mountain },
    { id: 'mixed', label: k('mixed'), hint: k('mixed_hint'), Icon: Trees },
    { id: 'factory', label: k('factory'), hint: k('factory_hint'), Icon: Factory },
  ];
  const panel = 'rounded-xl border border-gray-200 bg-gray-50/60 p-4 dark:border-gray-800 dark:bg-white/[0.02]';
  // ตัวอย่างสีของแต่ละโทน (หญ้า / ฟ้า / หลังคา)
  const toneOpts: { id: SceneTone; sw: string[] }[] = [
    { id: 'soft', sw: ['#9cc48a', '#a9cbe0', '#c9a08f'] },
    { id: 'standard', sw: ['#7fbf55', '#86c0e6', '#c4775c'] },
    { id: 'vivid', sw: ['#5fd13a', '#4fb3f2', '#e0532f'] },
    { id: 'custom', sw: [] },
  ];
  const head = (Icon: typeof Sun, text: string, tone: string) => (
    <div className="mb-3 flex items-center gap-2">
      <Icon className={`h-4 w-4 ${tone}`} />
      <span className="text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">{text}</span>
    </div>
  );
  // แถบเลื่อน: ชื่อ + ค่าปัจจุบัน (ขวา) / แถบ / ป้ายช้า-เร็ว + ปุ่มคืนค่า
  const slider = (o: { label: string; value: number; shown: string; min: number; max: number; step: number; onChange: (v: number) => void; left: string; right: string; reset: () => void; resetLabel: string; accent: string; tone: string }) => (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-sm">
        <span className="font-semibold text-gray-700 dark:text-gray-200">{o.label}</span>
        <span className={`rounded-md px-2 py-0.5 text-xs font-bold ${o.tone}`}>{o.shown}</span>
      </div>
      <input type="range" min={o.min} max={o.max} step={o.step} value={o.value} onChange={(e) => o.onChange(Number(e.target.value))} className={`w-full ${o.accent}`} />
      <div className="flex items-center justify-between text-[11px] text-gray-400">
        <span>{o.left}</span>
        <button type="button" className="rounded px-1.5 py-0.5 hover:bg-gray-200/70 hover:text-gray-600 dark:hover:bg-white/10" onClick={o.reset}>
          {o.resetLabel}
        </button>
        <span>{o.right}</span>
      </div>
    </div>
  );
  const time = (key: 'sunrise' | 'sunset', lo: number, hi: number, Icon: typeof Sun) => (
    <label className="flex flex-col gap-1.5">
      <span className="flex items-center gap-1.5 text-sm font-semibold text-gray-700 dark:text-gray-200">
        <Icon className="h-4 w-4 text-amber-500" />
        {k(key)}
      </span>
      <input
        type="time"
        step={60}
        min={hhmm(lo)}
        max={hhmm(hi)}
        value={hhmm(scene[key])}
        onChange={(e) => {
          const v = fromHhmm(e.target.value);
          if (Number.isFinite(v) && v >= lo && v <= hi) setScene({ [key]: v });
        }}
        className="h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-900 focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-400/30 dark:border-gray-700 dark:bg-gray-900 dark:text-white"
      />
      <span className="text-[11px] text-gray-400">
        {hhmm(lo)} – {hhmm(hi)}
      </span>
    </label>
  );
  return (
    <div className="rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.03] overflow-hidden shadow-sm">
      <div className="flex items-center gap-3 px-5 py-4 md:px-6 bg-gray-50/50 dark:bg-gray-900/30 border-b border-gray-100 dark:border-gray-800">
        <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
          <Camera className="h-5 w-5" />
        </span>
        <div>
          <span className="text-sm font-bold text-gray-900 dark:text-white block leading-tight">{k('title')}</span>
          <span className="text-[11px] text-gray-400">{k('subtitle')}</span>
        </div>
        {/* เครื่องมือจัดวางวัตถุ 3 มิติ (คลังโมเดล + JSON ตำแหน่ง) */}
        <Link
          to={URL.FACTORY_LAYOUT_PLACEMENT}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-100 dark:border-brand-500/40 dark:bg-brand-500/10 dark:text-brand-300"
        >
          <Boxes className="h-4 w-4" />
          {i18n.language?.startsWith('en') ? '3D placement tool' : 'จัดวางวัตถุ 3 มิติ'}
        </Link>
      </div>
      <div className="flex flex-col gap-4 px-5 py-5 md:px-6">
        {/* ภูมิทัศน์: การ์ดเลือก 4 แบบ */}
        <div>
          {head(Mountain, k('landscape'), 'text-emerald-500')}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4" role="radiogroup" aria-label={k('landscape')}>
            {opts.map(({ id, label, hint, Icon }) => {
              const on = scene.landscape === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setScene({ landscape: id })}
                  className={`relative flex flex-col items-start gap-2 rounded-xl border-2 p-3 text-left transition ${
                    on
                      ? 'border-brand-500 bg-brand-50 shadow-sm dark:bg-brand-500/10'
                      : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50 dark:border-gray-700 dark:bg-transparent dark:hover:bg-white/5'
                  }`}
                >
                  {on && (
                    <span className="absolute right-2 top-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-brand-500 text-white">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                  <span className={`inline-flex h-9 w-9 items-center justify-center rounded-lg ${on ? 'bg-brand-500 text-white' : 'bg-gray-100 text-gray-500 dark:bg-white/10 dark:text-gray-300'}`}>
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className={`text-sm font-bold ${on ? 'text-brand-700 dark:text-brand-300' : 'text-gray-800 dark:text-gray-100'}`}>{label}</span>
                  <span className="text-[11px] leading-snug text-gray-500 dark:text-gray-400">{hint}</span>
                </button>
              );
            })}
          </div>
        </div>
        {/* คุณภาพกราฟิก: เก็บแยกต่อเครื่อง (localStorage) ไม่ใช้ร่วมกันทุกเครื่อง */}
        <div>
          {head(Gauge, en ? 'Graphics quality (this device only)' : 'คุณภาพกราฟิก (เฉพาะเครื่องนี้)', 'text-sky-500')}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" role="radiogroup" aria-label={en ? 'Graphics quality' : 'คุณภาพกราฟิก'}>
            {QUALITIES.map((q) => {
              const on = quality === q;
              return (
                <button
                  key={q}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setQuality(q)}
                  className={`relative flex flex-col items-start gap-1 rounded-xl border-2 p-3 text-left transition ${
                    on
                      ? 'border-brand-500 bg-brand-50 shadow-sm dark:bg-brand-500/10'
                      : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50 dark:border-gray-700 dark:bg-transparent dark:hover:bg-white/5'
                  }`}
                >
                  {on && (
                    <span className="absolute right-2 top-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-brand-500 text-white">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                  <span className={`text-sm font-bold ${on ? 'text-brand-700 dark:text-brand-300' : 'text-gray-800 dark:text-gray-100'}`}>
                    {QLABEL[q][en ? 1 : 0]}
                    {on && qAuto && <span className="ml-1.5 text-[10px] font-semibold text-gray-400">{en ? '(auto)' : '(อัตโนมัติ)'}</span>}
                  </span>
                  <span className="text-[11px] leading-snug text-gray-500 dark:text-gray-400">{QHINT[q]}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] text-gray-400">
            {en
              ? 'Saved on this browser only, so each PC / HMI can use its own level. Changing it reloads the 3D scene.'
              : 'บันทึกเฉพาะในเบราว์เซอร์เครื่องนี้ แต่ละเครื่อง/จอ HMI ตั้งต่างกันได้ เปลี่ยนแล้วฉาก 3 มิติจะโหลดใหม่'}
          </p>
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          {/* แสงอาทิตย์: ความแรง + เวลาขึ้น-ตก */}
          <div className={`${panel} lg:col-span-2`}>
            {head(Sun, k('section_light'), 'text-amber-500')}
            <div className="grid gap-5 md:grid-cols-2">
              {slider({
                label: k('sun'),
                value: Math.round(scene.sun * 100),
                shown: `${Math.round(scene.sun * 100)}%`,
                min: 30,
                max: 200,
                step: 5,
                onChange: (v) => setScene({ sun: v / 100 }),
                left: '30%',
                right: '200%',
                reset: () => setScene({ sun: 1 }),
                resetLabel: `${k('reset')} 100%`,
                accent: 'accent-amber-500',
                tone: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
              })}
              <div className="grid grid-cols-2 gap-3">
                {time('sunrise', 4, 9, Sunrise)}
                {time('sunset', 15, 21, Sunset)}
              </div>
            </div>
          </div>
          {/* กล้อง: ความเร็วหมุนอัตโนมัติ */}
          <div className={panel}>
            {head(RotateCw, k('section_camera'), 'text-brand-500')}
            {slider({
              label: k('rotate'),
              value: scene.rotate,
              shown: `${scene.rotate.toFixed(1)}×`,
              min: 0.2,
              max: 4,
              step: 0.1,
              onChange: (v) => setScene({ rotate: v }),
              left: k('rotate_slow'),
              right: k('rotate_fast'),
              reset: () => setScene({ rotate: 1 }),
              resetLabel: `${k('reset')} 1×`,
              accent: 'accent-brand-500',
              tone: 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300',
            })}
          </div>
        </div>
        {/* โทนสี: 3 แบบสำเร็จรูป + ปรับเอง */}
        <div className={panel}>
          {head(Palette, k('section_tone'), 'text-fuchsia-500')}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4" role="radiogroup" aria-label={k('section_tone')}>
            {toneOpts.map(({ id, sw }) => {
              const on = scene.tone === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setScene({ tone: id })}
                  className={`relative flex items-center gap-3 rounded-xl border-2 p-3 text-left transition ${
                    on
                      ? 'border-fuchsia-500 bg-fuchsia-50 shadow-sm dark:bg-fuchsia-500/10'
                      : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50 dark:border-gray-700 dark:bg-transparent dark:hover:bg-white/5'
                  }`}
                >
                  {id === 'custom' ? (
                    <span className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${on ? 'bg-fuchsia-500 text-white' : 'bg-gray-100 text-gray-500 dark:bg-white/10 dark:text-gray-300'}`}>
                      <SlidersHorizontal className="h-5 w-5" />
                    </span>
                  ) : (
                    <span className="inline-flex h-9 w-9 shrink-0 overflow-hidden rounded-lg ring-1 ring-black/10">
                      {sw.map((c) => (
                        <span key={c} className="h-full flex-1" style={{ background: c }} />
                      ))}
                    </span>
                  )}
                  <span className="flex flex-col">
                    <span className={`text-sm font-bold ${on ? 'text-fuchsia-700 dark:text-fuchsia-300' : 'text-gray-800 dark:text-gray-100'}`}>{k(`tone_${id}`)}</span>
                    <span className="text-[11px] leading-snug text-gray-500 dark:text-gray-400">{k(`tone_${id}_hint`)}</span>
                  </span>
                  {on && (
                    <span className="absolute right-2 top-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-fuchsia-500 text-white">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {scene.tone === 'custom' && (
            <div className="mt-4 grid gap-5 md:grid-cols-3">
              {slider({
                label: k('tone_sat'),
                value: Math.round(scene.toneSat * 100),
                shown: `${Math.round(scene.toneSat * 100)}%`,
                min: 60,
                max: 160,
                step: 1,
                onChange: (v) => setScene({ toneSat: v / 100 }),
                left: k('tone_less'),
                right: k('tone_more'),
                reset: () => setScene({ toneSat: TONE_PRESETS.standard.sat }),
                resetLabel: k('reset'),
                accent: 'accent-fuchsia-500',
                tone: 'bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-500/15 dark:text-fuchsia-300',
              })}
              {slider({
                label: k('tone_contrast'),
                value: Math.round(scene.toneContrast * 100),
                shown: `${Math.round(scene.toneContrast * 100)}%`,
                min: 0,
                max: 50,
                step: 1,
                onChange: (v) => setScene({ toneContrast: v / 100 }),
                left: k('tone_less'),
                right: k('tone_more'),
                reset: () => setScene({ toneContrast: TONE_PRESETS.standard.contrast }),
                resetLabel: k('reset'),
                accent: 'accent-fuchsia-500',
                tone: 'bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-500/15 dark:text-fuchsia-300',
              })}
              {slider({
                label: k('tone_exposure'),
                value: Math.round(scene.toneExposure * 100),
                shown: `${Math.round(scene.toneExposure * 100)}%`,
                min: 70,
                max: 160,
                step: 1,
                onChange: (v) => setScene({ toneExposure: v / 100 }),
                left: k('tone_darker'),
                right: k('tone_brighter'),
                reset: () => setScene({ toneExposure: TONE_PRESETS.standard.exposure }),
                resetLabel: k('reset'),
                accent: 'accent-fuchsia-500',
                tone: 'bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-500/15 dark:text-fuchsia-300',
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Toggle({
  on,
  onChange,
  label,
  disabled,
  tone = 'emerald',
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
  tone?: 'emerald' | 'red';
}) {
  return (
    <label className={`relative inline-flex items-center shrink-0 ${disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'}`} title={label}>
      <input
        type="checkbox"
        className="sr-only peer"
        checked={on}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => onChange(e.target.checked)}
      />
      <div
        className={`w-9 h-5 bg-gray-200 peer-focus:outline-none rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all dark:border-gray-600 ${tone === 'red' ? 'peer-checked:bg-red-500 dark:peer-checked:bg-red-500' : 'peer-checked:bg-emerald-500 dark:peer-checked:bg-emerald-500'}`}
      ></div>
    </label>
  );
}

// เลือกปลายทางปุ่ม "ดูรายละเอียด": กล่องแคบ แสดงชื่อที่เลือกแบบตัดท้าย → hover แล้วตัวหนังสือวิ่งให้อ่านจนจบ
// (ใช้ <select> จริงวางทับแบบโปร่งใส — คลิกแล้วได้รายการของเบราว์เซอร์ตามปกติ)
function LinkSelect({
  value,
  display,
  missing,
  disabled,
  groups,
  onChange,
  labels,
}: {
  value: string;
  display: string;
  missing?: string;
  disabled?: boolean;
  groups: LinkGroup[];
  onChange: (v: string) => void;
  labels: { aria: string; def: string; none: string; missing: string };
}) {
  const [hover, setHover] = useState(false);
  const custom = value !== LINK_DEFAULT;
  return (
    <div
      className={`relative h-8 w-[190px] rounded-lg border bg-white shadow-sm dark:bg-gray-900 ${disabled ? 'opacity-40' : 'hover:border-sky-400'} ${
        missing ? 'border-red-400 dark:border-red-500/60' : 'border-gray-300 dark:border-gray-700'
      }`}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      title={display}
    >
      <div className="pointer-events-none flex h-full items-center gap-1 pl-2 pr-8 text-xs">
        <HoverMarquee
          active={hover && !disabled}
          className={missing ? 'text-red-500' : custom ? 'font-semibold text-sky-700 dark:text-sky-300' : 'text-gray-600 dark:text-gray-300'}
        >
          {display}
        </HoverMarquee>
      </div>
      <svg
        className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
      </svg>
      <select
        value={value}
        disabled={disabled}
        aria-label={labels.aria}
        onChange={(e) => onChange(e.target.value)}
        className="custom-scrollbar absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
      >
        <option value={LINK_DEFAULT}>{labels.def}</option>
        <option value={LINK_NONE}>{labels.none}</option>
        {missing && <option value={missing}>{labels.missing}</option>}
        {groups.map((g) => (
          <optgroup key={g.label} label={g.label}>
            {g.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}

// หน้าตั้งค่าแผนผังโรงงาน (admin): เปิด/ปิดเซ็นเซอร์ (ไอคอนบนแผนผัง) + เลือกช่องรายละเอียดที่แสดงเมื่อคลิกจุดนั้น
export default function FactoryLayoutSettingsPage() {
  const { t, i18n } = useTranslation();
  // ชื่อกลุ่ม/เซ็นเซอร์/ฟิลด์ (ข้อความมาจาก locales ผ่าน lib/factorySensors) ตามภาษาปัจจุบัน
  const nameOf = (o: { th: string; en: string }) => (i18n.language?.startsWith('th') ? o.th : o.en);
  const navigate = useNavigate();
  const canSettings = useHasPermission('factory_layout:settings');
  const {
    disabled,
    hiddenFields,
    alarms,
    alarmOff,
    detailLinks,
    setDetailLink,
    names,
    fieldNames,
    setNames,
    trKva,
    setTrKva,
    mainField,
    setMainField,
    buildings,
    setBuilding,
    setAlarms,
    setAlarm,
    setEnabled,
    setAllEnabled,
    setField,
    setAllFields,
    extraFields,
    removedFields,
    addFields,
    removeField,
    restoreField,
    reset,
  } = useFactorySensorSettings();
  // เพิ่ม/ลบรายการช่องรายละเอียด = super admin เท่านั้น (backend ตรวจซ้ำ) ; admin ทั่วไปเปิด/ปิด/ตั้งชื่อได้
  const isSuper = useIsSuperAdmin();
  const catalog = useFactoryMetricCatalog();
  const [adding, setAdding] = useState<SensorInfo | null>(null);
  const rowFields = (s: SensorInfo) => fieldsWithCustom(sensorFields(s), extraFields[s.key], removedFields[s.key]);
  const pwDefs = usePwFactoryFields((st) => st.defs);
  /** metric ที่จุดนี้มีอยู่แล้ว (ค่าหลัก + ช่องตั้งต้น รวมที่ลบไว้ซึ่งคืนได้ + ที่เพิ่มเอง) → ไม่ให้เลือกซ้ำ */
  const takenMetrics = (s: SensorInfo) => {
    const set = new Set<string>();
    for (const k of sensorKeys(s)) {
      const b = builtinMetrics(k, pwDefs);
      b.main.forEach((m) => set.add(m));
      Object.values(b.fields).forEach((ms) => ms?.forEach((m) => set.add(m)));
    }
    (extraFields[s.key] ?? []).forEach((x) => set.add(x.metric));
    return [...set];
  };
  const { synced, loadError, saving, savedAt } = useSharedSettingsStatus();
  // จุดจริงในฐานข้อมูล (ตัวเลือกปลายทางของปุ่ม "ดูรายละเอียด" + ชื่อ/ขนาดหม้อแปลงของจุดวัดไฟฟ้า)
  const elPoints = usePoints('electrical').points;
  const [renaming, setRenaming] = useState<SensorInfo | null>(null);
  const [editingBuilding, setEditingBuilding] = useState<Place | null>(null);
  const buildingName = (b: { id: string; name: string; en: string }) => locNameOf(buildings[b.id]?.name, i18n.language) ?? (i18n.language?.startsWith('th') ? b.name : b.en);
  const buildingDetail = (b: { id: string }) => locNameOf(buildings[b.id]?.detail, i18n.language);
  // ขนาดหม้อแปลง / ชื่อของจุดวัดไฟฟ้า = ค่าของจุดในฐานข้อมูล (ค่าเดียวกับหน้า electricity/meters/<id>)
  const elByKey = pointsByKey(elPoints);
  const ratedKva = (k: SensorInfo['key']) => (elByKey[k]?.ratingKva ?? 0) > 0 ? elByKey[k]!.ratingKva : undefined;
  const kvaOf = (k: SensorInfo['key']) => ratedKva(k) ?? TR_KVA_DEFAULT[k];
  const linkedNames = useSensorNames();
  // ออกจากหน้า → บันทึกที่ค้างอยู่ลงฐานข้อมูลทันที
  useEffect(() => () => flushSharedSettings(), []);
  // ชื่อที่แสดง: ชื่อที่ admin ตั้งเอง (ถ้ามี) ไม่เช่นนั้นใช้ชื่อตั้งต้นตามภาษา
  const sensorName = (s: SensorInfo) => locNameOf(linkedNames[s.key], i18n.language) ?? nameOf(s);
  const fieldName = (s: SensorInfo, f: DetailField) => locNameOf(fieldNames[s.key]?.[f.id], i18n.language) ?? nameOf(f);
  const waterSystems = useWaterSystems((st) => st.systems);
  const isEn = i18n.language === 'en';
  const wwPoints = usePoints('wastewater').points;
  const boPoints = usePoints('boiler').points;
  const soPoints = usePoints('solar').points;
  const chPoints = usePoints('chiller').points;
  const loadWaterSystems = useWaterSystems((st) => st.load);
  // ช่องรายละเอียดของ Purified Water = ค่าทุกตัวของระบบ (รายการเซนเซอร์จาก backend) — subscribe ให้ตารางวาดใหม่เมื่อโหลดเสร็จ
  usePwFactoryFields((st) => st.fields);
  const loadPwFields = usePwFactoryFields((st) => st.load);
  useEffect(() => {
    void loadPwFields(true);
  }, [loadPwFields]);
  useEffect(() => {
    loadWaterSystems().catch(() => {
      /* โหลดไม่ได้ → ตัวเลือกระบบน้ำว่าง (ยังเลือกหน้าอื่นได้) */
    });
  }, [loadWaterSystems]);

  // ระบบ/หน้าที่ลิงก์ปุ่ม "ดูรายละเอียด" ได้ — ระบบน้ำมาจากรายการระบบที่เพิ่มจากหน้าเว็บ (เพิ่ม/ลบระบบแล้วตัวเลือกเปลี่ยนตาม)
  const linkGroups: LinkGroup[] = [
    {
      label: t('navbar.water_supply'),
      options: [
        { value: URL.WATER_SUPPLY_DETAILS, label: t('navbar.water_supply_details') },
        ...waterSystems.map((ws) => ({ value: waterSystemPath(ws.id), label: ws.location ? `${ws.name} · ${ws.location}` : ws.name })),
        { value: URL.WATER_SUPPLY_DASHBOARD, label: t('navbar.water_supply_dashboard') },
        { value: URL.WATER_SUPPLY_REPORTS, label: t('navbar.water_supply_reports') },
      ],
    },
    {
      label: t('navbar.purified_water'),
      options: [
        { value: URL.PURIFIED_WATER_DASHBOARD, label: t('navbar.pw_dashboard') },
        { value: URL.PURIFIED_WATER_REPORTS, label: `${t('navbar.reports')} · ${t('navbar.purified_water')}` },
      ],
    },
    {
      label: t('navbar.electrical_system'),
      options: [
        ...elPoints.map((p) => ({ value: electricalDetailPath(p.id), label: pointName(p, isEn) })),
        { value: URL.ELECTRICAL_DASHBOARD, label: t('navbar.electrical_dashboard') },
        { value: URL.ELECTRICAL_REPORTS, label: t('navbar.electrical_reports') },
      ],
    },
    {
      label: t('navbar.wastewater'),
      options: [
        ...wwPoints.map((u) => ({ value: wwUnitPath(u.id), label: pointName(u, isEn) })),
        { value: URL.WASTEWATER_DASHBOARD, label: t('navbar.wastewater_dashboard') },
        { value: URL.WASTEWATER_REPORTS, label: t('navbar.wastewater_reports') },
      ],
    },
    {
      label: t('navbar.boiler'),
      options: [
        ...boPoints.map((u) => ({ value: boilerUnitPath(u.id), label: pointName(u, isEn) })),
        { value: URL.BOILER_DASHBOARD, label: t('navbar.boiler_dashboard') },
        { value: URL.BOILER_REPORTS, label: t('navbar.boiler_reports') },
      ],
    },
    {
      label: t('navbar.solar'),
      options: [
        ...soPoints.map((u) => ({ value: solarUnitPath(u.id), label: pointName(u, isEn) })),
        { value: URL.SOLAR_DASHBOARD, label: t('navbar.solar_dashboard') },
        { value: URL.SOLAR_REPORTS, label: t('navbar.solar_reports') },
      ],
    },
    {
      label: t('navbar.chiller'),
      options: [
        ...chPoints.map((u) => ({ value: chillerUnitPath(u.id), label: pointName(u, isEn) })),
        { value: URL.CHILLER, label: t('navbar.chiller_dashboard') },
        { value: URL.CHILLER_REPORTS, label: t('navbar.chiller_reports') },
      ],
    },
  ];
  const linkLabel = (path: string | undefined) =>
    path ? (linkGroups.flatMap((g) => g.options).find((o) => o.value === path)?.label ?? path) : t('factory_layout3d.settings_page.link_none');

  const saveError = useSharedSettingsStatus((st) => st.saveError);
  const savedTime = savedAt ? new Date(savedAt).toLocaleTimeString(i18n.language?.startsWith('th') ? 'th-TH' : 'en-GB') : '';
  if (!canSettings) return <Navigate to={URL.HOME} replace />;

  const enabledCount = SENSORS.filter((s) => !disabled.includes(s.key)).length;
  const allKeys = SENSORS.map((s) => s.key);
  const HEADERS = [
    { label: t('factory_layout3d.settings_page.sensor'), align: 'start' },
    { label: t('factory_layout3d.settings_page.main_value'), align: 'center' },
    { label: t('factory_layout3d.settings_page.show_on_layout'), align: 'center' },
    { label: t('factory_layout3d.settings_page.show_alarm'), align: 'center' },
    { label: t('factory_layout3d.settings_page.details_on_click'), align: 'start' },
    { label: '', align: 'center' },
    { label: t('factory_layout3d.settings_page.detail_link'), align: 'start' },
  ] as const;

  return (
    <>
      <PageMeta title={t('factory_layout3d.settings_page.factory_layout_settings')} description="" />
      <PageBreadcrumb
        pageTitle={t('factory_layout3d.settings_page.factory_layout_settings')}
        pageSubTitle={t('factory_layout3d.settings_page.enable_sensors_on_the_3d_layout')}
        icon={<DuoSettingsIcon className="inline-block mr-1 text-sky-500 w-13 h-13" />}
      />

      <div className="space-y-6">
        {saveError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
            {t('water_systems.error.save_failed')}
          </div>
        )}
        {/* แถบสถานะ + ปุ่มรวม */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          <div className="flex flex-wrap items-center gap-2">
            {/* สถานะฐานข้อมูล */}
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-full border ${
                saveError || loadError
                  ? 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/30'
                  : saving || !synced
                    ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30'
                    : 'bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/30'
              }`}
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 7c0-1.657 3.582-3 8-3s8 1.343 8 3-3.582 3-8 3-8-1.343-8-3zm0 0v10c0 1.657 3.582 3 8 3s8-1.343 8-3V7M4 12c0 1.657 3.582 3 8 3s8-1.343 8-3"
                />
              </svg>
              {loadError
                ? t('factory_layout3d.settings_page.db_load_failed')
                : !synced
                  ? t('factory_layout3d.settings_page.db_loading')
                  : saveError
                    ? t('factory_layout3d.settings_page.db_save_failed')
                    : saving
                      ? t('factory_layout3d.settings_page.db_saving')
                      : savedTime
                        ? t('factory_layout3d.settings_page.db_saved_at', { time: savedTime })
                        : t('factory_layout3d.settings_page.db_synced')}
            </span>
            {loadError && (
              <Button
                size="sm"
                variant={{ light: 'error-soft', dark: 'error-soft-outline' }}
                className="text-xs"
                onClick={() => void retrySharedSettings()}
              >
                {t('factory_layout3d.settings_page.retry')}
              </Button>
            )}
            <span className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-full border bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              {t('factory_layout3d.settings_page.enabled')} {enabledCount} / {SENSORS.length}
            </span>
            {enabledCount < SENSORS.length && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-full border bg-gray-500/10 text-gray-600 dark:text-gray-400 border-gray-500/30">
                <span className="w-2 h-2 rounded-full bg-gray-400" />
                {t('factory_layout3d.settings_page.disabled')} {SENSORS.length - enabledCount}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant={{ light: 'neutral-soft', dark: 'neutral-soft-outline' }} className="text-xs" onClick={() => navigate(URL.HOME)}>
              {t('factory_layout3d.settings_page.back_to_layout')}
            </Button>
            <Button
              variant={{ light: 'success-soft', dark: 'success-soft-outline' }}
              className="text-xs"
              disabled={!synced}
              onClick={() => setAllEnabled(allKeys, true)}
            >
              {t('factory_layout3d.settings_page.enable_all')}
            </Button>
            <Button
              variant={{ light: 'error-soft', dark: 'error-soft-outline' }}
              className="text-xs"
              disabled={!synced}
              onClick={() => setAllEnabled(allKeys, false)}
            >
              {t('factory_layout3d.settings_page.disable_all')}
            </Button>
            <Button variant={{ light: 'primary-soft', dark: 'primary-soft-outline' }} className="text-xs" disabled={!synced} onClick={reset}>
              {t('factory_layout3d.settings_page.reset_to_defaults')}
            </Button>
          </div>
        </div>

        {/* ยังไม่ได้โหลดค่าจากฐานข้อมูล → ห้ามแก้ (กันค่าเก่าในเบราว์เซอร์ทับค่าในฐานข้อมูล) */}
        <fieldset disabled={!synced} className={`space-y-6 min-w-0 ${synced ? '' : 'pointer-events-none opacity-50'}`}>
          {/* สวิตช์รวม: แสดง alarm บนแผนผัง */}
          <div className="rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.03] overflow-hidden shadow-sm">
            <div className="flex items-center justify-between gap-3 px-5 py-4 md:px-6 bg-gray-50/50 dark:bg-gray-900/30">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-red-500/10 text-red-600 dark:text-red-400">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                    />
                  </svg>
                </span>
                <div>
                  <span className="text-sm font-bold text-gray-900 dark:text-white block leading-tight">
                    {t('factory_layout3d.settings_page.show_alarms_on_layout')}
                  </span>
                  <span className="text-[11px] text-gray-400">{t('factory_layout3d.settings_page.icon_and_value_label_blink_red')}</span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className={`text-xs font-bold ${alarms ? 'text-red-600 dark:text-red-400' : 'text-gray-500'}`}>
                  {alarms ? t('factory_layout3d.settings_page.on') : t('factory_layout3d.settings_page.off')}
                </span>
                <Toggle on={alarms} onChange={setAlarms} label={t('factory_layout3d.settings_page.show_alarms_on_layout')} tone="red" />
              </div>
            </div>
          </div>

          <SceneViewCard />

          {SENSOR_GROUPS.map((g) => {
            const list = SENSORS.filter((s) => s.group === g.id);
            const keys = list.map((s) => s.key);
            const groupOn = keys.every((k) => !disabled.includes(k));
            const groupCount = keys.filter((k) => !disabled.includes(k)).length;
            return (
              <div
                key={g.id}
                className="rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.03] overflow-hidden transition-all duration-200 shadow-sm hover:shadow-md"
              >
                {/* Card header */}
                <div className="flex items-center justify-between px-5 pt-5 pb-4 md:px-6 bg-gray-50/50 dark:bg-gray-900/30 border-b border-gray-100 dark:border-gray-700">
                  <SectionHeader
                    title={nameOf(g)}
                    subtitle={t('factory_layout3d.settings_page.groupcount_length_enabled', { groupCount, length: list.length })}
                    accent={GROUP_COLOR[g.id]}
                    className="!mb-0"
                  />
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-gray-400">{t('factory_layout3d.settings_page.whole_group')}</span>
                    <Toggle on={groupOn} onChange={(v) => setAllEnabled(keys, v)} label={nameOf(g)} />
                  </div>
                </div>

                {/* Table */}
                <div className="max-w-full overflow-x-auto custom-scrollbar">
                  <Table className="min-w-[1280px]">
                    <TableHeader className="border-b border-gray-100 dark:border-gray-700">
                      <TableRow>
                        {HEADERS.map((h, i) => (
                          <TableCell
                            key={i}
                            isHeader
                            className={`px-4 py-3 bg-gray-500/10 dark:bg-gray-800/80 font-medium text-gray-500 text-theme-sm dark:text-white/70 text-${h.align}`}
                          >
                            {h.label}
                          </TableCell>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody className="divide-y divide-gray-100 dark:divide-gray-700">
                      {list.map((s) => {
                        const on = !disabled.includes(s.key);
                        const fields = rowFields(s);
                        const hidden = hiddenOf(hiddenFields, s.key);
                        return (
                          <TableRow key={s.key} className="hover:bg-primary/5 dark:hover:bg-gray-800/60 transition-colors">
                            {/* ชื่อเซ็นเซอร์ */}
                            <TableCell className="px-4 py-2 align-top text-start w-[300px]">
                              <div className="flex items-center gap-3">
                                <EditButton onClick={() => setRenaming(s)} label={t('factory_layout3d.settings_page.edit')} />
                                <div className="min-w-0">
                                  <span
                                    className={`text-sm font-medium ${on ? 'text-gray-700 dark:text-gray-200' : 'text-gray-400 dark:text-gray-500'}`}
                                    title={
                                      locNameOf(names[s.key], i18n.language)
                                        ? `${t('factory_layout3d.settings_page.default_name')}: ${nameOf(s)}`
                                        : undefined
                                    }
                                  >
                                    {sensorName(s)}
                                  </span>
                                  {(names[s.key] || fieldNames[s.key] || (ratedKva(s.key) !== undefined && ratedKva(s.key) !== TR_KVA_DEFAULT[s.key])) && (
                                    <span className="ml-1.5 align-middle rounded bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-sky-600 dark:text-sky-400">
                                      {t('factory_layout3d.settings_page.renamed')}
                                    </span>
                                  )}
                                  <br />
                                  <span className="text-xs text-gray-400 dark:text-gray-500 font-mono">{sensorKeys(s).join(' + ')}</span>
                                  {TR_KVA_DEFAULT[s.key] !== undefined && (
                                    <span
                                      className={`ml-2 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                        ratedKva(s.key) !== undefined && ratedKva(s.key) !== TR_KVA_DEFAULT[s.key]
                                          ? 'bg-sky-500/10 text-sky-700 dark:text-sky-300'
                                          : 'bg-gray-500/10 text-gray-500 dark:text-gray-400'
                                      }`}
                                    >
                                      {kvaOf(s.key)?.toLocaleString('en-US')} kVA
                                    </span>
                                  )}
                                </div>
                              </div>
                            </TableCell>

                            {/* ค่าหลัก: ค่าตั้งต้น หรือเลือกจากช่องรายละเอียดของจุดนี้ (หน่วยตามช่องที่เลือก) */}
                            <TableCell className="px-4 py-2 align-top text-center w-[210px]">
                              {(() => {
                                const opts = fields.filter((fd) => fd.id !== 'size'); // ขนาดหม้อแปลงเป็นข้อความ ไม่ใช่ค่าวัด
                                const cur = mainField[s.key];
                                const sel = cur ? opts.find((fd) => fd.id === cur) : undefined;
                                const unit = sel ? sel.u : s.unit;
                                return (
                                  <div className="flex flex-col items-center gap-1">
                                    <select
                                      value={sel ? sel.id : ''}
                                      disabled={!on}
                                      onChange={(e) => setMainField(s.key, e.target.value ? (e.target.value as DetailField['id']) : undefined)}
                                      aria-label={t('factory_layout3d.settings_page.main_value')}
                                      title={t('factory_layout3d.settings_page.main_value_hint')}
                                      className="custom-scrollbar h-8 w-full max-w-[190px] truncate rounded-lg border border-gray-300 bg-white px-2 text-xs text-gray-700 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
                                    >
                                      <option value="">
                                        {nameOf(mainValueName(s.key))}
                                        {s.unit ? ` (${s.unit})` : ''}
                                      </option>
                                      {opts.map((fd) => (
                                        <option key={fd.id} value={fd.id}>
                                          {fieldName(s, fd)}
                                          {fd.u ? ` (${fd.u})` : ''}
                                        </option>
                                      ))}
                                    </select>
                                    <span
                                      className={`text-xs font-mono px-2 py-0.5 rounded font-semibold border inline-block min-w-[60px] ${
                                        sel
                                          ? 'bg-sky-500/10 text-sky-700 border-sky-500/20 dark:bg-sky-500/20 dark:text-sky-300'
                                          : 'bg-amber-500/10 text-amber-700 border-amber-500/20 dark:bg-amber-500/20 dark:text-amber-300'
                                      }`}
                                    >
                                      {unit || '-'}
                                    </span>
                                  </div>
                                );
                              })()}
                            </TableCell>

                            {/* แสดงไอคอนบนแผนผัง */}
                            <TableCell className="px-4 py-2 align-top text-center w-[140px]">
                              <div className="flex justify-center">
                                <Toggle on={on} onChange={(v) => setEnabled(s.key, v)} label={sensorName(s)} />
                              </div>
                            </TableCell>

                            {/* แสดง alarm ของจุดนี้ */}
                            <TableCell className="px-4 py-2 align-top text-center w-[120px]">
                              <div className="flex justify-center">
                                <Toggle
                                  on={!alarmOff.includes(s.key)}
                                  onChange={(v) => setAlarm(s.key, v)}
                                  label={t('factory_layout3d.settings_page.show_alarm')}
                                  disabled={!on || !alarms}
                                  tone="red"
                                />
                              </div>
                            </TableCell>

                            {/* ช่องรายละเอียด */}
                            <TableCell className="px-4 py-2 align-top text-start">
                              {fields.length === 0 && !isSuper ? (
                                <span className="text-xs text-gray-400 font-mono">-</span>
                              ) : (
                                <div className="flex flex-wrap gap-1.5">
                                  {fields.map((fd) => {
                                    const show = !hidden.includes(fd.id);
                                    const added = fd.id.startsWith('x:');
                                    return (
                                      <span
                                        key={fd.id}
                                        className={`inline-flex items-stretch rounded-lg border text-[11px] transition-all hover:shadow-sm ${on ? '' : 'opacity-40'} ${
                                          show
                                            ? 'bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 font-semibold'
                                            : 'bg-gray-50 dark:bg-gray-900 text-gray-400 dark:text-gray-500 border-gray-200 dark:border-gray-700'
                                        }`}
                                      >
                                        <button
                                          type="button"
                                          aria-pressed={show}
                                          disabled={!on}
                                          onClick={() => setField(s.key, fd.id, !show)}
                                          title={added ? `${t('factory_layout3d.settings_page.added_item')} · ${fd.id.slice(2)}` : undefined}
                                          className={`inline-flex items-center gap-1.5 py-1.5 disabled:cursor-not-allowed ${isSuper ? 'pl-3 pr-1.5' : 'px-3'}`}
                                        >
                                          {added && <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />}
                                          {fieldName(s, fd)}
                                          {fd.u && <span className="font-mono opacity-70">{fd.u}</span>}
                                        </button>
                                        {isSuper && (
                                          <button
                                            type="button"
                                            onClick={() => removeField(s.key, fd.id)}
                                            title={t('factory_layout3d.settings_page.remove_item')}
                                            aria-label={`${t('factory_layout3d.settings_page.remove_item')} · ${fieldName(s, fd)}`}
                                            className="inline-flex items-center rounded-r-lg border-l border-black/10 px-1.5 dark:border-white/10 opacity-60 transition hover:bg-red-500/10 hover:text-red-600 hover:opacity-100"
                                          >
                                            <X className="h-3 w-3" />
                                          </button>
                                        )}
                                      </span>
                                    );
                                  })}
                                  {isSuper && (
                                    <button
                                      type="button"
                                      onClick={() => setAdding(s)}
                                      className="inline-flex items-center gap-1 rounded-lg border border-dashed border-sky-400/70 px-2.5 py-1.5 text-[11px] font-semibold text-sky-600 transition hover:bg-sky-500/10 dark:text-sky-400"
                                    >
                                      <Plus className="h-3 w-3" />
                                      {t('factory_layout3d.settings_page.add_item')}
                                      {(removedFields[s.key]?.length ?? 0) > 0 && (
                                        <span className="rounded bg-gray-500/10 px-1 text-[10px] font-normal text-gray-500">
                                          {t('factory_layout3d.settings_page.removed_count', { count: removedFields[s.key]!.length })}
                                        </span>
                                      )}
                                    </button>
                                  )}
                                </div>
                              )}
                            </TableCell>

                            {/* เลือก/ไม่เลือกทั้งหมด */}
                            <TableCell className="px-4 py-2 align-top text-center w-[120px]">
                              {fields.length > 1 ? (
                                <Button
                                  size="sm"
                                  variant={{ light: 'primary-soft', dark: 'primary-soft-outline' }}
                                  disabled={!on}
                                  onClick={() =>
                                    setAllFields(
                                      s.key,
                                      fields.map((x) => x.id),
                                      hidden.length > 0
                                    )
                                  }
                                  className="min-w-[90px] text-xs"
                                >
                                  {hidden.length > 0 ? t('factory_layout3d.settings_page.select_all') : t('factory_layout3d.settings_page.clear')}
                                </Button>
                              ) : (
                                <span className="text-xs text-gray-400 font-mono">-</span>
                              )}
                            </TableCell>

                            {/* ปลายทางปุ่ม "ดูรายละเอียด" */}
                            <TableCell className="px-4 py-2 align-top text-start w-[210px]">
                              {(() => {
                                const custom = detailLinks[s.key];
                                const value = custom === undefined ? LINK_DEFAULT : custom === '' ? LINK_NONE : custom;
                                const known =
                                  custom === undefined || custom === '' || linkGroups.some((g) => g.options.some((o) => o.value === custom));
                                const defLabel = t('factory_layout3d.settings_page.link_default', { target: linkLabel(defaultDetailPath(s.key)) });
                                const display =
                                  custom === undefined
                                    ? defLabel
                                    : !known
                                      ? t('factory_layout3d.settings_page.link_missing', { path: custom })
                                      : linkLabel(custom);
                                return (
                                  <LinkSelect
                                    value={value}
                                    display={display}
                                    missing={known ? undefined : custom}
                                    disabled={!on}
                                    groups={linkGroups}
                                    onChange={(v) => setDetailLink(s.key, v === LINK_DEFAULT ? undefined : v === LINK_NONE ? '' : v)}
                                    labels={{
                                      aria: t('factory_layout3d.settings_page.detail_link'),
                                      def: defLabel,
                                      none: t('factory_layout3d.settings_page.link_none'),
                                      missing: t('factory_layout3d.settings_page.link_missing', { path: custom ?? '' }),
                                    }}
                                  />
                                );
                              })()}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </div>
            );
          })}

          {/* อาคาร: แก้เฉพาะชื่อ/รายละเอียดที่แสดง (โมเดล 3 มิติคงเดิม) */}
          <div className="rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.03] overflow-hidden shadow-sm hover:shadow-md transition-all duration-200">
            <div className="flex items-center justify-between px-5 pt-5 pb-4 md:px-6 bg-gray-50/50 dark:bg-gray-900/30 border-b border-gray-100 dark:border-gray-700">
              <SectionHeader
                title={t('factory_layout3d.settings_page.buildings')}
                subtitle={t('factory_layout3d.settings_page.buildings_subtitle')}
                accent="#64748b"
                className="!mb-0"
              />
            </div>
            <div className="max-w-full overflow-x-auto custom-scrollbar">
              <Table className="min-w-[860px]">
                <TableHeader className="border-b border-gray-100 dark:border-gray-700">
                  <TableRow>
                    {[
                      t('factory_layout3d.settings_page.building_name'),
                      t('factory_layout3d.settings_page.building_size'),
                      t('factory_layout3d.settings_page.building_detail'),
                    ].map((h, i) => (
                      <TableCell
                        key={i}
                        isHeader
                        className="px-4 py-3 bg-gray-500/10 dark:bg-gray-800/80 font-medium text-gray-500 text-theme-sm dark:text-white/70 text-start"
                      >
                        {h}
                      </TableCell>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-gray-100 dark:divide-gray-700">
                  {PLACE_GROUPS.flatMap((g) => [
                    <TableRow key={`g-${g.key}`} className="bg-gray-50/70 dark:bg-gray-900/40">
                      <TableCell colSpan={3} className="px-4 py-2 text-start text-xs font-semibold text-gray-500 dark:text-gray-400">
                        {t(`factory_layout3d.${g.key}`)} <span className="font-normal text-gray-400">({g.items.length})</span>
                      </TableCell>
                    </TableRow>,
                    ...g.items.map((b) => {
                    const custom = buildings[b.id];
                    const detail = buildingDetail(b);
                    const parent = b.parent ? BUILDINGS.find((x) => x.id === b.parent) : undefined;
                    return (
                      <TableRow key={b.id} className="hover:bg-primary/5 dark:hover:bg-gray-800/60 transition-colors">
                        <TableCell className="px-4 py-2.5 align-top text-start w-[300px]">
                          <div className="flex items-center gap-3">
                            <EditButton onClick={() => setEditingBuilding(b)} label={t('factory_layout3d.settings_page.edit')} />
                            <div className="min-w-0">
                              <span className="text-sm font-medium text-gray-700 dark:text-gray-200">{buildingName(b)}</span>
                              {(custom?.name || custom?.size) && (
                                <span className="ml-1.5 align-middle rounded bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-sky-600 dark:text-sky-400">
                                  {t('factory_layout3d.settings_page.renamed')}
                                </span>
                              )}
                              <br />
                              <span className="text-xs text-gray-400 dark:text-gray-500 font-mono">{b.id}</span>
                              {parent && <span className="ml-2 text-[11px] text-gray-400 dark:text-gray-500">· {buildingName(parent)}</span>}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="px-4 py-2.5 align-top text-start w-[250px]">
                          {!b.building ? (
                            <span className="text-xs text-gray-400 font-mono">-</span>
                          ) : (() => {
                            const d = buildingDims(b.building, custom);
                            return (
                              <>
                                <span
                                  className={`text-xs tabular-nums ${d.custom ? 'font-semibold text-sky-700 dark:text-sky-300' : 'text-gray-600 dark:text-gray-300'}`}
                                >
                                  {d.w} × {d.l} {t('factory_layout3d.unit_m')} · {t('factory_layout3d.kpi_height_short')} {d.h}{' '}
                                  {t('factory_layout3d.unit_m')}
                                </span>
                                <br />
                                <span className="text-[11px] tabular-nums text-gray-400">
                                  {d.fl} {t('factory_layout3d.settings_page.floors')} · {N(d.gfa)} {t('factory_layout3d.unit_sqm')}
                                </span>
                              </>
                            );
                          })()}
                        </TableCell>
                        <TableCell className="px-4 py-2.5 align-top text-start">
                          {detail ? (
                            <HoverMarquee className="max-w-[420px] text-xs text-gray-600 dark:text-gray-300">{detail}</HoverMarquee>
                          ) : (
                            <span className="text-xs italic text-gray-400">{t('factory_layout3d.settings_page.no_detail')}</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                    }),
                  ])}
                </TableBody>
              </Table>
            </div>
          </div>
        </fieldset>

        <p className="px-1 text-[11px] text-gray-400">{t('factory_layout3d.settings_page.settings_are_saved_automatically_in_this')}</p>
      </div>

      {renaming && (
        <SensorEditDialog
          key={renaming.key}
          sensor={renaming}
          fields={rowFields(renaming)}
          name={cleanLocName(linkedNames[renaming.key]) ?? {}}
          fieldNames={fieldNames[renaming.key] ?? {}}
          kva={ratedKva(renaming.key)}
          defaultKva={TR_KVA_DEFAULT[renaming.key]}
          onSave={(n, f, kva) => {
            const k = renaming.key;
            const p = elByKey[k];
            if (!p) {
              setNames(k, n, f);
              return;
            }
            // จุดวัดไฟฟ้า: ชื่อ + ขนาดหม้อแปลงบันทึกที่จุดในฐานข้อมูล (ใช้ร่วมกับหน้า electricity/meters/<id>) ; ชื่อช่องยังเก็บในการตั้งค่าแผนผัง
            setNames(k, {}, f);
            if (trKva[k] !== undefined) setTrKva(k, undefined);
            const next = {
              ...p,
              name: n.th?.trim() || renaming.th,
              nameEn: n.en?.trim() || '',
              ratingKva: TR_KVA_DEFAULT[k] !== undefined ? (kva ?? TR_KVA_DEFAULT[k]!) : p.ratingKva,
            };
            if (next.name !== p.name || next.nameEn !== p.nameEn || next.ratingKva !== p.ratingKva)
              usePointsStore
                .getState()
                .save('electrical', next)
                .catch((e) => console.error('[factory-settings] save electrical point failed:', e));
          }}
          onClose={() => setRenaming(null)}
        />
      )}
      {adding && (
        <FieldAddDialog
          key={adding.key}
          title={sensorName(adding)}
          options={catalog[adding.key] ?? []}
          existing={takenMetrics(adding)}
          removed={sensorFields(adding)
            .filter((f) => removedFields[adding.key]?.includes(f.id))
            .map((f) => ({ ...f, th: fieldName(adding, f), en: fieldName(adding, f) }))}
          onAdd={(list) => addFields(adding.key, list.map((o) => ({ id: extraFieldId(o.metric), metric: o.metric, th: o.th, en: o.en, u: o.u, dp: o.dp })))}
          onRestore={(id) => restoreField(adding.key, id)}
          onClose={() => setAdding(null)}
        />
      )}
      {editingBuilding && (
        <BuildingEditDialog
          key={editingBuilding.id}
          place={editingBuilding}
          building={editingBuilding.building}
          text={buildings[editingBuilding.id] ?? {}}
          onSave={(txt) => setBuilding(editingBuilding.id, txt)}
          onClose={() => setEditingBuilding(null)}
        />
      )}
    </>
  );
}
