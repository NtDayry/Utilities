import { FreeSystemMqtt } from '@/components/free-system/FreeSystemViews';

/** แหล่งข้อมูลของชิลเลอร์ (Modbus TCP ผ่าน gateway / MQTT) — รายการเครื่อง + เพิ่ม/แก้ไข/ลบ */
export default function ChillerMqttPage() {
  return <FreeSystemMqtt domain="chiller" />;
}
