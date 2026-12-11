import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Navigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import Chart from 'react-apexcharts';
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
import { OBJECTS, ROOMS } from '@/lib/factoryBuildings';
import { useHistory, usePoints, usePointsLatest, usePointsSummary } from '@/hooks/usePoints';
import { isConnected, isOn, pointLocation, pointName, sourceAddress, sourceOf } from '@/lib/points/model';
import { energyOf, pointStatus, readingOf } from '@/lib/points/electrical';
import type { ElectricalType, PointConfig } from '@/types/point.types';
import { useHasPermission } from '@/hooks/usePermission';

const TYPE_ICON: Record<ElectricalType, ReactNode> = {
  main: <Zap className="h-5 w-5" />,
  transformer: <BatteryCharging className="h-5 w-5" />,
  chiller: <Snowflake className="h-5 w-5" />,
  utility: <Wind className="h-5 w-5" />,
  generator: <Fuel className="h-5 w-5" />,
};
const TR_PF = 0.8; // ตัวประกอบกำลังมาตรฐานที่ใช้แปลงพิกัด kVA → kW (เส้นเตือน 80%)
const DAY_MS = 86_400_000;
const LOAD_BUCKET_MS = 5 * 60_000; // ความละเอียดของประวัติกราฟโหลด (5m)
const LOAD_REFRESH_MS = 60_000; // ดึงประวัติใหม่ทุก 1 นาที
const LIVE_FRESH_MS = 30_000; // ค่าล่าสุดเก่ากว่านี้ = ไม่แสดงป้าย LIVE

const pfTone = (pf: number | null): Tone => (pf === null ? 'idle' : pf < 0.85 ? 'error' : pf < 0.9 ? 'warn' : 'ok');
const vTone = (vLL: number | null): Tone => (vLL === null ? 'idle' : Math.abs(vLL - 400) / 400 > 0.05 ? 'warn' : 'ok');
const hzTone = (hz: number | null): Tone => (hz === null ? 'idle' : hz < 49.5 || hz > 50.5 ? 'warn' : 'ok');
const unbalTone = (pct: number | null): Tone => (pct === null ? 'idle' : pct > 10 ? 'error' : pct > 5 ? 'warn' : 'ok');

