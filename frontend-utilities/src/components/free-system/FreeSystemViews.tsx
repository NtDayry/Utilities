import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Navigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import Chart from '../common/charts/ApexChart';
import type { ApexOptions } from 'apexcharts';
import { Activity, BarChart3, Info, LayoutDashboard, MapPin, Plus, RadioTower, Settings, TrendingUp } from 'lucide-react';
import i18n from '@/i18n';
import PageMeta from '@/components/common/page/PageMeta';
import PageHero, { HeroButton, HeroLink } from '@/components/common/page/PageHero';
import BackNav from '@/components/common/navigation/BackNav';
import AreaChart from '@/components/common/charts/AreaChart';
import WwUnitIcon from '@/components/wastewater/WwUnitIcon';
import PointEditorModal from '@/components/points/PointEditorModal';
import PointsMqttSettings from '@/components/points/PointsMqttSettings';
import ReportPageLayout from '@/components/common/reports/ReportPageLayout';
import DbSensorReport from '@/components/common/reports/DbSensorReport';
import { sensorStore } from '@/components/common/reports/reportUtils';
import { asTone as toTone, DetailsLink, KpiCard, MetricGrid, Panel, StatusCard, toneBadgeCls, toneFrameCls, type Tone } from '@/components/common/widgets/StatusWidgets';
import { fmtNum } from '@/utils/format';
import { OBJECTS, ROOMS } from '@/lib/factoryBuildings';
import { useHistory, usePoints, usePointsLatest, usePointsSummary } from '@/hooks/usePoints';
import type { ReportsState } from '@/store/reportsStore';
import { fieldTone, isConnected, pointLocation, pointName } from '@/lib/points/model';
import { enabledFields, featuredFields, isLive, rangeOf, unitTone, valueOf, valueText } from '@/lib/points/wastewater';
import { FREE_SYSTEMS, firstValue, freeUnitPath, type FreeSystem } from '@/lib/points/freeSystems';
import type { ReportGroupSpec, ReportSensorSpec } from '@/lib/reports/dbReport';
import type { PointConfig, PointField, PointLatest, PointsSummary } from '@/types/point.types';
import { SYSTEM_ACCENT } from '@/lib/systemAccent';
import { useHasPermission } from '@/hooks/usePermission';

/**
 * ส่วนแสดงผลที่ใช้ร่วมกันของระบบ "หน่วย + ค่าที่อ่านแบบตั้งเอง" (Boiler / โซลาร์เซลล์) — โครงสร้างเดียวกับหน่วยบำบัดน้ำเสีย
 *   ภาพรวม · รายละเอียดหน่วย · รายงาน · ตั้งค่า MQTT
 * หน้าของแต่ละระบบอยู่ที่ pages/boiler และ pages/solar (KPI / สีรายงาน / store เฉพาะระบบกำหนดที่หน้านั้น ๆ)
 * ค่าทั้งหมดจากฐานข้อมูล (ค่าล่าสุดที่ backend รับจาก MQTT + ข้อมูลย้อนหลัง) — ไม่มีข้อมูลจำลอง
 */

const DAY_MS = 86_400_000;
type Props = { domain: FreeSystem };

const fieldName = (f: PointField, isEn: boolean) => (isEn && f.nameEn) || f.name || f.key;
const findMeta = (units: PointConfig[], key: string) => {
  for (const u of units) {
    const f = u.fields.find((x) => x.key === key && x.enabled);
    if (f) return f;
  }
  return undefined;
};
const statusText = (t: TFunction, tone: Tone) => (tone === 'error' ? t('free_system.fault') : tone === 'warn' ? t('free_system.watch') : t('free_system.normal'));
const unitStatus = (t: TFunction, u: PointConfig, l: PointLatest | undefined, tone: Tone) =>
  !isConnected(u) ? t('points.status.not_connected') : !isLive(u, l) ? t('points.status.stale') : statusText(t, tone);

// ---------------------------------------------------------------- ตั้งค่า MQTT
export function FreeSystemMqtt({ domain }: Props) {
  const detailPath = useCallback((id: string) => freeUnitPath(domain, id), [domain]);
  return <PointsMqttSettings domain={domain} detailPath={detailPath} />;
}

// ---------------------------------------------------------------- ภาพรวม
export interface Kpi {
  icon: ReactNode;
  label: string;
  value: string;
  unit: string;
  sub: string;
  badge?: ReactNode;
}

