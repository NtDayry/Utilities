import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Droplets, Flame, Recycle, Snowflake, Sun, Waves, Zap } from 'lucide-react';
import { fmtNum } from '@/components/common/utility-alarms/meta';
import { URL } from '@/api';
import type { AlarmSource, CenterAlarm } from '@/lib/alarmCenter';
import type { AlarmSeverity } from '@/lib/utilityAlarms/types';

/** ไอคอน + สีประจำระบบ (ขนาดเล็กสำหรับรายการ) */
export const SOURCE_ICON: Record<AlarmSource, { icon: ReactNode; tone: string }> = {
  purified: { icon: <Droplets className="size-4" />, tone: 'text-blue-600 bg-blue-50 dark:text-blue-400 dark:bg-blue-500/10' },
  water: { icon: <Waves className="size-4" />, tone: 'text-sky-600 bg-sky-50 dark:text-sky-400 dark:bg-sky-500/10' },
  electrical: { icon: <Zap className="size-4" />, tone: 'text-amber-600 bg-amber-50 dark:text-amber-400 dark:bg-amber-500/10' },
  wastewater: { icon: <Recycle className="size-4" />, tone: 'text-teal-600 bg-teal-50 dark:text-teal-400 dark:bg-teal-500/10' },
  boiler: { icon: <Flame className="size-4" />, tone: 'text-orange-600 bg-orange-50 dark:text-orange-400 dark:bg-orange-500/10' },
  solar: { icon: <Sun className="size-4" />, tone: 'text-yellow-600 bg-yellow-50 dark:text-yellow-400 dark:bg-yellow-500/10' },
  chiller: { icon: <Snowflake className="size-4" />, tone: 'text-cyan-600 bg-cyan-50 dark:text-cyan-400 dark:bg-cyan-500/10' },
};

/** ชื่อระบบ (ใช้คำเดียวกับเมนู) */
export function useSourceName() {
  const { t } = useTranslation();
  const KEY: Record<AlarmSource, string> = {
    purified: 'navbar.purified_water',
    water: 'navbar.water_supply',
    electrical: 'navbar.electrical_system',
    wastewater: 'navbar.wastewater',
    boiler: 'navbar.boiler',
    solar: 'navbar.solar',
    chiller: 'navbar.chiller',
  };
  return (s: AlarmSource) => t(KEY[s]);
}

/** ค่าที่วัดได้ / ขีดจำกัด */
export function alarmValueText(a: CenterAlarm) {
  if (a.value === null) return '';
  const v = `${fmtNum(a.value, a.dp)}${a.unit ? ` ${a.unit}` : ''}`;
  return a.limit !== null ? `${v} / ${fmtNum(a.limit, a.dp)}` : v;
}

/** ลิงก์ "ดูบนผัง 3D": เปิดหน้าแผนผังโรงงานแล้วเลือกจุดที่มี alarm นี้ (หน้าแผนผังหาจุดจาก key เอง) */
export const mapLinkOf = (a: CenterAlarm) => `${URL.HOME}?alarm=${encodeURIComponent(a.key)}`;

/**
 * สีของ alarm ตามความรุนแรง: critical (HH / LL / ขัดข้อง) = แดง, warning (H / L / ขาดการสื่อสาร) = เหลืองอำพัน, info = ฟ้า
 *   ring = ปุ่มกระดิ่งขณะกะพริบ ; soft = ปุ่มกระดิ่งเมื่อรับทราบแล้วทั้งหมด ; row = พื้นแถวที่ยังไม่รับทราบ / ยังเกิดอยู่
 */
export const SEV_TONE: Record<AlarmSeverity, { ring: string; ringBadge: string; soft: string; badge: string; row: string; text: string; dot: string; border: string }> = {
  critical: {
    ring: 'border-error-500 bg-error-500 text-white shadow-[0_0_14px_2px_rgb(239_68_68/0.55)] hover:bg-error-600',
    ringBadge: 'bg-white text-error-600',
    soft: 'border-error-300 bg-error-50 text-error-600 hover:bg-error-100 dark:border-error-500/40 dark:bg-error-500/10 dark:text-error-400',
    badge: 'bg-error-500 text-white',
    row: 'bg-error-50/50 dark:bg-error-500/[0.06]',
    text: 'text-error-600 dark:text-error-400',
    dot: 'bg-error-500',
    border: 'border-error-300 dark:border-error-500/40',
  },
  warning: {
    ring: 'border-amber-500 bg-amber-500 text-white shadow-[0_0_14px_2px_rgb(245_158_11/0.55)] hover:bg-amber-600',
    ringBadge: 'bg-white text-amber-600',
    soft: 'border-amber-300 bg-amber-50 text-amber-600 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-400',
    badge: 'bg-amber-500 text-white',
    row: 'bg-amber-50/60 dark:bg-amber-500/[0.06]',
    text: 'text-amber-600 dark:text-amber-400',
    dot: 'bg-amber-500',
    border: 'border-amber-300 dark:border-amber-500/40',
  },
  info: {
    ring: 'border-sky-500 bg-sky-500 text-white shadow-[0_0_14px_2px_rgb(14_165_233/0.5)] hover:bg-sky-600',
    ringBadge: 'bg-white text-sky-600',
    soft: 'border-sky-300 bg-sky-50 text-sky-600 hover:bg-sky-100 dark:border-sky-500/40 dark:bg-sky-500/10 dark:text-sky-400',
    badge: 'bg-sky-500 text-white',
    row: 'bg-sky-50/60 dark:bg-sky-500/[0.06]',
    text: 'text-sky-600 dark:text-sky-400',
    dot: 'bg-sky-500',
    border: 'border-sky-300 dark:border-sky-500/40',
  },
};

const RANK: Record<AlarmSeverity, number> = { critical: 3, warning: 2, info: 1 };
/** ความรุนแรงสูงสุดในรายการ (ไม่มีรายการ = undefined) */
export const topSeverity = (list: { severity: AlarmSeverity }[]): AlarmSeverity | undefined =>
  list.reduce<AlarmSeverity | undefined>((a, x) => (!a || RANK[x.severity] > RANK[a] ? x.severity : a), undefined);
