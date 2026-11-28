import { Droplets, Flame, Fuel, Gauge } from 'lucide-react';
import { FreeSystemDashboard, type KpiContext, type KpiResult } from '@/components/free-system/FreeSystemViews';
import { firstValue } from '@/lib/points/freeSystems';
import { fmtNum } from '@/utils/format';

/**
 * ภาพรวมระบบ Boiler (น้ำมันดีเซล) — แรงดันสตีม · ระดับน้ำมัน · ระดับถังน้ำสำรอง · สถานะหัวเผา
 * ค่าทั้งหมดจากฐานข้อมูล (ค่าล่าสุดที่ backend รับจาก MQTT + ข้อมูลย้อนหลัง) — ไม่มีข้อมูลจำลอง
 */
function boilerKpis({ t, units, latest, live, one, badge, rangeSub }: KpiContext): KpiResult {
  const steam = one('steam_bar');
  const fuel = one('fuel_pct');
  const feed = one('feed_tank_pct');
  const burner = firstValue(units, latest, 'running');
  return {
    kpis: [
      { icon: <Gauge className="h-4.5 w-4.5" />, label: t('free_system.kpi.steam'), value: fmtNum(steam.v, steam.f?.dp ?? 2), unit: steam.f?.unit ?? 'bar', sub: rangeSub(steam.f), badge: badge(steam.tone, steam.v) },
      { icon: <Fuel className="h-4.5 w-4.5" />, label: t('free_system.kpi.fuel'), value: fmtNum(fuel.v, fuel.f?.dp ?? 1), unit: fuel.f?.unit ?? '%', sub: rangeSub(fuel.f), badge: badge(fuel.tone, fuel.v) },
      { icon: <Droplets className="h-4.5 w-4.5" />, label: t('free_system.kpi.feed'), value: fmtNum(feed.v, feed.f?.dp ?? 1), unit: feed.f?.unit ?? '%', sub: rangeSub(feed.f), badge: badge(feed.tone, feed.v) },
      {
        icon: <Flame className="h-4.5 w-4.5" />,
        label: t('free_system.kpi.burner'),
        value: burner === null ? '—' : burner ? 'ON' : 'OFF',
        unit: '',
        sub: `${t('free_system.online_units')} ${live} / ${units.length}`,
      },
    ],
    chartKey: 'steam_bar',
  };
}

export default function BoilerDashboardPage() {
  return <FreeSystemDashboard domain="boiler" buildKpis={boilerKpis} />;
}
