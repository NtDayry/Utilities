import { memo, useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { FileBarChart } from 'lucide-react';
import DbSensorReport from '@/components/common/reports/DbSensorReport';
import { sensorStore } from '@/components/common/reports/reportUtils';
import { usePointsLatest } from '@/hooks/usePoints';
import { createReportsStore } from '@/store/reportsStore';
import { isOn } from '@/lib/points/model';
import type { PointConfig } from '@/types/point.types';
import type { ReportGroupSpec, ReportSensorSpec, ReportStat } from '@/lib/reports/dbReport';

/** ตัวกรองรายงาน (ช่วงเวลา/ความละเอียด) ของหน้าเครื่องปั่นไฟ — เก็บแยกจากรายงานอื่น */
const useGeneratorReportsStore = createReportsStore('generator-reports-filter-storage');

const CHART_KEYS = new Set(['gr_kw', 'gr_fuel_pct', 'gr_mains_v', 'gr_ln1_v', 'gr_ln2_v']);
const isGrChartKey = (k: string) => CHART_KEYS.has(k);
const isGrTableKey = () => true;

/**
 * ค่าสด (ป้าย LIVE บนกราฟรายงาน) จากค่าล่าสุดของจุดเครื่องปั่นไฟ / ATS
 * แยกเป็น component ที่ไม่ render อะไร เพื่อไม่ให้ตารางรายงาน render ใหม่ทุกครั้งที่ค่าเปลี่ยน
 */
function GeneratorLiveFeeder({ genId, atsId }: { genId: string | null; atsId: string | null }) {
  const latest = usePointsLatest('electrical');
  useEffect(() => {
    const live = (id: string | null): Record<string, number> => {
      const l = id ? latest[id] : undefined;
      return l && !l.stale ? l.metrics : {};
    };
    const g = live(genId);
    const a = live(atsId);
    sensorStore.set({ gr_kw: g.kw, gr_fuel_pct: g.fuel_pct, gr_mains_v: g.mains_v, gr_ln1_v: a.ln1_v, gr_ln2_v: a.ln2_v });
  }, [latest, genId, atsId]);
  return null;
}

/**
 * ตารางรายงานระบบเครื่องปั่นไฟและ ATS (ท้ายหน้า /generator) — ข้อมูลจากฐานข้อมูล (electrical.el_readings)
 *   ชั่วโมงเดินเครื่อง / ชั่วโมงมีสัญญาณเตือน = เวลารวมที่สถานะเป็น 1 · พลังงานผลิต = ผลต่างเลข kWh
 *   ไฟฟ้าฝั่งเครื่องปั่นไฟ / รอบ / แรงดันน้ำมันเครื่อง / LN2 ของ ATS = เฉลี่ยเฉพาะเวลาที่เครื่องเดิน (ไม่เดินเลย = "-")
 *   ค่าอื่น = เฉลี่ยในช่วง · kW สูงสุด = ค่าสูงสุดในช่วง · แสดงเฉพาะค่าที่เปิดใช้ในการตั้งค่าจุด
 */
function GeneratorReport({ gen, ats }: { gen: PointConfig | null; ats: PointConfig | null }) {
  const { t } = useTranslation();

  const buildGroups = useCallback(
    (isEn: boolean): ReportGroupSpec[] => {
      const L = (th: string, en: string) => (isEn ? en : th);
      const mk =
        (p: PointConfig) =>
        (key: string, group: string, label: string, unit: string, dp: number, metric: string, stat: ReportStat, extra: Partial<ReportSensorSpec> = {}): ReportSensorSpec | null =>
          isOn(p, metric)
            ? { key, name: `${group} — ${label}`, unit, dp, columnGroup: group, columnLabel: label, source: { id: p.id, metric, stat }, ...extra }
            : null;
      const keep = (xs: (ReportSensorSpec | null)[]) => xs.filter((x): x is ReportSensorSpec => x !== null);
      const groups: ReportGroupSpec[] = [];
      // ค่าที่เป็น 0 ตอนเครื่องหยุด → เฉลี่ยเฉพาะตอนเครื่องเดิน (สัญญาณ running ของเครื่องปั่นไฟ)
      const runOn = gen && isOn(gen, 'running') ? { id: gen.id, metric: 'running' } : null;
      const run = (spec: ReportSensorSpec | null): ReportSensorSpec | null =>
        spec && runOn ? { ...spec, source: { ...spec.source, stat: 'avgOn', on: runOn } } : spec;

      if (gen) {
        const S = mk(gen);
        const G = {
          run: L('การเดินเครื่อง', 'Operation'),
          power: L('ไฟฟ้าที่จ่ายออก', 'Output'),
          fuel: L('น้ำมันเชื้อเพลิง', 'Fuel'),
          engine: L('เครื่องยนต์', 'Engine'),
          mains: L('ไฟหลัก', 'Mains'),
          alarm: L('สัญญาณเตือน', 'Alarms'),
        };
        const sensors = keep([
          S('gr_run_h', G.run, L('ชั่วโมงเดินเครื่อง', 'Run hours'), 'h', 2, 'running', 'hours'),
          S('gr_starts', G.run, L('จำนวนครั้งสตาร์ท', 'Starts'), '', 0, 'starts', 'usage'),
          S('gr_hourmeter', G.run, L('ชั่วโมงสะสม', 'Hour meter'), 'h', 1, 'run_hours', 'last', { summary: false }),
          run(S('gr_kw', G.power, L('กำลังไฟเฉลี่ย', 'Avg power'), 'kW', 1, 'kw', 'avg')),
          S('gr_kw_max', G.power, L('กำลังไฟสูงสุด', 'Peak power'), 'kW', 1, 'kw', 'last'),
          run(S('gr_load', G.power, L('โหลดเฉลี่ย', 'Avg load'), '%', 1, 'gen_load_pct', 'avg')),
          S('gr_kwh', G.power, L('พลังงานผลิต', 'Energy'), 'kWh', 1, 'kwh', 'usage'),
          run(S('gr_pf', G.power, 'PF', '', 2, 'pf', 'avg')),
          run(S('gr_hz', G.power, L('ความถี่เฉลี่ย', 'Avg frequency'), 'Hz', 2, 'hz', 'avg')),
          run(S('gr_v_ll', G.power, L('แรงดันเฉลี่ย (L-L)', 'Avg voltage (L-L)'), 'V', 1, 'v_ll', 'avg')),
          S('gr_fuel_pct', G.fuel, L('ระดับน้ำมันเฉลี่ย', 'Avg level'), '%', 1, 'fuel_pct', 'avg'),
          S('gr_fuel_l', G.fuel, L('ปริมาณน้ำมันเฉลี่ย', 'Avg volume'), 'L', 0, 'fuel_l', 'avg'),
          run(S('gr_rpm', G.engine, L('รอบเฉลี่ย', 'Avg speed'), 'rpm', 0, 'rpm', 'avg')),
          S('gr_coolant', G.engine, L('น้ำหล่อเย็นเฉลี่ย', 'Avg coolant'), '°C', 1, 'coolant_c', 'avg'),
          run(S('gr_oil', G.engine, L('แรงดันน้ำมันเครื่องเฉลี่ย', 'Avg oil pressure'), 'bar', 2, 'oil_bar', 'avg')),
          S('gr_batt', G.engine, L('แบตเตอรี่เฉลี่ย', 'Avg battery'), 'V', 1, 'battery_v', 'avg'),
          S('gr_mains_v', G.mains, L('แรงดันไฟหลักเฉลี่ย', 'Avg mains voltage'), 'V', 1, 'mains_v', 'avg'),
          S('gr_mains_hz', G.mains, L('ความถี่ไฟหลักเฉลี่ย', 'Avg mains frequency'), 'Hz', 2, 'mains_hz', 'avg'),
          S('gr_fault_h', G.alarm, L('ชั่วโมง Shutdown', 'Shutdown hours'), 'h', 2, 'gen_fault', 'hours'),
          S('gr_trip_h', G.alarm, L('ชั่วโมง Trip', 'Trip hours'), 'h', 2, 'gen_trip', 'hours'),
          S('gr_warn_h', G.alarm, L('ชั่วโมง Warning', 'Warning hours'), 'h', 2, 'gen_warning', 'hours'),
        ]);
        if (sensors.length) groups.push({ key: 'generator', name: L('เครื่องปั่นไฟ', 'Generator'), sub: gen.name || gen.id, sensors });
      }

      if (ats) {
        const S = mk(ats);
        const G = { ln1: L('ไฟหลัก (LN1)', 'Mains (LN1)'), ln2: L('เครื่องปั่นไฟ (LN2)', 'Generator (LN2)') };
        const sensors = keep([
          S('gr_ln1_v', G.ln1, L('แรงดันเฉลี่ย', 'Avg voltage'), 'V', 1, 'ln1_v', 'avg'),
          S('gr_ln1_hz', G.ln1, L('ความถี่เฉลี่ย', 'Avg frequency'), 'Hz', 2, 'ln1_hz', 'avg'),
          run(S('gr_ln2_v', G.ln2, L('แรงดันเฉลี่ย', 'Avg voltage'), 'V', 1, 'ln2_v', 'avg')),
          run(S('gr_ln2_hz', G.ln2, L('ความถี่เฉลี่ย', 'Avg frequency'), 'Hz', 2, 'ln2_hz', 'avg')),
        ]);
        if (sensors.length) groups.push({ key: 'ats', name: 'ATS', sub: ats.name || ats.id, sensors });
      }
      return groups;
    },
    [gen, ats],
  );

  return (
    <section className="space-y-4">
      <div className="flex items-center gap-2.5 px-1">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500 text-white">
          <FileBarChart className="h-4.5 w-4.5" />
        </div>
        <div>
          <h2 className="text-base font-bold text-gray-900 dark:text-white">{t('generator_page.report.title')}</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">{t('generator_page.report.subtitle')}</p>
        </div>
      </div>
      <GeneratorLiveFeeder genId={gen?.id ?? null} atsId={ats?.id ?? null} />
      <DbSensorReport
        domain="electrical"
        buildGroups={buildGroups}
        useStore={useGeneratorReportsStore}
        isChartKey={isGrChartKey}
        isTableKey={isGrTableKey}
        exportFilename="generator_ats_report"
        auditEntity="generator_reports"
        resultName="generator_report"
      />
    </section>
  );
}

/** memo: หน้าเครื่องปั่นไฟ render บ่อย — ตารางรายงานไม่ต้อง render ตาม */
export default memo(GeneratorReport);
