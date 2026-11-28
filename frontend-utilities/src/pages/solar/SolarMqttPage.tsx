import { FreeSystemMqtt } from '@/components/free-system/FreeSystemViews';

/** ตั้งค่า MQTT ของหน่วยในระบบ โซลาร์เซลล์ */
export default function SolarMqttPage() {
  return <FreeSystemMqtt domain="solar" />;
}
