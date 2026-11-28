import { useEffect, useState } from 'react';
import { EMPTY_CATALOG, loadCatalog, type SystemCatalog } from '@/lib/utilityAlarms/catalog';
import type { UtilitySystem } from '@/lib/utilityAlarms/types';

/** รายการเซนเซอร์ที่ตั้งการแจ้งเตือนได้ (จาก backend) + ค่าปัจจุบัน — โหลดใหม่ทุก pollMs (0 = ครั้งเดียว) */
export function useAlarmCatalog(system: UtilitySystem, pollMs = 0): { catalog: SystemCatalog; loaded: boolean; error: boolean } {
  const [state, setState] = useState<{ catalog: SystemCatalog; loaded: boolean; error: boolean }>(() => ({ catalog: EMPTY_CATALOG(system), loaded: false, error: false }));
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    setState({ catalog: EMPTY_CATALOG(system), loaded: false, error: false });
    const run = () =>
      loadCatalog(system)
        .then((catalog) => alive && setState({ catalog, loaded: true, error: false }))
        .catch((e) => {
          console.warn('[utility-alarms] load catalog failed:', e);
          if (alive) setState((s) => ({ ...s, error: !s.loaded }));
        })
        .finally(() => {
          if (alive && pollMs > 0) timer = setTimeout(run, pollMs);
        });
    run();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [system, pollMs]);
  return state;
}
