import PointsMqttSettings from '@/components/points/PointsMqttSettings';
import { electricalDetailPath } from '@/lib/points/electrical';

/** ระบบไฟฟ้า → ตั้งค่า MQTT ของแต่ละจุดวัด (เพิ่ม / แก้ / ลบ) */
export default function ElectricalMqttPage() {
  return <PointsMqttSettings domain="electrical" detailPath={electricalDetailPath} />;
}
