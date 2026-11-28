import { Navigate, useParams } from 'react-router';
import SolarPlantView from '@/components/solar/SolarPlantView';
import { usePoints } from '@/hooks/usePoints';
import { FREE_SYSTEMS } from '@/lib/points/freeSystems';

/** รายละเอียดจุดโซลาร์เซลล์ — รูปแบบหน้าโรงไฟฟ้า (สรุปวันนี้ · การไหลของพลังงาน · แนวโน้มพลังงาน/รายได้ · อินเวอร์เตอร์) */
export default function SolarUnitDetailPage() {
  const { unitKey } = useParams();
  const { points, loaded, error } = usePoints('solar');
  const unit = points.find((u) => u.id === unitKey);
  if (!unit) return loaded || error ? <Navigate to={FREE_SYSTEMS.solar.dashboard} replace /> : null;
  return <SolarPlantView key={unit.id} u={unit} />;
}
