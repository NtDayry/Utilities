import { Fragment, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import Chart from '../../components/common/charts/ApexChart';
import type { ApexOptions } from 'apexcharts';
import { ArrowDownToLine, ArrowUpFromLine, BarChart3, ChevronRight, LayoutDashboard, Plus, RadioTower, Recycle, TestTube, Waves, Wind } from 'lucide-react';
import { SYSTEM_ACCENT } from '@/lib/systemAccent';

const ACCENT = SYSTEM_ACCENT.wastewater;
import PageMeta from '@/components/common/page/PageMeta';
import PageHero, { HeroButton, HeroLink } from '@/components/common/page/PageHero';
import { fmtNum } from '@/utils/format';
import WwUnitIcon from '@/components/wastewater/WwUnitIcon';
import PointEditorModal from '@/components/points/PointEditorModal';
import { asTone as toTone, DetailsLink, KpiCard, MetricGrid, Panel, StatusCard, toneBadgeCls, toneFrameCls, type Tone } from '@/components/common/widgets/StatusWidgets';
import { useHistory, usePoints, usePointsLatest, usePointsSummary } from '@/hooks/usePoints';
import { URL } from '@/api';
import { fieldTone, isConnected, pointLocation, pointName } from '@/lib/points/model';
import { featuredFields, findField, isLive, orderedUnits, processUnits, unitTone, valueOf, valueText, volumeOf, wwUnitPath } from '@/lib/points/wastewater';
import { useHasPermission } from '@/hooks/usePermission';

const DAY_SPAN = 24 * 3_600_000;

/** ภาพรวมระบบบำบัดน้ำเสีย — ค่าทั้งหมดจากฐานข้อมูล (ค่าล่าสุดที่ backend รับจาก MQTT + ข้อมูลย้อนหลัง) */
export default function WastewaterDashboard() {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language === 'en';
  const canEdit = useHasPermission('wastewater:settings');
  const canReports = useHasPermission('wastewater:reports');
  const [adding, setAdding] = useState(false);
  const { points: units, loaded } = usePoints('wastewater');
  const latest = usePointsLatest('wastewater');
  const summary = usePointsSummary('wastewater');
  const lastAt = Math.max(0, ...Object.values(latest).map((l) => (l.at ? Date.parse(l.at) : 0)));

  const inflow = findField(units, ['inflow']);
  const discharge = findField(units, ['discharge']);
  const doRef = findField(units, ['do']);
  const inToday = volumeOf(units, summary, 'inflow', 'today');
  const inYesterday = volumeOf(units, summary, 'inflow', 'yesterday');
  const outToday = volumeOf(units, summary, 'discharge', 'today');
  const nowText = (ref: ReturnType<typeof findField>) => (ref ? valueText(ref.field, valueOf(latest[ref.unit.id], ref.field.key)) : '—');

  // คุณภาพน้ำทิ้ง: ค่าที่มีค่ามาตรฐาน (limit) ของหน่วยชนิด "น้ำทิ้ง"
  const effUnit = units.find((u) => u.type === 'effluent');
  const effluent = (effUnit?.fields ?? [])
    .filter((f) => f.enabled && f.kind === 'value' && (f.limitMin != null || f.limitMax != null))
    .map((f) => {
      const v = valueOf(latest[effUnit!.id], f.key);
      return { f, v, tone: toTone(fieldTone(f, v)) as Tone };
    });
  const effKnown = effluent.filter((e) => e.v !== null);
  const effFail = effKnown.filter((e) => e.tone === 'error').length;
  const effWarn = effKnown.filter((e) => e.tone === 'warn').length;
  const doV = doRef ? valueOf(latest[doRef.unit.id], 'do') : null;
  const doTone = doRef ? (toTone(fieldTone(doRef.field, doV)) as Tone) : 'idle';

  const flowSeries = useMemo(
    () => [inflow, discharge].filter(Boolean).map((r) => ({ id: r!.unit.id, metric: r!.field.key })),
    [inflow, discharge],
  );
  const { data: hist } = useHistory('wastewater', flowSeries, '15m', DAY_SPAN);
  const chartSeries = useMemo(() => {
    if (!hist) return [];
    const ts = hist.buckets.map((b) => Date.parse(b));
    return hist.series.map((s) => ({
      name: s.metric === 'inflow' ? t('wastewater.dashboard.inflow') : t('wastewater.dashboard.discharge'),
      data: s.avg.map((v, i) => [ts[i], v === null ? null : Number(v.toFixed(2))] as [number, number | null]),
    }));
  }, [hist, t]);

  const chartOptions: ApexOptions = {
    chart: { type: 'area', toolbar: { show: false }, fontFamily: 'inherit', animations: { enabled: false } },
    colors: ['#f59e0b', '#14b8a6'],
    dataLabels: { enabled: false },
    stroke: { curve: 'smooth', width: 2 },
    fill: { type: 'gradient', gradient: { opacityFrom: 0.35, opacityTo: 0.03 } },
    xaxis: { type: 'datetime', labels: { datetimeUTC: false, format: 'HH:mm', style: { colors: '#9ca3af' } } },
    yaxis: { labels: { style: { colors: '#9ca3af' }, formatter: (v) => fmtNum(v, 1) } },
    legend: { position: 'top', horizontalAlign: 'left', labels: { colors: '#9ca3af' } },
    grid: { borderColor: 'rgba(148,163,184,0.2)' },
    noData: { text: t('points.no_history') },
    tooltip: { x: { format: 'dd/MM HH:mm' }, y: { formatter: (v) => `${fmtNum(v, 2)} m³/h` } },
  };

  const tones = Object.fromEntries(units.map((u) => [u.id, unitTone(u, latest[u.id])]));
  const attention = units.filter((u) => tones[u.id] === 'warn' || tones[u.id] === 'error');
  const statusLabel = (u: (typeof units)[number], tone: Tone) =>
    !isConnected(u) ? t('points.status.not_connected') : !isLive(u, latest[u.id]) ? t('points.status.stale') : tone === 'error' ? t('wastewater.dashboard.fault') : tone === 'warn' ? t('wastewater.dashboard.watch') : t('wastewater.dashboard.normal');
  const vol = (v: number | null) => (v === null ? '—' : fmtNum(v, 1));

  return (
    <div className="space-y-6 pb-12">
      <PageMeta title={t('wastewater.dashboard_title')} description="Wastewater treatment overview" />

      <PageHero
        icon={<LayoutDashboard className="h-5 w-5" />}
        gradientCls="from-teal-500 to-brand-500"
        title={t('wastewater.dashboard_title')}
        subtitle={
          <>
            {t('points.ww_subtitle', { count: units.length })} · {t('water_supply.last_updated')}:{' '}
            <span className="font-medium text-gray-700 dark:text-gray-200">{lastAt ? new Date(lastAt).toLocaleTimeString() : '—'}</span>
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canReports && (
              <HeroLink to={URL.WASTEWATER_REPORTS} icon={<BarChart3 className="h-3.5 w-3.5" />}>
                {t('navbar.wastewater_reports')}
              </HeroLink>
            )}
            {canEdit && (
              <HeroLink to={URL.WASTEWATER_MQTT} icon={<RadioTower className="h-3.5 w-3.5" />}>
                {t('navbar.wastewater_mqtt')}
              </HeroLink>
            )}
            {canEdit && (
              <HeroButton icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setAdding(true)}>
                {t('points.add_wastewater')}
              </HeroButton>
            )}
          </div>
        }
      />

      {loaded && units.length === 0 && <p className="rounded-xl border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500 dark:border-gray-700">{t('points.empty')}</p>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          icon={<ArrowDownToLine className="h-4.5 w-4.5" />}
          iconCls={ACCENT.tile}
          label={t('wastewater.dashboard.inflow_today')}
          value={vol(inToday)}
          unit="m³"
          sub={`${t('wastewater.dashboard.yesterday')}: ${vol(inYesterday)} m³ · ${t('wastewater.dashboard.now')} ${nowText(inflow)}`}
        />
        <KpiCard
          icon={<ArrowUpFromLine className="h-4.5 w-4.5" />}
          iconCls={ACCENT.tile}
          label={t('wastewater.dashboard.discharged_today')}
          value={vol(outToday)}
          unit="m³"
          sub={`${t('wastewater.dashboard.now')} ${nowText(discharge)}`}
        />
        <KpiCard
          icon={<TestTube className="h-4.5 w-4.5" />}
          iconCls={ACCENT.tile}
          label={t('wastewater.dashboard.effluent_compliance')}
          value={effKnown.length ? `${effKnown.length - effFail}` : '—'}
          unit={`/ ${effluent.length}`}
          sub={!effKnown.length ? t('points.no_data_short') : effFail ? t('wastewater.dashboard.parameter_s_over_limit') : effWarn ? t('wastewater.dashboard.near_limit_80') : t('wastewater.dashboard.all_parameters_pass')}
        />
        <KpiCard
          icon={<Wind className="h-4.5 w-4.5" />}
          iconCls={ACCENT.tile}
          label={t('wastewater.dashboard.aeration_do')}
          value={fmtNum(doV, 2)}
          unit="mg/L"
          sub={doRef && (doRef.field.normalMin != null || doRef.field.normalMax != null) ? `${t('wastewater.dashboard.target')} ${doRef.field.normalMin ?? ''}–${doRef.field.normalMax ?? ''} mg/L` : ''}
          badge={doV !== null ? <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${toneBadgeCls[doTone]}`}>{doTone === 'error' ? t('wastewater.dashboard.fault') : doTone === 'warn' ? t('wastewater.dashboard.watch') : t('wastewater.dashboard.normal')}</span> : undefined}
        />
      </div>

      {processUnits(units).length > 0 && (
        <Panel title={t('wastewater.dashboard.treatment_process')} icon={<Recycle className="h-4 w-4" />} iconCls={ACCENT.text}>
          <div className="flex items-stretch overflow-x-auto custom-scrollbar pb-1">
            {processUnits(units).map((u, i) => {
              const tone = toTone(tones[u.id]) as Tone;
              const f = featuredFields(u)[0];
              return (
                <Fragment key={u.id}>
                  {i > 0 && (
                    <div className="flex items-center px-1">
                      <div className="h-1.5 w-6 animate-pulse rounded-full bg-gradient-to-r from-amber-400 to-teal-400 lg:w-10" />
                      <ChevronRight className="-ml-1 h-4 w-4 text-teal-400" />
                    </div>
                  )}
                  <Link
                    to={wwUnitPath(u.id)}
                    className={`group flex min-w-[130px] flex-1 flex-col items-center gap-1.5 rounded-xl border p-3 text-center transition hover:border-brand-300 hover:bg-brand-50/40 dark:hover:border-brand-800 dark:hover:bg-brand-500/5 ${
                      tone === 'error' ? 'border-error-300 dark:border-error-800' : tone === 'warn' ? 'border-warning-300 dark:border-warning-800' : 'border-gray-200 dark:border-gray-700'
                    }`}
                  >
                    <div className={`flex h-10 w-10 items-center justify-center rounded-xl shadow-xs ${ACCENT.tile}`}>
                      <WwUnitIcon unit={u.icon} />
                    </div>
                    <div className="text-[11px] font-bold leading-tight text-gray-800 dark:text-gray-100">{pointName(u, isEn)}</div>
                    <div className="text-sm font-black tabular-nums text-gray-900 dark:text-white">{f ? valueText(f, valueOf(latest[u.id], f.key)) : '—'}</div>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${toneBadgeCls[tone]}`}>{statusLabel(u, tone)}</span>
                  </Link>
                </Fragment>
              );
            })}
          </div>
        </Panel>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        <Panel className="xl:col-span-2" title={t('wastewater.dashboard.inflow_vs_discharge_24_h')} icon={<Waves className="h-4 w-4" />} iconCls={ACCENT.text}>
          <Chart options={chartOptions} series={chartSeries} type="area" height={290} />
        </Panel>
        <Panel
          title={t('wastewater.dashboard.effluent_quality')}
          icon={<TestTube className="h-4 w-4" />}
          iconCls={ACCENT.text}
          action={
            effUnit && (
              <Link to={wwUnitPath(effUnit.id)} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400">
                {t('water_supply.overview.view_details_short')}
                <ChevronRight className="h-3.5 w-3.5" />
              </Link>
            )
          }
        >
          {effluent.length === 0 ? (
            <p className="text-sm text-gray-400">{t('points.no_effluent')}</p>
          ) : (
            <div className="space-y-3.5">
              {effluent.map(({ f, v, tone }) => {
                const max = f.limitMax ?? (f.limitMin != null ? f.limitMin * 2 : 1);
                const isPh = f.key === 'ph';
                const pct = v === null ? 0 : isPh ? (v / 14) * 100 : (v / max) * 100;
                return (
                  <div key={f.key}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-gray-700 dark:text-gray-200">{(isEn && f.nameEn) || f.name || f.key}</span>
                      <span className="tabular-nums text-gray-500 dark:text-gray-400">
                        <b className="text-gray-900 dark:text-white">{fmtNum(v, f.dp)}</b> {f.unit} · {f.limitMin != null ? `${f.limitMin}–${f.limitMax ?? ''}` : `≤ ${f.limitMax}`}
                      </span>
                    </div>
                    <div className="relative mt-1.5 h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700">
                      <div className={`h-full rounded-full transition-all duration-700 ${tone === 'error' ? 'bg-error-500' : tone === 'warn' ? 'bg-warning-500' : v === null ? 'bg-gray-300' : 'bg-emerald-500'}`} style={{ width: `${Math.min(100, Math.max(2, pct))}%` }} />
                      {isPh &&
                        [f.limitMin, f.limitMax].map((x, i) => (x != null ? <div key={i} className="absolute inset-y-0 border-l-2 border-error-500/70" style={{ left: `${(x / 14) * 100}%` }} /> : null))}
                    </div>
                  </div>
                );
              })}
              <p className="border-t border-gray-100 pt-2.5 text-[11px] leading-relaxed text-gray-400 dark:border-gray-700 dark:text-gray-500">{t('wastewater.dashboard.limits_ministry_of_industry_effluent_sta')}</p>
            </div>
          )}
        </Panel>
      </div>

      <section className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-base font-bold text-gray-900 dark:text-white">{t('wastewater.dashboard.treatment_units_equipment')}</h2>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${attention.length ? toneBadgeCls.warn : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'}`}>
            {attention.length ? `${t('wastewater.dashboard.watch')} ${attention.length}` : t('wastewater.dashboard.all_normal')} · {units.length} {t('water_supply.overview.sites_unit')}
          </span>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {orderedUnits(units).map((u) => {
            const tone = toTone(tones[u.id]) as Tone;
            return (
              <StatusCard
                key={u.id}
                frameCls={`bg-white dark:bg-white/[0.03] ${toneFrameCls(tone)}`}
                icon={<WwUnitIcon unit={u.icon} />}
                iconCls={ACCENT.tile}
                title={pointName(u, isEn)}
                subtitle={
                  <>
                    {u.stage > 0 ? `${t('wastewater.dashboard.stage')} ${u.stage} · ` : ''}
                    {pointLocation(u, isEn)}
                  </>
                }
                status={{ tone, label: statusLabel(u, tone) }}
                footerCls="mt-auto flex justify-end border-t border-gray-100 pt-3.5 dark:border-gray-700"
                footer={<DetailsLink to={wwUnitPath(u.id)} />}
              >
                <MetricGrid
                  size="md"
                  items={featuredFields(u).map((f) => {
                    const v = valueOf(latest[u.id], f.key);
                    const pt = fieldTone(f, v);
                    return {
                      label: (isEn && f.nameEn) || f.name || f.key,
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

      {adding && <PointEditorModal domain="wastewater" point={null} onClose={() => setAdding(false)} />}
    </div>
  );
}
