import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  CalendarClock,
  ArrowLeftRight,
  ChevronDown,
  Cable,
  Cpu,
  Droplets,
  Hand,
  Info,
  Play,
  PlugZap,
  Settings2,
  Square,
  Table2,
  Tag,
  Timer,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { Panel } from '@/components/common/widgets/StatusWidgets';
import { Modal } from '@/components/ui/modal';
import ChillerScheduleModal from '@/components/chiller/ChillerSchedule';
import SeqLines from '@/components/chiller/SeqLines';
import useSwalAlert from '@/hooks/useSwalAlert';
import {
  PLC_SIGNALS,
  IO_DEFAULT,
  IO_IN,
  IO_OUT,
  ioLabel,
  ioReadOk,
  type ChillerRelay,
  type IoInKey,
  type IoMap,
  type IoOutKey,
  getChillerPumps,
  nextEvent,
  seqInfo,
  PLC_TEMPLATES,
  plcDefaultMap,
  plcName,
  plcParse,
  plcTemplate,
  type PlcModel,
  type PlcTemplate,
  putChillerPumpsConfig,
  pumpMode,
  sendChillerPumpAction,
  testChillerPlc,
  type PlcTestResult,
  type PlcArea,
  type PumpAction,
  type PumpConfig,
  type PumpView,
} from '@/lib/chillerPumps';

/** D201 รหัสขั้นตอนของโปรแกรม PLC */
const PLC_STEPS = [0, 10, 20, 21, 30, 40, 41, 50, 90];
/** D202 สัญญาณเตือนแบบ bit → รายการ bit ที่ตั้งอยู่ */
const alarmBits = (v: number) => Array.from({ length: 16 }, (_, i) => i).filter((i) => (v >> i) & 1);

/**
 * ระบบปั๊มน้ำเย็น (CHP-1 / CHP-2 + วาล์ว MV-CH-1..3) — หน้าตาเหมือนตู้ควบคุมจริง ; PLC เป็นตัวทำลำดับ/interlock (เลือกรุ่นจาก template)
 *  - AUTO: PLC ทำตามชิลเลอร์ ON/OFF เอง (D201 = ขั้นตอนปัจจุบัน)
 *  - MANUAL: START / STOP ปั๊มทีละตัว (PLC ตรวจ interlock)
 *  - ตอนนี้ dry-run บังคับที่ backend (REAL_WRITES_ALLOWED) → ไม่มีคำสั่งออกไปที่ PLC ; แสดงป้ายเตือนชัดเจน
 */
const POLL_MS = 2000;
/** สีของปั๊มหลักบนแถบเวลาเดิน */
const DUTY_BG: Record<1 | 2, string> = { 1: 'bg-cyan-500', 2: 'bg-indigo-500' };
const DUTY_TXT: Record<1 | 2, string> = { 1: 'text-cyan-700 dark:text-cyan-300', 2: 'text-indigo-700 dark:text-indigo-300' };
/** นาที → "X ชม. Y นาที" */
const hm = (min: number, t: (k: string, o?: Record<string, unknown>) => string) =>
  t('chiller_pumps.hm', { h: Math.floor(min / 60), m: Math.floor(min % 60) });

/** ป้าย I/O แบบป้ายเลขที่ตู้ (X0 / Y1 / D104 / DI4 / CH1) */
function IoTag({ tag, sub, neg }: { tag?: string; sub?: string; neg?: boolean }) {
  if (!tag && !sub) return null;
  return (
    <span className="inline-flex h-[18px] items-center gap-1 rounded border border-gray-300 bg-gray-50 px-1 font-mono text-[11px] leading-none text-gray-600 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300">
      {neg ? (
        <span className="overline" title={`NOT ${tag}`}>
          {tag}
        </span>
      ) : (
        tag
      )}
      {sub && <span className="text-[10px] text-gray-400 dark:text-gray-500">{sub}</span>}
    </span>
  );
}
/** ป้าย I/O ของโปรแกรม PLC (chp_pump_program) — ตัวเครื่องจริงไม่ได้อยู่ในตาราง Modbus */
const TAGS_KEY = 'chillerPumps.showTags';
const SWAP_LAST_KEY = 'chillerPumps.swapLastHours';

function Lamp({
  on,
  color,
  label,
  tag,
  neg,
}: {
  on: boolean | null | undefined;
  color: 'green' | 'red' | 'amber';
  label: string;
  tag?: string;
  neg?: boolean;
}) {
  // ไฟแบบเรียบ (flat): วงกลมสีทึบ + ขอบบาง ไม่มีเงา/ไล่สี ; ดับ = เทาอ่อน
  const lit = { green: 'bg-emerald-500 ring-emerald-500/30', red: 'bg-red-500 ring-red-500/30', amber: 'bg-amber-400 ring-amber-400/30' }[color];
  const txt = { green: 'text-emerald-600 dark:text-emerald-400', red: 'text-red-600 dark:text-red-400', amber: 'text-amber-600 dark:text-amber-400' }[
    color
  ];
  return (
    <div className="flex w-14 flex-col items-center gap-2">
      <span className={`h-12 w-12 rounded-full ring-4 ${on ? lit : 'bg-gray-200 ring-gray-100 dark:bg-gray-700 dark:ring-gray-800'}`} />
      <span className={`text-sm font-bold ${on ? txt : 'text-gray-400 dark:text-gray-500'}`}>{label}</span>
      <IoTag tag={tag} neg={neg} />
    </div>
  );
}

