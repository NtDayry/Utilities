import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CalendarClock, Clock, Lock, RefreshCw } from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import useSwalAlert from '@/hooks/useSwalAlert';
import {
  ioLabel,
  nextEvent,
  sendChillerPumpAction,
  seqInfo,
  type PumpAction,
  type PumpSchedule,
  type PumpView,
  type SchedSlot,
} from '@/lib/chillerPumps';

/**
 * ตั้งเวลาเปิด/ปิดชิลเลอร์ — ตารางและนาฬิกาอยู่ใน PLC ; PLC สั่งชิลเลอร์ผ่านเอาต์พุตหน้าสัมผัสแห้ง (ตาม I/O map, ตั้งต้น Y5) เอง
 * backend: services/chiller_pumps.py (action schedule / clock_sync, sync นาฬิกาอัตโนมัติ)
 */
/** ลำดับแสดง จ → อา (bit: อา. = 0 … ส. = 6) */
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

const pad2 = (n: number) => String(n).padStart(2, '0');
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);

/** เวลา 24 ชม. (HH:MM) ไม่ขึ้นกับภาษาเครื่อง — นาทีทีละ 5 (ค่าเดิมที่ไม่ลงตัว 5 ยังเลือกค้างไว้ได้) */
function TimeSel({ value, disabled, onChange }: { value: number; disabled?: boolean; onChange: (hhmm: number) => void }) {
  const h = Math.floor(value / 100);
  const m = value % 100;
  const mins = MINUTES.includes(m) ? MINUTES : [...MINUTES, m].sort((a, b) => a - b);
  const cls =
    'appearance-none bg-transparent px-1.5 py-1 text-center font-mono text-sm text-gray-900 outline-none disabled:cursor-not-allowed dark:text-white';
  return (
    <span className="inline-flex items-center rounded-md border border-gray-300 bg-white focus-within:border-cyan-500 dark:border-gray-700 dark:bg-gray-900">
      <select aria-label="HH" value={h} disabled={disabled} onChange={(e) => onChange(Number(e.target.value) * 100 + m)} className={cls}>
        {HOURS.map((x) => (
          <option key={x} value={x}>
            {pad2(x)}
          </option>
        ))}
      </select>
      <span className="font-mono text-sm text-gray-400">:</span>
      <select aria-label="MM" value={m} disabled={disabled} onChange={(e) => onChange(h * 100 + Number(e.target.value))} className={cls}>
        {mins.map((x) => (
          <option key={x} value={x}>
            {pad2(x)}
          </option>
        ))}
      </select>
    </span>
  );
}

/** ช่วงที่เปิดสวิตช์แต่ PLC จะข้าม (ไม่ได้เลือกวัน / เวลาเปิด = ปิด) → แสดงว่าไม่ใช้งาน (ไม่ใช่ข้อผิดพลาด) */
/** ปุ่มลัดเลือกวัน (bit0 = อา. … bit6 = ส.) */
const DAY_PRESETS = [
  { key: 'all', mask: 127 },
  { key: 'weekday', mask: 62 },
  { key: 'weekend', mask: 65 },
] as const;
const slotUnused = (sl: SchedSlot): 'no_days' | 'same' | null => (!sl.enabled ? null : !sl.days ? 'no_days' : sl.on === sl.off ? 'same' : null);

