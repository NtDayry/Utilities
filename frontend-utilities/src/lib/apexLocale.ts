/**
 * ภาษาของ ApexCharts (ชื่อเดือน/วันบนแกนเวลาและ tooltip) ตามภาษาที่เลือกในแอป
 * - ตั้งค่า global window.Apex → กราฟที่สร้างใหม่ใช้ภาษาปัจจุบัน
 * - กราฟที่แสดงอยู่แล้ว: จำ instance ไว้ แล้วสลับภาษา + วาดใหม่เมื่อเปลี่ยนภาษา (ไม่ต้อง remount หน้า)
 */
import ApexCharts from 'apexcharts';
import type { ApexOptions } from 'apexcharts';
import thLocale from 'apexcharts/dist/locales/th.json';
import enLocale from 'apexcharts/dist/locales/en.json';
import type { i18n as I18n } from 'i18next';

type Locale = NonNullable<NonNullable<ApexOptions['chart']>['locales']>[number];
const LOCALES = [thLocale, enLocale] as Locale[];
const toApex = (lng: string | undefined) => (lng?.startsWith('en') ? 'en' : 'th');

type Win = Window & { Apex?: ApexOptions };
type Inst = ApexCharts & { setLocale?: (name: string) => void };
const live = new Set<Inst>();

function setGlobal(lng: string) {
  const w = window as Win;
  w.Apex = { ...(w.Apex ?? {}), chart: { ...(w.Apex?.chart ?? {}), locales: LOCALES, defaultLocale: lng } };
}

let installed = false;
export function installApexLocale(i18n: I18n) {
  if (installed) return;
  installed = true;
  setGlobal(toApex(i18n.language));

  const proto = ApexCharts.prototype as unknown as { render: (...a: unknown[]) => Promise<unknown>; destroy: (...a: unknown[]) => void };
  const render = proto.render;
  const destroy = proto.destroy;
  proto.render = function (this: Inst, ...a: unknown[]) {
    live.add(this);
    return render.apply(this, a);
  };
  proto.destroy = function (this: Inst, ...a: unknown[]) {
    live.delete(this);
    return destroy.apply(this, a);
  };

  i18n.on('languageChanged', (lng) => {
    const name = toApex(lng);
    setGlobal(name);
    live.forEach((c) => {
      try {
        c.setLocale?.(name);
        void c.updateOptions({}, true, false);
      } catch {
        live.delete(c);
      }
    });
  });
}