/** การ์ดย่อย: สลับปั๊มหลักอัตโนมัติตามชั่วโมงเดิน */
function SwapCard({
  hours,
  duty,
  runMin,
  regs,
  disabled,
  onSave,
}: {
  hours: number;
  duty: 1 | 2;
  runMin: number | null;
  regs: string[];
  disabled: boolean;
  onSave: (h: number) => void;
}) {
  const { t } = useTranslation();
  const [val, setVal] = useState(String(hours));
  useEffect(() => setVal(String(hours)), [hours]);
  const h = Number(val);
  const valid = val.trim() !== '' && Number.isInteger(h) && h >= 0 && h <= 720;
  const dirty = valid && h !== hours;
  const on = hours > 0;
  useEffect(() => {
    if (hours > 0) localStorage.setItem(SWAP_LAST_KEY, String(hours));
  }, [hours]);
  const toggle = () => {
    if (on) return onSave(0); // ปิด = ตั้ง 0 ชม. (ผ่านหน้ายืนยันเดิม)
    const last = Number(localStorage.getItem(SWAP_LAST_KEY));
    onSave(Number.isInteger(last) && last > 0 && last <= 720 ? last : 12);
  };
  const pct = on && runMin != null ? Math.min(100, (runMin / (hours * 60)) * 100) : 0;
  return (
    <div className="mt-3 rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-white/[0.02]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-bold text-gray-800 dark:text-gray-100">
          <ArrowLeftRight className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
          {t('chiller_pumps.swap_title')}
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${on ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400'}`}
          >
            {on ? t('chiller_pumps.swap_on', { h: hours }) : t('chiller_pumps.swap_off_badge')}
          </span>
        </div>
        <div className="flex items-center gap-3">
          {regs.some(Boolean) && (
            <div className="flex gap-1">
              {regs.filter(Boolean).map((r) => (
                <IoTag key={r} tag={r} />
              ))}
            </div>
          )}
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label={t('chiller_pumps.swap_title')}
            disabled={disabled}
            onClick={toggle}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${on ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-gray-600'}`}
          >
            <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : 'translate-x-0.5'}`} />
          </button>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
          {t('chiller_pumps.swap_duty_now')}
          <span
            className={`inline-flex items-center gap-1.5 rounded-md border border-gray-300 px-2 py-0.5 text-sm font-bold dark:border-gray-600 ${DUTY_TXT[duty]}`}
          >
            <span className={`h-2.5 w-2.5 rounded-full ${DUTY_BG[duty]}`} />
            CHP-{duty}
          </span>
        </div>
        <div className={`flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300 ${on ? '' : 'opacity-50'}`}>
          {t('chiller_pumps.swap_every')}
          <div className="flex items-center overflow-hidden rounded-lg border border-gray-300 dark:border-gray-700">
            <input
              type="number"
              min={0}
              max={720}
              value={val}
              disabled={disabled || !on}
              onChange={(e) => setVal(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && dirty && onSave(h)}
              className="h-9 w-16 bg-white px-2 text-center text-sm font-bold text-gray-800 outline-none disabled:opacity-50 dark:bg-gray-900 dark:text-gray-100"
            />
            <span className="flex h-9 items-center border-l border-gray-300 bg-gray-50 px-2 text-xs text-gray-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400">
              {t('chiller_pumps.swap_h_suffix')}
            </span>
          </div>
          <button
            type="button"
            disabled={disabled || !on || !dirty || h === 0}
            onClick={() => onSave(h)}
            className="inline-flex h-9 items-center rounded-lg bg-cyan-600 px-3 text-sm font-bold text-white hover:bg-cyan-700 disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-400 dark:disabled:bg-white/[0.06] dark:disabled:text-gray-500"
          >
            {t('chiller_pumps.swap_save')}
          </button>
        </div>
      </div>
      {/* แถบเวลาเดินของปั๊มหลัก: สีตามปั๊มหลัก, ขีดทุก 1/4, หมุดที่จุดสลับ ; ปิดสลับ = เทา */}
      <div className="mt-4">
        <div className="flex items-baseline justify-between gap-3 text-xs">
          <span className="text-gray-600 dark:text-gray-300">
            {runMin == null ? t('chiller_pumps.swap_run_unknown') : t('chiller_pumps.swap_ran', { a: hm(runMin, t) })}
          </span>
          {on && runMin != null && (
            <span className={`font-semibold ${DUTY_TXT[duty]}`}>
              {runMin >= hours * 60 ? t('chiller_pumps.swap_due') : t('chiller_pumps.swap_left', { b: hm(hours * 60 - runMin, t) })}
            </span>
          )}
        </div>
        <div className="relative mt-1.5 pr-1">
          <div className="relative h-3.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
            <div
              className={`h-full rounded-full transition-[width] duration-500 ${on ? DUTY_BG[duty] : 'bg-gray-300 dark:bg-gray-600'}`}
              style={{ width: `${on ? pct : 0}%` }}
            />
            {[25, 50, 75].map((q) => (
              <span key={q} className="absolute top-0 h-full w-px bg-white/70 dark:bg-gray-900/70" style={{ left: `${q}%` }} />
            ))}
          </div>
          {/* หมุดจุดสลับ (ปลายแถบ) */}
          <span
            className={`absolute -top-1 right-0 h-[1.375rem] w-1 rounded-full ${on ? 'bg-gray-700 dark:bg-gray-200' : 'bg-gray-300 dark:bg-gray-600'}`}
            aria-hidden
          />
        </div>
        <div className="relative mt-1 h-4 pr-1 font-mono text-[10px] text-gray-400 dark:text-gray-500">
          {on &&
            [0, 0.25, 0.5, 0.75].map((q) => (
              <span key={q} className={`absolute top-0 ${q ? '-translate-x-1/2' : ''}`} style={{ left: `${q * 100}%` }}>
                {`${Math.round(hours * q * 10) / 10}h`}
              </span>
            ))}
          <span className={`absolute right-0 top-0 font-sans font-semibold ${on ? 'text-gray-600 dark:text-gray-300' : ''}`}>
            {on ? t('chiller_pumps.swap_point', { h: hours }) : t('chiller_pumps.swap_off_badge')}
          </span>
        </div>
      </div>
      <p className="mt-2 text-[11px] text-gray-400 dark:text-gray-500">{t('chiller_pumps.swap_note_plc')}</p>
    </div>
  );
}

/** ปุ่มทดสอบการเชื่อมต่อ PLC ด้วยค่าในฟอร์ม (อ่านอย่างเดียว, ไม่บันทึก) — เปลี่ยนค่าในฟอร์ม = ล้างผลเดิม (key) */
function PlcTest({ pointId, f }: { pointId: string; f: PumpConfig }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState<PlcTestResult | null>(null);
  const [err, setErr] = useState('');
  const run = async () => {
    setBusy(true);
    setR(null);
    setErr('');
    try {
      setR(await testChillerPlc(pointId, { host: f.host.trim(), port: f.port, unit: f.unit, dBase: f.dBase, timeoutSec: f.timeoutSec }));
    } catch (e) {
      const st = (e as { response?: { status?: number } }).response?.status;
      setErr(t(st === 404 || st === 405 ? 'chiller_pumps.test.need_restart' : 'chiller_pumps.test.failed'));
    } finally {
      setBusy(false);
    }
  };
  const good = r?.ok && r.hbMoving;
  const cls = good
    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300'
    : r?.ok
      ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300'
      : 'border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300';
  return (
    <div>
      <button
        type="button"
        disabled={busy || !f.host.trim()}
        onClick={() => void run()}
        className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-cyan-500 px-3 text-sm font-bold text-cyan-700 hover:bg-cyan-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-cyan-600 dark:text-cyan-300 dark:hover:bg-cyan-500/10"
      >
        <PlugZap className="h-4 w-4" />
        {t(busy ? 'chiller_pumps.test.busy' : 'chiller_pumps.test.btn')}
      </button>
      <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">{t('chiller_pumps.test.hint')}</p>
      {(r || err) && (
        <div role="status" className={`mt-2 rounded-lg border px-3 py-2 text-xs ${cls}`}>
          <div className="font-bold">
            {err || (r?.ok ? t(good ? 'chiller_pumps.test.ok' : 'chiller_pumps.test.ok_hb_still') : t(`chiller_pumps.test.r_${r?.reason}`, { unit: f.unit, addr: r?.address }))}
          </div>
          {r?.ok && (
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5">
              <span>Heartbeat D200: {r.hb}</span>
              <span>{r.remote ? 'REMOTE' : 'LOCAL'}</span>
              <span>
                {t('chiller_pumps.plc_alarm')}: {r.alarm ? `D202 = ${r.alarm}` : t('chiller_pumps.plc_alarm_none')}
              </span>
            </div>
          )}
          {r?.connectMs != null && (
            <div className="mt-0.5 opacity-80">{t('chiller_pumps.test.ms', { c: r.connectMs, r: r.readMs ?? '—' })}</div>
          )}
        </div>
      )}
    </div>
  );
}

export default function ChillerPumps({ pointId, canControl, canSettings }: { pointId: string; canControl: boolean; canSettings: boolean }) {
  const { t } = useTranslation();
  const swal = useSwalAlert();
  const [v, setV] = useState<PumpView | null>(null);
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [schedOpen, setSchedOpen] = useState(false);
  /** แสดง/ซ่อนป้าย I/O — จำต่อเบราว์เซอร์ */
  const [showTags, setShowTags] = useState(() => localStorage.getItem(TAGS_KEY) !== '0');
  const toggleTags = () =>
    setShowTags((v) => {
      localStorage.setItem(TAGS_KEY, v ? '0' : '1');
      return !v;
    });

  const load = useCallback(async () => {
    try {
      setV(await getChillerPumps(pointId));
      setErr(false);
    } catch {
      setErr(true);
    }
  }, [pointId]);
  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), POLL_MS);
    return () => window.clearInterval(id);
  }, [load]);

  if (!v) {
    return (
      <Panel title={t('chiller_pumps.title')} icon={<Droplets className="h-4 w-4" />} iconCls="text-cyan-500">
        <p className="text-sm text-gray-500 dark:text-gray-400">{err ? t('chiller_pumps.unavailable') : t('chiller_pumps.loading')}</p>
      </Panel>
    );
  }
  const { config: c, state: s } = v;
  const di = s.di;
  const dry = !v.writesActive;
  const autoPumps = ([1, 2] as const).filter((n) => pumpMode(v, n) === 'auto');
  /** ปิด dry-run แล้ว แต่ปิดอ่านสถานะ / ไม่มี IP → คำสั่งไม่ถูกส่ง */
  const plcOff = v.realWritesAllowed && !c.dryRun && (!c.enabled || !c.host);
  const auto = autoPumps.length > 0;
  const tp = plcTemplate(c.plcModel);

  const act = async (a: PumpAction, confirmKey: string, vars: Record<string, unknown> = {}) => {
    const ok = await swal.confirm({
      title: t(`chiller_pumps.confirm.${confirmKey}.title`, vars),
      message: `${t(`chiller_pumps.confirm.${confirmKey}.text`, vars)}${dry ? `\n\n${t('chiller_pumps.dry_note')}` : ''}`,
    });
    if (!ok.isConfirmed) return;
    setBusy(true);
    try {
      setV(await sendChillerPumpAction(pointId, a));
      swal.Toast({ title: dry ? t('chiller_pumps.toast_dry') : t('chiller_pumps.toast_sent') });
    } catch (e) {
      const reason = (e as { response?: { data?: { detail?: { reason?: string } } } }).response?.data?.detail?.reason ?? 'failed';
      swal.error({ title: t('chiller_pumps.title'), message: t(`chiller_pumps.blocked.${reason}`, { defaultValue: reason }) });
    } finally {
      setBusy(false);
    }
  };

  const runMin = s.dutyRunMin;
  const schedNext = nextEvent(c.schedule);
  const swapSave = async (h: number) => {
    if (!Number.isFinite(h) || h < 0 || h > 720 || h === c.swapHours) return;
    await act({ action: 'swap_hours', hours: Math.round(h) }, h ? 'swap_hours' : 'swap_off', { h: Math.round(h) });
  };
  /** สวิตช์ Local/Remote ที่ตู้ (PLC X10 → D213) : Local = เว็บสั่งไม่ได้ */
  const local = s.plc?.remote === false;
  const lock = !canControl || busy || local;
  /** ป้าย I/O: ค่าที่อ่านกลับจาก PLC (D170–D185) ; ยังอ่านไม่ได้ = ค่าที่เว็บสั่งล่าสุด */
  /** ขา I/O ที่ PLC ใช้ (D170–D185) ; อ่านไม่ได้ / ค่าผิด = ค่าตั้งต้นของ template */
  const ioOk = ioReadOk(s.plc?.io);
  const ioMapNow: IoMap = ioOk && s.plc?.io ? (s.plc.io as IoMap) : IO_DEFAULT;
  /** แบบ 2: ทิศของการหน่วง = คำสั่งชิลเลอร์ (ตารางเวลา → D214, ไม่งั้น D102) */
  const seq = seqInfo(v);
  const delayLeft = s.plc?.delayLeft ?? 0;
  const demand = c.schedule.enabled ? (s.plc?.sched?.demand == null ? null : !!s.plc.sched.demand) : (s.plc?.chillerCmd ?? null);
  const delayChip =
    seq.mode === 2 && delayLeft > 0
      ? demand === true
        ? t('chiller_pumps.seq.cd_on', { n: delayLeft })
        : demand === false
          ? t('chiller_pumps.seq.cd_off', { n: delayLeft })
          : t('chiller_pumps.seq.cd_generic', { n: delayLeft })
      : '';
  const ioIn = (k: IoInKey) => (showTags ? ioLabel('X', ioMapNow.in[k]) : '');
  const ioOut = (k: IoOutKey) => (showTags ? ioLabel('Y', ioMapNow.out[k]) : '');
  const plcReg = (k: string) => (showTags && c.plcMap[k] ? plcName(c.plcMap[k], tp, c.dBase) : '');
  /** ไฟ OFF = อินพุตเดียวกับ ON แต่ไม่ทำงาน → ขีดบน (NOT) */
  const ioNot = (k: 'mv1' | 'mv2' | 'mv3' | 'p1_run' | 'p2_run') => ioIn(k);

  const valve = (n: 1 | 2 | 3) => {
    const k = `mv${n}` as const;
    const open = di[k];
    return (
      <div
        key={k}
        className="flex flex-col items-center gap-3 rounded-xl border border-gray-200 bg-white px-3 py-3 dark:border-gray-800 dark:bg-white/[0.02]"
      >
        <div className="text-sm font-bold tracking-wide text-gray-700 dark:text-gray-200">MV-CH-{n}</div>
        <div className="flex gap-4">
          <Lamp on={open === false} color="red" label="OFF" tag={ioNot(k)} neg />
          <Lamp on={open === true} color="green" label="ON" tag={ioIn(k)} />
        </div>
      </div>
    );
  };
  /** สวิตช์บิด (selector) แบบหน้าตู้: AUTO ซ้าย / MAN ขวา — กดที่ป้ายหรือที่ตัวลูกบิดเพื่อบิด */
  const modeSwitch = (n: 1 | 2) => {
    const pm = pumpMode(v, n); // ค่าจริงใน PLC
    const isAuto = pm === 'auto';
    const why = !canControl ? t('chiller_page.ctl.no_permission') : local ? t('chiller_pumps.local_reason') : busy ? t('chiller_pumps.loading') : '';
    const go = (m: 'auto' | 'manual') => {
      if (why || m === pm) return;
      void act({ action: 'mode', pump: n, mode: m }, `mode_${m}`, { n });
    };
    const label = (m: 'auto' | 'manual') => {
      const active = pm === m;
      const col = m === 'auto' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400';
      return (
        <button
          type="button"
          disabled={Boolean(why) || active}
          onClick={() => go(m)}
          title={why || undefined}
          className={`flex w-[4.5rem] flex-col items-center rounded-lg py-1 text-base font-bold disabled:cursor-default ${active ? col : 'text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300'}`}
        >
          <span
            className={`mb-1 h-2.5 w-2.5 rounded-full ${active ? (m === 'auto' ? 'bg-emerald-500' : 'bg-amber-500') : 'bg-gray-300 dark:bg-gray-600'}`}
          />
          {m === 'auto' ? 'AUTO' : 'MAN'}
          <span className="text-xs font-medium opacity-80">{t(`chiller_pumps.mode_cap_${m}`)}</span>
        </button>
      );
    };
    return (
      <div className="flex flex-col items-center">
        <div className="flex items-center gap-1" role="radiogroup" aria-label={`CHP-${n} ${t('chiller_pumps.mode_label')}`}>
          {label('auto')}
          <button
            type="button"
            role="switch"
            aria-checked={isAuto}
            aria-label={`CHP-${n} ${isAuto ? 'AUTO' : 'MAN'}`}
            title={why || t('chiller_pumps.knob_hint')}
            disabled={Boolean(why)}
            onClick={() => go(isAuto ? 'manual' : 'auto')}
            className="relative flex h-[120px] w-[120px] shrink-0 items-center justify-center rounded-full border-4 border-gray-300 bg-gray-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-gray-600 dark:bg-gray-800"
          >
            {/* ตัวลูกบิด + ก้านชี้ — หมุน -45° (AUTO) / +45° (MAN) */}
            <span
              className={`flex h-[5.5rem] w-[5.5rem] items-start justify-center rounded-full transition-transform duration-300 ${isAuto ? '-rotate-45 bg-emerald-600' : 'rotate-45 bg-amber-500'}`}
            >
              <span className="mt-1.5 h-9 w-3 rounded-full bg-white" />
            </span>
          </button>
          {label('manual')}
        </div>
        <div className="mt-1">
          <IoTag tag={plcReg(`p${n}_mode`)} />
        </div>
        {why && <div className="mt-1 text-center text-[11px] text-gray-400">{why}</div>}
      </div>
    );
  };
  const pump = (n: 1 | 2) => {
    const run = di[`p${n}_run`];
    const ol = di[`p${n}_ol`];
    const pAuto = pumpMode(v, n) === 'auto';
    const duty = pAuto && c.dutyPump === n;
    const btnLock = lock || pAuto;
    return (
      <div
        key={n}
        className={`flex flex-col gap-3 rounded-xl border bg-white px-3 py-3 dark:bg-white/[0.02] ${duty ? 'border-cyan-500 dark:border-cyan-600' : 'border-gray-200 dark:border-gray-800'}`}
      >
        <div className="flex items-center justify-center gap-1.5 text-sm font-bold tracking-wide text-gray-700 dark:text-gray-200">
          CHP-{n}
          {duty && (
            <span className="rounded-full bg-cyan-100 px-1.5 py-0.5 text-[9px] font-bold text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-300">
              {t('chiller_pumps.duty')}
            </span>
          )}
        </div>
        {/* ซ้าย: สวิตช์บิด AUTO/MAN | ขวา: ไฟสถานะ + ปุ่ม START/STOP */}
        <div className="flex flex-wrap items-center justify-center gap-4">
          <div className="flex shrink-0 justify-center sm:border-r sm:border-gray-200 sm:pr-4 dark:sm:border-gray-800">{modeSwitch(n)}</div>
          <div className="flex min-w-[11rem] flex-1 flex-col items-center gap-3">
            <div className="flex gap-4">
              <Lamp on={run === false} color="red" label="OFF" tag={ioNot(`p${n}_run`)} neg />
              <Lamp on={run === true} color="green" label="ON" tag={ioIn(`p${n}_run`)} />
              <Lamp on={ol === true} color="amber" label="O/L" tag={ioIn(`p${n}_ol`)} />
            </div>
            {canControl && (
              <div className="w-full">
                <div className="flex justify-center gap-2">
                  <button
                    type="button"
                    disabled={btnLock}
                    title={pAuto ? t('chiller_pumps.btn_auto_reason') : undefined}
                    onClick={() => void act({ action: 'pump_start', pump: n }, 'pump_start', { n })}
                    className="inline-flex min-h-[40px] w-28 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-sm font-bold text-white hover:bg-emerald-700 active:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-400 dark:disabled:bg-white/[0.06] dark:disabled:text-gray-500"
                  >
                    <Play className="h-4 w-4" />
                    START
                  </button>
                  <button
                    type="button"
                    disabled={btnLock}
                    title={pAuto ? t('chiller_pumps.btn_auto_reason') : undefined}
                    onClick={() => void act({ action: 'pump_stop', pump: n }, 'pump_stop', { n })}
                    className="inline-flex min-h-[40px] w-28 items-center justify-center gap-1.5 rounded-lg bg-red-600 px-3 text-sm font-bold text-white hover:bg-red-700 active:bg-red-800 disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-400 dark:disabled:bg-white/[0.06] dark:disabled:text-gray-500"
                  >
                    <Square className="h-4 w-4" />
                    STOP
                  </button>
                </div>
                <div className={`mt-1 justify-center gap-2 ${showTags ? 'flex' : 'hidden'}`}>
                  <span className="flex w-28 justify-center">
                    <IoTag tag={ioOut(`p${n}_start`)} sub={plcReg(`p${n}_start`)} />
                    <span className="ml-1 rounded bg-gray-100 px-1 text-[10px] font-bold leading-[18px] text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                      {c.startMode === 'hold' ? 'LATCH' : 'PULSE'}
                    </span>
                  </span>
                  <span className="flex w-28 justify-center">
                    <IoTag tag={ioOut(`p${n}_stop`)} sub={plcReg(`p${n}_stop`)} />
                  </span>
                </div>
                {(pAuto || local) && (
                  <div className="mt-1 text-center text-[11px] text-gray-400">
                    {local ? t('chiller_pumps.local_reason') : t('chiller_pumps.btn_auto_reason')}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        {pAuto && canControl && !duty && (
          <button
            type="button"
            disabled={lock}
            onClick={() => void act({ action: 'duty', pump: n }, 'duty', { n })}
            className="min-h-[48px] w-full rounded-xl border border-cyan-500 px-3 text-sm font-bold text-cyan-700 hover:bg-cyan-50 disabled:opacity-50 dark:border-cyan-600 dark:text-cyan-300 dark:hover:bg-cyan-500/10"
          >
            {t('chiller_pumps.make_duty')}
          </button>
        )}
      </div>
    );
  };

  return (
    <Panel
      title={t('chiller_pumps.title')}
      icon={<Droplets className="h-4 w-4" />}
      iconCls="text-cyan-500"
      action={
        <div className="flex items-center gap-2">
          {dry && (
            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
              {plcOff ? t('chiller_pumps.plc_off_badge') : t('chiller_pumps.dry_badge')}
            </span>
          )}
          <button
            type="button"
            onClick={toggleTags}
            aria-pressed={showTags}
            title={t('chiller_pumps.tags_toggle')}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-semibold ${showTags ? 'border-cyan-500 text-cyan-700 dark:border-cyan-600 dark:text-cyan-300' : 'border-gray-300 text-gray-500 dark:border-gray-700 dark:text-gray-400'} hover:bg-gray-50 dark:hover:bg-white/5`}
          >
            <Tag className="h-3.5 w-3.5" />
            {t('chiller_pumps.tags_toggle')}
          </button>
          {showTags && !ioOk && (
            <span className="text-[11px] text-gray-400" title={t('chiller_pumps.io.not_read_d')}>
              {t('chiller_pumps.io.not_read')}
            </span>
          )}
          <>
            <span
              className={`hidden rounded-full px-2 py-0.5 text-[11px] font-semibold sm:inline ${c.schedule.enabled ? 'bg-cyan-50 text-cyan-700 dark:bg-cyan-500/10 dark:text-cyan-300' : 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400'}`}
            >
              {c.schedule.enabled ? t('chiller_pumps.sch.chip_on') : t('chiller_pumps.sch.chip_off')}
              {schedNext &&
                ` · ${t('chiller_pumps.sch.chip_next', {
                  d: t('chiller_pumps.sch.days_short').split(',')[schedNext.at.getDay()],
                  t: `${String(schedNext.at.getHours()).padStart(2, '0')}:${String(schedNext.at.getMinutes()).padStart(2, '0')}`,
                })}`}
            </span>
            <button
              type="button"
              onClick={() => setSchedOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-2 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
            >
              <CalendarClock className="h-3.5 w-3.5" />
              {t('chiller_pumps.sch.btn')}
            </button>
          </>
          {canSettings && canControl && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-2 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
            >
              <Settings2 className="h-3.5 w-3.5" />
              {t('chiller_pumps.settings')}
            </button>
          )}
        </div>
      }
    >
      {dry && (
        <p className="mb-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {plcOff ? t('chiller_pumps.plc_off_desc') : v.realWritesAllowed ? t('chiller_pumps.dry_desc_cfg') : t('chiller_pumps.dry_desc')}
        </p>
      )}
      {s.relay && c.chillerStart && (
        <RelayLine relay={s.relay} mode={c.chillerStart} plcCmd={s.plc?.chillerCmd ?? null} seq2={seqInfo(v).mode === 2} />
      )}
      {s.chillerHold && (
        <p className="mb-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          {t('chiller_pumps.chiller_hold')}
        </p>
      )}
      <div className="mb-3 flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-sm text-gray-500 dark:text-gray-400">
        {s.plc?.alarm ? (
          <ul className="order-last w-full list-inside list-disc rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-left text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
            {alarmBits(s.plc.alarm).map((b) => (
              <li key={b}>{b <= 11 ? t(`chiller_pumps.plc_alarms.b${b}`) : `bit ${b}`}</li>
            ))}
          </ul>
        ) : null}
        <span>
          {t('chiller_pumps.chiller')}: <b className="text-gray-800 dark:text-gray-100">{s.chillerOn === null ? '—' : s.chillerOn ? 'ON' : 'OFF'}</b>{' '}
          <IoTag tag={ioIn('chiller')} />
          {c.schedule.enabled && (
            <span className="ml-1 rounded bg-cyan-50 px-1.5 py-0.5 text-[11px] font-semibold text-cyan-700 dark:bg-cyan-500/10 dark:text-cyan-300">
              {t('chiller_pumps.sch.by_schedule')}
            </span>
          )}
        </span>
        {s.plc && (
          <span className="inline-flex items-center gap-1">
            <span
              className={`rounded-md px-2 py-0.5 text-xs font-bold ${s.plc.remote == null ? 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400' : s.plc.remote ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'}`}
              title={t('chiller_pumps.remote_title')}
            >
              {s.plc.remote == null ? 'LOCAL/REMOTE —' : s.plc.remote ? 'REMOTE' : 'LOCAL'}
            </span>
            <IoTag tag={ioIn('remote')} />
          </span>
        )}
        {/* ลำดับเปิด/ปิด + นับถอยหลังของแบบ 2 (D219) */}
        <span className="inline-flex items-center gap-1">
          <span
            className="rounded-md bg-gray-100 px-2 py-0.5 text-xs font-bold text-gray-600 dark:bg-gray-800 dark:text-gray-300"
            title={t(`chiller_pumps.seq.m${seq.mode}_d`, { a: seq.startSec, b: seq.stopSec, n: seq.runOnMin })}
          >
            {t(`chiller_pumps.seq.badge${seq.mode}`)}
          </span>
          {s.plc?.seqFb != null && s.plc.seqFb !== c.seqMode && (
            <span className="rounded-md bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700 dark:bg-red-500/15 dark:text-red-300">
              {t('chiller_pumps.seq.rejected')}
            </span>
          )}
          <IoTag tag={plcReg('seq_mode')} />
        </span>
        {delayChip && (
          <span className="inline-flex items-center gap-1 rounded-full bg-cyan-50 px-2.5 py-0.5 text-xs font-bold text-cyan-700 ring-1 ring-cyan-200 dark:bg-cyan-500/10 dark:text-cyan-300 dark:ring-cyan-500/30">
            <Timer className="h-3.5 w-3.5" />
            {delayChip}
            <IoTag tag={plcReg('delay_left')} />
          </span>
        )}
        {s.plc && (
          <span>
            PLC: {t('chiller_pumps.plc_step')}{' '}
            <b className={s.plc.step === 90 ? 'text-red-600 dark:text-red-400' : 'text-gray-800 dark:text-gray-100'}>
              {s.plc.step == null
                ? '—'
                : PLC_STEPS.includes(s.plc.step)
                  ? `${t(`chiller_pumps.plc_steps.${s.plc.step}`)} (${s.plc.step})`
                  : seq.mode === 2 && (s.plc.delayLeft ?? 0) > 0
                    ? `${t('chiller_pumps.seq.delay_generic')} (${s.plc.step})`
                    : s.plc.step}
            </b>
            {' · '}
            {t('chiller_pumps.plc_alarm')}{' '}
            <b className={s.plc.alarm ? 'text-red-600 dark:text-red-400' : 'text-gray-800 dark:text-gray-100'}>
              {s.plc.alarm == null
                ? '—'
                : s.plc.alarm
                  ? t('chiller_pumps.plc_alarm_n', { n: alarmBits(s.plc.alarm).length })
                  : t('chiller_pumps.plc_alarm_none')}
            </b>{' '}
            <IoTag tag={ioOut('alarm')} />
            {' · '}
            {s.plc.hbStale === null ? (
              t('chiller_pumps.plc_hb_unknown')
            ) : s.plc.hbStale ? (
              <span className="text-red-500">{t('chiller_pumps.plc_hb_stale')}</span>
            ) : (
              t('chiller_pumps.plc_hb_ok')
            )}
          </span>
        )}
        <span>
          {s.simulated ? (
            t('chiller_pumps.di_sim')
          ) : s.diError ? (
            <span className="text-red-500">{t('chiller_pumps.di_error')}</span>
          ) : (
            t('chiller_pumps.di_live')
          )}
        </span>
      </div>
      {/* ยังไม่ได้อ่านสถานะจากอุปกรณ์ → ไฟทุกดวงดับ (ไม่ใช่ fault) */}
      {(!c.enabled || !c.host) && (
        <div className="mb-3 flex items-start gap-2.5 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 dark:border-gray-700 dark:bg-white/[0.03]">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-gray-500 dark:text-gray-400" />
          <div className="min-w-0">
            <div className="text-sm font-semibold text-gray-700 dark:text-gray-200">{t('chiller_pumps.no_link_plc', { model: tp.label })}</div>
            <div className="text-xs text-gray-500 dark:text-gray-400">{t('chiller_pumps.no_link_hint')}</div>
          </div>
        </div>
      )}
      {/* หน้าตู้ — พื้นเรียบ แบ่งกลุ่มวาล์ว / ปั๊ม */}
      <div className="space-y-3 rounded-xl bg-gray-50 p-3 dark:bg-white/[0.03]">
        {c.valves > 0 && c.valveInterlock !== 2 && (
          <div>
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
              {t('chiller_pumps.group_valves')}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">{([1, 2, 3] as const).slice(0, c.valves).map(valve)}</div>
          </div>
        )}
        <div>
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
            {t('chiller_pumps.group_pumps')}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{([1, 2] as const).map(pump)}</div>
        </div>
      </div>
      {/* AUTO: ปั๊มทำตามชิลเลอร์ ON/OFF เอง (ไม่มีปุ่มเปิด/ปิดระบบแยก) + ขั้นตอน */}
      {auto && (
        <div className="mt-3 rounded-xl border border-gray-200 p-3 dark:border-gray-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SeqLines view={v} />
            {canControl && !!s.plc?.alarm && (
              <button
                type="button"
                disabled={busy || local}
                onClick={() => void act({ action: 'reset' }, 'reset')}
                className="inline-flex min-h-[40px] items-center rounded-xl border-2 border-red-300 px-3 text-sm font-bold text-red-600 dark:border-red-800 dark:text-red-400"
              >
                {t('chiller_pumps.plc_reset')}
              </button>
            )}
          </div>
          {/* สลับปั๊มหลักอัตโนมัติตามชั่วโมงเดิน */}
          <SwapCard
            hours={c.swapHours}
            duty={c.dutyPump}
            runMin={runMin}
            regs={[plcReg('swap_h'), plcReg('duty_run_min'), plcReg('duty_fb')]}
            disabled={lock}
            onSave={(h) => void swapSave(h)}
          />
        </div>
      )}
      {!auto && (
        <div className="mt-3 space-y-2">
          {/* ไม่มีปั๊ม AUTO → แถบสถานะสั้น ๆ */}
          <div className="flex items-start gap-2.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 dark:border-sky-500/25 dark:bg-sky-500/10">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-sky-900 dark:text-sky-100">{t('chiller_pumps.no_auto')}</div>
              <div className="text-xs text-sky-700 dark:text-sky-300/80">{t('chiller_pumps.no_auto_hint')}</div>
            </div>
          </div>
          {/* วิธีใช้โหมด MANUAL */}
          <ul className="grid gap-x-4 gap-y-1 px-1 text-xs text-gray-500 sm:grid-cols-3 dark:text-gray-400">
            <li className="flex items-center gap-1.5">
              <Hand className="h-3.5 w-3.5 shrink-0 text-gray-400 dark:text-gray-500" />
              {t('chiller_pumps.man_hint_own')}
            </li>
            <li className="flex items-center gap-1.5">
              <Play className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
              {t('chiller_pumps.man_hint_start')}
            </li>
            <li className="flex items-center gap-1.5">
              <Square className="h-3.5 w-3.5 shrink-0 text-red-500" />
              {t('chiller_pumps.man_hint_stop')}
            </li>
          </ul>
        </div>
      )}
      {schedOpen && <ChillerScheduleModal pointId={pointId} view={v} canControl={canControl} onClose={() => setSchedOpen(false)} onSaved={setV} />}
      {editing && (
        <PumpSettings
          pointId={pointId}
          cfg={c}
          local={local}
          running={di.p1_run === true || di.p2_run === true}
          io={s.plc?.io ?? null}
          realWritesAllowed={v.realWritesAllowed}
          onClose={() => setEditing(false)}
          onSaved={setV}
        />
      )}
    </Panel>
  );
}

