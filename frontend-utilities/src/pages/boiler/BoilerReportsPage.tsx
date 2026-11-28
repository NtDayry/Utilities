import { FreeSystemReports } from '@/components/free-system/FreeSystemViews';
import { useBoilerReportsStore } from '@/store/reportsStore';

/** รายงานระบบ Boiler (น้ำมันดีเซล) — 1 กลุ่ม = 1 หน่วย */
export default function BoilerReportsPage() {
  return <FreeSystemReports domain="boiler" useStore={useBoilerReportsStore} iconCls="text-orange-500" />;
}
