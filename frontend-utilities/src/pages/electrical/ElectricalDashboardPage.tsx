import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import Chart from 'react-apexcharts';
import type { ApexOptions } from 'apexcharts';
import { Activity, BarChart3, Factory, Gauge, LayoutDashboard, PlugZap, Plus, RadioTower, Siren, Snowflake, Zap, Fuel } from 'lucide-react';
import { SYSTEM_ACCENT } from '@/lib/systemAccent';
import PageMeta from '@/components/common/page/PageMeta';
import PageHero, { HeroButton, HeroLink } from '@/components/common/page/PageHero';
import { fmtNum } from '@/utils/format';
import { DetailsLink, KpiCard, MetricGrid, Panel, StatusCard, toneFrameCls, type Tone } from '@/components/common/widgets/StatusWidgets';
import PointEditorModal from '@/components/points/PointEditorModal';
import { useHistory, usePoints, usePointsLatest, usePointsSummary } from '@/hooks/usePoints';
import { URL } from '@/api';
import { isConnected, pointLocation, pointName, sourceAddress } from '@/lib/points/model';
import { EL_GROUPS, electricalDetailPath, energyOf, pointStatus, readingOf, type ElectricalReading, type ElStatusKey } from '@/lib/points/electrical';
import type { ElectricalType, PointConfig } from '@/types/point.types';
import { useHasPermission } from '@/hooks/usePermission';
import { useElectricalChartPrefs } from '@/store/electricalChartPrefs';

