import { FreeSystemReports } from '@/components/free-system/FreeSystemViews';
import { useChillerReportsStore } from '@/store/reportsStore';

/** รายงานระบบชิลเลอร์ — 1 กลุ่ม = 1 เครื่อง (ค่าจากฐานข้อมูล ch_readings) */
export default function ChillerReportsPage() {
  return <FreeSystemReports domain="chiller" useStore={useChillerReportsStore} iconCls="text-cyan-500" />;
}
