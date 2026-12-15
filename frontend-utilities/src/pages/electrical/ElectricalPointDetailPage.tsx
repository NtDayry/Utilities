import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Navigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import Chart from '../../components/common/charts/ApexChart';
import type { ApexOptions } from 'apexcharts';
import { Activity, BatteryCharging, CalendarDays, Cpu, Factory, Gauge, Info, MapPin, Settings, Snowflake, TrendingUp, Waves, Wind, Zap, Fuel } from 'lucide-react';
import PageMeta from '@/components/common/page/PageMeta';
import PageHero from '@/components/common/page/PageHero';
import { fmtNum } from '@/utils/format';
import BackNav from '@/components/common/navigation/BackNav';
import AreaChart from '@/components/common/charts/AreaChart';
import { URL } from '@/api';
import { KpiCard, Panel, toneBadgeCls, type Tone } from '@/components/common/widgets/StatusWidgets';
import PointEditorModal from '@/components/points/PointEditorModal';
import ElectricalPointReport from '@/components/electrical/ElectricalPointReport';
import { OBJECTS, ROOMS } from '@/lib/factoryBuildings';
import { useHistory, usePoints, usePointsLatest, usePointsSummary } from '@/hooks/usePoints';
import { isConnected, isOn, pointLocation, pointName, sourceAddress, sourceOf } from '@/lib/points/model';
import { energyOf, pointStatus, readingOf, GEN_MODES } from '@/lib/points/electrical';
import type { ElectricalType, PointConfig } from '@/types/point.types';
import { useHasPermission } from '@/hooks/usePermission';
import { useElectricalChartPrefs, type EnergyPeriod } from '@/store/electricalChartPrefs';

const TYPE_ICON: Record<ElectricalType, ReactNode> = {
  main: <Zap className="h-5 w-5" />,
  transformer: <BatteryCharging className="h-5 w-5" />,
  chiller: <Snowflake className="h-5 w-5" />,
  utility: <Wind className="h-5 w-5" />,
  generator: <Fuel className="h-5 w-5" />,
  ats: <Zap className="h-5 w-5" />,
};
const TR_PF = 0.8; // ตัวประกอบกำลังมาตรฐานที่ใช้แปลงพิกัด kVA → kW (แสดงในข้อมูลจุดวัด)
const DAY_MS = 86_400_000;
const LOAD_BUCKET_MS = 5 * 60_000; // ความละเอียดของประวัติกราฟโหลด (5m)
const LOAD_REFRESH_MS = 60_000; // ดึงประวัติใหม่ทุก 1 นาที
const LIVE_FRESH_MS = 30_000; // ค่าล่าสุดเก่ากว่านี้ = ไม่แสดงป้าย LIVE
/** field ที่ไม่ใช่ค่าต่อเนื่อง — ไม่ให้เลือกในกราฟโปรไฟล์ (นอกจาก kind counter / onoff) */
const LOAD_SKIP = new Set(['fuel_l', 'run_hours']);
const PHASE_COLORS = ['#b45309', '#334155', '#94a3b8']; // L1 น้ำตาล · L2 ดำ · L3 เทา (ตามสีป้ายเฟสในตาราง)
/** กลุ่มข้อมูลของกราฟโปรไฟล์โหลด — 1 กลุ่ม = 1 กราฟหลายเส้น ; field ที่ไม่อยู่ในกลุ่มใดได้กลุ่มของตัวเอง */
const LOAD_GROUPS: { id: string; keys: string[]; colors: string[] }[] = [
  { id: 'power', keys: ['kw', 'kva', 'kvar'], colors: ['#f59e0b', '#3b82f6', '#8b5cf6'] },
  { id: 'power_phase', keys: ['kw_l1', 'kw_l2', 'kw_l3'], colors: PHASE_COLORS },
  { id: 'voltage_ln', keys: ['v_l1', 'v_l2', 'v_l3'], colors: PHASE_COLORS },
  { id: 'voltage_ll', keys: ['v_l12', 'v_l23', 'v_l31', 'v_ll'], colors: [...PHASE_COLORS, '#0ea5e9'] },
  { id: 'current', keys: ['a_l1', 'a_l2', 'a_l3'], colors: PHASE_COLORS },
  { id: 'current_avg', keys: ['a_avg'], colors: ['#10b981'] },
  { id: 'pf', keys: ['pf'], colors: ['#ec4899'] },
  { id: 'hz', keys: ['hz'], colors: ['#14b8a6'] },
];
const OTHER_COLORS = ['#f59e0b', '#3b82f6', '#8b5cf6', '#10b981', '#ef4444'];
const ENERGY_PERIODS: EnergyPeriod[] = ['day', 'week', 'month', 'year'];
/** กราฟพลังงาน: aggregate ที่ดึง + ช่วงย้อนหลัง (สัปดาห์ = ดึงรายวันแล้วรวมเป็นสัปดาห์ จันทร์–อาทิตย์) */
const ENERGY_RANGE: Record<EnergyPeriod, { agg: '1d' | '1mo' | '1y'; spanMs: number }> = {
  day: { agg: '1d', spanMs: 14 * DAY_MS },
  week: { agg: '1d', spanMs: 12 * 7 * DAY_MS },
  month: { agg: '1mo', spanMs: 365 * DAY_MS },
  year: { agg: '1y', spanMs: 5 * 366 * DAY_MS },
};
const pad2 = (n: number) => String(n).padStart(2, '0');

