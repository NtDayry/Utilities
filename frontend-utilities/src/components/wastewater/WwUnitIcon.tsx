import { Cpu, Droplets, Filter, Flame, Fuel, Gauge, Layers, Sun, Waves, Wind, Zap } from 'lucide-react';
import type { WwIcon } from '@/types/point.types';

const ICONS = { eq: Waves, eqpump: Zap, aer: Wind, anae: Layers, sand: Filter, pool: Droplets, panel: Cpu, boiler: Flame, fuel: Fuel, solar: Sun, generic: Gauge } as const;

/** ไอคอนของแต่ละหน่วยบำบัดน้ำเสีย (ตั้งได้ในหน้า "ตั้งค่า MQTT") */
export default function WwUnitIcon({ unit, className = 'h-4.5 w-4.5' }: { unit: WwIcon | string; className?: string }) {
  const Icon = ICONS[unit as WwIcon] ?? Gauge;
  return <Icon className={className} />;
}
