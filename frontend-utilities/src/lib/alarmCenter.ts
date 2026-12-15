/**
 * Alarm รวมทุกระบบ (กระดิ่งที่ header / โหมด HMI + หน้า /alarms)
 *
 * แหล่งข้อมูล (ไม่ต้องมี API ใหม่ใน backend):
 *   ระบบ utility (ประปา / ไฟฟ้า / น้ำเสีย / Boiler / โซลาร์) — GET /api/utilities/alarms/events?active=true
 *     + โหลดใหม่ทันทีเมื่อ backend แจ้ง alarm เกิด / จบ / รับทราบ ทาง WebSocket (backendBridge.onAlarm)
 *   Purified Water — GET /alerts/events?active_only=true (ไม่มีการแจ้งทาง WebSocket → โหลดซ้ำทุก POLL_MS)
 * กรองตามสิทธิ์ดูหน้า alarm ของแต่ละระบบ (role ที่ไม่มีสิทธิ์ระบบไหน จะไม่เห็น alarm ของระบบนั้น)
 * การแสดงที่กระดิ่ง / ผัง 3D ตามการตั้งค่าแยกความรุนแรง (lib/alarmDisplay.ts) และ "แจ้งเตือนบนเว็บ" ของกฎ (notifyWeb)
 * โหลดทั้ง alarm ที่ยังไม่จบ + ที่จบแล้วแต่ยังไม่รับทราบ (LATCH_DAYS วันล่าสุด) สำหรับตัวเลือก "ค้างจนกว่าจะรับทราบ"
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ackUtilityAlarmEvents, getUtilityAlarmEvents } from '@/api/utilities/utilitiesApi';
import { acknowledgeAlertEvent, getAlertEvents, type AlertEvent } from '@/api/alerts/alertEvents';
import { getSensorRegistry } from '@/api/sensors/sensorRegistry';
import { PW_GROUPS } from '@/lib/purifiedWater';
import { backendBridge } from '@/lib/mqtt/backendBridge';
import { PermissionConfig } from '@/config/permission.config';
import { usePermissionChecker } from '@/hooks/usePermission';
import type { AlarmLevel, AlarmSeverity, UtilityAlarmEvent, UtilitySystem } from '@/lib/utilityAlarms/types';
import { URL } from '@/api';
import { useAlarmDisplay, type AlarmDisplaySettings } from '@/lib/alarmDisplay';

export type AlarmSource = UtilitySystem | 'purified';

/** ลำดับการแสดงระบบ (การ์ดสรุป / ตัวกรอง) */
export const ALARM_SOURCES: AlarmSource[] = ['purified', 'water', 'electrical', 'wastewater', 'boiler', 'solar', 'chiller'];

/** สิทธิ์ดู alarm ของแต่ละระบบ (สิทธิ์เดียวกับหน้า alarm ของระบบนั้น) */
export const SOURCE_PERMISSION: Record<AlarmSource, readonly string[]> = {
  purified: PermissionConfig.Routes.alarm_reports,
  water: PermissionConfig.Routes.water_alarms,
  electrical: PermissionConfig.Routes.electrical_alarms,
  wastewater: PermissionConfig.Routes.wastewater_alarms,
  boiler: PermissionConfig.Routes.boiler_alarms,
  solar: PermissionConfig.Routes.solar_alarms,
  chiller: PermissionConfig.Routes.chiller_alarms,
};

/** หน้า alarm ของแต่ละระบบ (กดรายการในกระดิ่ง → ไปหน้านี้) */
export const SOURCE_ALARMS_PATH: Record<AlarmSource, string> = {
  purified: URL.PURIFIED_WATER_ALARMS,
  water: URL.WATER_SUPPLY_ALARMS,
  electrical: URL.ELECTRICAL_ALARMS,
  wastewater: URL.WASTEWATER_ALARMS,
  boiler: URL.BOILER_ALARMS,
  solar: URL.SOLAR_ALARMS,
  chiller: URL.CHILLER_ALARMS,
};


