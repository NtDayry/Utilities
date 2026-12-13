/** ระบบไฟฟ้า — ค่าที่ใช้แสดงผลจากค่าล่าสุดของ backend (ไม่มีข้อมูลจำลอง) */
import { URL } from '@/api';
import type { ElectricalType, PointConfig, PointLatest, PointsSummary } from '@/types/point.types';
import { periodTotal } from '@/hooks/usePoints';
import { isConnected, isOn } from '@/lib/points/model';

export const EL_GROUPS: { id: string; types: ElectricalType[] }[] = [
  { id: 'el_main', types: ['main'] },
  { id: 'el_tr', types: ['transformer'] },
  { id: 'el_load', types: ['chiller', 'utility'] },
  { id: 'el_gen', types: ['generator', 'ats'] },
];

export const electricalDetailPath = (id: string) => URL.ELECTRICAL_POINT_ROUTE.replace(':pointKey', encodeURIComponent(id));

export interface ElectricalReading {
  kw: number | null;
  kva: number | null;
  kvar: number | null;
  pf: number | null;
  hz: number | null;
  vLL: number | null;
  aAvg: number | null;
  kwh: number | null;
  /** vLL = แรงดันสาย L1-L2 / L2-L3 / L3-L1 (llName) ของแถวเฟสนั้น */
  phases: { name: 'L1' | 'L2' | 'L3'; llName: string; vLN: number | null; vLL: number | null; a: number | null; kw: number | null }[];
  unbalancePct: number | null;
  loadPct: number | null;
  phaseLoss: boolean | null;
  /** เครื่องปั่นไฟ */
  gen: {
    running: boolean | null; fuelPct: number | null; fuelL: number | null; runHours: number | null; batteryV: number | null; coolantC: number | null; oilBar: number | null; fault: boolean | null;
    trip: boolean | null; warning: boolean | null; rpm: number | null; loadPct: number | null; mode: number | null; starts: number | null;
    /** ไฟหลัก (ที่คอนโทรลเลอร์วัด) — mainsOk = แรงดัน ≥ 100 V */
    mainsV: number | null; mainsHz: number | null; mainsOk: boolean | null;
    /** แหล่งจ่ายโหลดตอนนี้: เครื่องปั่นไฟเดินและมีกำลังจ่ายออก = 'gen' */
    supply: 'gen' | 'mains' | null;
  };
  at: number | null;
  stale: boolean;
}

const LL_KEYS = ['v_l12', 'v_l23', 'v_l31'];
const LL_NAMES = ['L1-L2', 'L2-L3', 'L3-L1'];
const v = (m: Record<string, number> | undefined, k: string) => (m && typeof m[k] === 'number' && Number.isFinite(m[k]) ? m[k] : null);

const flag = (m: Record<string, number> | undefined, k: string) => (v(m, k) === null ? null : v(m, k)! >= 0.5);
function genSupply(m: Record<string, number> | undefined): 'gen' | 'mains' | null {
  const run = flag(m, 'running');
  const kw = v(m, 'kw');
  const mv = v(m, 'mains_v');
  if (run && kw !== null && kw > 0.5) return 'gen';
  if (mv !== null) return mv >= 100 ? 'mains' : null;
  return run === null ? null : 'mains';
}

/** โหมดของคอนโทรลเลอร์ DSE (GenComm 3/4) → key ของคำแปล electrical.gen.mode_* */
export const GEN_MODES = ['stop', 'auto', 'manual', 'test_on_load', 'auto_manual_restore', 'user', 'test_off_load', 'off'] as const;

