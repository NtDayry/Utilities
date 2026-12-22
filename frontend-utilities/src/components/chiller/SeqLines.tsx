import { useTranslation } from 'react-i18next';
import { Play, Square } from 'lucide-react';
import { seqInfo, type PumpView } from '@/lib/chillerPumps';

/** ขั้นตอนเปิด/ปิดตามลำดับที่ PLC ใช้จริง (D187) + เวลาจริง ; only = แสดงเฉพาะฝั่งเปิด/ปิด */
export default function SeqLines({ view, only, className = '' }: { view: PumpView; only?: 'on' | 'off'; className?: string }) {
  const { t } = useTranslation();
  const q = seqInfo(view);
  const vars = { a: q.startSec, b: q.stopSec, n: q.runOnMin };
  return (
    <ul className={`space-y-1 text-xs text-gray-600 dark:text-gray-300 ${className}`}>
      {(['on', 'off'] as const)
        .filter((k) => !only || k === only)
        .map((k) => (
          <li key={k} className="flex items-start gap-1.5">
            {k === 'on' ? (
              <Play className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
            ) : (
              <Square className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-500" />
            )}
            <span>
              {t(`chiller_pumps.seq.line${q.mode}_${k}`, vars)}
              {q.saved && <span className="ml-1 text-gray-400 dark:text-gray-500">{t('chiller_pumps.seq.saved')}</span>}
            </span>
          </li>
        ))}
    </ul>
  );
}
