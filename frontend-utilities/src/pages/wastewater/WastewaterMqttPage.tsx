import PointsMqttSettings from '@/components/points/PointsMqttSettings';
import { wwUnitPath } from '@/lib/points/wastewater';

/** ระบบบำบัดน้ำเสีย → ตั้งค่า MQTT: ตารางหน่วยบำบัด + ตารางค่าที่อ่านของแต่ละหน่วย (เพิ่ม / แก้ / ลบ) */
export default function WastewaterMqttPage() {
  return <PointsMqttSettings domain="wastewater" detailPath={wwUnitPath} />;
}