function Switch({ on, disabled, label, onClick }: { on: boolean; disabled?: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${on ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-gray-600'}`}
    >
      <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : 'translate-x-0.5'}`} />
    </button>
  );
}

const Chip = ({ children }: { children: React.ReactNode }) => (
  <span className="inline-flex h-[18px] items-center rounded border border-gray-300 bg-gray-50 px-1 font-mono text-[11px] leading-none text-gray-600 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300">
    {children}
  </span>
);

export default function ChillerScheduleModal({
  pointId,
  view: v,
  canControl,
  onClose,
  onSaved,
}: {
  pointId: string;
  view: PumpView;
  canControl: boolean;
  onClose: () => void;
  onSaved: (v: PumpView) => void;
}) {
  const { t } = useTranslation();
  const swal = useSwalAlert();
  const [f, setF] = useState<PumpSchedule | null>(null);
  const [busy, setBusy] = useState(false);
  const showTags = typeof window === 'undefined' || window.localStorage.getItem('chillerPumps.showTags') !== '0';

  const saved = v.config.schedule;
  const draft = f ?? saved;
  const dirty = !!f && JSON.stringify(f) !== JSON.stringify(saved);
  const next = useMemo(() => (saved ? nextEvent(saved) : null), [saved]);

  const plc = v.state.plc;
  const seq = seqInfo(v);
  const stopRule = t(`chiller_pumps.sch.stop_rule${seq.mode}`, { b: seq.stopSec });
  /** เอาต์พุตสั่งชิลเลอร์ตาม I/O map (อ่านกลับจาก PLC ; ยังไม่ได้อ่าน = ค่าที่ตั้งไว้) */
  const yChiller = ioLabel('Y', (plc?.io ?? v.config.ioMap).out.chiller);
  const yName = yChiller || t('chiller_pumps.sch.y_none');
  const dry = !v.writesActive;
  const local = plc?.remote === false;
  const lock = !canControl || busy || local;
  const alarm10 = !!plc?.alarm && (plc.alarm & (1 << 10)) !== 0;
  const unused = draft.slots.map(slotUnused);
  const days: string[] = t('chiller_pumps.sch.days').split(',');
  const daysShort: string[] = t('chiller_pumps.sch.days_short').split(',');
  const set = (patch: Partial<PumpSchedule>) => setF({ ...draft, ...patch });
  const setSlot = (i: number, patch: Partial<SchedSlot>) => set({ slots: draft.slots.map((s, j) => (j === i ? { ...s, ...patch } : s)) });

  const send = async (a: PumpAction, key: string) => {
    const ok = await swal.confirm({
      title: t(`chiller_pumps.confirm.${key}.title`),
      message: `${t(`chiller_pumps.confirm.${key}.text`, { y: yName })}${dry ? `\n\n${t('chiller_pumps.dry_note')}` : ''}`,
    });
    if (!ok.isConfirmed) return;
    setBusy(true);
    try {
      onSaved(await sendChillerPumpAction(pointId, a));
      if (a.action === 'schedule') setF(null);
      swal.Toast({ title: dry ? t('chiller_pumps.toast_dry') : t('chiller_pumps.toast_sent') });
    } catch (e) {
      const reason = (e as { response?: { data?: { detail?: { reason?: string } } } }).response?.data?.detail?.reason ?? 'failed';
      swal.error({ title: t('chiller_pumps.sch.title'), message: t(`chiller_pumps.blocked.${reason}`, { defaultValue: reason }) });
    } finally {
      setBusy(false);
    }
  };

  const drift = plc?.clockDrift;
  const clockBadge =
    drift == null
      ? { cls: 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400', txt: t('chiller_pumps.sch.clock_none') }
      : Math.abs(drift) <= 30
        ? { cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300', txt: t('chiller_pumps.sch.clock_ok') }
        : { cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300', txt: t('chiller_pumps.sch.clock_drift', { s: drift }) };
  const pc = plc?.clock ? new Date(plc.clock) : null;
  const sch = plc?.sched;
  const tile = 'rounded-lg border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-900';
  const tileHead = 'mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400';

  return (
    <Modal isOpen onClose={busy ? () => undefined : onClose} size="5xl">
      <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
        {/* หัว (ไม่เลื่อน) — เว้นขวาให้ปุ่มปิด (X) ของ Modal */}
        <div className="shrink-0 border-b border-gray-200 dark:border-gray-800">
          <div className="flex items-center gap-3 py-4 pl-6 pr-20 sm:pr-24">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cyan-50 text-cyan-600 dark:bg-cyan-500/10 dark:text-cyan-300">
              <CalendarClock className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-lg font-bold text-gray-900 dark:text-white">{t('chiller_pumps.sch.title')}</h3>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{t('chiller_pumps.sch.hint', { y: yName })}</p>
            </div>
          </div>
          {/* แถวที่ 2: สวิตช์ใช้ตารางเวลา */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-gray-100 bg-white px-6 py-2.5 dark:border-gray-800/70 dark:bg-transparent">
            <Switch on={draft.enabled} disabled={lock} label={t('chiller_pumps.sch.enable')} onClick={() => set({ enabled: !draft.enabled })} />
            <span className="text-sm font-semibold text-gray-800 dark:text-gray-100">{t('chiller_pumps.sch.enable')}</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${draft.enabled ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400'}`}
            >
              {draft.enabled ? 'ON' : 'OFF'}
            </span>
            {showTags && (
              <span className="ml-auto flex items-center gap-1">
                {yChiller && <Chip>{yChiller}</Chip>}
                <Chip>D114</Chip>
              </span>
            )}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto bg-gray-50 px-6 py-4 dark:bg-black/10">
          {local && (
            <div className="mb-3 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
              <Lock className="h-4 w-4 shrink-0" />
              {t('chiller_pumps.sch.local')}
            </div>
          )}
          {alarm10 && (
            <div className="mb-3 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {t('chiller_pumps.plc_alarms.b10')}
            </div>
          )}

          {/* นาฬิกา / สถานะ / ถัดไป */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className={tile}>
              <div className={tileHead}>{t('chiller_pumps.sch.clock')}</div>
              <div className="flex flex-wrap items-center gap-2">
                <Clock className="h-4 w-4 text-gray-400" />
                <span className="font-mono text-lg font-bold text-gray-900 dark:text-white">
                  {pc ? pc.toLocaleTimeString('th-TH', { hour12: false }) : '—'}
                </span>
                {pc && (
                  <span className="text-xs text-gray-500 dark:text-gray-400">{`${daysShort[pc.getDay()]} ${pc.getDate()}/${pc.getMonth() + 1}`}</span>
                )}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className={`rounded-md px-2 py-0.5 text-xs font-bold ${clockBadge.cls}`}>{clockBadge.txt}</span>
                {canControl && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void send({ action: 'clock_sync' }, 'clock_sync')}
                    className="inline-flex items-center gap-1 rounded-md border border-gray-300 px-2 py-0.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-white/5"
                  >
                    <RefreshCw className="h-3 w-3" />
                    {t('chiller_pumps.sch.clock_sync')}
                  </button>
                )}
              </div>
              {plc?.clockSyncAt && (
                <div className="mt-1 text-[11px] text-gray-400">
                  {t('chiller_pumps.sch.clock_last', { at: new Date(plc.clockSyncAt).toLocaleString('th-TH', { hour12: false }) })}
                  {plc.clockSyncWhy ? ` — ${plc.clockSyncWhy}` : ''}
                </div>
              )}
            </div>
            <div className={tile}>
              <div className={tileHead}>{t('chiller_pumps.sch.status')}</div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-md px-2 py-0.5 text-sm font-bold ${sch?.demand ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'}`}
                >
                  {sch?.demand == null ? '—' : sch.demand ? t('chiller_pumps.sch.demand_on') : t('chiller_pumps.sch.demand_off')}
                </span>
                {!!sch?.slot && <span className="text-xs text-gray-500 dark:text-gray-400">{t('chiller_pumps.sch.slot_n', { n: sch.slot })}</span>}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
                <span className="inline-flex items-center gap-1">
                  <span className={`h-2.5 w-2.5 rounded-full ${sch?.out ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-gray-600'}`} />
                  {t('chiller_pumps.sch.out', { y: yName })} {sch?.out == null ? '—' : sch.out ? 'ON' : 'OFF'}
                </span>
                <span className="text-gray-500 dark:text-gray-400">{stopRule}</span>
              </div>
            </div>
            <div className={tile}>
              <div className={tileHead}>{t('chiller_pumps.sch.next')}</div>
              {next ? (
                <div
                  className={`text-lg font-bold ${next.kind === 'on' ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-800 dark:text-gray-100'}`}
                >
                  {t(next.kind === 'on' ? 'chiller_pumps.sch.next_on' : 'chiller_pumps.sch.next_off', {
                    d: daysShort[next.at.getDay()],
                    t: `${String(next.at.getHours()).padStart(2, '0')}:${String(next.at.getMinutes()).padStart(2, '0')}`,
                  })}
                </div>
              ) : (
                <div className="text-sm text-gray-500 dark:text-gray-400">{t('chiller_pumps.sch.next_none')}</div>
              )}
            </div>
          </div>

          {/* ช่วงเวลา 10 ช่วง */}
          <div className={`mt-4 space-y-2 ${draft.enabled ? '' : 'opacity-60'}`}>
            {draft.slots.map((sl, i) => {
              const e = unused[i];
              return (
                <div
                  key={i}
                  className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border px-3 py-1.5 border-gray-200 dark:border-gray-700 ${sl.enabled && !e ? 'bg-white dark:bg-gray-900' : 'bg-gray-50 dark:bg-white/[0.02]'}`}
                >
                  <div className="flex w-[6.5rem] items-center gap-2">
                    <Switch
                      on={sl.enabled}
                      disabled={lock}
                      label={t('chiller_pumps.sch.slot_n', { n: i + 1 })}
                      onClick={() => setSlot(i, { enabled: !sl.enabled })}
                    />
                    <span className="text-sm font-semibold text-gray-700 dark:text-gray-200">{t('chiller_pumps.sch.slot_n', { n: i + 1 })}</span>
                  </div>
                  <div className={`flex flex-wrap items-center gap-1 ${sl.enabled ? '' : 'opacity-50'}`}>
                    {/* ทางลัด: ทุกวัน / จ–ศ / ส–อา — กดซ้ำตอนเลือกครบชุดนั้นอยู่ = ล้าง */}
                    {DAY_PRESETS.map((pr) => {
                      const on = sl.days === pr.mask;
                      return (
                        <button
                          key={pr.key}
                          type="button"
                          disabled={lock}
                          aria-pressed={on}
                          onClick={() => setSlot(i, { days: on ? 0 : pr.mask })}
                          className={`h-8 whitespace-nowrap rounded-full border px-2.5 text-xs font-bold transition-colors disabled:cursor-not-allowed ${on ? 'border-cyan-600 bg-cyan-600 text-white' : 'border-cyan-300 text-cyan-700 hover:bg-cyan-50 dark:border-cyan-700 dark:text-cyan-300 dark:hover:bg-cyan-500/10'}`}
                        >
                          {t(`chiller_pumps.sch.preset_${pr.key}`)}
                        </button>
                      );
                    })}
                    <span className="mx-0.5 h-5 w-px bg-gray-200 dark:bg-gray-700" aria-hidden />
                    {DAY_ORDER.map((d) => {
                      const on = (sl.days & (1 << d)) !== 0;
                      return (
                        <button
                          key={d}
                          type="button"
                          disabled={lock}
                          aria-pressed={on}
                          onClick={() => setSlot(i, { days: sl.days ^ (1 << d) })}
                          className={`h-8 min-w-[2.25rem] rounded-md border px-1.5 text-xs font-bold transition-colors disabled:cursor-not-allowed ${on ? 'border-cyan-500 bg-cyan-500 text-white' : 'border-gray-300 text-gray-500 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-400 dark:hover:bg-white/5'}`}
                        >
                          {days[d]}
                        </button>
                      );
                    })}
                  </div>
                  <div className={`flex items-center gap-2 ${sl.enabled ? '' : 'opacity-50'}`}>
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      {t('chiller_pumps.sch.on')}
                      <TimeSel value={sl.on} disabled={lock} onChange={(x) => setSlot(i, { on: x })} />
                    </label>
                    <span className="text-gray-300 dark:text-gray-600">→</span>
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300">
                      {t('chiller_pumps.sch.off')}
                      <TimeSel value={sl.off} disabled={lock} onChange={(x) => setSlot(i, { off: x })} />
                    </label>
                  </div>
                  <div className="text-[11px]">
                    {e ? (
                      <span className="rounded bg-gray-100 px-1.5 py-0.5 font-semibold text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                        {t('chiller_pumps.sch.unused')} · {t(`chiller_pumps.sch.${e}`)}
                      </span>
                    ) : (
                      sl.enabled &&
                      sl.off < sl.on && (
                        <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300">
                          {t('chiller_pumps.sch.overnight')}
                        </span>
                      )
                    )}
                  </div>
                  {showTags && (
                    <span className="ml-auto">
                      <Chip>D{130 + i * 4}</Chip>
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* ปั๊มเดินต่อหลังตารางสั่งปิด (PLC ตั้งค่าเริ่มต้น 5 เอง — เว็บเขียนเฉพาะตอนบันทึก) */}
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 bg-white px-3 py-2 dark:border-gray-700 dark:bg-gray-900">
            <span className="text-sm font-semibold text-gray-700 dark:text-gray-200">{t('chiller_pumps.sch.runon')}</span>
            <div className="flex w-28 overflow-hidden rounded-lg border border-gray-300 bg-white focus-within:border-cyan-500 dark:border-gray-700 dark:bg-gray-900">
              <input
                type="number"
                min={0}
                max={30}
                value={draft.runOnMin}
                disabled={lock}
                onChange={(ev) => set({ runOnMin: Math.max(0, Math.min(30, Number(ev.target.value) || 0)) })}
                className="w-full min-w-0 bg-transparent px-2 py-1.5 text-sm text-gray-900 outline-none disabled:opacity-60 dark:text-white"
              />
              <span className="flex items-center border-l border-gray-300 bg-gray-50 px-2 text-xs text-gray-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400">
                {t('chiller_pumps.sch.u_min')}
              </span>
            </div>
            {showTags && <Chip>D124</Chip>}
            <span className="text-xs text-gray-500 dark:text-gray-400">
              {t('chiller_pumps.sch.runon_hint')} · {stopRule}
            </span>
          </div>
        </div>
        {/* ท้าย (ไม่เลื่อน) */}
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-gray-200 px-6 py-3 dark:border-gray-800">
          {dirty && <span className="mr-auto text-xs font-semibold text-amber-600 dark:text-amber-400">{t('chiller_pumps.sch.unsaved')}</span>}
          {dirty && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setF(null)}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 dark:border-gray-700 dark:text-gray-200"
            >
              {t('chiller_pumps.sch.reset')}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 dark:border-gray-700 dark:text-gray-200"
          >
            {t('chiller_pumps.sch.close')}
          </button>
          <button
            type="button"
            disabled={lock || !dirty}
            title={local ? t('chiller_pumps.sch.local') : undefined}
            onClick={() => void send({ action: 'schedule', schedule: draft }, 'schedule')}
            className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-bold text-white hover:bg-brand-600 disabled:opacity-50"
          >
            {t('chiller_pumps.sch.save')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
