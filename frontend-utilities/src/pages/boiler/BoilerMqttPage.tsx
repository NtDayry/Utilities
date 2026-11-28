import { FreeSystemMqtt } from '@/components/free-system/FreeSystemViews';

/** ตั้งค่า MQTT ของหน่วยในระบบ Boiler (น้ำมันดีเซล) */
export default function BoilerMqttPage() {
  return <FreeSystemMqtt domain="boiler" />;
}