const TYPE_ICON: Record<ElectricalType, ReactNode> = {
  main: <Gauge className="h-4.5 w-4.5" />,
  transformer: <Zap className="h-4.5 w-4.5" />,
  chiller: <Snowflake className="h-4.5 w-4.5" />,
  utility: <Factory className="h-4.5 w-4.5" />,
  generator: <Fuel className="h-4.5 w-4.5" />,
};
const TR_COLORS = ['#465fff', '#0ea5e9', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316'];
const DAY_SPAN = 24 * 3_600_000;
const ACCENT = SYSTEM_ACCENT.electrical;
/** ค่าที่เลือกดูในกราฟโหลดหม้อแปลง — stack = รวมกันได้ (กราฟซ้อน) ; ไม่รวม = เส้นแยก แกน Y ซูมตามข้อมูล */
const TR_METRICS: { key: string; stack: boolean }[] = [
  { key: 'kw', stack: true },
  { key: 'kva', stack: true },
  { key: 'kvar', stack: true },
  { key: 'a_avg', stack: true },
  { key: 'v_ll', stack: false },
  { key: 'pf', stack: false },
  { key: 'hz', stack: false },
];

/** ภาพรวมระบบไฟฟ้า — ค่าทั้งหมดจากฐานข้อมูล (ค่าล่าสุดที่ backend รับจาก MQTT + ข้อมูลย้อนหลัง) */
export default function ElectricalDashboard() {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language === 'en';
  const canEdit = useHasPermission('electrical:settings');
  const canReports = useHasPermission('electrical:reports');
  const [adding, setAdding] = useState(false);

  const { points, loaded } = usePoints('electrical');
  const latest = usePointsLatest('electrical');
  const summary = usePointsSummary('electrical');
  const readings = useMemo(() => Object.fromEntries(points.map((p) => [p.id, readingOf(latest[p.id])])) as Record<string, ElectricalReading>, [points, latest]);
  const lastAt = Math.max(0, ...Object.values(readings).map((r) => r.at ?? 0));

  const transformers = points.filter((p) => p.type === 'transformer');
  const sum = (xs: (number | null)[]) => (xs.some((x) => x !== null) ? xs.reduce<number>((a, x) => a + (x ?? 0), 0) : null);
  const trKw = sum(transformers.map((p) => readings[p.id]?.kw ?? null));
  const trKva = sum(transformers.map((p) => readings[p.id]?.kva ?? null));
  const trPf = trKw !== null && trKva ? trKw / trKva : null;
  const trRated = transformers.reduce((a, p) => a + (p.ratingKva || 0), 0);
  const trToday = sum(transformers.map((p) => energyOf(p, summary, 'today')));
  const trYesterday = sum(transformers.map((p) => energyOf(p, summary, 'yesterday')));

  // โหลดหม้อแปลง 24 ชม. ล่าสุด (เฉลี่ยทุก 15 นาที) จากฐานข้อมูล
  const trSeries = useMemo(() => transformers.map((p) => ({ id: p.id, metric: 'kw' })), [transformers]);
  const { data: hist } = useHistory('electrical', trSeries, '15m', DAY_SPAN);
  const profile = useMemo(() => {
    if (!hist) return { series: [], peak: null as number | null, peakAt: null as number | null };
    const ts = hist.buckets.map((b) => Date.parse(b));
    const series = hist.series.map((s) => {
      const p = transformers.find((x) => x.id === s.id);
      return { name: p ? pointName(p, isEn) : s.id, data: s.avg.map((v, i) => [ts[i], v === null ? null : Number(v.toFixed(1))] as [number, number | null]) };
    });
    const totals = ts.map((_, i) => (series.some((s) => s.data[i][1] !== null) ? series.reduce((a, s) => a + (s.data[i][1] ?? 0), 0) : -1));
    const peakIdx = totals.indexOf(Math.max(...totals));
    return { series, peak: peakIdx >= 0 && totals[peakIdx] >= 0 ? totals[peakIdx] : null, peakAt: peakIdx >= 0 ? ts[peakIdx] : null };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hist, isEn]);

  // กราฟโหลดหม้อแปลง: เลือกค่าที่ดูได้ (จำไว้ด้วย zustand) — KPI ด้านบนยังใช้ kW จาก hist เดิม
  const { trMetric: prefTr, setTrMetric } = useElectricalChartPrefs();
  const trOptions = useMemo(() => {
    const fieldOf = (key: string) => transformers.map((p) => p.fields.find((f) => f.key === key && f.enabled)).find(Boolean);
    return TR_METRICS.flatMap((m) => {
      const f = fieldOf(m.key);
      return f ? [{ ...m, unit: f.unit, dp: f.dp }] : [];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points]);
  const trm = trOptions.find((m) => m.key === prefTr) ?? trOptions[0] ?? { key: 'kw', stack: true, unit: 'kW', dp: 1 };
  const trMetricSeries = useMemo(() => (trm.key === 'kw' ? [] : transformers.map((p) => ({ id: p.id, metric: trm.key }))), [transformers, trm.key]);
  const { data: trMetricHistRaw } = useHistory('electrical', trMetricSeries, '15m', DAY_SPAN);
  const trHist = trm.key === 'kw' ? hist : trMetricHistRaw?.series[0]?.metric === trm.key ? trMetricHistRaw : null;
  const trChart = useMemo(() => {
    if (!trHist) return { series: [], now: null as number | null, max: null as number | null, avg: null as number | null };
    const ts = trHist.buckets.map((b) => Date.parse(b));
    const series = trHist.series.map((s) => {
      const p = transformers.find((x) => x.id === s.id);
      return { name: p ? pointName(p, isEn) : s.id, data: s.avg.map((v, i) => [ts[i], v === null ? null : Number(v.toFixed(trm.dp))] as [number, number | null]) };
    });
    // สรุปทั้งกลุ่ม (เหมือนกราฟหน้ามิเตอร์): ค่าเฉลี่ย = เฉลี่ยค่าล่าสุดของทุกหม้อแปลง, สูงสุด = สูงสุดของทุกเส้น, เฉลี่ย = เฉลี่ยของค่าเฉลี่ยแต่ละเส้น
    const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
    const lasts: number[] = [];
    const avgs: number[] = [];
    let max: number | null = null;
    for (const s of trHist.series) {
      const v = s.avg.filter((x): x is number => x !== null);
      if (v.length) {
        avgs.push(v.reduce((a, b) => a + b, 0) / v.length);
        lasts.push(v[v.length - 1]);
      }
      for (const x of s.max ?? s.avg) if (x !== null && (max === null || x > max)) max = x;
    }
    return { series, now: mean(lasts), max, avg: mean(avgs) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trHist, isEn, trm.dp]);
  const trVals = trChart.series.flatMap((s) => s.data.map((d) => d[1])).filter((v): v is number => v !== null);
  const trFit = !trm.stack && trVals.length ? { min: Math.min(...trVals), max: Math.max(...trVals) } : null;
  const trPad = trFit ? Math.max((trFit.max - trFit.min) * 0.1, Math.abs(trFit.max) * 0.002, 0.01) : 0;

  const statusText = (k: ElStatusKey) => t(`electrical.status_${k}`);
  const watch = points.filter((p) => ['warn', 'error'].includes(pointStatus(p, readings[p.id]).tone));

  const areaOptions: ApexOptions = {
    chart: { type: 'area', stacked: trm.stack, toolbar: { show: false }, fontFamily: 'inherit', animations: { enabled: false } },
    colors: TR_COLORS,
    dataLabels: { enabled: false },
    stroke: { curve: 'smooth', width: 1.5 },
    fill: { type: 'gradient', gradient: trm.stack ? { opacityFrom: 0.45, opacityTo: 0.05 } : { opacityFrom: 0.15, opacityTo: 0 } },
    xaxis: { type: 'datetime', labels: { datetimeUTC: false, format: 'HH:mm', style: { colors: '#9ca3af' } } },
    yaxis: {
      ...(trFit ? { min: trFit.min - trPad, max: trFit.max + trPad } : {}),
      labels: { style: { colors: '#9ca3af' }, formatter: (v) => (trm.dp >= 2 || trFit ? fmtNum(v, Math.max(trm.dp, trFit && trFit.max - trFit.min < 10 ? 1 : 0)) : Math.round(v).toLocaleString()) },
    },
    legend: { position: 'top', horizontalAlign: 'left', labels: { colors: '#9ca3af' } },
    grid: { borderColor: 'rgba(148,163,184,0.2)' },
    noData: { text: t('points.no_history') },
    tooltip: { x: { format: 'dd/MM HH:mm' }, y: { formatter: (v) => `${fmtNum(v, trm.dp)} ${trm.unit}`.trim() } },
    annotations: trChart.avg === null ? {} : { yaxis: [{ y: trChart.avg, borderColor: '#3B82F6', strokeDashArray: 5, label: { text: `AVG ${fmtNum(trChart.avg, trm.dp)}`, position: 'right', style: { color: '#3B82F6', background: 'transparent', fontSize: '10px', fontWeight: 600 } } }] },
  };

  const energyRank = points
    .map((p) => ({ p, kwh: energyOf(p, summary, 'today') }))
    .filter((x) => x.kwh !== null)
    .sort((a, b) => (b.kwh ?? 0) - (a.kwh ?? 0));
  const barOptions: ApexOptions = {
    chart: { type: 'bar', toolbar: { show: false }, fontFamily: 'inherit' },
    colors: ['#f59e0b'],
    plotOptions: { bar: { horizontal: true, barHeight: '60%', borderRadius: 4, borderRadiusApplication: 'end' } },
    dataLabels: { enabled: false },
    xaxis: { categories: energyRank.map((x) => pointName(x.p, isEn)), labels: { style: { colors: '#9ca3af' }, formatter: (v) => Math.round(Number(v)).toLocaleString() } },
    yaxis: { labels: { style: { colors: '#9ca3af' }, maxWidth: 180 } },
    grid: { borderColor: 'rgba(148,163,184,0.2)' },
    noData: { text: t('points.no_history') },
    tooltip: { y: { formatter: (v) => `${Math.round(v).toLocaleString()} kWh` } },
  };
  const loadPct = trKva !== null && trRated > 0 ? (trKva / trRated) * 100 : null;

  return (
    <div className="space-y-6 pb-12">
      <PageMeta title={t('electrical.dashboard_title')} description="Electrical system overview" />

      <PageHero
        icon={<LayoutDashboard className="h-5 w-5" />}
        gradientCls="from-amber-400 to-brand-500"
        title={t('electrical.dashboard_title')}
        subtitle={
          <>
            {t('electrical.dashboard_subtitle', { count: points.length })} · {t('water_supply.last_updated')}:{' '}
            <span className="font-medium text-gray-700 dark:text-gray-200">{lastAt ? new Date(lastAt).toLocaleTimeString() : '—'}</span>
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canReports && (
              <HeroLink to={URL.ELECTRICAL_REPORTS} icon={<BarChart3 className="h-3.5 w-3.5" />}>
                {t('navbar.electrical_reports')}
              </HeroLink>
            )}
            {canEdit && (
              <HeroLink to={URL.ELECTRICAL_MQTT} icon={<RadioTower className="h-3.5 w-3.5" />}>
                {t('navbar.electrical_mqtt')}
              </HeroLink>
            )}
            {canEdit && (
              <HeroButton icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setAdding(true)}>
                {t('points.add_electrical')}
              </HeroButton>
            )}
          </div>
        }
      />

      {loaded && points.length === 0 && <p className="rounded-xl border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500 dark:border-gray-700">{t('points.empty')}</p>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          icon={<Zap className="h-4.5 w-4.5" />}
          iconCls={ACCENT.tile}
          label={t('electrical.kpi_total_load')}
          value={fmtNum(trKw, 0)}
          unit="kW"
          sub={loadPct !== null ? t('electrical.kpi_total_load_sub', { pct: fmtNum(loadPct, 1), rated: trRated.toLocaleString() }) : t('points.no_data_short')}
          progress={loadPct ?? 0}
          progressCls="from-amber-500 to-orange-400"
        />
        <KpiCard
          icon={<PlugZap className="h-4.5 w-4.5" />}
          iconCls={ACCENT.tile}
          label={t('electrical.kpi_today_total')}
          value={trToday === null ? '—' : Math.round(trToday).toLocaleString()}
          unit="kWh"
          sub={`${t('electrical.yesterday')}: ${trYesterday === null ? '—' : Math.round(trYesterday).toLocaleString()} kWh`}
        />
        <KpiCard
          icon={<Gauge className="h-4.5 w-4.5" />}
          iconCls={ACCENT.tile}
          label={t('electrical.kpi_peak')}
          value={fmtNum(profile.peak, 0)}
          unit="kW"
          sub={`${profile.peakAt ? `${t('electrical.at_time')} ${new Date(profile.peakAt + 450_000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ` : ''}PF ${fmtNum(trPf, 2)}`}
        />
        <KpiCard
          icon={<Siren className="h-4.5 w-4.5" />}
          iconCls={ACCENT.tile}
          label={t('electrical.kpi_watch')}
          value={`${watch.length}`}
          unit={`/ ${points.length}`}
          sub={watch.length ? watch.map((p) => pointName(p, isEn)).join(', ') : t('electrical.all_normal')}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Panel
          className="xl:col-span-2"
          title={t(trm.stack ? 'electrical.tr_profile_metric' : 'electrical.tr_profile_metric_lines', { metric: t(`points.el_field.${trm.key}`) })}
          icon={<Activity className="h-4 w-4" />}
          iconCls={ACCENT.text}
          action={
            trOptions.length > 1 && (
              <select
                value={trm.key}
                onChange={(e) => setTrMetric(e.target.value)}
                aria-label={t('electrical.load_metric')}
                className="rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs font-semibold text-gray-700 focus:border-brand-400 focus:outline-none dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
              >
                {trOptions.map((m) => (
                  <option key={m.key} value={m.key}>
                    {t(`points.el_field.${m.key}`)}
                  </option>
                ))}
              </select>
            )
          }
        >
          <div className="mb-1 flex flex-wrap gap-3 text-xs font-semibold sm:text-sm">
            <span className="text-gray-600 dark:text-gray-300">{t('electrical.load_group_now')}: {fmtNum(trChart.now, trm.dp)} {trm.unit}</span>
            <span className="text-error-500">{t('page.reports.charts.max')}: {fmtNum(trChart.max, trm.dp)} {trm.unit}</span>
            <span className="text-blue-500">{t('page.reports.charts.avg')}: {fmtNum(trChart.avg, trm.dp)} {trm.unit}</span>
          </div>
          <Chart key={`${trm.key}-${trm.stack}`} options={areaOptions} series={trChart.series} type="area" height={300} />
        </Panel>
        <Panel title={t('electrical.energy_by_point')} icon={<BarChart3 className="h-4 w-4" />} iconCls={ACCENT.text}>
          <Chart options={barOptions} series={[{ name: 'kWh', data: energyRank.map((x) => Math.round(x.kwh ?? 0)) }]} type="bar" height={300} />
        </Panel>
      </div>

      {EL_GROUPS.map((g) => {
        const pts = points.filter((p) => g.types.includes(p.type as ElectricalType));
        if (pts.length === 0) return null;
        return (
          <section key={g.id} className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-base font-bold text-gray-900 dark:text-white">{t(`points.el_group.${g.id}`)}</h2>
              <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-semibold text-gray-600 dark:bg-gray-800 dark:text-gray-400">
                {pts.length} {t('water_supply.overview.sites_unit')}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
              {pts.map((p) => {
                const st = pointStatus(p, readings[p.id]);
                return <PointCard key={p.id} p={p} r={readings[p.id]} kwhToday={energyOf(p, summary, 'today')} tone={st.tone} statusText={statusText(st.key)} isEn={isEn} />;
              })}
            </div>
          </section>
        );
      })}

      {adding && <PointEditorModal domain="electrical" point={null} onClose={() => setAdding(false)} />}
    </div>
  );
}

function PointCard({ p, r, kwhToday, tone, statusText, isEn }: { p: PointConfig; r: ElectricalReading; kwhToday: number | null; tone: Tone; statusText: string; isEn: boolean }) {
  const { t } = useTranslation();
  return (
    <StatusCard
      frameCls={`bg-white dark:bg-white/[0.03] ${toneFrameCls(tone, { ring: true })}`}
      icon={TYPE_ICON[p.type as ElectricalType]}
      iconCls={ACCENT.tile}
      title={pointName(p, isEn)}
      subtitle={pointLocation(p, isEn)}
      status={{ tone, label: statusText }}
      footer={
        <>
          <span className="flex items-center gap-1 text-[11px] text-gray-400 dark:text-gray-500">
            <Gauge className="h-3 w-3" />
            {p.ratingKva > 0 ? `${p.ratingKva.toLocaleString()} kVA` : isConnected(p) ? <span className="font-mono">{sourceAddress(p)}</span> : t('points.status.not_connected')}
          </span>
          <DetailsLink to={electricalDetailPath(p.id)} />
        </>
      }
    >
      <div className="mt-4 flex items-end justify-between gap-3">
        <div>
          <div className="text-[11px] text-gray-500 dark:text-gray-400">{t('electrical.kpi_power')}</div>
          <div className="text-3xl font-black tabular-nums tracking-tight text-gray-900 dark:text-white">
            {fmtNum(r.kw, 1)}
            <span className="ml-1 text-base font-semibold text-gray-400">kW</span>
          </div>
        </div>
        {r.loadPct !== null && (
          <div className="text-right">
            <div className="text-[11px] text-gray-500 dark:text-gray-400">{t('electrical.kpi_loading')}</div>
            <div className="text-lg font-black tabular-nums text-gray-800 dark:text-gray-100">{fmtNum(r.loadPct, 1)}%</div>
          </div>
        )}
      </div>

      {r.loadPct !== null && (
        <div className="relative mt-2 h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700">
          <div
            className={`h-full rounded-full bg-gradient-to-r transition-all duration-700 ${r.loadPct >= 90 ? 'from-error-500 to-error-400' : r.loadPct >= 80 ? 'from-warning-500 to-warning-400' : 'from-emerald-500 to-teal-400'}`}
            style={{ width: `${Math.min(100, r.loadPct)}%` }}
          />
          <div className="absolute inset-y-0 border-l-2 border-dashed border-warning-500/70" style={{ left: '80%' }} />
        </div>
      )}

      {p.type === 'generator' && (
        <div className="mt-3">
          <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400">
            <span>{t('electrical.gen.fuel')}</span>
            <span className="flex items-center gap-2">
              {r.gen.running !== null && (
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${r.gen.running ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400' : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'}`}>
                  {r.gen.running ? t('electrical.gen.running') : t('electrical.gen.standby')}
                </span>
              )}
              <b className="tabular-nums text-gray-800 dark:text-gray-100">{fmtNum(r.gen.fuelPct, 1)}%</b>
            </span>
          </div>
          <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700">
            <div
              className={`h-full rounded-full transition-all duration-700 ${(r.gen.fuelPct ?? 100) < 15 ? 'bg-error-500' : (r.gen.fuelPct ?? 100) < 30 ? 'bg-warning-500' : 'bg-emerald-500'}`}
              style={{ width: `${Math.min(100, Math.max(0, r.gen.fuelPct ?? 0))}%` }}
            />
          </div>
        </div>
      )}

      <MetricGrid
        className="mt-4"
        items={p.type === 'generator' ? [
          { label: t('electrical.gen.run_hours'), value: r.gen.runHours === null ? '—' : `${fmtNum(r.gen.runHours, 1)} h` },
          { label: t('electrical.gen.battery'), value: r.gen.batteryV === null ? '—' : `${fmtNum(r.gen.batteryV, 1)} V` },
          { label: t('electrical.today_short'), value: kwhToday === null ? '—' : `${Math.round(kwhToday).toLocaleString()} kWh` },
        ] : [
          { label: t('electrical.current_short'), value: r.aAvg === null ? '—' : `${fmtNum(r.aAvg, 0)} A` },
          { label: 'PF', value: fmtNum(r.pf, 2) },
          { label: t('electrical.today_short'), value: kwhToday === null ? '—' : `${Math.round(kwhToday).toLocaleString()} kWh` },
        ]}
      />
    </StatusCard>
  );
}