/** รูปแบบเดียวกันของ alarm ทุกระบบ */
export interface CenterAlarm {
  /** unique ข้ามระบบ: `${source}:${id}` */
  key: string;
  source: AlarmSource;
  id: string;
  /** อุปกรณ์/จุดในฐานข้อมูล (utility: id ของจุด/ระบบ ; Purified Water: device_name) — ใช้จับคู่กับจุดบนผัง 3D */
  ref: string;
  /** metric ดิบ (utility: metricName ; Purified Water: metric_name) */
  metric: string;
  /** กฎตั้ง "แจ้งเตือนบนเว็บ" ไว้ (false = ไม่แสดงที่กระดิ่ง / ผัง 3D) */
  notifyWeb: boolean;
  nameTh: string;
  nameEn: string;
  deviceTh: string;
  deviceEn: string;
  /** HH/H/L/LL/STATE/COMM — Purified Water ไม่มี (ใช้ severity) */
  level: AlarmLevel | null;
  severity: AlarmSeverity;
  value: number | null;
  limit: number | null;
  unit: string;
  dp: number;
  startedAt: string;
  endedAt: string | null;
  durationSec: number | null;
  acknowledged: boolean;
  ackBy: string | null;
  ackAt: string | null;
}

const SEVERITIES: AlarmSeverity[] = ['critical', 'warning', 'info'];
const normSeverity = (s: string | null | undefined): AlarmSeverity => (SEVERITIES.includes(s as AlarmSeverity) ? (s as AlarmSeverity) : 'warning');

export function fromUtility(e: UtilityAlarmEvent): CenterAlarm {
  return {
    key: `${e.system}:${e.id}`,
    source: e.system,
    id: e.id,
    ref: e.deviceName,
    metric: e.metricName,
    notifyWeb: e.notifyWeb !== false,
    nameTh: e.th || e.metricName,
    nameEn: e.en || e.metricName,
    deviceTh: e.deviceTh || e.deviceName,
    deviceEn: e.deviceEn || e.deviceName,
    level: e.level,
    severity: normSeverity(e.severity),
    value: e.value,
    limit: e.limit,
    unit: e.unit,
    dp: e.dp,
    startedAt: e.startedAt,
    endedAt: e.endedAt,
    durationSec: e.durationSec,
    acknowledged: e.acknowledged,
    ackBy: e.ackBy,
    ackAt: e.ackAt,
  };
}

/* ===== ชื่อแสดงของค่า/อุปกรณ์ Purified Water (alarm ของ PW มีแต่ metric_name / device_name ดิบ) ===== */
// ชื่อค่า: display_name ในรายการเซนเซอร์ (หน้า purified-water/settings) → ชื่อในหน้าภาพรวม PW → แปลง snake_case เป็นคำ
// ชื่ออุปกรณ์: ชื่อกลุ่มในหน้าภาพรวม PW ที่มีค่านั้น / อุปกรณ์นั้น → แปลง snake_case เป็นคำ
const titleCase = (s: string) =>
  s
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
const PW_METRIC_LABEL = new Map<string, string>();
const PW_METRIC_GROUP = new Map<string, string>();
const PW_DEVICE_GROUP = new Map<string, string>();
for (const g of PW_GROUPS)
  for (const it of g.items) {
    PW_METRIC_LABEL.set(it.metric, it.label);
    PW_METRIC_GROUP.set(it.metric, g.title);
    PW_DEVICE_GROUP.set(it.device, g.title);
    if (it.temp) {
      PW_METRIC_LABEL.set(it.temp, `${it.label} Temp`);
      PW_METRIC_GROUP.set(it.temp, g.title);
    }
  }
let pwRegistryNames: Map<string, string> | null = null;
async function loadPwNames() {
  if (pwRegistryNames) return;
  const reg = await getSensorRegistry();
  pwRegistryNames = new Map(reg.filter((r) => r.display_name).map((r) => [r.metric_name, r.display_name]));
}
export const pwMetricName = (metric: string) => pwRegistryNames?.get(metric) || PW_METRIC_LABEL.get(metric) || titleCase(metric);
export const pwDeviceName = (device: string, metric = '') => PW_METRIC_GROUP.get(metric) || PW_DEVICE_GROUP.get(device) || titleCase(device);
/** ชื่อแสดงของค่า/อุปกรณ์ PW สำหรับหน้าที่แสดง alarm ของ PW เอง (โหลดรายการเซนเซอร์ แล้ววาดใหม่เมื่อได้ชื่อ) */
export function usePwNames() {
  const [, setVer] = useState(0);
  useEffect(() => {
    if (pwRegistryNames) return;
    let alive = true;
    loadPwNames()
      .then(() => alive && setVer((v) => v + 1))
      .catch((e) => console.warn('[alarm-center] load PW sensor names failed:', e));
    return () => {
      alive = false;
    };
  }, []);
  return { metricName: pwMetricName, deviceName: pwDeviceName };
}

