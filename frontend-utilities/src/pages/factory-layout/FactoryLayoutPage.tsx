import { useOutletContext } from 'react-router';
import FactoryLayout3D from '@/components/factory-layout/FactoryLayout3D';

// หน้าแผนผังโรงงาน: เน้นโมเดล 3 มิติเต็มพื้นที่ ตัวควบคุมลอยอยู่ในแผนที่ (แสดงเมื่อ hover)
// โหมด HMI: ผัง 3 มิติเต็มจอแบบไร้ขอบ
export default function FactoryLayoutPage() {
  const { isHmiMode = false, hmiBarVisible = true } = useOutletContext<{ isHmiMode?: boolean; hmiBarVisible?: boolean }>() ?? {};
  return (
    <div className={isHmiMode ? 'h-full' : 'pb-2'}>
      <FactoryLayout3D hmi={isHmiMode} hmiBarVisible={hmiBarVisible} />
    </div>
  );
}