const pfTone = (pf: number | null): Tone => (pf === null ? 'idle' : pf < 0.85 ? 'error' : pf < 0.9 ? 'warn' : 'ok');
const vTone = (vLL: number | null): Tone => (vLL === null ? 'idle' : Math.abs(vLL - 400) / 400 > 0.05 ? 'warn' : 'ok');
const hzTone = (hz: number | null): Tone => (hz === null ? 'idle' : hz < 49.5 || hz > 50.5 ? 'warn' : 'ok');
const unbalTone = (pct: number | null): Tone => (pct === null ? 'idle' : pct > 10 ? 'error' : pct > 5 ? 'warn' : 'ok');

/** ข้อความโหมดของคอนโทรลเลอร์เครื่องปั่นไฟ */
function genModeText(t: (k: string) => string, mode: number | null): string {
  if (mode === null) return '—';
  const k = GEN_MODES[mode];
  return k ? t(`electrical.gen.mode_${k}`) : String(mode);
}

export default function ElectricalPointDetail() {
  const { pointKey } = useParams();
  const { points, loaded, error } = usePoints('electrical');
  const point = points.find((p) => p.id === pointKey);
  if (!point) return loaded || error ? <Navigate to={URL.ELECTRICAL_DASHBOARD} replace /> : null;
  // เครื่องปั่นไฟ / ATS มีหน้าระบบของตัวเอง
  if (point.type === 'generator' || point.type === 'ats') return <Navigate to={`${URL.GENERATOR}?id=${encodeURIComponent(point.id)}`} replace />;
  return <PointView key={point.id} p={point} />;
}