export function fromPurified(e: AlertEvent): CenterAlarm {
  const started = e.triggered_at || e.started_at;
  return {
    key: `purified:${e.id}`,
    source: 'purified',
    id: String(e.id),
    ref: e.device_name,
    metric: e.metric_name,
    notifyWeb: e.notify_web !== false,
    nameTh: pwMetricName(e.metric_name),
    nameEn: pwMetricName(e.metric_name),
    deviceTh: pwDeviceName(e.device_name, e.metric_name),
    deviceEn: pwDeviceName(e.device_name, e.metric_name),
    level: null,
    severity: normSeverity(e.severity),
    value: e.trigger_value,
    limit: null,
    unit: '',
    dp: 2,
    startedAt: started,
    endedAt: e.ended_at,
    durationSec: e.duration_seconds,
    acknowledged: e.acknowledged,
    ackBy: e.acknowledged_by !== null && e.acknowledged_by !== undefined ? String(e.acknowledged_by) : null,
    ackAt: e.acknowledged_at,
  };
}

const SEV_RANK: Record<AlarmSeverity, number> = { critical: 0, warning: 1, info: 2 };
/** ยังไม่รับทราบก่อน → รุนแรงก่อน → ใหม่ก่อน */
export const compareAlarms = (a: CenterAlarm, b: CenterAlarm) =>
  Number(a.acknowledged) - Number(b.acknowledged) || SEV_RANK[a.severity] - SEV_RANK[b.severity] || Date.parse(b.startedAt) - Date.parse(a.startedAt);

/* ======================= store (ระดับ module ใช้ร่วมกันทุก component) ======================= */

const POLL_MS = 15_000;
/** alarm ที่จบแล้วแต่ยังไม่รับทราบ: โหลดย้อนหลังกี่วัน (ตัวเลือก "ค้างจนกว่าจะรับทราบ") */
const LATCH_DAYS = 7;

interface StoreState {
  utility: UtilityAlarmEvent[];
  purified: AlertEvent[];
  loaded: boolean;
  /** โหลดไม่สำเร็จ (แหล่งใดแหล่งหนึ่ง) */
  error: boolean;
}

let state: StoreState = { utility: [], purified: [], loaded: false, error: false };
const listeners = new Set<() => void>();
let refs = 0;
let wantPurified = 0; // จำนวน subscriber ที่มีสิทธิ์ดู Purified Water (ไม่มี = ไม่เรียก API → ไม่โดน 403)
let pollTimer: ReturnType<typeof setTimeout> | undefined;
let debounce: ReturnType<typeof setTimeout> | undefined;
let offBridge: (() => void) | null = null;
let loading: Promise<void> | null = null;
let again = false;

const emit = () => listeners.forEach((fn) => fn());

async function loadOnce(): Promise<void> {
  const since = new Date(Date.now() - LATCH_DAYS * 86_400_000).toISOString();
  const merge = <T extends { id: string | number }>(lists: T[][]) => [...new Map(lists.flat().map((e) => [e.id, e])).values()];
  const [u, p] = await Promise.allSettled([
    Promise.all([
      getUtilityAlarmEvents({ active: true, limit: 1000 }),
      getUtilityAlarmEvents({ acknowledged: false, start: since, limit: 1000 }),
    ]).then(([a, b]) => merge([a.items, b.items])),
    wantPurified > 0
      ? Promise.all([
          getAlertEvents({ active_only: true, limit: 500 }),
          getAlertEvents({ acknowledged: false, start_time: since, limit: 500 }),
        ]).then(([a, b]) => merge([a.items, b.items]))
      : Promise.resolve([] as AlertEvent[]),
    // ชื่อแสดงของค่า PW (โหลดครั้งเดียว ; โหลดไม่ได้ → ใช้ชื่อตั้งต้น แล้วลองใหม่รอบถัดไป)
    wantPurified > 0 ? loadPwNames() : Promise.resolve(),
  ]);
  if (u.status === 'rejected') console.warn('[alarm-center] load utility alarms failed:', u.reason);
  if (p.status === 'rejected') console.warn('[alarm-center] load purified-water alarms failed:', p.reason);
  state = {
    utility: u.status === 'fulfilled' ? u.value : state.utility,
    purified: p.status === 'fulfilled' ? p.value : state.purified,
    loaded: true,
    error: u.status === 'rejected' || p.status === 'rejected',
  };
  emit();
}

/** โหลดใหม่ (ถ้ากำลังโหลดอยู่ → โหลดซ้ำอีกครั้งหลังรอบนี้จบ) */
export function refreshAlarms(): Promise<void> {
  if (loading) {
    again = true;
    return loading;
  }
  clearTimeout(pollTimer);
  loading = loadOnce()
    .catch(() => {})
    .finally(() => {
      loading = null;
      if (again) {
        again = false;
        void refreshAlarms();
      } else if (refs > 0) pollTimer = setTimeout(() => void refreshAlarms(), POLL_MS);
    });
  return loading;
}

