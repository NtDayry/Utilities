import { useMemo, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { ChevronLeft, ChevronRight, Info, MapPin, Settings, TrendingUp } from 'lucide-react';
import PageMeta from '@/components/common/page/PageMeta';
import PageHero from '@/components/common/page/PageHero';
import { fmtNum } from '@/utils/format';
import BackNav from '@/components/common/navigation/BackNav';
import AreaChart from '@/components/common/charts/AreaChart';
import WwUnitIcon from '@/components/wastewater/WwUnitIcon';
import PointEditorModal from '@/components/points/PointEditorModal';
import { asTone as toTone, Panel, toneBadgeCls, type Tone } from '@/components/common/widgets/StatusWidgets';
import { URL } from '@/api';
import { OBJECTS } from '@/lib/factoryBuildings';
import { useHistory, usePoints, usePointsLatest } from '@/hooks/usePoints';
import { fieldTone, isConnected, pointLocation, pointName } from '@/lib/points/model';
import { enabledFields, isLive, processUnits, rangeOf, unitTone, valueOf, valueText, wwUnitPath } from '@/lib/points/wastewater';
import type { PointConfig, PointField } from '@/types/point.types';
import { useHasPermission } from '@/hooks/usePermission';

const DAY_MS = 86_400_000;

export default function WastewaterUnitDetail() {
  const { unitKey } = useParams();
  const { points, loaded, error } = usePoints('wastewater');
  const unit = points.find((u) => u.id === unitKey);
  if (!unit) return loaded || error ? <Navigate to={URL.WASTEWATER_DASHBOARD} replace /> : null;
  return <UnitView key={unit.id} u={unit} all={points} />;
}

function rangeText(f: PointField, t: TFunction) {
  const r = rangeOf(f);
  if (!r) return '';
  const label = r.kind === 'limit' ? t('wastewater.unit.range_limit') : t('wastewater.unit.range_target');
  if (r.min !== undefined && r.max !== undefined) return `${label} ${r.min}–${r.max}`;
  if (r.max !== undefined) return `${label} ≤ ${r.max}`;
  return `${label} ≥ ${r.min}`;
}

function UnitView({ u, all }: { u: PointConfig; all: PointConfig[] }) {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language === 'en';
  const canEdit = useHasPermission('wastewater:settings');
  const [editing, setEditing] = useState(false);
  const latest = usePointsLatest('wastewater');
  const l = latest[u.id];
  const tone = toTone(unitTone(u, l)) as Tone;
  const statusLabel = (tn: Tone) => (tn === 'error' ? t('wastewater.unit.fault') : tn === 'warn' ? t('wastewater.unit.watch') : t('wastewater.unit.normal'));
  const obj = OBJECTS.find((o) => o.id === u.objectId);
  const note = isEn ? obj?.noteEn : obj?.note;
  const fields = enabledFields(u);
  const name = pointName(u, isEn);
  const fname = (f: PointField) => (isEn && f.nameEn) || f.name || f.key;

  const steps = processUnits(all);
  const idx = steps.findIndex((x) => x.id === u.id);
  const prev = idx > 0 ? steps[idx - 1] : undefined;
  const next = idx >= 0 && idx < steps.length - 1 ? steps[idx + 1] : undefined;

  // กราฟ 24 ชม. (เฉลี่ยทุก 15 นาที) ของค่าที่เลือก "แสดงกราฟ"
  const chartFields = fields.filter((f) => f.chart && f.kind === 'value');
  const series = useMemo(() => chartFields.map((f) => ({ id: u.id, metric: f.key })), [u.id, chartFields.map((f) => f.key).join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data: hist } = useHistory('wastewater', series, '15m', DAY_MS);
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
      <PageMeta title={name} description="Wastewater unit detail" />

      <PageHero
        icon={<WwUnitIcon unit={u.icon} className="h-5 w-5" />}
        gradientCls="from-teal-500 to-brand-500"
        title={name}
        subtitle={
          <span className="flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5" />
            {pointLocation(u, isEn) || '—'}
            {u.stage > 0 && (
              <span>
                · {t('wastewater.unit.stage')} {u.stage}/{steps.length}
              </span>
            )}
          </span>
        }
        actions={
          canEdit && (
            <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-gray-50 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300">
              <Settings className="h-3.5 w-3.5" />
              {t('navbar.wastewater_mqtt')}
            </button>
          )
        }
        footer={
          <>
            <BackNav
              to={URL.WASTEWATER_DASHBOARD}
              label={t('wastewater.unit.back_to_wastewater_overview')}
              crumbs={[{ label: t('navbar.wastewater_dashboard'), to: URL.WASTEWATER_DASHBOARD }, { label: name }]}
              className=""
            />
            <div className="flex flex-wrap items-center gap-2">
              {prev && <StepLink to={wwUnitPath(prev.id)} dir="prev" label={pointName(prev, isEn)} />}
              {next && <StepLink to={wwUnitPath(next.id)} dir="next" label={pointName(next, isEn)} />}
              <span className={`rounded-full px-3 py-1 text-xs font-bold ${toneBadgeCls[tone]}`}>
                {!isConnected(u) ? t('points.status.not_connected') : !isLive(u, l) ? t('points.status.stale') : statusLabel(tone)}
              </span>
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
          return (
            <div
              key={f.key}
              className={`rounded-2xl border bg-white p-4.5 shadow-xs dark:bg-white/[0.03] ${pt === 'error' ? 'border-error-400 dark:border-error-700' : pt === 'warn' ? 'border-warning-300 dark:border-warning-800' : 'border-gray-200 dark:border-gray-800'}`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">{fname(f)}</span>
                {f.kind === 'value' && rangeOf(f) && v !== null && <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${toneBadgeCls[pt]}`}>{statusLabel(pt)}</span>}
              </div>
              {f.kind === 'onoff' ? (
                <div className="mt-2.5">
                  <span className={`rounded-full px-3 py-1 text-sm font-bold ${toneBadgeCls[v ? 'run' : 'idle']}`}>{valueText(f, v)}</span>
                </div>
              ) : (
                <div className="mt-2 text-2xl font-black tabular-nums tracking-tight text-gray-900 dark:text-white">
                  {fmtNum(v, f.dp)}
                  {f.unit && <span className="ml-1 text-sm font-semibold text-gray-400">{f.unit}</span>}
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
                id={`ww-${u.id}-${f.key}`}
                categories={cats}
                series={[{ name: `${fname(f)}${f.unit ? ` (${f.unit})` : ''}`, data: vals as number[] }]}
                height={230}
                avg={avg === null ? undefined : avg.toFixed(f.dp)}
                warningMin={r?.min}
                warningMax={r?.max}
                options={{
                  colors: ['#14b8a6'],
                  xaxis: { type: 'datetime', labels: { datetimeUTC: false, format: 'HH:mm' } },
                  tooltip: { x: { format: 'dd/MM HH:mm' } },
                  noData: { text: t('points.no_history') },
                }}
                label={
                  <div className="flex flex-col gap-1 p-4 pb-0 sm:p-5 sm:pb-0">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-gray-800 dark:text-white/90">
                      <TrendingUp className="h-4 w-4 text-gray-400" />
                      {fname(f)} · {t('wastewater.unit.24_h')}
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
        <Panel title={t('wastewater.unit.about_this_unit')} icon={<Info className="h-4 w-4" />}>
          <p className="text-sm leading-relaxed text-gray-600 dark:text-gray-300">{note}</p>
        </Panel>
      )}

      {editing && <PointEditorModal domain="wastewater" point={u} onClose={() => setEditing(false)} />}
    </div>
  );
}

/** ปุ่มไปหน่วยก่อนหน้า / ถัดไปในกระบวนการ */
function StepLink({ to, dir, label }: { to: string; dir: 'prev' | 'next'; label: string }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs font-semibold text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800">
      {dir === 'prev' && <ChevronLeft className="h-3.5 w-3.5" />}
      {label}
      {dir === 'next' && <ChevronRight className="h-3.5 w-3.5" />}
    </Link>
  );
}
