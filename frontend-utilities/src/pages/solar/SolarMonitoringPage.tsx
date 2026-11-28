import { Navigate, useParams } from 'react-router';
import SolarMonitoringView from '@/components/solar/SolarMonitoringView';
import { usePoints } from '@/hooks/usePoints';
import { FREE_SYSTEMS } from '@/lib/points/freeSystems';

/** Monitoring ของจุดโซลาร์เซลล์ (/solar/units/:unitKey/monitoring) — อินเวอร์เตอร์ / สตริง PV แบบหน้า Monitoring ของ FusionSolar */
export default function SolarMonitoringPage() {
  const { unitKey } = useParams();
  const { points, loaded, error } = usePoints('solar');
  const unit = points.find((u) => u.id === unitKey);
  if (!unit) return loaded || error ? <Navigate to={FREE_SYSTEMS.solar.dashboard} replace /> : null;
  return <SolarMonitoringView key={unit.id} u={unit} />;
}