/** ข้อมูลที่หน้าของแต่ละระบบใช้สร้าง KPI ของภาพรวม */
export interface KpiContext {
  t: TFunction;
  units: PointConfig[];
  latest: Record<string, PointLatest>;
  summary: PointsSummary | null;
  /** จำนวนหน่วยที่ออนไลน์ */
  live: number;
  /** ค่าเดียวของทั้งระบบ (หน่วยแรกที่มีค่านั้น) + สถานะเทียบช่วงเหมาะสม/ค่ามาตรฐาน */
  one: (key: string) => { f: PointField | undefined; v: number | null; tone: Tone };
  badge: (tone: Tone, v: number | null) => ReactNode;
  rangeSub: (f?: PointField) => string;
}

export interface KpiResult {
  kpis: Kpi[];
  /** ค่าหลักที่แสดงกราฟ 24 ชม. */
  chartKey: string;
}

export function FreeSystemDashboard({ domain, buildKpis }: Props & { buildKpis: (ctx: KpiContext) => KpiResult }) {
  const { t, i18n: inst } = useTranslation();
  const isEn = inst.language === 'en';
  const def = FREE_SYSTEMS[domain];
  const canEdit = useHasPermission(`${domain}:settings`);
  const canReports = useHasPermission(`${domain}:reports`);
  const [adding, setAdding] = useState(false);
  const { points: units, loaded } = usePoints(domain);
  const latest = usePointsLatest(domain);
  const summary = usePointsSummary(domain);
  const lastAt = Math.max(0, ...Object.values(latest).map((l) => (l.at ? Date.parse(l.at) : 0)));
  const tones = Object.fromEntries(units.map((u) => [u.id, toTone(unitTone(u, latest[u.id])) as Tone]));
  const live = units.filter((u) => isLive(u, latest[u.id])).length;
  const attention = units.filter((u) => tones[u.id] === 'warn' || tones[u.id] === 'error');

  // ค่าเดียวของทั้งระบบ (หน่วยแรกที่มีค่านั้น) + สถานะเทียบช่วงเหมาะสม/ค่ามาตรฐาน
  const one = (key: string) => {
    const f = findMeta(units, key);
    const v = firstValue(units, latest, key);
    return { f, v, tone: f ? (toTone(fieldTone(f, v)) as Tone) : ('idle' as Tone) };
  };
  const badge = (tone: Tone, v: number | null) => (v !== null && tone !== 'idle' ? <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${toneBadgeCls[tone]}`}>{statusText(t, tone)}</span> : undefined);
  const rangeSub = (f?: PointField) => {
    const r = f && rangeOf(f);
    if (!r) return '';
    return `${t('free_system.target')} ${r.min ?? ''}${r.min !== undefined && r.max !== undefined ? '–' : r.max !== undefined ? '≤ ' : '≥'}${r.max ?? ''} ${f?.unit ?? ''}`.trim();
  };

  const { kpis, chartKey } = buildKpis({ t, units, latest, summary, live, one, badge, rangeSub });

  // กราฟ 24 ชม. ของค่าหลัก (แรงดันสตีม / กำลังผลิต) ทุกหน่วยที่มีค่านั้น
  const chartUnits = units.filter((u) => u.fields.some((f) => f.key === chartKey && f.enabled));
  const series = useMemo(() => chartUnits.map((u) => ({ id: u.id, metric: chartKey })), [chartUnits.map((u) => u.id).join(','), chartKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data: hist } = useHistory(domain, series, '15m', DAY_MS);
  const chartMeta = findMeta(units, chartKey);
  const chartSeries = useMemo(() => {
    if (!hist) return [];
    const ts = hist.buckets.map((b) => Date.parse(b));
    return hist.series.map((s) => {
      const u = units.find((x) => x.id === s.id);
      return { name: u ? pointName(u, isEn) : s.id, data: s.avg.map((v, i) => [ts[i], v === null ? null : Number(v.toFixed(2))] as [number, number | null]) };
    });
  }, [hist, units, isEn]);
  const chartOptions: ApexOptions = {
    chart: { type: 'area', toolbar: { show: false }, fontFamily: 'inherit', animations: { enabled: false } },
    colors: def.chart,
    dataLabels: { enabled: false },
    stroke: { curve: 'smooth', width: 2 },
    fill: { type: 'gradient', gradient: { opacityFrom: 0.35, opacityTo: 0.03 } },
    xaxis: { type: 'datetime', labels: { datetimeUTC: false, format: 'HH:mm', style: { colors: '#9ca3af' } } },
    yaxis: { labels: { style: { colors: '#9ca3af' }, formatter: (v) => fmtNum(v, 1) } },
    legend: { position: 'top', horizontalAlign: 'left', labels: { colors: '#9ca3af' } },
    grid: { borderColor: 'rgba(148,163,184,0.2)' },
    noData: { text: t('points.no_history') },
    tooltip: { x: { format: 'dd/MM HH:mm' }, y: { formatter: (v) => `${fmtNum(v, 2)} ${chartMeta?.unit ?? ''}` } },
  };

  return (
    <div className="space-y-6 pb-12">
      <PageMeta title={t(`free_system.${domain}.title`)} description={`${domain} overview`} />
      <PageHero
        icon={<LayoutDashboard className="h-5 w-5" />}
        gradientCls={def.gradient}
        title={t(`free_system.${domain}.title`)}
        subtitle={
          <>
            {t(`free_system.${domain}.subtitle`, { count: units.length })} · {t('water_supply.last_updated')}:{' '}
            <span className="font-medium text-gray-700 dark:text-gray-200">{lastAt ? new Date(lastAt).toLocaleTimeString() : '—'}</span>
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canReports && (
              <HeroLink to={def.reports} icon={<BarChart3 className="h-3.5 w-3.5" />}>
                {t(`navbar.${domain}_reports`)}
              </HeroLink>
            )}
            {canEdit && (
              <HeroLink to={def.mqtt} icon={<RadioTower className="h-3.5 w-3.5" />}>
                {t(`navbar.${domain}_mqtt`)}
              </HeroLink>
            )}
            {canEdit && (
              <HeroButton icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setAdding(true)}>
                {t(`points.add_${domain}`)}
              </HeroButton>
            )}
          </div>
        }
      />

      {loaded && units.length === 0 && <p className="rounded-xl border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500 dark:border-gray-700">{t('points.empty')}</p>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k) => (
          <KpiCard key={k.label} icon={k.icon} iconCls={SYSTEM_ACCENT[domain].tile} label={k.label} value={k.value} unit={k.unit} sub={k.sub} badge={k.badge} />
        ))}
      </div>

      {chartUnits.length > 0 && (
        <Panel title={`${chartMeta ? fieldName(chartMeta, isEn) : chartKey} · ${t('free_system.h24')}`} icon={<Activity className="h-4 w-4" />} iconCls={SYSTEM_ACCENT[domain].text}>
          <Chart options={chartOptions} series={chartSeries} type="area" height={290} />
        </Panel>
      )}

      <section className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-base font-bold text-gray-900 dark:text-white">{t(`free_system.${domain}.units`)}</h2>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${attention.length ? toneBadgeCls.warn : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'}`}>
            {attention.length ? `${t('free_system.watch')} ${attention.length}` : t('free_system.all_normal')} · {units.length} {t('water_supply.overview.sites_unit')}
          </span>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {units.map((u) => {
            const tone = tones[u.id];
            return (
              <StatusCard
                key={u.id}
                frameCls={`bg-white dark:bg-white/[0.03] ${toneFrameCls(tone)}`}
                icon={<WwUnitIcon unit={u.icon} />}
                iconCls={SYSTEM_ACCENT[domain].tile}
                title={pointName(u, isEn)}
                subtitle={pointLocation(u, isEn)}
                status={{ tone, label: unitStatus(t, u, latest[u.id], tone) }}
                footerCls="mt-auto flex justify-end border-t border-gray-100 pt-3.5 dark:border-gray-700"
                footer={<DetailsLink to={freeUnitPath(domain, u.id)} />}
              >
                <MetricGrid
                  size="md"
                  items={featuredFields(u).map((f) => {
                    const v = valueOf(latest[u.id], f.key);
                    const pt = fieldTone(f, v);
                    return {
                      label: fieldName(f, isEn),
                      value: valueText(f, v),
                      valueCls: pt === 'error' ? 'text-error-600 dark:text-error-400' : pt === 'warn' ? 'text-warning-600 dark:text-warning-400' : undefined,
                    };
                  })}
                />
              </StatusCard>
            );
          })}
        </div>
      </section>

      {adding && <PointEditorModal domain={domain} point={null} onClose={() => setAdding(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------- รายละเอียดหน่วย
export function FreeSystemUnitDetail({ domain }: Props) {
  const { unitKey } = useParams();
  const { points, loaded, error } = usePoints(domain);
  const unit = points.find((u) => u.id === unitKey);
  if (!unit) return loaded || error ? <Navigate to={FREE_SYSTEMS[domain].dashboard} replace /> : null;
  return <UnitView key={unit.id} domain={domain} u={unit} />;
}

function rangeText(f: PointField, t: TFunction) {
  const r = rangeOf(f);
  if (!r) return '';
  const label = r.kind === 'limit' ? t('free_system.range_limit') : t('free_system.range_target');
  if (r.min !== undefined && r.max !== undefined) return `${label} ${r.min}–${r.max}`;
  if (r.max !== undefined) return `${label} ≤ ${r.max}`;
  return `${label} ≥ ${r.min}`;
}

function UnitView({ domain, u }: { domain: FreeSystem; u: PointConfig }) {
  const { t, i18n: inst } = useTranslation();
  const isEn = inst.language === 'en';
  const def = FREE_SYSTEMS[domain];
  const canEdit = useHasPermission(`${domain}:settings`);
  const [editing, setEditing] = useState(false);
  const latest = usePointsLatest(domain);
  const l = latest[u.id];
  const tone = toTone(unitTone(u, l)) as Tone;
  const obj = OBJECTS.find((o) => o.id === u.objectId);
  const room = ROOMS.find((r) => r.id === u.objectId);
  const note = isEn ? obj?.noteEn : obj?.note;
  const fields = enabledFields(u);
  const name = pointName(u, isEn);

  const chartFields = fields.filter((f) => f.chart && f.kind === 'value');
  const series = useMemo(() => chartFields.map((f) => ({ id: u.id, metric: f.key })), [u.id, chartFields.map((f) => f.key).join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data: hist } = useHistory(domain, series, '15m', DAY_MS);
  const charts = useMemo(
    () =>
      chartFields.map((f) => {
        const s = hist?.series.find((x) => x.metric === f.key);
        const vals = (s?.avg ?? []).map((v) => (v === null ? null : Number(v.toFixed(f.dp))));
        const valid = vals.filter((v): v is number => v !== null);
        return {
          f,
          cats: hist?.buckets ?? [],
          vals,
          min: valid.length ? Math.min(...valid) : null,
          max: valid.length ? Math.max(...valid) : null,
          avg: valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : null,
        };
      }),
    [hist, chartFields],
  );

  return (
    <div className="space-y-6 pb-12">
      <PageMeta title={name} description={`${domain} unit detail`} />
      <PageHero
        icon={<WwUnitIcon unit={u.icon} className="h-5 w-5" />}
        gradientCls={def.gradient}
        title={name}
        subtitle={
          <span className="flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5" />
            {pointLocation(u, isEn) || (room ? (isEn ? room.en : room.name) : '—')}
          </span>
        }
        actions={
          canEdit && (
            <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-gray-50 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300">
              <Settings className="h-3.5 w-3.5" />
              {t(`navbar.${domain}_mqtt`)}
            </button>
          )
        }
        footer={
          <>
            <BackNav
              to={def.dashboard}
              label={t('free_system.back')}
              crumbs={[{ label: t(`navbar.${domain}_dashboard`), to: def.dashboard }, { label: name }]}
              className=""
            />
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-3 py-1 text-xs font-bold ${toneBadgeCls[tone]}`}>{unitStatus(t, u, l, tone)}</span>
              <span className="text-xs text-gray-400 dark:text-gray-500">
                {t('water_supply.last_updated')}: {l?.at ? new Date(l.at).toLocaleTimeString() : '—'}
              </span>
            </div>
          </>
        }
      />

      {!isConnected(u) && <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-500/10 dark:text-amber-300">{t('points.not_connected_hint')}</p>}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
        {fields.map((f) => {
          const v = valueOf(l, f.key);
          const pt = toTone(fieldTone(f, v)) as Tone;
          // ค่าเป็น % → แถบระดับ (ระดับน้ำมัน / ระดับถังน้ำ ฯลฯ)
          const pct = f.unit === '%' && v !== null ? Math.min(100, Math.max(0, v)) : null;
          return (
            <div
              key={f.key}
              className={`rounded-2xl border bg-white p-4.5 shadow-xs dark:bg-white/[0.03] ${pt === 'error' ? 'border-error-400 dark:border-error-700' : pt === 'warn' ? 'border-warning-300 dark:border-warning-800' : 'border-gray-200 dark:border-gray-800'}`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">{fieldName(f, isEn)}</span>
                {f.kind === 'value' && rangeOf(f) && v !== null && <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${toneBadgeCls[pt]}`}>{statusText(t, pt)}</span>}
              </div>
              {f.kind === 'onoff' ? (
                <div className="mt-2.5">
                  <span className={`rounded-full px-3 py-1 text-sm font-bold ${toneBadgeCls[v ? (/fault|alarm|trip/.test(f.key) ? 'error' : 'run') : 'idle']}`}>{valueText(f, v)}</span>
                </div>
              ) : (
                <div className="mt-2 text-2xl font-black tabular-nums tracking-tight text-gray-900 dark:text-white">
                  {fmtNum(v, f.dp)}
                  {f.unit && <span className="ml-1 text-sm font-semibold text-gray-400">{f.unit}</span>}
                </div>
              )}
              {pct !== null && (
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700">
                  <div className={`h-full rounded-full ${pt === 'error' ? 'bg-error-500' : pt === 'warn' ? 'bg-warning-500' : 'bg-emerald-500'}`} style={{ width: `${Math.max(2, pct)}%` }} />
                </div>
              )}
              <div className="mt-0.5 text-[11px] text-gray-400 dark:text-gray-500">{f.kind === 'counter' ? t('points.kind.counter') : rangeText(f, t)}</div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {charts.map(({ f, cats, vals, min, max, avg }) => {
          const r = rangeOf(f);
          return (
            <div key={f.key} className="rounded-2xl border border-gray-200 bg-white px-3 ps-0 shadow-sm dark:border-gray-800 dark:bg-white/[0.03]">
              <AreaChart
                id={`${domain}-${u.id}-${f.key}`}
                categories={cats}
                series={[{ name: `${fieldName(f, isEn)}${f.unit ? ` (${f.unit})` : ''}`, data: vals as number[] }]}
                height={230}
                avg={avg === null ? undefined : avg.toFixed(f.dp)}
                warningMin={r?.min}
                warningMax={r?.max}
                options={{
                  colors: [def.chart[0]],
                  xaxis: { type: 'datetime', labels: { datetimeUTC: false, format: 'HH:mm' } },
                  tooltip: { x: { format: 'dd/MM HH:mm' } },
                  noData: { text: t('points.no_history') },
                }}
                label={
                  <div className="flex flex-col gap-1 p-4 pb-0 sm:p-5 sm:pb-0">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-gray-800 dark:text-white/90">
                      <TrendingUp className="h-4 w-4 text-gray-400" />
                      {fieldName(f, isEn)} · {t('free_system.h24')}
                    </h3>
                    <div className="flex flex-wrap gap-3 text-xs font-semibold">
                      <span className="text-warning-500">{t('page.reports.charts.min')}: {fmtNum(min, f.dp)}</span>
                      <span className="text-error-500">{t('page.reports.charts.max')}: {fmtNum(max, f.dp)}</span>
                      <span className="text-blue-500">{t('page.reports.charts.avg')}: {fmtNum(avg, f.dp)}</span>
                    </div>
                  </div>
                }
              />
            </div>
          );
        })}
      </div>

      {note && (
        <Panel title={t('free_system.about')} icon={<Info className="h-4 w-4" />}>
          <p className="text-sm leading-relaxed text-gray-600 dark:text-gray-300">{note}</p>
        </Panel>
      )}

      {editing && <PointEditorModal domain={domain} point={u} onClose={() => setEditing(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------- รายงาน
const isChartKey = (k: string) => !k.endsWith('__meter') && !k.endsWith('__usage');
const isTableKey = () => true;

/** 1 กลุ่ม = 1 หน่วย ; ค่าทั่วไป = เฉลี่ย · เปิด/ปิด = ชั่วโมงที่เปิด · มิเตอร์สะสม = เลขมิเตอร์ + ปริมาณในช่วง · kW / ต่อชั่วโมง = ปริมาณรวม */
export function FreeSystemReports({ domain, useStore, iconCls }: Props & { useStore: () => ReportsState; iconCls: string }) {
  const { t } = useTranslation();
  const { points } = usePoints(domain);

  // ค่าสด (ป้ายค่าปัจจุบันบนกราฟ) = ค่าล่าสุดที่ backend รับได้ — key ตรงกับคอลัมน์ค่าเฉลี่ย `${id}.${field}`
  const latest = usePointsLatest(domain);
  useEffect(() => {
    const v: Record<string, number> = {};
    for (const [id, l] of Object.entries(latest)) {
      // ค่าเก่า (stale) → ล้างป้ายค่าสด (NaN = ไม่มีค่า)
      for (const [k, x] of Object.entries(l.metrics)) v[`${id}.${k}`] = !l.stale && typeof x === 'number' && Number.isFinite(x) ? x : NaN;
    }
    sensorStore.set(v);
  }, [latest]);

  // โซลาร์เซลล์: กราฟแสดงเฉพาะค่าหลักของแต่ละโรง = ค่าที่ติ๊ก "แสดงบนภาพรวม" และ "แสดงกราฟ" (ค่าเริ่มต้น: กำลังผลิต · กำลังไฟจากกริด)
  //   ตาราง / export ยังมีครบทุกค่า ; ระบบอื่นแสดงกราฟทุกค่าเหมือนเดิม
  const mainKeys = useMemo(
    () => new Set(points.flatMap((u) => u.fields.filter((f) => f.enabled && f.kind === 'value' && f.featured && f.chart).map((f) => `${u.id}.${f.key}`))),
    [points],
  );
  const chartKey = useCallback((k: string) => (domain === 'solar' ? mainKeys.has(k) : isChartKey(k)), [domain, mainKeys]);
  const buildGroups = useCallback(
    (isEn: boolean): ReportGroupSpec[] => {
      const tr = i18n.getFixedT(isEn ? 'en' : 'th');
      return points
        .map((u) => ({
          key: `${domain}_${u.id}`,
          name: pointName(u, isEn),
          sub: pointLocation(u, isEn) || null,
          sensors: u.fields
            .filter((f) => f.enabled)
            .flatMap((f): ReportSensorSpec[] => {
              const name = fieldName(f, isEn);
              const base = { name, columnGroup: name, dp: f.dp };
              if (f.kind === 'counter')
                return [
                  { ...base, key: `${u.id}.${f.key}__meter`, unit: f.unit, columnLabel: tr('points.report.meter'), summary: false, source: { id: u.id, metric: f.key, stat: 'last' } },
                  { ...base, key: `${u.id}.${f.key}__usage`, unit: f.unit, columnLabel: tr('points.report.usage'), source: { id: u.id, metric: f.key, stat: 'usage' } },
                ];
              if (f.kind === 'onoff') return [{ ...base, key: `${u.id}.${f.key}__hours`, unit: 'h', dp: 2, columnLabel: tr('points.report.on_hours'), source: { id: u.id, metric: f.key, stat: 'hours' } }];
              const alert = { min: f.limitMin ?? f.normalMin ?? null, max: f.limitMax ?? f.normalMax ?? null };
              const out: ReportSensorSpec[] = [{ ...base, key: `${u.id}.${f.key}`, unit: f.unit, columnLabel: tr('points.report.avg'), alert, source: { id: u.id, metric: f.key, stat: 'avg' } }];
              if (f.unit === 'kW')
                out.push({ ...base, key: `${u.id}.${f.key}__usage`, unit: 'kWh', dp: 1, columnLabel: tr('points.report.energy'), source: { id: u.id, metric: f.key, stat: 'integral' } });
              else if (f.unit.endsWith('/h'))
                out.push({ ...base, key: `${u.id}.${f.key}__usage`, unit: f.unit.slice(0, -2), dp: 2, columnLabel: tr('points.report.volume'), source: { id: u.id, metric: f.key, stat: 'integral' } });
              return out;
            }),
        }))
        .filter((g) => g.sensors.length > 0);
    },
    [points, domain],
  );
  const title = t(`free_system.${domain}.report_title`);
  return (
    <ReportPageLayout metaTitle={title} metaDescription={`${domain} report`} title={title} subtitle={t(`free_system.${domain}.report_subtitle`)} iconCls={iconCls}>
      <DbSensorReport
        domain={domain}
        buildGroups={buildGroups}
        useStore={useStore}
        isChartKey={chartKey}
        isTableKey={isTableKey}
        exportFilename={`${domain}_report`}
        auditEntity={`${domain}_reports`}
        resultName={`${domain}_report`}
      />
    </ReportPageLayout>
  );
}