export function readingOf(l: PointLatest | undefined): ElectricalReading {
  const m = l?.metrics;
  const pl = v(m, 'phase_loss');
  return {
    kw: v(m, 'kw'),
    kva: v(m, 'kva'),
    kvar: v(m, 'kvar'),
    pf: v(m, 'pf'),
    hz: v(m, 'hz'),
    vLL: v(m, 'v_ll'),
    aAvg: v(m, 'a_avg'),
    kwh: v(m, 'kwh'),
    phases: (['L1', 'L2', 'L3'] as const).map((name, i) => ({ name, llName: LL_NAMES[i], vLN: v(m, `v_l${i + 1}`), vLL: v(m, LL_KEYS[i]), a: v(m, `a_l${i + 1}`), kw: v(m, `kw_l${i + 1}`) })),
    unbalancePct: v(m, 'unbalance_pct'),
    loadPct: v(m, 'load_pct'),
    phaseLoss: pl === null ? null : pl >= 0.5,
    gen: {
      running: v(m, 'running') === null ? null : v(m, 'running')! >= 0.5,
      fuelPct: v(m, 'fuel_pct'),
      fuelL: v(m, 'fuel_l'),
      runHours: v(m, 'run_hours'),
      batteryV: v(m, 'battery_v'),
      coolantC: v(m, 'coolant_c'),
      oilBar: v(m, 'oil_bar'),
      fault: v(m, 'gen_fault') === null ? null : v(m, 'gen_fault')! >= 0.5,
      trip: flag(m, 'gen_trip'),
      warning: flag(m, 'gen_warning'),
      rpm: v(m, 'rpm'),
      loadPct: v(m, 'gen_load_pct'),
      mode: v(m, 'control_mode'),
      starts: v(m, 'starts'),
      mainsV: v(m, 'mains_v'),
      mainsHz: v(m, 'mains_hz'),
      mainsOk: v(m, 'mains_v') === null ? null : v(m, 'mains_v')! >= 100,
      supply: genSupply(m),
    },
    at: l?.at ? Date.parse(l.at) : null,
    stale: l ? l.stale : true,
  };
}

export type ElStatusKey = 'normal' | 'watch' | 'overload' | 'fault' | 'low_fuel' | 'offline' | 'not_connected';
/** สถานะของจุดวัด: โหลด ≥ 90% = เกินพิกัด · ≥ 80% / PF < 0.9 / กระแสไม่สมดุล > 5% = เฝ้าระวัง */
export function pointStatus(p: PointConfig, r: ElectricalReading): { tone: 'ok' | 'warn' | 'error' | 'idle'; key: ElStatusKey } {
  if (!isConnected(p)) return { tone: 'idle', key: 'not_connected' };
  if (r.at === null || r.stale) return { tone: 'idle', key: 'offline' };
  // เครื่องปั่นไฟ: ขัดข้อง = ผิดปกติ · น้ำมัน < 15% = ผิดปกติ, < 30% = เฝ้าระวัง
  if (r.gen.fault || r.gen.trip) return { tone: 'error', key: 'fault' };
  if (r.gen.fuelPct !== null && r.gen.fuelPct < 30) return { tone: r.gen.fuelPct < 15 ? 'error' : 'warn', key: 'low_fuel' };
  if (r.phaseLoss || (r.loadPct !== null && r.loadPct >= 90)) return { tone: 'error', key: 'overload' };
  if ((r.loadPct ?? 0) >= 80 || (r.pf !== null && r.pf < 0.9) || (r.unbalancePct ?? 0) > 5) return { tone: 'warn', key: 'watch' };
  return { tone: 'ok', key: 'normal' };
}

/** พลังงาน (kWh) ของช่วง: เลขมิเตอร์ kWh ถ้าเปิดใช้ ไม่งั้นอินทิเกรตกำลังไฟฟ้า (kW) */
export const energyOf = (p: PointConfig, summary: PointsSummary | null, period: 'today' | 'yesterday' | 'month') =>
  periodTotal(summary, p.id, isOn(p, 'kwh') ? 'kwh' : null, 'kw', period);

/** แหล่งของค่ากำลังไฟฟ้า (kW) สำหรับกราฟย้อนหลัง */
export const hasPower = (p: PointConfig) => isOn(p, 'kw') || ['kw_l1', 'kw_l2', 'kw_l3'].every((k) => isOn(p, k)) || isOn(p, 'kva');