export default function ElectricalPointDetail() {
  const { pointKey } = useParams();
  const { points, loaded, error } = usePoints('electrical');
  const point = points.find((p) => p.id === pointKey);
  if (!point) return loaded || error ? <Navigate to={URL.ELECTRICAL_DASHBOARD} replace /> : null;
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

  // กราฟโหลด 24 ชม. แบบ realtime: ช่วงเลื่อน [now − 24 ชม., now]
  // - ประวัติ: ค่าเฉลี่ยทุก 5 นาที ดึงใหม่ทุก 1 นาที (bucket สุดท้าย = ช่วง 5 นาทีที่ยังไม่ครบ)
  // - ส่วนท้าย: ค่าสดจาก WebSocket (~1 วินาที) ต่อหลังเวลาเริ่มของ bucket สุดท้าย จนกว่าการดึงรอบถัดไปจะครอบคลุม
  const loadSeries = useMemo(() => [{ id: p.id, metric: 'kw' }], [p.id]);
  const { data: hist } = useHistory('electrical', loadSeries, '5m', DAY_MS, LOAD_REFRESH_MS);
  const [live, setLive] = useState<{ t: number; kw: number }[]>([]);
  const liveAt = latest[p.id]?.stale ? null : r.at;
  useEffect(() => {
    if (!liveAt || r.kw === null) return;
    const t = liveAt;
    if (!Number.isFinite(t)) return;
    const kw = r.kw;
    setLive((prev) => (prev.length && prev[prev.length - 1].t >= t ? prev : [...prev, { t, kw }].filter((x) => x.t > Date.now() - DAY_MS)));
  }, [liveAt, r.kw]);
  const histTail = hist?.buckets.length ? Date.parse(hist.buckets[hist.buckets.length - 1]) : null;
  // ตัดค่าสดที่ประวัติครอบคลุมแล้วออก (ไม่ให้ buffer โตเรื่อย ๆ)
  useEffect(() => {
    if (histTail !== null) setLive((prev) => (prev.length && prev[0].t <= histTail ? prev.filter((x) => x.t > histTail) : prev));
  }, [histTail]);
  const load = useMemo(() => {
    const s = hist?.series[0];
    const cutoff = Date.now() - DAY_MS;
    const cats: string[] = [];
    const kw: (number | null)[] = [];
    let peak: number | null = null;
    const avgVals: number[] = [];
    (hist?.buckets ?? []).forEach((b, i) => {
      const a = s?.avg[i] ?? null;
      const mx = s?.max?.[i] ?? a;
      if (Date.parse(b) + LOAD_BUCKET_MS <= cutoff) return;
      cats.push(b);
      kw.push(a === null ? null : Number(a.toFixed(1)));
      if (a !== null) avgVals.push(a);
      if (mx !== null && (peak === null || mx > peak)) peak = mx;
    });
    for (const x of live) {
      if (histTail !== null && x.t <= histTail) continue;
      cats.push(new Date(x.t).toISOString());
      kw.push(Number(x.kw.toFixed(1)));
      if (peak === null || x.kw > peak) peak = x.kw;
    }
    return {
      cats,
      kw,
      peak: peak as number | null,
      avg: avgVals.length ? avgVals.reduce((a, b) => a + b, 0) / avgVals.length : null,
    };
  }, [hist, live, histTail]);
  const isLive = !!liveAt && Date.now() - liveAt < LIVE_FRESH_MS;
  // จุดค่าล่าสุด (ปลายกราฟ) + ป้ายตัวเลข — ช่วง 24 ชม. กว้างมาก ค่าใหม่ทุกวินาทีขยับเส้นแค่เศษพิกเซล จึงต้องมีจุดให้เห็นว่ากราฟสดอยู่
  const lastIdx = load.kw.length - 1;
  const lastPoint = isLive && lastIdx >= 0 && load.kw[lastIdx] !== null ? { x: Date.parse(load.cats[lastIdx]), y: load.kw[lastIdx] as number } : null;

  // พลังงานรายวัน 14 วันล่าสุด: ผลต่างเลขมิเตอร์ kWh (หรืออินทิเกรต kW ถ้าไม่มีมิเตอร์)
  const useKwh = isOn(p, 'kwh');
  const dailySeries = useMemo(() => [{ id: p.id, metric: useKwh ? 'kwh' : 'kw' }], [p.id, useKwh]);
  const { data: dailyHist } = useHistory('electrical', dailySeries, '1d', 14 * DAY_MS, 600_000);
  const daily = useMemo(() => {
    if (!dailyHist?.series[0]) return [];
    const s = dailyHist.series[0];
    let prev: number | null = null;
    return dailyHist.buckets.map((b, i) => {
      const d = new Date(b);
      const label = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
      let kwh: number | null;
      if (useKwh) {
        const mx = s.max[i];
        kwh = mx === null ? null : Math.max(0, mx - (prev ?? s.min[i] ?? mx));
        if (mx !== null) prev = mx;
      } else {
        const hours = i === dailyHist.buckets.length - 1 ? (Date.now() - Date.parse(b)) / 3_600_000 : 24;
        kwh = s.avg[i] === null ? null : s.avg[i]! * Math.min(24, hours);
      }
      return { label, kwh: kwh === null ? null : Math.round(kwh) };
    });
  }, [dailyHist, useKwh]);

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
    yaxis: { labels: { style: { colors: '#9ca3af' }, formatter: (v) => Math.round(v).toLocaleString() } },
    grid: { borderColor: 'rgba(148,163,184,0.2)' },
    noData: { text: t('points.no_history') },
    tooltip: { y: { formatter: (v) => `${Math.round(v).toLocaleString()} kWh` } },
  };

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
          sub={`${t('electrical.peak_24h')}: ${fmtNum(load.peak, 1)} kW`}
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
        <div className="space-y-6 lg:col-span-2">
          <div className="rounded-2xl border border-gray-200 bg-white px-3 ps-0 shadow-sm dark:border-gray-800 dark:bg-white/[0.03]">
            <AreaChart
              id={`elec-load-${p.id}`}
              categories={load.cats}
              series={[{ name: `${t('electrical.kpi_power')} (kW)`, data: load.kw as number[] }]}
              height={280}
              avg={load.avg === null ? undefined : load.avg.toFixed(1)}
              warningMax={kva ? Number((kva * TR_PF * 0.8).toFixed(0)) : undefined}
              // ต้องมีป้ายบนเส้นเสมอ: annotation ที่ไม่มี label ทำให้ ApexCharts โยน TypeError (reading 'text') ทุกครั้งที่กราฟอัปเดต (ทุก ~1 วินาที)
              options={{
                colors: ['#f59e0b'],
                // ข้อมูลเข้ามาทุก ~1 วินาที — ปิดแอนิเมชันไม่ให้กราฟกระตุก
                chart: { animations: { enabled: false } },
                annotations: {
                  points: lastPoint
                    ? [{
                        x: lastPoint.x,
                        y: lastPoint.y,
                        marker: { size: 5, fillColor: '#f59e0b', strokeColor: '#fff', strokeWidth: 2 },
                        label: { text: `${lastPoint.y.toFixed(1)} kW`, borderColor: '#f59e0b', textAnchor: 'end', offsetX: -8, offsetY: 0, style: { background: '#f59e0b', color: '#fff', fontSize: '11px', fontWeight: 700 } },
                      }]
                    : [],
                },
                xaxis: { type: 'datetime', min: Date.now() - DAY_MS, max: Date.now(), labels: { datetimeUTC: false, format: 'HH:mm' } },
                tooltip: { x: { format: 'dd/MM HH:mm' } },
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
                  </h3>
                  <div className="flex flex-wrap gap-3 text-xs font-semibold sm:text-sm">
                    <span className="text-error-500">{t('page.reports.charts.max')}: {fmtNum(load.peak, 1)} kW</span>
                    <span className="text-blue-500">{t('page.reports.charts.avg')}: {fmtNum(load.avg, 1)} kW</span>
                    {kva && <span className="text-warning-500">{t('electrical.limit_80')}: {fmtNum(kva * TR_PF * 0.8, 0)} kW</span>}
                  </div>
                </div>
              }
            />
          </div>

          <Panel title={t('electrical.daily_energy')} icon={<CalendarDays className="h-4 w-4" />}>
            <Chart options={barOptions} series={[{ name: 'kWh', data: daily.map((d) => d.kwh) }]} type="bar" height={240} />
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel title={t('electrical.phases')} icon={<Waves className="h-4 w-4" />}>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[11px] uppercase tracking-wide text-gray-400">
                  <th className="pb-2 text-left font-semibold" />
                  <th className="pb-2 text-right font-semibold">V (L-N)</th>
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

          <Panel title={t('electrical.info')} icon={<Info className="h-4 w-4" />}>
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
        </div>
      </div>

      {editing && <PointEditorModal domain="electrical" point={p} onClose={() => setEditing(false)} />}
    </div>
  );
}