function PointView({ p }: { p: PointConfig }) {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language === 'en';
  const canEdit = useHasPermission('electrical:settings');
  const [editing, setEditing] = useState(false);
  const latest = usePointsLatest('electrical');
  const summary = usePointsSummary('electrical');
  const r = readingOf(latest[p.id]);
  const st = pointStatus(p, r);
  const kva = p.ratingKva > 0 ? p.ratingKva : null;

  // ค่าที่เลือกในกราฟ (จำไว้ด้วย zustand persist)
  const { loadGroup: prefMetric, energyPeriod, setLoadGroup, setEnergyPeriod } = useElectricalChartPrefs();
  // กลุ่มที่จุดวัดนี้มี (เฉพาะ field ที่เปิดใช้) — เลือกได้ทีละกลุ่ม, จำไว้ด้วย zustand
  const loadGroups = useMemo(() => {
    const on = p.fields.filter((f) => f.enabled && f.kind === 'value' && !LOAD_SKIP.has(f.key));
    const byKey = new Map(on.map((f) => [f.key, f]));
    const used = new Set<string>();
    const groups = LOAD_GROUPS.map((g) => {
      const fields = g.keys.filter((k) => byKey.has(k)).map((k, i) => ({ f: byKey.get(k)!, color: g.colors[g.keys.indexOf(k)] ?? OTHER_COLORS[i % OTHER_COLORS.length] }));
      fields.forEach((x) => used.add(x.f.key));
      return { id: g.id, fields };
    }).filter((g) => g.fields.length > 0);
    for (const f of on) if (!used.has(f.key)) groups.push({ id: f.key, fields: [{ f, color: OTHER_COLORS[0] }] });
    return groups;
  }, [p.fields]);
  const grp = loadGroups.find((g) => g.id === prefMetric) ?? loadGroups[0];
  const gid = grp?.id ?? 'power';
  const gFields = useMemo(() => grp?.fields ?? [], [grp]);
  const gKeys = useMemo(() => gFields.map((x) => x.f.key), [gFields]);
  const mUnit = gFields[0]?.f.unit ?? '';
  const mDp = gFields[0]?.f.dp ?? 1;
  const fieldLabel = (key: string) => t(`points.el_field.${key}`, { defaultValue: key });
  const groupLabel = (id: string) => (LOAD_GROUPS.some((g) => g.id === id) ? t(`electrical.load_group.${id}`) : fieldLabel(id));
  const multi = gFields.length > 1;

  // กราฟโหลด 24 ชม. แบบ realtime: ช่วงเลื่อน [now − 24 ชม., now]
  // - ประวัติ: ค่าเฉลี่ยทุก 5 นาที ดึงใหม่ทุก 1 นาที (bucket สุดท้าย = ช่วง 5 นาทีที่ยังไม่ครบ)
  // - ส่วนท้าย: ค่าสดจาก WebSocket (~1 วินาที) ต่อหลังเวลาเริ่มของ bucket สุดท้าย จนกว่าการดึงรอบถัดไปจะครอบคลุม
  const loadSeries = useMemo(() => gKeys.map((metric) => ({ id: p.id, metric })), [p.id, gKeys]);
  const { data: histRaw } = useHistory('electrical', loadSeries, '5m', DAY_MS, LOAD_REFRESH_MS);
  // ตอนเปลี่ยนกลุ่ม ข้อมูลเก่ายังค้างจนกว่าจะดึงใหม่เสร็จ — ใช้เฉพาะข้อมูลที่ตรงกับกลุ่มปัจจุบัน
  const hist = histRaw && histRaw.series.map((x) => x.metric).join() === gKeys.join() ? histRaw : null;
  const [live, setLive] = useState<{ t: number; g: string; v: Record<string, number | null> }[]>([]);
  const liveAt = latest[p.id]?.stale ? null : r.at;
  const liveMetrics = latest[p.id]?.metrics;
  useEffect(() => {
    if (!liveAt || !liveMetrics) return;
    const v: Record<string, number | null> = {};
    let any = false;
    for (const k of gKeys) {
      const x = liveMetrics[k];
      v[k] = typeof x === 'number' && Number.isFinite(x) ? x : null;
      if (v[k] !== null) any = true;
    }
    if (!any) return;
    const t = liveAt;
    setLive((prev) => {
      const cur = prev.length && prev[0].g !== gid ? [] : prev;
      return cur.length && cur[cur.length - 1].t >= t ? cur : [...cur, { t, g: gid, v }].filter((x) => x.t > Date.now() - DAY_MS);
    });
  }, [liveAt, liveMetrics, gid, gKeys]);
  const histTail = hist?.buckets.length ? Date.parse(hist.buckets[hist.buckets.length - 1]) : null;
  // ตัดค่าสดที่ประวัติครอบคลุมแล้วออก (ไม่ให้ buffer โตเรื่อย ๆ)
  useEffect(() => {
    if (histTail !== null) setLive((prev) => (prev.length && prev[0].t <= histTail ? prev.filter((x) => x.t > histTail) : prev));
  }, [histTail]);
  const load = useMemo(() => {
    const cutoff = Date.now() - DAY_MS;
    const cats: string[] = [];
    const vals: Record<string, (number | null)[]> = Object.fromEntries(gKeys.map((k) => [k, []]));
    const peak: Record<string, number | null> = Object.fromEntries(gKeys.map((k) => [k, null]));
    const sums: Record<string, { s: number; n: number }> = Object.fromEntries(gKeys.map((k) => [k, { s: 0, n: 0 }]));
    const dpOf = (k: string) => gFields.find((x) => x.f.key === k)?.f.dp ?? 1;
    let minAll: number | null = null;
    const bump = (k: string, v: number | null, lo: number | null = v) => {
      if (v !== null && (peak[k] === null || v > peak[k]!)) peak[k] = v;
      if (lo !== null && (minAll === null || lo < minAll)) minAll = lo;
    };
    (hist?.buckets ?? []).forEach((b, i) => {
      if (Date.parse(b) + LOAD_BUCKET_MS <= cutoff) return;
      cats.push(b);
      hist!.series.forEach((s) => {
        const a = s.avg[i] ?? null;
        vals[s.metric]?.push(a === null ? null : Number(a.toFixed(dpOf(s.metric))));
        if (a !== null) {
          sums[s.metric].s += a;
          sums[s.metric].n++;
        }
        bump(s.metric, s.max?.[i] ?? a, s.min?.[i] ?? a);
      });
    });
    for (const x of live) {
      if (x.g !== gid || (histTail !== null && x.t <= histTail)) continue;
      cats.push(new Date(x.t).toISOString());
      for (const k of gKeys) {
        const v = x.v[k];
        vals[k].push(v === null ? null : Number(v.toFixed(dpOf(k))));
        bump(k, v);
      }
    }
    const avg = Object.fromEntries(gKeys.map((k) => [k, sums[k].n ? sums[k].s / sums[k].n : null])) as Record<string, number | null>;
    const peaks = gKeys.map((k) => peak[k]).filter((v): v is number => v !== null);
    return { cats, vals, peak, avg, minAll, maxAll: peaks.length ? Math.max(...peaks) : null };
  }, [hist, live, histTail, gid, gKeys, gFields]);
  const isLive = !!liveAt && Date.now() - liveAt < LIVE_FRESH_MS;
  // แรงดันสายรายเฟส: แสดงคอลัมน์ V (L-L) เมื่อเปิดใช้ field ใด field หนึ่ง
  const hasLL = ['v_l12', 'v_l23', 'v_l31'].some((k) => isOn(p, k));
  // จุดค่าล่าสุด (ปลายกราฟ) — ช่วง 24 ชม. กว้างมาก ค่าใหม่ทุกวินาทีขยับเส้นแค่เศษพิกเซล จึงต้องมีจุดให้เห็นว่ากราฟสดอยู่
  // หลายเส้น: จุดอย่างเดียว (ค่าตัวเลขอยู่บนหัวกราฟ ไม่ให้ป้ายซ้อนกัน) ; เส้นเดียว: จุด + ป้ายค่า
  const lastIdx = load.cats.length - 1;
  const lastPoints = isLive && lastIdx >= 0
    ? gFields.flatMap(({ f, color }) => {
        const y = load.vals[f.key]?.[lastIdx];
        return y === null || y === undefined ? [] : [{ key: f.key, x: Date.parse(load.cats[lastIdx]), y, color, dp: f.dp, unit: f.unit }];
      })
    : [];
  // สรุปทั้งกลุ่ม (หัวกราฟ + เส้น AVG): ค่าสด = เฉลี่ยค่าล่าสุดของทุกเส้น, เฉลี่ย = เฉลี่ยของค่าเฉลี่ยแต่ละเส้น, สูงสุด = สูงสุดของทุกเส้น
  const mean = (xs: (number | null | undefined)[]) => {
    const v = xs.filter((x): x is number => typeof x === 'number');
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const groupAvg = mean(gKeys.map((k) => load.avg[k]));
  // ต่ำสุดของทุกเส้นในช่วงที่แสดง (คิดแบบเดียวกับ "สูงสุด": ใช้ค่าต่ำสุดของแต่ละช่วงเวลา)
  const groupMin = load.minAll as number | null;

  // KPI "สูงสุด 24 ชม." เป็น kW เสมอ — ถ้ากราฟไม่ได้แสดง kW ดึงค่าสูงสุด kW รายชั่วโมงแยก
  const hasKw = gKeys.includes('kw');
  const kwPeakSeries = useMemo(() => (hasKw ? [] : [{ id: p.id, metric: 'kw' }]), [p.id, hasKw]);
  const { data: kwPeakHist } = useHistory('electrical', kwPeakSeries, '1h', DAY_MS);
  const kwPeak = useMemo(() => {
    if (hasKw) return load.peak.kw ?? null;
    const mx = (kwPeakHist?.series[0]?.max ?? []).filter((v): v is number => v !== null);
    return mx.length ? Math.max(...mx) : null;
  }, [hasKw, load.peak, kwPeakHist]);

  // พลังงานต่อช่วง (วัน / สัปดาห์ / เดือน / ปี): ผลต่างเลขมิเตอร์ kWh (หรืออินทิเกรต kW ถ้าไม่มีมิเตอร์)
  const useKwh = isOn(p, 'kwh');
  const range = ENERGY_RANGE[energyPeriod];
  const dailySeries = useMemo(() => [{ id: p.id, metric: useKwh ? 'kwh' : 'kw' }], [p.id, useKwh]);
  const { data: energyHistRaw } = useHistory('electrical', dailySeries, range.agg, range.spanMs, 600_000);
  const energyHist = energyHistRaw?.aggregate === range.agg ? energyHistRaw : null;
  const daily = useMemo(() => {
    const s = energyHist?.series[0];
    if (!energyHist || !s) return [];
    const buckets = energyHist.buckets;
    let prev: number | null = null;
    const rows = buckets.map((b, i) => {
      let kwh: number | null;
      if (useKwh) {
        const mx = s.max[i];
        kwh = mx === null ? null : Math.max(0, mx - (prev ?? s.min[i] ?? mx));
        if (mx !== null) prev = mx;
      } else {
        const end = i + 1 < buckets.length ? Date.parse(buckets[i + 1]) : Date.now();
        kwh = s.avg[i] === null ? null : s.avg[i]! * Math.max(0, end - Date.parse(b)) / 3_600_000;
      }
      return { d: new Date(b), kwh };
    });
    const fmt = (d: Date) =>
      energyPeriod === 'year'
        ? String(d.getFullYear())
        : energyPeriod === 'month'
          ? d.toLocaleDateString(isEn ? 'en-GB' : 'th-TH', { month: 'short', year: '2-digit' })
          : `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`;
    if (energyPeriod !== 'week') return rows.map((x) => ({ label: fmt(x.d), kwh: x.kwh === null ? null : Math.round(x.kwh) }));
    // รวมรายวันเป็นรายสัปดาห์ (เริ่มวันจันทร์) — ป้าย = วันแรกของสัปดาห์
    const weeks = new Map<number, { d: Date; kwh: number | null }>();
    for (const x of rows) {
      const w = new Date(x.d.getFullYear(), x.d.getMonth(), x.d.getDate() - ((x.d.getDay() + 6) % 7));
      const cur = weeks.get(w.getTime()) ?? { d: w, kwh: null };
      if (x.kwh !== null) cur.kwh = (cur.kwh ?? 0) + x.kwh;
      weeks.set(w.getTime(), cur);
    }
    return [...weeks.values()].slice(-12).map((x) => ({ label: fmt(x.d), kwh: x.kwh === null ? null : Math.round(x.kwh) }));
  }, [energyHist, useKwh, energyPeriod, isEn]);

  const name = pointName(p, isEn);
  const obj = OBJECTS.find((o) => o.id === p.objectId);
  const room = ROOMS.find((o) => o.id === p.objectId);
  const note = isEn ? obj?.noteEn : obj?.note;
  const typeLabel = t(`points.type_electrical.${p.type}`);
  const today = energyOf(p, summary, 'today');
  const yesterday = energyOf(p, summary, 'yesterday');
  const month = energyOf(p, summary, 'month');
  const kwhStr = (v: number | null) => (v === null ? '—' : Math.round(v).toLocaleString());

  const barOptions: ApexOptions = {
    chart: { type: 'bar', toolbar: { show: false }, fontFamily: 'inherit' },
    colors: ['#465fff'],
    plotOptions: { bar: { columnWidth: '45%', borderRadius: 5, borderRadiusApplication: 'end' } },
    dataLabels: { enabled: false },
    xaxis: { categories: daily.map((d) => d.label), axisBorder: { show: false }, axisTicks: { show: false }, labels: { style: { colors: '#9ca3af' } } },
    // ล็อกความกว้างป้ายแกน Y: แท่งกราฟไม่เลื่อนซ้าย-ขวาเวลาค่าเปลี่ยนจำนวนหลัก (เช่น 980 → 1,020)
    yaxis: { labels: { minWidth: 56, maxWidth: 56, style: { colors: '#9ca3af' }, formatter: (v) => Math.round(v).toLocaleString() } },
    grid: { borderColor: 'rgba(148,163,184,0.2)' },
    noData: { text: t('points.no_history') },
    tooltip: { y: { formatter: (v) => `${Math.round(v).toLocaleString()} kWh` } },
  };

  // ข้อมูลจุดวัด: หน้าเครื่องปั่นไฟ (คอลัมน์ขวายาวกว่า) ย้ายไปไว้ใต้กราฟพลังงานทางซ้ายให้สองคอลัมน์สูงพอกัน
  const infoPanel = (
    <Panel title={t('electrical.info')} icon={<Info className="h-4 w-4" />} className="flex-1">
      <dl className="space-y-2 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-gray-500 dark:text-gray-400">{t('electrical.type')}</dt>
          <dd className="text-right font-semibold text-gray-800 dark:text-gray-100">{typeLabel}</dd>
        </div>
        {kva && (
          <div className="flex justify-between gap-3">
            <dt className="text-gray-500 dark:text-gray-400">{t('electrical.rating')}</dt>
            <dd className="text-right font-semibold text-gray-800 dark:text-gray-100">
              {kva.toLocaleString()} kVA (≈ {(kva * TR_PF).toLocaleString()} kW)
            </dd>
          </div>
        )}
        <div className="flex justify-between gap-3">
          <dt className="text-gray-500 dark:text-gray-400">{sourceOf(p) === 'modbus' ? 'Modbus TCP' : 'MQTT Topic'}</dt>
          <dd className="text-right font-mono text-xs font-semibold text-gray-800 dark:text-gray-100">{sourceAddress(p) || '—'}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-gray-500 dark:text-gray-400">{t('electrical.location')}</dt>
          <dd className="flex items-center gap-1 text-right font-semibold text-gray-800 dark:text-gray-100">
            <Factory className="h-3.5 w-3.5 text-gray-400" />
            {pointLocation(p, isEn) || '—'}
          </dd>
        </div>
      </dl>
      {note && <p className="mt-3 border-t border-gray-100 pt-3 text-xs leading-relaxed text-gray-500 dark:border-gray-700 dark:text-gray-400">{note}</p>}
    </Panel>
  );

  return (
    <div className="space-y-6 pb-12">
      <PageMeta title={name} description={`${name} — electrical point detail`} />

      <PageHero
        icon={TYPE_ICON[p.type as ElectricalType]}
        gradientCls="from-amber-400 to-brand-500"
        title={name}
        subtitle={
          <span className="flex flex-wrap items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5" />
            {pointLocation(p, isEn) || '—'}
            <span>· {typeLabel}</span>
            {room && <span>· {isEn ? room.en : room.name}</span>}
          </span>
        }
        actions={
          canEdit && (
            <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-gray-50 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300">
              <Settings className="h-3.5 w-3.5" />
              {t('navbar.electrical_mqtt')}
            </button>
          )
        }
        footer={
          <>
            <BackNav to={URL.ELECTRICAL_DASHBOARD} label={t('electrical.back_to_dashboard')} crumbs={[{ label: t('navbar.electrical_dashboard'), to: URL.ELECTRICAL_DASHBOARD }, { label: name }]} className="" />
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-3 py-1 text-xs font-bold ${toneBadgeCls[st.tone]}`}>{t(`electrical.status_${st.key}`)}</span>
              <span className="text-xs text-gray-400 dark:text-gray-500">
                {t('water_supply.last_updated')}: {r.at ? new Date(r.at).toLocaleTimeString() : '—'}
              </span>
            </div>
          </>
        }
      />

      {!isConnected(p) && <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-500/10 dark:text-amber-300">{t('points.not_connected_hint')}</p>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kva !== null ? (
          <KpiCard
            icon={<Gauge className="h-4.5 w-4.5" />}
            iconCls={(r.loadPct ?? 0) >= 90 ? 'bg-error-500 text-white animate-pulse' : (r.loadPct ?? 0) >= 80 ? 'bg-warning-500 text-white' : 'bg-emerald-500 text-white'}
            label={t('electrical.kpi_loading')}
            value={fmtNum(r.loadPct, 1)}
            unit="%"
            sub={`${fmtNum(r.kva, 0)} / ${kva.toLocaleString()} kVA`}
            progress={r.loadPct ?? 0}
            progressCls={(r.loadPct ?? 0) >= 90 ? 'from-error-500 to-error-400' : (r.loadPct ?? 0) >= 80 ? 'from-warning-500 to-warning-400' : 'from-emerald-500 to-teal-400'}
          />
        ) : (
          <KpiCard
            icon={<Activity className="h-4.5 w-4.5" />}
            iconCls="bg-brand-500 text-white"
            label={t('electrical.kpi_current')}
            value={fmtNum(r.aAvg, 1)}
            unit="A"
            sub={`${t('electrical.unbalance')}: ${fmtNum(r.unbalancePct, 1)}%`}
          />
        )}
        <KpiCard
          icon={<Zap className="h-4.5 w-4.5" />}
          iconCls="bg-amber-500 text-white"
          label={t('electrical.kpi_power')}
          value={fmtNum(r.kw, 1)}
          unit="kW"
          sub={`${t('electrical.peak_24h')}: ${fmtNum(kwPeak, 1)} kW`}
        />
        <KpiCard
          icon={<CalendarDays className="h-4.5 w-4.5" />}
          iconCls="bg-sky-500 text-white"
          label={t('electrical.kpi_today')}
          value={kwhStr(today)}
          unit="kWh"
          sub={`${t('electrical.yesterday')}: ${kwhStr(yesterday)} kWh · ${t('electrical.this_month')}: ${kwhStr(month)} kWh`}
        />
        <KpiCard
          icon={<Cpu className="h-4.5 w-4.5" />}
          iconCls="bg-indigo-500 text-white"
          label={t('electrical.kpi_meter')}
          value={r.kwh === null ? '—' : Math.round(r.kwh).toLocaleString()}
          unit="kWh"
          sub={`PF ${fmtNum(r.pf, 2)} · ${fmtNum(r.hz, 2)} Hz`}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <div className="rounded-2xl border border-gray-200 bg-white px-3 ps-0 shadow-sm dark:border-gray-800 dark:bg-white/[0.03]">
            <AreaChart
              id={`elec-load-${p.id}`}
              categories={load.cats}
              series={gFields.map(({ f }) => ({ name: `${fieldLabel(f.key)}${f.unit && !fieldLabel(f.key).includes(f.unit) ? ` (${f.unit})` : ''}`, data: load.vals[f.key] as number[] }))}
              height={280}
              avg={groupAvg === null ? undefined : groupAvg.toFixed(mDp)}
              fitToData={!gKeys.some((k) => k.startsWith('kw') || k.startsWith('kva') || k.startsWith('a_'))}
              // ต้องมีป้ายบนเส้นเสมอ: annotation ที่ไม่มี label ทำให้ ApexCharts โยน TypeError (reading 'text') ทุกครั้งที่กราฟอัปเดต (ทุก ~1 วินาที)
              options={{
                colors: gFields.map((x) => x.color),
                ...(multi ? { fill: { type: 'gradient', gradient: { opacityFrom: 0.2, opacityTo: 0 } }, legend: { show: true, position: 'top', horizontalAlign: 'left' } } : {}),
                // ข้อมูลเข้ามาทุก ~1 วินาที — ปิดแอนิเมชันไม่ให้กราฟกระตุก
                chart: { animations: { enabled: false } },
                annotations: {
                  points: lastPoints.map((lp) => ({
                    x: lp.x,
                    y: lp.y,
                    marker: { size: 5, fillColor: lp.color, strokeColor: '#fff', strokeWidth: 2 },
                    ...(multi
                      ? {}
                      : { label: { text: `${lp.y.toFixed(lp.dp)} ${lp.unit}`.trim(), borderColor: lp.color, textAnchor: 'end', offsetX: -8, offsetY: 0, style: { background: lp.color, color: '#fff', fontSize: '11px', fontWeight: 700 } } }),
                  })),
                },
                xaxis: { type: 'datetime', min: Date.now() - DAY_MS, max: Date.now(), labels: { datetimeUTC: false, format: 'HH:mm' } },
                // ชี้เมาส์แล้วแสดงค่าทุกเส้น (ทุกเฟส) ณ เวลาเดียวกัน ไม่ต้องชี้โดนจุดพอดี
                tooltip: { shared: true, intersect: false, x: { format: 'dd/MM HH:mm' } },
                noData: { text: t('points.no_history') },
              }}
              label={
                <div className="flex flex-col gap-1 p-4 pb-0 sm:p-5 sm:pb-0">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-gray-800 dark:text-white/90 sm:text-base">
                    <TrendingUp className="h-4 w-4 text-gray-400" />
                    {t('electrical.load_profile')}
                    {isLive && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                        {t('electrical.load_profile_live')}
                      </span>
                    )}
                    {loadGroups.length > 1 && (
                      <select
                        value={gid}
                        onChange={(e) => setLoadGroup(e.target.value)}
                        aria-label={t('electrical.load_metric')}
                        className="ms-auto rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs font-semibold text-gray-700 focus:border-brand-400 focus:outline-none dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
                      >
                        {loadGroups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {groupLabel(g.id)}
                          </option>
                        ))}
                      </select>
                    )}
                  </h3>
                  <div className="flex flex-wrap gap-3 text-xs font-semibold sm:text-sm">
                    <span className="text-gray-600 dark:text-gray-300">{t('page.reports.charts.min')}: {fmtNum(groupMin, mDp)} {mUnit}</span>
                    <span className="text-error-500">{t('page.reports.charts.max')}: {fmtNum(load.maxAll, mDp)} {mUnit}</span>
                    <span className="text-blue-500">{t('page.reports.charts.avg')}: {fmtNum(groupAvg, mDp)} {mUnit}</span>
                  </div>
                </div>
              }
            />
          </div>

          {/* การ์ดล่างยืดเต็มความสูงที่เหลือ → ขอบล่างตรงกับคอลัมน์ขวา */}
          <Panel
            title={t(`electrical.energy_title_${energyPeriod}`)}
            icon={<CalendarDays className="h-4 w-4" />}
            action={
              <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 dark:border-gray-700 dark:bg-gray-800">
                {ENERGY_PERIODS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setEnergyPeriod(k)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold ${energyPeriod === k ? 'bg-white text-brand-600 shadow-sm dark:bg-gray-900 dark:text-brand-400' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400'}`}
                  >
                    {t(`electrical.period_${k}`)}
                  </button>
                ))}
              </div>
            } className={p.type === 'generator' ? '' : 'flex-1'}>
            <div>
              <Chart options={barOptions} series={[{ name: 'kWh', data: daily.map((d) => d.kwh) }]} type="bar" height={280} />
            </div>
          </Panel>

          {p.type === 'generator' && infoPanel}
        </div>

        <div className="flex flex-col gap-6">
          <Panel title={t('electrical.phases')} icon={<Waves className="h-4 w-4" />}>
            {/* table-fixed + กำหนดความกว้างคอลัมน์: ตัวเลขไม่ขยับไปมาเวลาค่าอัปเดต (จำนวนหลักเปลี่ยน / ค่าว่าง "—") */}
            <table className="w-full table-fixed text-sm">
              <colgroup>
                <col className="w-12" />
                <col />
                {hasLL && <col />}
                <col />
                <col />
              </colgroup>
              <thead>
                <tr className="text-[11px] uppercase tracking-wide text-gray-400">
                  <th className="pb-2 text-left font-semibold" />
                  <th className="pb-2 text-right font-semibold">V (L-N)</th>
                  {hasLL && <th className="pb-2 text-right font-semibold">V (L-L)</th>}
                  <th className="pb-2 text-right font-semibold">A</th>
                  <th className="pb-2 text-right font-semibold">kW</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 tabular-nums dark:divide-gray-700">
                {r.phases.map((ph, i) => (
                  <tr key={ph.name}>
                    <td className="py-2">
                      <span className={`inline-flex h-6 w-8 items-center justify-center rounded-md text-xs font-bold text-white ${['bg-amber-700', 'bg-gray-900 dark:bg-gray-600', 'bg-gray-400'][i]}`}>{ph.name}</span>
                    </td>
                    <td className="py-2 text-right font-semibold text-gray-800 dark:text-gray-100">{fmtNum(ph.vLN, 1)}</td>
                    {hasLL && (
                      <td className="py-2 text-right font-semibold text-gray-800 dark:text-gray-100" title={ph.llName}>
                        <span className="me-1 text-[10px] font-medium text-gray-400">{ph.llName}</span>
                        {fmtNum(ph.vLL, 1)}
                      </td>
                    )}
                    <td className="py-2 text-right font-semibold text-gray-800 dark:text-gray-100">{fmtNum(ph.a, 1)}</td>
                    <td className="py-2 text-right font-semibold text-gray-800 dark:text-gray-100">{fmtNum(ph.kw, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-3 flex items-center justify-between border-t border-gray-100 pt-3 text-sm dark:border-gray-700">
              <span className="text-gray-500 dark:text-gray-400">{t('electrical.current_unbalance')}</span>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${toneBadgeCls[unbalTone(r.unbalancePct)]}`}>{fmtNum(r.unbalancePct, 1)}%</span>
            </div>
          </Panel>

          {p.type === 'generator' && (
            <Panel title={t('electrical.gen.title')} icon={<Fuel className="h-4 w-4" />}>
              <dl className="divide-y divide-gray-100 text-sm dark:divide-gray-700">
                {[
                  { l: t('electrical.gen.state'), v: r.gen.running === null ? '—' : r.gen.running ? t('electrical.gen.running') : t('electrical.gen.standby'), tone: (r.gen.running ? 'ok' : 'idle') as Tone },
                  { l: t('electrical.gen.fault'), v: r.gen.fault === null ? '—' : r.gen.fault ? t('electrical.status_fault') : t('electrical.status_normal'), tone: (r.gen.fault ? 'error' : r.gen.fault === null ? 'idle' : 'ok') as Tone },
                  { l: t('electrical.gen.fuel'), v: `${fmtNum(r.gen.fuelPct, 1)} %${r.gen.fuelL !== null ? ` · ${fmtNum(r.gen.fuelL, 0)} L` : ''}`, tone: (r.gen.fuelPct === null ? 'idle' : r.gen.fuelPct < 15 ? 'error' : r.gen.fuelPct < 30 ? 'warn' : 'ok') as Tone },
                  { l: t('electrical.gen.run_hours'), v: `${fmtNum(r.gen.runHours, 1)} h`, tone: 'idle' as Tone },
                  { l: t('electrical.gen.battery'), v: `${fmtNum(r.gen.batteryV, 1)} V`, tone: 'idle' as Tone },
                  { l: t('electrical.gen.coolant'), v: `${fmtNum(r.gen.coolantC, 1)} °C`, tone: (r.gen.coolantC === null ? 'idle' : r.gen.coolantC >= 105 ? 'error' : r.gen.coolantC >= 95 ? 'warn' : 'ok') as Tone },
                  { l: t('electrical.gen.oil'), v: `${fmtNum(r.gen.oilBar, 2)} bar`, tone: 'idle' as Tone },
                  ...(isOn(p, 'rpm') ? [{ l: t('electrical.gen.rpm'), v: `${fmtNum(r.gen.rpm, 0)} rpm`, tone: 'idle' as Tone }] : []),
                  ...(isOn(p, 'gen_load_pct') ? [{ l: t('electrical.gen.load'), v: `${fmtNum(r.gen.loadPct, 1)} %`, tone: (r.gen.loadPct === null ? 'idle' : r.gen.loadPct >= 90 ? 'error' : r.gen.loadPct >= 80 ? 'warn' : 'ok') as Tone }] : []),
                  ...(isOn(p, 'control_mode') ? [{ l: t('electrical.gen.mode'), v: genModeText(t, r.gen.mode), tone: (r.gen.mode === 1 ? 'ok' : r.gen.mode === null ? 'idle' : 'warn') as Tone }] : []),
                  ...(isOn(p, 'gen_trip') ? [{ l: t('electrical.gen.trip'), v: r.gen.trip === null ? '—' : r.gen.trip ? t('electrical.gen.active') : t('electrical.status_normal'), tone: (r.gen.trip ? 'error' : r.gen.trip === null ? 'idle' : 'ok') as Tone }] : []),
                  ...(isOn(p, 'gen_warning') ? [{ l: t('electrical.gen.warning'), v: r.gen.warning === null ? '—' : r.gen.warning ? t('electrical.gen.active') : t('electrical.status_normal'), tone: (r.gen.warning ? 'warn' : r.gen.warning === null ? 'idle' : 'ok') as Tone }] : []),
                  ...(isOn(p, 'starts') ? [{ l: t('electrical.gen.starts'), v: fmtNum(r.gen.starts, 0), tone: 'idle' as Tone }] : []),
                  ...(isOn(p, 'mains_v') ? [{ l: t('electrical.gen.mains'), v: `${r.gen.mainsOk === null ? '—' : r.gen.mainsOk ? t('electrical.gen.mains_ok') : t('electrical.gen.mains_fail')} · ${fmtNum(r.gen.mainsV, 1)} V${r.gen.mainsHz !== null ? ` · ${fmtNum(r.gen.mainsHz, 2)} Hz` : ''}`, tone: (r.gen.mainsOk === null ? 'idle' : r.gen.mainsOk ? 'ok' : 'error') as Tone }] : []),
                  ...(r.gen.supply ? [{ l: t('electrical.gen.supply'), v: t(`electrical.gen.supply_${r.gen.supply}`), tone: (r.gen.supply === 'gen' ? 'warn' : 'ok') as Tone }] : []),
                ].map((row) => (
                  <div key={row.l} className="flex items-center justify-between py-2.5">
                    <dt className="text-gray-500 dark:text-gray-400">{row.l}</dt>
                    <dd>
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${toneBadgeCls[row.tone]}`}>{row.v}</span>
                    </dd>
                  </div>
                ))}
              </dl>
            </Panel>
          )}

          <Panel title={t('electrical.power_quality')} icon={<Activity className="h-4 w-4" />}>
            <dl className="divide-y divide-gray-100 text-sm dark:divide-gray-700">
              {[
                { l: t('electrical.voltage_ll'), v: `${fmtNum(r.vLL, 1)} V`, tone: vTone(r.vLL) },
                { l: t('electrical.frequency'), v: `${fmtNum(r.hz, 2)} Hz`, tone: hzTone(r.hz) },
                { l: t('electrical.pf'), v: fmtNum(r.pf, 2), tone: pfTone(r.pf) },
                { l: t('electrical.apparent'), v: `${fmtNum(r.kva, 1)} kVA`, tone: 'idle' as Tone },
                { l: t('electrical.reactive'), v: `${fmtNum(r.kvar, 1)} kVAR`, tone: 'idle' as Tone },
              ].map((row) => (
                <div key={row.l} className="flex items-center justify-between py-2.5">
                  <dt className="text-gray-500 dark:text-gray-400">{row.l}</dt>
                  <dd>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${toneBadgeCls[row.tone]}`}>{row.v}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </Panel>

          {p.type !== 'generator' && infoPanel}
        </div>
      </div>

      <ElectricalPointReport p={p} />

      {editing && <PointEditorModal domain="electrical" point={p} onClose={() => setEditing(false)} />}
    </div>
  );
}
