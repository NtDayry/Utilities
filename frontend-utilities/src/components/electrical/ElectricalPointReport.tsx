import { memo, useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { FileBarChart } from 'lucide-react';
import DbSensorReport from '@/components/common/reports/DbSensorReport';
import { sensorStore } from '@/components/common/reports/reportUtils';
import { usePointsLatest, usePointsSummary } from '@/hooks/usePoints';
import { energyOf } from '@/lib/points/electrical';
import { useElectricalPointReportsStore } from '@/store/reportsStore';
import { isOn, pointName } from '@/lib/points/model';
import type { PointConfig } from '@/types/point.types';
import type { ReportGroupSpec, ReportSensorSpec, ReportStat } from '@/lib/reports/dbReport';

// กราฟรายงาน: ทุกค่า ยกเว้นเลขมิเตอร์สะสม (เส้นขึ้นอย่างเดียว ดูในตารางแทน) · ตาราง: ทุกคอลัมน์
const isElpChartKey = (k: string) => k !== 'elp_meter';

/** key ของรายงาน → metric ค่าสด (ป้าย LIVE บนกราฟแต่ละอัน) — elp_kwh ใช้พลังงานวันนี้ (คำนวณใน LiveFeeder) */
const LIVE_METRIC: Record<string, string> = {
  elp_kw: 'kw', elp_kva: 'kva', elp_kvar: 'kvar', elp_pf: 'pf', elp_vll: 'v_ll', elp_hz: 'hz', elp_fuel: 'fuel_pct',
  elp_vl1: 'v_l1', elp_vl2: 'v_l2', elp_vl3: 'v_l3', elp_al1: 'a_l1', elp_al2: 'a_l2', elp_al3: 'a_l3',
};
const isElpTableKey = () => true;

/** ค่าสด (ป้าย LIVE บนกราฟรายงาน) — แยก component เพื่อไม่ให้ตาราง render ใหม่ทุกครั้งที่ค่าเปลี่ยน */
function LiveFeeder({ p }: { p: PointConfig }) {
  const id = p.id;
  const latest = usePointsLatest('electrical');
  const summary = usePointsSummary('electrical');
  // พลังงานที่ใช้ "วันนี้" แบบสด: ยอดวันนี้จาก summary (อัปเดตทุก 1 นาที) + เลขมิเตอร์ที่เพิ่มขึ้นหลังจากได้ summary
  const today = energyOf(p, summary, 'today');
  const base = useRef<{ today: number | null; meter: number | null }>({ today: null, meter: null });
  useEffect(() => {
    base.current = { today, meter: null };
  }, [today]);
  useEffect(() => {
    const l = latest[id];
    const m: Record<string, number> = l && !l.stale ? l.metrics : {};
    const vals: Record<string, number | undefined> = Object.fromEntries(Object.entries(LIVE_METRIC).map(([k, metric]) => [k, m[metric]]));
    const meter = typeof m.kwh === 'number' && isOn(p, 'kwh') ? m.kwh : null;
    if (base.current.meter === null && meter !== null) base.current.meter = meter;
    const b = base.current;
    vals.elp_kwh = b.today === null ? undefined : b.today + (meter !== null && b.meter !== null ? Math.max(0, meter - b.meter) : 0);
    sensorStore.set(vals);
  }, [latest, id, p, today]);
  return null;
}

/**
 * ตารางรายงานของจุดวัดไฟฟ้า (ท้ายหน้ารายละเอียด /electricity/meters/:pointKey) — ข้อมูลจากฐานข้อมูล
 * แบบเดียวกับรายงานบ่อน้ำประปาและปั๊มน้ำ: แสดงเฉพาะค่าที่เปิดใช้ในการตั้งค่าจุดวัด
 *   พลังงาน = เลขมิเตอร์ ณ ปลายช่วง + ผลต่าง (ไม่มีมิเตอร์ kWh = อินทิเกรต kW)
 *   กำลัง / แรงดัน / กระแส / PF / ความถี่ = เฉลี่ยในช่วง
 */
function ElectricalPointReport({ p }: { p: PointConfig }) {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language === 'en';

  const buildGroups = useCallback(
    (isEn: boolean): ReportGroupSpec[] => {
      const L = (th: string, en: string) => (isEn ? en : th);
      const S = (key: string, group: string, label: string, unit: string, dp: number, metric: string, stat: ReportStat, extra: Partial<ReportSensorSpec> = {}): ReportSensorSpec => ({
        key, name: `${group} — ${label}`, unit, dp, columnGroup: group, columnLabel: label, source: { id: p.id, metric, stat }, ...extra,
      });
      const on = (k: string) => isOn(p, k);
      const G = {
        energy: L('พลังงานไฟฟ้า', 'Energy'),
        power: L('กำลังไฟฟ้า', 'Power'),
        voltage: L('แรงดัน', 'Voltage'),
        current: L('กระแส', 'Current'),
        gen: L('เครื่องปั่นไฟ', 'Generator'),
      };
      const sensors: ReportSensorSpec[] = [];
      if (on('kwh')) {
        sensors.push(S('elp_meter', G.energy, L('เลขมิเตอร์', 'Meter reading'), 'kWh', 1, 'kwh', 'last', { summary: false }));
        sensors.push(S('elp_kwh', G.energy, L('พลังงานที่ใช้', 'Energy used'), 'kWh', 1, 'kwh', 'usage'));
      } else if (on('kw')) {
        sensors.push(S('elp_kwh', G.energy, L('พลังงานที่ใช้', 'Energy used'), 'kWh', 1, 'kw', 'integral'));
      }
      if (on('kw')) sensors.push(S('elp_kw', G.power, L('kW เฉลี่ย', 'Avg kW'), 'kW', 1, 'kw', 'avg'));
      if (on('kva')) sensors.push(S('elp_kva', G.power, L('kVA เฉลี่ย', 'Avg kVA'), 'kVA', 1, 'kva', 'avg'));
      if (on('kvar')) sensors.push(S('elp_kvar', G.power, L('kVAR เฉลี่ย', 'Avg kVAR'), 'kVAR', 1, 'kvar', 'avg'));
      if (on('pf')) sensors.push(S('elp_pf', G.power, 'PF', '', 2, 'pf', 'avg', { alert: { min: 0.85 } }));
      if (on('v_ll')) sensors.push(S('elp_vll', G.voltage, 'V (L-L)', 'V', 1, 'v_ll', 'avg', { alert: { min: 380, max: 420 } }));
      for (const i of [1, 2, 3]) if (on(`v_l${i}`)) sensors.push(S(`elp_vl${i}`, G.voltage, `L${i}-N`, 'V', 1, `v_l${i}`, 'avg'));
      if (on('hz')) sensors.push(S('elp_hz', G.voltage, L('ความถี่', 'Frequency'), 'Hz', 2, 'hz', 'avg', { alert: { min: 49.5, max: 50.5 } }));
      for (const i of [1, 2, 3]) if (on(`a_l${i}`)) sensors.push(S(`elp_al${i}`, G.current, `L${i}`, 'A', 1, `a_l${i}`, 'avg'));
      if (p.type === 'generator') {
        if (on('running')) sensors.push(S('elp_run_h', G.gen, L('ชั่วโมงทำงาน', 'Run hours'), 'h', 2, 'running', 'hours'));
        if (on('fuel_pct')) sensors.push(S('elp_fuel', G.gen, L('น้ำมันเฉลี่ย', 'Avg fuel'), '%', 1, 'fuel_pct', 'avg', { alert: { min: 30 } }));
      }
      if (!sensors.length) return [];
      // แยกการ์ดกราฟตามหมวด (พลังงาน / กำลัง / แรงดัน / กระแส / เครื่องปั่นไฟ) — ลำดับตามที่เพิ่มด้านบน
      // ตารางยังรวมเป็นตารางเดียว (หัวคอลัมน์ตาม columnGroup) ; Excel แยกชีตตามกลุ่ม
      const cats = [...new Set(sensors.map((s) => s.columnGroup!))];
      return cats.map((c, i) => ({ key: `${p.id}_g${i}`, name: c, sub: pointName(p, isEn), sensors: sensors.filter((s) => s.columnGroup === c) }));
    },
    [p],
  );

  return (
    <section className="space-y-4">
      <div className="flex items-center gap-2.5 px-1">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500 text-white">
          <FileBarChart className="h-4.5 w-4.5" />
        </div>
        <div>
          <h2 className="text-base font-bold text-gray-900 dark:text-white">{t('electrical.point_report.title', { name: pointName(p, isEn) })}</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">{t('electrical.point_report.subtitle')}</p>
        </div>
      </div>
      <LiveFeeder p={p} />
      <DbSensorReport
        domain="electrical"
        buildGroups={buildGroups}
        useStore={useElectricalPointReportsStore}
        isChartKey={isElpChartKey}
        isTableKey={isElpTableKey}
        exportFilename={`electrical_${p.id}_report`}
        auditEntity="electrical_point_reports"
        resultName="electrical_point_report"
      />
    </section>
  );
}

/** memo: หน้ารายละเอียด render ใหม่ทุกครั้งที่ค่าสดเปลี่ยน — ตารางรายงานไม่ต้อง render ตาม */
export default memo(ElectricalPointReport);
