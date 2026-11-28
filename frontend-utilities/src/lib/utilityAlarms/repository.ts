/**
 * ที่เก็บการตั้งค่าการแจ้งเตือน + การรับทราบ alarm
 *
 * - กฎ (rules) และผู้รับแจ้ง (targets): backend /api/utilities/alarms/{system}/{rules|targets} — ทุกเครื่องเห็นค่าเดียวกัน
 *   ค่าเดิมที่เคยเก็บใน localStorage ของเบราว์เซอร์: admin เปิดหน้าครั้งแรกแล้ว backend ยังไม่มีค่า → ย้ายขึ้น backend ให้
 * - การรับทราบ: ผ่าน API (ackUtilityAlarmEvents)
 */
import { getAlarmRules, getAlarmTargets, putAlarmRules, putAlarmTargets } from '@/api/utilities/utilitiesApi';
import { defaultRule } from './catalog';
import type { AlarmRule, AlarmSensorDef, NotifyTargets, UtilitySystem } from './types';

const LEGACY_RULES_KEY = (s: UtilitySystem) => `utility-alarm-rules:v1:${s}`;
const LEGACY_TARGETS_KEY = (s: UtilitySystem) => `utility-alarm-targets:v1:${s}`;

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
const isEmpty = (o: object | null | undefined) => !o || Object.keys(o).length === 0;

export type RuleMap = Record<string, AlarmRule>;

/** กฎทุกตัวของระบบ = ค่าตั้งต้นจาก catalog ทับด้วยค่าที่บันทึกไว้ (เซนเซอร์ใหม่ได้ค่าตั้งต้นอัตโนมัติ) */
function mergeRules(sensors: AlarmSensorDef[], saved: Partial<RuleMap>): RuleMap {
  const out: RuleMap = {};
  for (const s of sensors) out[s.key] = { ...defaultRule(s), ...(saved[s.key] ?? {}), sensorKey: s.key };
  return out;
}

export function defaultRules(sensors: AlarmSensorDef[]): RuleMap {
  const out: RuleMap = {};
  for (const s of sensors) out[s.key] = defaultRule(s);
  return out;
}

/** โหลดกฎจาก backend (canMigrate = admin: ย้ายค่าเดิมจาก localStorage ถ้า backend ยังไม่มี) */
export async function loadRules(system: UtilitySystem, sensors: AlarmSensorDef[], canMigrate = false): Promise<RuleMap> {
  let saved = (await getAlarmRules(system)) as Partial<RuleMap>;
  const legacy = readJson<Partial<RuleMap>>(LEGACY_RULES_KEY(system));
  if (isEmpty(saved) && !isEmpty(legacy) && canMigrate) {
    const merged = mergeRules(sensors, legacy!);
    await putAlarmRules(system, merged);
    localStorage.removeItem(LEGACY_RULES_KEY(system));
    saved = merged;
  }
  return mergeRules(sensors, saved);
}

export async function saveRules(system: UtilitySystem, rules: RuleMap): Promise<void> {
  await putAlarmRules(system, rules);
}

export const DEFAULT_TARGETS: NotifyTargets = {
  emails: '',
  lineTarget: '',
  quietStart: '',
  quietEnd: '',
  criticalIgnoresQuiet: true,
};

export async function loadTargets(system: UtilitySystem, canMigrate = false): Promise<NotifyTargets> {
  let saved = (await getAlarmTargets(system)) as Partial<NotifyTargets>;
  const legacy = readJson<Partial<NotifyTargets>>(LEGACY_TARGETS_KEY(system));
  if (isEmpty(saved) && !isEmpty(legacy) && canMigrate) {
    const merged = { ...DEFAULT_TARGETS, ...legacy };
    await putAlarmTargets(system, merged);
    localStorage.removeItem(LEGACY_TARGETS_KEY(system));
    saved = merged;
  }
  return { ...DEFAULT_TARGETS, ...saved };
}
export async function saveTargets(system: UtilitySystem, t: NotifyTargets): Promise<void> {
  await putAlarmTargets(system, t);
}
