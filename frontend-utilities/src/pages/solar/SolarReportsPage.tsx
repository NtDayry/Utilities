import { FreeSystemReports } from '@/components/free-system/FreeSystemViews';
import { useSolarReportsStore } from '@/store/reportsStore';

/** รายงานระบบ โซลาร์เซลล์ — 1 กลุ่ม = 1 หน่วย */
export default function SolarReportsPage() {
  return <FreeSystemReports domain="solar" useStore={useSolarReportsStore} iconCls="text-yellow-500" />;
}