function start() {
  offBridge = backendBridge.onAlarm(() => {
    // หลาย alarm มาพร้อมกัน → โหลดครั้งเดียว
    clearTimeout(debounce);
    debounce = setTimeout(() => void refreshAlarms(), 400);
  });
  void refreshAlarms();
}

function stop() {
  offBridge?.();
  offBridge = null;
  clearTimeout(pollTimer);
  clearTimeout(debounce);
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  if (++refs === 1) start();
  return () => {
    listeners.delete(fn);
    if (--refs === 0) stop();
  };
}

const getSnapshot = () => state;

/** รับทราบ alarm (ข้ามระบบได้) — ต้องมีสิทธิ์ alarm:acknowledge */
export async function acknowledgeAlarms(items: CenterAlarm[]): Promise<void> {
  const utilIds = items.filter((a) => a.source !== 'purified' && !a.acknowledged).map((a) => a.id);
  const pwIds = items.filter((a) => a.source === 'purified' && !a.acknowledged).map((a) => Number(a.id));
  try {
    await Promise.all([utilIds.length ? ackUtilityAlarmEvents(utilIds) : null, ...pwIds.map((id) => acknowledgeAlertEvent(id))]);
  } finally {
    await refreshAlarms();
  }
}

/** ระบบที่ผู้ใช้มีสิทธิ์ดู alarm */
export function useAllowedSources(): AlarmSource[] {
  const can = usePermissionChecker();
  return ALARM_SOURCES.filter((s) => can(SOURCE_PERMISSION[s]));
}

/** แสดงที่ปลายทางนี้ไหม (กระดิ่ง / ผัง 3D): กฎเปิดแจ้งบนเว็บ + ความรุนแรงนี้เปิดไว้ + ยังไม่จบ หรือจบแล้วแต่ตั้งค้างจนกว่าจะรับทราบ */
const shows = (a: CenterAlarm, cfg: AlarmDisplaySettings, where: 'bell' | 'map3d') => {
  const c = cfg[a.severity];
  return a.notifyWeb && c[where] && (!a.endedAt || (c.latch && !a.acknowledged));
};

/**
 * alarm ของทุกระบบที่ผู้ใช้มีสิทธิ์ดู (เรียงยังไม่รับทราบ → รุนแรง → ใหม่)
 *   active   = ยังไม่จบทั้งหมด (ไม่กรองตามการตั้งค่าการแสดงผล — ใช้ในหน้า /alarms แท็บ "กำลังเกิด")
 *   alarms   = ที่แสดงในกระดิ่ง ; map = ที่แสดงบนผัง 3D
 *   unacked  = จำนวนที่ยังไม่รับทราบในกระดิ่ง ; blink = มีรายการยังไม่รับทราบของความรุนแรงที่ตั้งให้กะพริบ
 */
export function useActiveAlarms() {
  const allowed = useAllowedSources();
  const cfg = useAlarmDisplay();
  const canPurified = allowed.includes('purified');
  useEffect(() => {
    if (!canPurified) return;
    wantPurified++;
    if (wantPurified === 1 && refs > 0) void refreshAlarms();
    return () => {
      wantPurified--;
    };
  }, [canPurified]);
  const s = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const allowedKey = allowed.join(',');
  return useMemo(() => {
    const ok = new Set(allowedKey.split(','));
    const all = [
      ...s.utility.filter((e) => ok.has(e.system)).map(fromUtility),
      ...(ok.has('purified') ? s.purified.filter((e) => e.triggered_at || e.started_at).map(fromPurified) : []),
    ].sort(compareAlarms);
    const active = all.filter((a) => !a.endedAt);
    const alarms = all.filter((a) => shows(a, cfg, 'bell'));
    const map = all.filter((a) => shows(a, cfg, 'map3d'));
    const bySource = new Map<AlarmSource, { active: number; unacked: number }>();
    for (const a of alarms) {
      const c = bySource.get(a.source) ?? { active: 0, unacked: 0 };
      c.active++;
      if (!a.acknowledged) c.unacked++;
      bySource.set(a.source, c);
    }
    const unackedList = alarms.filter((a) => !a.acknowledged);
    return {
      all,
      active,
      alarms,
      map,
      unacked: unackedList.length,
      unackedList,
      blink: unackedList.some((a) => cfg[a.severity].blink),
      bySource,
      loaded: s.loaded,
      error: s.error,
    };
  }, [s, allowedKey, cfg]);
}
