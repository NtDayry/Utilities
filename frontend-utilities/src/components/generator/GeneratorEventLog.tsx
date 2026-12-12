import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import dayjs from 'dayjs';
import { Download, History, RefreshCw } from 'lucide-react';
import { Panel, toneBadgeCls, type Tone } from '@/components/common/widgets/StatusWidgets';
import { GEN_MODES } from '@/lib/points/electrical';
import { getGenEvents, type GenEvent } from '@/lib/points/generator';
import { exportCsv } from '@/utils/export/csv';
import { fmtNum } from '@/utils/format';

type Range = '24h' | '7d' | '30d' | 'custom';
const RANGE_MS: Record<Exclude<Range, 'custom'>, number> = { '24h': 86_400_000, '7d': 7 * 86_400_000, '30d': 30 * 86_400_000 };

const KIND_TONE: Record<string, Tone> = {
  start: 'run',
  stop: 'idle',
  alarm_on: 'error',
  alarm_off: 'ok',
  mode: 'idle',
  comm_lost: 'warn',
  comm_restored: 'ok',
  offline_summary: 'warn',
};

/**
 * บันทึกเหตุการณ์ของเครื่องปั่นไฟ (GET /generator/{id}/events) — เก็บแยกจากค่าที่วัดได้ ไม่ปนกราฟ / รายงาน
 * offline_summary = สรุปจากตัวนับในเครื่องว่าช่วงที่ขาดการเชื่อมต่อเครื่องทำงานไปเท่าไร
 */
function GeneratorEventLog({ genId }: { genId: string }) {
  const { t, i18n } = useTranslation();
  const [range, setRange] = useState<Range>('7d');
  const [from, setFrom] = useState(() => dayjs().subtract(7, 'day').format('YYYY-MM-DD'));
  const [to, setTo] = useState(() => dayjs().format('YYYY-MM-DD'));
  const [rows, setRows] = useState<GenEvent[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  const span = useMemo(() => {
    if (range === 'custom') return { start: dayjs(from).startOf('day').toISOString(), stop: dayjs(to).add(1, 'day').startOf('day').toISOString() };
    return { start: new Date(Date.now() - RANGE_MS[range]).toISOString(), stop: undefined };
  }, [range, from, to]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      setRows(await getGenEvents(genId, span.start, span.stop));
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [genId, span]);

  useEffect(() => {
    void load();
  }, [load]);

  const fmtTime = (iso: string) => new Date(iso).toLocaleString(i18n.language?.startsWith('en') ? 'en-GB' : 'th-TH', { dateStyle: 'short', timeStyle: 'medium' });
  const mode = (n: unknown) => (typeof n === 'number' && GEN_MODES[n] ? t(`electrical.gen.mode_${GEN_MODES[n]}`) : '—');

  const detail = (e: GenEvent): string => {
    const d = e.data ?? {};
    const approx = d.approx ? ` · ${t('generator_page.events.approx')}` : '';
    switch (e.kind) {
      case 'start':
      case 'stop':
        return `${t('generator_page.events.mode')}: ${mode(d.mode)}${approx}`;
      case 'alarm_on':
      case 'alarm_off':
        return `${t(`generator_page.events.alarm.${String(d.alarm)}`, { defaultValue: String(d.alarm) })}${approx}`;
      case 'mode':
        return `${mode(d.from)} → ${mode(d.to)}${approx}`;
      case 'comm_lost':
        return d.running ? t('generator_page.events.lost_running') : '';
      case 'comm_restored':
        return t('generator_page.events.offline_for', { dur: durText(Number(d.offlineSec) || 0) });
      case 'offline_summary':
        return t('generator_page.events.summary', {
          from: d.from ? fmtTime(String(d.from)) : '—',
          starts: Number(d.starts) || 0,
          hours: fmtNum(Number(d.runHours) || 0, 2),
          kwh: fmtNum(Number(d.kwh) || 0, 1),
        });
      default:
        return '';
    }
  };

  const durText = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.round((sec % 3600) / 60);
    return h ? t('generator_page.events.dur_hm', { h, m }) : t('generator_page.events.dur_m', { m });
  };

  const exportRows = () =>
    exportCsv(
      rows ?? [],
      [
        { header: t('generator_page.events.col_time'), value: (e) => fmtTime(e.time) },
        { header: t('generator_page.events.col_event'), value: (e) => t(`generator_page.events.kind.${e.kind}`, { defaultValue: e.kind }) },
        { header: t('generator_page.events.col_detail'), value: (e) => detail(e) },
      ],
      'generator_event_log',
    );

  const sel = 'h-9 rounded-lg border border-gray-300 bg-white px-2.5 text-sm text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200';
  return (
    <Panel
      title={t('generator_page.events.title')}
      icon={<History className="h-4 w-4" />}
      action={
        <div className="flex flex-wrap items-center gap-2">
          <select className={sel} value={range} onChange={(e) => setRange(e.target.value as Range)} aria-label={t('generator_page.events.range')}>
            {(['24h', '7d', '30d', 'custom'] as Range[]).map((r) => (
              <option key={r} value={r}>
                {t(`generator_page.events.range_${r}`)}
              </option>
            ))}
          </select>
          {range === 'custom' && (
            <>
              <input type="date" className={sel} value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
              <span className="text-xs text-gray-400">–</span>
              <input type="date" className={sel} value={to} min={from} onChange={(e) => setTo(e.target.value)} />
            </>
          )}
          <button type="button" onClick={() => void load()} disabled={loading} className={`${sel} inline-flex items-center gap-1.5 font-semibold`}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t('generator_page.events.refresh')}
          </button>
          <button type="button" onClick={exportRows} disabled={!rows?.length} className={`${sel} inline-flex items-center gap-1.5 font-semibold disabled:opacity-50`}>
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>
        </div>
      }
    >
      <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">{t('generator_page.events.hint')}</p>
      {error ? (
        <p className="text-sm text-error-600 dark:text-error-400">{t('generator_page.events.load_failed')}</p>
      ) : rows && rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500 dark:border-gray-700">{t('generator_page.events.empty')}</p>
      ) : (
        <div className="custom-scrollbar max-h-[420px] overflow-auto rounded-xl border border-gray-100 dark:border-gray-800">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-gray-50 text-left text-xs text-gray-500 dark:bg-gray-900 dark:text-gray-400">
              <tr>
                <th className="px-3 py-2 font-semibold">{t('generator_page.events.col_time')}</th>
                <th className="px-3 py-2 font-semibold">{t('generator_page.events.col_event')}</th>
                <th className="px-3 py-2 font-semibold">{t('generator_page.events.col_detail')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {(rows ?? []).map((e) => (
                <tr key={e.id} className="align-top">
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums text-gray-600 dark:text-gray-300">{fmtTime(e.time)}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${toneBadgeCls[KIND_TONE[e.kind] ?? 'idle']}`}>{t(`generator_page.events.kind.${e.kind}`, { defaultValue: e.kind })}</span>
                  </td>
                  <td className="px-3 py-2 text-gray-700 dark:text-gray-200">{detail(e)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

export default memo(GeneratorEventLog);