/* ------------------------------------------------------------------ ตั้งค่า (gateway / channel / เวลา) */
/** กล่องหัวข้อในหน้าตั้งค่า: ไอคอน + หัวข้อ + คำอธิบาย */
function SetSection({ icon: Icon, title, desc, children }: { icon: LucideIcon; title: string; desc: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900">
      <div className="mb-3 flex items-start gap-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-cyan-50 text-cyan-600 dark:bg-cyan-500/10 dark:text-cyan-300">
          <Icon className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-bold text-gray-800 dark:text-gray-100">{title}</div>
          <div className="text-xs text-gray-500 dark:text-gray-400">{desc}</div>
        </div>
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

/** แถวเปิด/ปิด (สวิตช์) */
/** การ์ดปั๊ม: ชิลเลอร์สั่งทางไหน + ผลการส่งต่อล่าสุด (server mode) */
function RelayLine({ relay, mode, plcCmd, seq2 }: { relay: ChillerRelay; mode: 'server' | 'plc'; plcCmd: boolean | null; seq2: boolean }) {
  const { t } = useTranslation();
  const bad = relay.alarm || relay.state === 'blocked' || relay.state === 'plc_lost';
  const warn = !bad && ['local', 'plc_starting', 'no_signal', 'dry', 'retry', 'waiting'].includes(relay.state);
  const last = relay.last;
  const hhmm = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return (
    <div
      className={`mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-2 text-xs ${bad ? 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300' : warn ? 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300' : 'bg-gray-50 text-gray-600 dark:bg-white/[0.03] dark:text-gray-300'}`}
    >
      <span className="font-bold">{t(`chiller_pumps.cs.chip_${mode}`)}</span>
      {mode === 'server' && (
        <>
          <span>{t(`chiller_pumps.cs.st.${relay.state}`, { defaultValue: relay.state })}</span>
          {relay.block && relay.state !== 'off' && <span className="font-semibold">{t(`chiller_pumps.cs.block.${relay.block}`, { defaultValue: relay.block })}</span>}
          {last && (
            <span>
              {t('chiller_pumps.cs.last', {
                v: last.value ? 'ON' : 'OFF',
                r: t(`chiller_pumps.cs.res.${last.result}`),
                t: hhmm(last.at),
              })}
              {last.why === 'protect' && ` · ${t('chiller_pumps.cs.protect')}`}
            </span>
          )}
          {relay.sync && (
            <span>
              {t('chiller_pumps.cs.sync_last', {
                v: relay.sync.value ? 'ON' : 'OFF',
                r: t(`chiller_pumps.cs.res.${relay.sync.result}`),
                t: hhmm(relay.sync.at),
              })}
            </span>
          )}
        </>
      )}
      {seq2 && plcCmd === false && <span className="text-gray-500 dark:text-gray-400">{t('chiller_pumps.cs.plc_cmd_off')}</span>}
    </div>
  );
}

function ToggleRow({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 px-3 py-2 dark:border-gray-700">
      <div className="min-w-0 text-sm text-gray-700 dark:text-gray-200">
        {label}
        {hint && <div className="text-[11px] text-amber-600 dark:text-amber-400">{hint}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${checked ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-gray-600'}`}
      >
        <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : 'translate-x-0.5'}`} />
      </button>
    </div>
  );
}

type PlcIoState = NonNullable<PumpView['state']['plc']>['io'] | null;

/** ขา I/O ของ PLC (ladder v12: ตายตัวใน PLC, เว็บอ่าน D170–D185 อย่างเดียว) ; อ่านไม่ได้ / ค่าผิด = แสดงค่าตั้งต้น */
function IoMapSection({ io, base }: { io: PlcIoState; base: number }) {
  const { t } = useTranslation();
  const ok = ioReadOk(io);
  const m: IoMap = ok ? io : IO_DEFAULT;
  const table = (side: 'in' | 'out') => {
    const rows = side === 'in' ? IO_IN : IO_OUT;
    const pre = side === 'in' ? 'X' : 'Y';
    return (
      <div className="overflow-hidden rounded-lg border border-gray-300 dark:border-gray-700">
        <div className="border-b border-gray-300 bg-cyan-50 px-2 py-1 text-[11px] font-bold text-cyan-700 dark:border-gray-700 dark:bg-cyan-500/10 dark:text-cyan-300">
          {side === 'in' ? t('chiller_pumps.io.inputs_ro', { a: base, b: base + 8 }) : t('chiller_pumps.io.outputs_ro', { a: base + 10, b: base + 15 })}
        </div>
        <table className="w-full border-collapse text-xs">
          <thead className="bg-gray-100 text-left text-gray-600 dark:bg-gray-800 dark:text-gray-300">
            <tr>
              <th className="px-2 py-1.5 font-semibold">{t('chiller_pumps.io.func')}</th>
              <th className="w-16 border-l border-gray-200 px-2 py-1.5 text-center font-semibold dark:border-gray-700">{pre}</th>
              <th className="w-16 border-l border-gray-200 px-2 py-1.5 font-semibold dark:border-gray-700">D</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const v = (m[side] as Record<string, number>)[r.k];
              return (
                <tr
                  key={r.k}
                  className="border-t border-gray-200 odd:bg-white even:bg-gray-50/70 dark:border-gray-700 dark:odd:bg-transparent dark:even:bg-white/[0.03]"
                >
                  <td className="px-2 py-1 text-gray-700 dark:text-gray-200">{t(`chiller_pumps.io.${side}_${r.k}`)}</td>
                  <td className={`border-l border-gray-200 px-2 py-1 text-center font-mono font-bold dark:border-gray-700 ${ok ? 'text-gray-800 dark:text-gray-100' : 'text-gray-400'}`}>
                    {ioLabel(pre, v) || t('chiller_pumps.io.unused')}
                  </td>
                  <td className="border-l border-gray-200 px-2 py-1 font-mono text-gray-400 dark:border-gray-700">D{base + r.d - 170}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };
  return (
    <details className="group rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-cyan-50 text-cyan-600 dark:bg-cyan-500/10 dark:text-cyan-300">
          <Cable className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-gray-800 dark:text-gray-100">
            {t('chiller_pumps.io.title')}
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${ok ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400'}`}
            >
              {ok ? t('chiller_pumps.io.from_plc') : t('chiller_pumps.io.not_read')}
            </span>
          </div>
          <div className="text-xs text-gray-500 dark:text-gray-400">{t('chiller_pumps.io.desc_fixed')}</div>
        </div>
        <ChevronDown className="h-4 w-4 shrink-0 text-gray-400 transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-3 border-t border-gray-200 p-4 dark:border-gray-700">
        {!ok && (
          <p className="flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-400">
            <AlertTriangle className="h-3.5 w-3.5" />
            {t('chiller_pumps.io.not_read_d')}
          </p>
        )}
        <div className="grid gap-4 lg:grid-cols-2">
          {table('in')}
          {table('out')}
        </div>
        <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('chiller_pumps.io.note_fixed')}</p>
      </div>
    </details>
  );
}

function PumpSettings({
  pointId,
  cfg,
  realWritesAllowed,
  local,
  running,
  io,
  onClose,
  onSaved,
}: {
  pointId: string;
  cfg: PumpConfig;
  local: boolean;
  running: boolean;
  io: PlcIoState;
  realWritesAllowed: boolean;
  onClose: () => void;
  onSaved: (v: PumpView) => void;
}) {
  const { t } = useTranslation();
  const swal = useSwalAlert();
  const [f, setF] = useState<PumpConfig>(cfg);
  /** ค่าตอนเปิดฟอร์ม — บันทึกเฉพาะช่องที่ผู้ใช้แก้ ช่องอื่นใช้ค่าล่าสุด (PLC อาจเปลี่ยนระหว่างเปิดฟอร์ม) */
  const [orig] = useState<PumpConfig>(cfg);
  const [saving, setSaving] = useState(false);
  const tp = plcTemplate(f.plcModel);
  const sel = 'mt-1 w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-900 dark:text-white';
  const selSm = 'rounded-md border border-gray-300 bg-white px-1.5 py-1 text-xs dark:border-gray-700 dark:bg-gray-900 dark:text-white';
  const lbl = 'block text-xs font-semibold text-gray-600 dark:text-gray-300';
  const box =
    'mt-1 flex overflow-hidden rounded-lg border border-gray-300 bg-white focus-within:border-cyan-500 dark:border-gray-700 dark:bg-gray-900';
  const boxIn = 'w-full min-w-0 bg-transparent px-2 py-1.5 text-sm text-gray-900 outline-none dark:text-white';
  const boxUnit =
    'flex items-center border-l border-gray-300 bg-gray-50 px-2 text-xs text-gray-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400';
  const tagsOn = localStorage.getItem(TAGS_KEY) !== '0';
  const num = (k: keyof PumpConfig, label: string, min: number, max: number, unit?: string, disabled = false) => (
    <label key={k} className={lbl}>
      {label}
      <div className={box}>
        <input
          type="number"
          min={min}
          max={max}
          value={f[k] as number}
          disabled={disabled}
          onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })}
          className={boxIn}
        />
        {unit && <span className={boxUnit}>{unit}</span>}
      </div>
    </label>
  );
  const save = async () => {
    const edited = Object.entries(f).filter(([k, x]) => JSON.stringify(x) !== JSON.stringify(orig[k as keyof PumpConfig]));
    const next: PumpConfig = { ...cfg, ...Object.fromEntries(edited) };
    // ปิด "ตามชิลเลอร์" → ปั๊ม AUTO ที่เดินอยู่หยุดตามลำดับปกติ (เหมือนชิลเลอร์ดับ) — ถามก่อน
    if (cfg.followChiller && !next.followChiller) {
      const ok = await swal.confirm({
        title: t('chiller_pumps.confirm.follow_off.title'),
        message: t(`chiller_pumps.confirm.follow_off.text_m${f.seqMode}`, { n: f.schedule.runOnMin }),
      });
      if (!ok.isConfirmed) return;
    }
    setSaving(true);
    try {
      onSaved(await putChillerPumpsConfig(pointId, next));
      swal.Toast({ title: t('chiller_pumps.saved') });
      onClose();
    } catch (e) {
      const d = (e as { response?: { data?: { detail?: { reason?: string; plcValue?: number } } } }).response?.data?.detail;
      if (d?.reason === 'valve_rejected') {
        // ค่าอื่นบันทึกแล้ว — เงื่อนไขวาล์วยังเป็นค่าของ PLC
        setF({ ...f, valveInterlock: (d.plcValue ?? f.valveInterlock) as PumpConfig['valveInterlock'] });
        swal.error({
          title: t('chiller_pumps.valve_il.rejected'),
          message: t('chiller_pumps.valve_il.rejected_d', { v: d.plcValue != null ? t(`chiller_pumps.valve_il.m${d.plcValue}`, { defaultValue: String(d.plcValue) }) : '—' }),
        });
      } else if (d?.reason) {
        swal.error({ title: t('chiller_pumps.settings'), message: t(`chiller_pumps.blocked.${d.reason}`, { defaultValue: d.reason }) });
      } else {
        swal.error({ title: t('chiller_pumps.settings'), message: t('points.error.save_failed') });
      }
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal isOpen onClose={saving ? () => undefined : onClose} size="5xl">
      {/* สูงไม่เกินจอ: เนื้อหาเลื่อนได้ ปุ่มบันทึกติดอยู่ด้านล่างเสมอ */}
      <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
        {/* หัว modal (ไม่เลื่อน) */}
        <div className="flex shrink-0 items-start gap-3 border-b border-gray-200 px-6 py-4 dark:border-gray-800">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cyan-50 text-cyan-600 dark:bg-cyan-500/10 dark:text-cyan-300">
            <Settings2 className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-lg font-bold text-gray-900 dark:text-white">{t('chiller_pumps.settings_title')}</h3>
            <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{t('chiller_pumps.settings_desc_plc')}</p>
          </div>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-gray-50 px-6 py-4 dark:bg-black/10">
          <div className="grid gap-4 lg:grid-cols-2">
            {/* PLC: รุ่น (template) → พอร์ต / unit / ฐาน D ตั้งต้น */}
            <SetSection icon={Cpu} title="PLC" desc={t('chiller_pumps.sec_plc_d')}>
              <div className="grid grid-cols-2 gap-3">
                <label className={`col-span-2 ${lbl}`}>
                  {t('chiller_pumps.plc_model')}
                  <select
                    value={f.plcModel}
                    onChange={(e) => {
                      const m = e.target.value as PlcModel;
                      const nt = plcTemplate(m);
                      setF({ ...f, plcModel: m, port: nt.port, unit: nt.unit, dBase: nt.dBase, plcMap: plcDefaultMap(nt.dBase) });
                    }}
                    className={sel}
                  >
                    {Array.from(new Set(Object.values(PLC_TEMPLATES).map((x) => x.brand))).map((brand) => (
                      <optgroup key={brand} label={brand}>
                        {(Object.entries(PLC_TEMPLATES) as [PlcModel, PlcTemplate][])
                          .filter(([, x]) => x.brand === brand)
                          .map(([id, x]) => (
                            <option key={id} value={id}>
                              {x.label}
                            </option>
                          ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                <div className="col-span-2 flex items-start gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-[11px] leading-relaxed text-gray-600 dark:border-gray-700 dark:bg-white/[0.03] dark:text-gray-300">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400" />
                  <span>{t(`chiller_pumps.plc_notes.${tp.noteKey}`)}</span>
                </div>
                <label className={`col-span-2 ${lbl}`}>
                  {t('chiller_pumps.transport')}
                  <select value={f.transport} onChange={(e) => setF({ ...f, transport: e.target.value as PumpConfig['transport'] })} className={sel}>
                    <option value="tcp">{t('chiller_pumps.transport_tcp')}</option>
                    <option value="gateway">{t('chiller_pumps.transport_gw', { serial: tp.serial })}</option>
                  </select>
                </label>
                <label className={`col-span-2 ${lbl}`}>
                  {t('chiller_pumps.host')}
                  <input
                    value={f.host}
                    onChange={(e) => setF({ ...f, host: e.target.value })}
                    placeholder="192.168.50.87"
                    className={`${sel} font-mono`}
                  />
                </label>
                {num('port', 'Port', 1, 65535)}
                {num('unit', t('chiller_pumps.unit'), 1, 247)}
                {num('pollSec', t('chiller_pumps.poll'), 1, 60, t('chiller_pumps.u_sec'))}
                {f.valveInterlock === 2 ? null : num('valves', t('chiller_pumps.valves'), 1, 3)}
                <label className={lbl}>
                  {t('chiller_pumps.d_base')}
                  <span className="ml-1 rounded bg-gray-100 px-1 text-[10px] font-bold uppercase text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                    {t('chiller_pumps.adv')}
                  </span>
                  <div className={box}>
                    <input
                      type="number"
                      min={0}
                      max={65535}
                      value={f.dBase}
                      onChange={(e) => {
                        const d = Math.max(0, Math.min(65535, Number(e.target.value) || 0));
                        setF({ ...f, dBase: d, plcMap: plcDefaultMap(d) });
                      }}
                      className={boxIn}
                    />
                  </div>
                </label>
                <p className="self-end pb-2 text-[11px] text-gray-500 dark:text-gray-400">{t('chiller_pumps.d_base_hint', { d: f.dBase + 100 })}</p>
              </div>
              <PlcTest key={`${f.host}|${f.port}|${f.unit}|${f.dBase}`} pointId={pointId} f={f} />
              <ToggleRow checked={f.enabled} onChange={(v) => setF({ ...f, enabled: v })} label={t('chiller_pumps.enable_read')} />
            </SetSection>
            {/* การสั่งงาน */}
            <SetSection icon={Zap} title={t('chiller_pumps.sec_cmd')} desc={t('chiller_pumps.sec_cmd_d')}>
              <div>
                <div className={lbl}>{t('chiller_pumps.start_mode')}</div>
                <div className="mt-1 grid grid-cols-2 gap-1 rounded-lg bg-gray-100 p-1 dark:bg-gray-800">
                  {(['pulse', 'hold'] as const).map((m) => {
                    const on = f.startMode === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        disabled={local || running}
                        aria-pressed={on}
                        onClick={() => setF({ ...f, startMode: m })}
                        className={`rounded-md px-3 py-2 text-left transition-colors disabled:cursor-not-allowed ${on ? 'bg-white shadow-sm ring-1 ring-cyan-500 dark:bg-gray-900' : 'text-gray-500 hover:bg-white/60 dark:text-gray-400 dark:hover:bg-white/5'} ${(local || running) && !on ? 'opacity-50' : ''}`}
                      >
                        <div className={`text-sm font-bold ${on ? 'text-cyan-700 dark:text-cyan-300' : ''}`}>
                          {m === 'pulse' ? 'Trigger' : 'Interlock'}
                          <span className="ml-1.5 rounded bg-gray-100 px-1 text-[10px] text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                            {m === 'pulse' ? 'PULSE' : 'LATCH'}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] leading-snug text-gray-500 dark:text-gray-400">
                          {m === 'pulse' ? t('chiller_pumps.start_pulse_d') : t('chiller_pumps.start_hold_d')}
                        </div>
                      </button>
                    );
                  })}
                </div>
                {(local || running) && (
                  <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-400">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {local ? t('chiller_pumps.local_reason') : t('chiller_pumps.start_mode_running')}
                  </p>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className={lbl}>
                  {t('chiller_pumps.pulse')}
                  <div className={box}>
                    <input
                      type="number"
                      min={300}
                      max={5000}
                      step={100}
                      value={f.pulseMs}
                      onChange={(e) => setF({ ...f, pulseMs: Number(e.target.value) })}
                      className={boxIn}
                    />
                    <span className={boxUnit}>ms</span>
                  </div>
                </label>
                <p className="self-end pb-2 text-[11px] text-gray-500 dark:text-gray-400">{t('chiller_pumps.pulse_hint')}</p>
              </div>
              {/* เงื่อนไขวาล์ว (D190) — เปลี่ยนได้เฉพาะ REMOTE + ปั๊มหยุด ; มีผลเมื่อ PLC ใช้ ladder v10 */}
              <div>
                <div className={lbl}>{t('chiller_pumps.valve_il.title')}</div>
                <div className="mt-1 grid grid-cols-3 gap-1 rounded-lg bg-gray-100 p-1 dark:bg-gray-800">
                  {([0, 1, 2] as const).map((m) => {
                    const on = (f.valveInterlock ?? 1) === m;
                    const off = local || running || f.valveInterlock === undefined;
                    return (
                      <button
                        key={m}
                        type="button"
                        disabled={off}
                        aria-pressed={on}
                        onClick={() => setF({ ...f, valveInterlock: m, valves: m !== 2 && f.valves === 0 ? 3 : f.valves })}
                        className={`min-h-[40px] rounded-md px-2 py-1.5 text-center text-xs font-bold transition-colors disabled:cursor-not-allowed ${on ? 'bg-white text-cyan-700 shadow-sm ring-1 ring-cyan-500 dark:bg-gray-900 dark:text-cyan-300' : 'text-gray-500 hover:bg-white/60 dark:text-gray-400 dark:hover:bg-white/5'} ${off && !on ? 'opacity-50' : ''}`}
                      >
                        {t(`chiller_pumps.valve_il.m${m}`)}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">
                  {f.valveInterlock === undefined ? t('chiller_pumps.test.need_restart') : t('chiller_pumps.valve_il.hint')}
                </p>
                {(f.valveInterlock ?? 1) > 0 && (
                  <p className="mt-1 flex items-start gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                    <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
                    {t(`chiller_pumps.valve_il.warn${f.valveInterlock}`)}
                  </p>
                )}
                {(local || running) && (
                  <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                    {local ? t('chiller_pumps.local_reason') : t('chiller_pumps.valve_il.running')}
                  </p>
                )}
              </div>
              {/* ลำดับเปิด/ปิด (D187–D189) — เปลี่ยนได้เฉพาะ REMOTE + ปั๊มหยุด */}
              <div>
                <div className={`${lbl} flex items-center gap-1.5`}>
                  {t('chiller_pumps.seq.title')}
                  {tagsOn && (
                    <>
                      <IoTag tag="D187" />
                      {f.seqMode === 2 && (
                        <>
                          <IoTag tag="D188" />
                          <IoTag tag="D189" />
                        </>
                      )}
                    </>
                  )}
                </div>
                <div className="mt-1 grid grid-cols-2 gap-1 rounded-lg bg-gray-100 p-1 dark:bg-gray-800">
                  {([1, 2] as const).map((m) => {
                    const on = f.seqMode === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        disabled={local || running}
                        aria-pressed={on}
                        onClick={() => setF({ ...f, seqMode: m })}
                        className={`rounded-md px-3 py-2 text-left transition-colors disabled:cursor-not-allowed ${on ? 'bg-white shadow-sm ring-1 ring-cyan-500 dark:bg-gray-900' : 'text-gray-500 hover:bg-white/60 dark:text-gray-400 dark:hover:bg-white/5'} ${(local || running) && !on ? 'opacity-50' : ''}`}
                      >
                        <div className={`text-sm font-bold ${on ? 'text-cyan-700 dark:text-cyan-300' : ''}`}>{t(`chiller_pumps.seq.m${m}`)}</div>
                        <div className="mt-0.5 text-[11px] leading-snug text-gray-500 dark:text-gray-400">
                          {t(`chiller_pumps.seq.m${m}_d`, { a: f.seqStartDelaySec, b: f.seqStopDelaySec, n: f.schedule.runOnMin })}
                        </div>
                      </button>
                    );
                  })}
                </div>
                {(local || running) && (
                  <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-400">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {local ? t('chiller_pumps.local_reason') : t('chiller_pumps.seq.locked_running')}
                  </p>
                )}
                {f.seqMode === 2 && (
                  <div className="mt-2 grid grid-cols-2 gap-3">
                    {num('seqStartDelaySec', t('chiller_pumps.seq.start_delay'), 0, 600, t('chiller_pumps.u_sec'), local || running)}
                    {num('seqStopDelaySec', t('chiller_pumps.seq.stop_delay'), 0, 1800, t('chiller_pumps.u_sec'), local || running)}
                  </div>
                )}
                {f.seqMode === 2 && !f.followChiller && (
                  <p className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-red-600 dark:text-red-400">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {t('chiller_pumps.seq.need_follow')}
                  </p>
                )}
              </div>
              {/* วิธีสั่งเปิด/ปิดชิลเลอร์ (step 80) */}
              {f.chillerStart !== undefined && (
                <div>
                  <div className={lbl}>{t('chiller_pumps.cs.title')}</div>
                  <div className="mt-1 grid grid-cols-2 gap-1 rounded-lg bg-gray-100 p-1 dark:bg-gray-800">
                    {(['server', 'plc'] as const).map((m) => {
                      const on = f.chillerStart === m;
                      return (
                        <button
                          key={m}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setF({ ...f, chillerStart: m })}
                          className={`rounded-md px-3 py-2 text-left transition-colors ${on ? 'bg-white shadow-sm ring-1 ring-cyan-500 dark:bg-gray-900' : 'text-gray-500 hover:bg-white/60 dark:text-gray-400 dark:hover:bg-white/5'}`}
                        >
                          <div className={`text-sm font-bold ${on ? 'text-cyan-700 dark:text-cyan-300' : ''}`}>{t(`chiller_pumps.cs.${m}`)}</div>
                          <div className="mt-0.5 text-[11px] leading-snug text-gray-500 dark:text-gray-400">{t(`chiller_pumps.cs.${m}_d`)}</div>
                        </button>
                      );
                    })}
                  </div>
                  {f.chillerStart === 'server' && f.seqMode !== 2 && (
                    <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {t('chiller_pumps.cs.seq1_note')}
                    </p>
                  )}
                </div>
              )}
              <ToggleRow checked={f.followChiller} onChange={(v) => setF({ ...f, followChiller: v })} label={t('chiller_pumps.follow_plc')} />
              <ToggleRow
                checked={f.dryRun || !realWritesAllowed}
                disabled={!realWritesAllowed}
                onChange={(v) => setF({ ...f, dryRun: v })}
                label={t('chiller_pumps.dry_toggle')}
                hint={realWritesAllowed ? undefined : t('chiller_pumps.dry_locked')}
              />
            </SetSection>
          </div>
          {/* กำหนด I/O เอง (D170–D186) — เขียนแยกจากปุ่มบันทึก */}
          <IoMapSection io={io} base={tp.ioMapD ?? 170} />
          {/* ตาราง address / การต่อสาย — ขั้นสูง (พับไว้) */}
          <details className="group rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
            <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                <Table2 className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-gray-800 dark:text-gray-100">
                  {t('chiller_pumps.plc_map')}
                  <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                    {t('chiller_pumps.adv')}
                  </span>
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
                    {tp.brand}
                  </span>
                </div>
                <div className="text-xs text-gray-500 dark:text-gray-400">{t('chiller_pumps.sec_map_d')}</div>
              </div>
              <ChevronDown className="h-4 w-4 shrink-0 text-gray-400 transition-transform group-open:rotate-180" />
            </summary>
            <div className="border-t border-gray-200 p-4 dark:border-gray-700">
              <>
                <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">{t(`chiller_pumps.plc_map_notes.${tp.noteKey}`)}</p>
                {/* 2 คอลัมน์: เว็บ → PLC | PLC → เว็บ (จอเล็ก = คอลัมน์เดียว) */}
                <div className="mt-2 grid gap-4 lg:grid-cols-2">
                  {(['w', 'r'] as const).map((dir) => (
                    <div key={dir} className="overflow-hidden rounded-lg border border-gray-300 dark:border-gray-700">
                      <div className="border-b border-gray-300 bg-cyan-50 px-2 py-1 text-[11px] font-bold text-cyan-700 dark:border-gray-700 dark:bg-cyan-500/10 dark:text-cyan-300">
                        {dir === 'w' ? t('chiller_pumps.dir_w') : t('chiller_pumps.dir_r')}
                      </div>
                      <table className="w-full border-collapse text-xs">
                        <thead className="bg-gray-100 text-left text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                          <tr>
                            <th className="border-l border-gray-200 px-2 py-1.5 font-semibold first:border-l-0 dark:border-gray-700">
                              {t('chiller_pumps.plc_sig')}
                            </th>

                            <th className="border-l border-gray-200 px-2 py-1.5 font-semibold first:border-l-0 dark:border-gray-700">PLC</th>
                            <th className="border-l border-gray-200 px-2 py-1.5 font-semibold first:border-l-0 dark:border-gray-700">Area</th>
                            <th className="border-l border-gray-200 px-2 py-1.5 font-semibold first:border-l-0 dark:border-gray-700">Address</th>
                            <th className="border-l border-gray-200 px-2 py-1.5 font-semibold dark:border-gray-700">Bit</th>
                          </tr>
                        </thead>
                        <tbody>
                          {PLC_SIGNALS.filter(([, d]) => d === dir).map(([k, d]) => {
                            const e = f.plcMap[k];
                            const set = (patch: Partial<typeof e>) => setF({ ...f, plcMap: { ...f.plcMap, [k]: { ...e, ...patch } } });
                            const areas: PlcArea[] = d === 'w' ? ['holding', 'coil'] : ['holding', 'input', 'coil', 'discrete'];
                            return (
                              <tr
                                key={k}
                                className="border-t border-gray-200 odd:bg-white even:bg-gray-50/70 dark:border-gray-700 dark:odd:bg-transparent dark:even:bg-white/[0.03]"
                              >
                                <td className="px-2 py-1 text-gray-700 dark:text-gray-200">{t(`chiller_pumps.sig.${k}`)}</td>
                                <td className="border-l border-gray-200 px-2 py-1 dark:border-gray-700">
                                  {/* พิมพ์ D100 / M10 / Y10 / X7 แล้ว Enter หรือคลิกออก → แปลงเป็น area + address */}
                                  <input
                                    key={`${e.area}:${e.addr}`}
                                    defaultValue={plcName(e, tp, f.dBase)}
                                    placeholder="D100"
                                    title={t('chiller_pumps.plc_elem_hint')}
                                    onKeyDown={(ev) => ev.key === 'Enter' && (ev.target as HTMLInputElement).blur()}
                                    onBlur={(ev) => {
                                      const r = plcParse(ev.target.value, tp, f.dBase);
                                      if (r && (d === 'r' || r.area === 'holding' || r.area === 'coil')) set({ ...r, bit: -1 });
                                      else ev.target.value = plcName(e, tp, f.dBase);
                                    }}
                                    className={`${selSm} w-16 font-mono uppercase`}
                                  />
                                </td>
                                <td className="border-l border-gray-200 px-2 py-1 dark:border-gray-700">
                                  <select value={e.area} onChange={(ev) => set({ area: ev.target.value as PlcArea })} className={selSm}>
                                    {areas.map((a) => (
                                      <option key={a} value={a}>
                                        {a}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td className="border-l border-gray-200 px-2 py-1 dark:border-gray-700">
                                  <input
                                    type="number"
                                    min={0}
                                    max={65535}
                                    value={e.addr}
                                    onChange={(ev) => set({ addr: Number(ev.target.value) })}
                                    className={`${selSm} w-20`}
                                  />
                                </td>
                                <td className="border-l border-gray-200 px-2 py-1 dark:border-gray-700">
                                  <input
                                    type="number"
                                    min={-1}
                                    max={15}
                                    value={e.bit}
                                    disabled={e.area === 'coil' || e.area === 'discrete'}
                                    onChange={(ev) => set({ bit: Number(ev.target.value) })}
                                    className={`${selSm} w-14 disabled:opacity-40`}
                                  />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </div>
              </>
            </div>
          </details>
        </div>
        <div className="flex shrink-0 justify-end gap-2 border-t border-gray-200 px-6 py-3 dark:border-gray-800">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 dark:border-gray-700 dark:text-gray-200"
          >
            {t('swal.buttons.cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-bold text-white hover:bg-brand-600 disabled:opacity-50"
          >
            {t('chiller_pumps.save')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
