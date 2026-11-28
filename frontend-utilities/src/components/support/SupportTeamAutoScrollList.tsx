import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, UserRound } from 'lucide-react';
import { imagePath } from '@/utils/formatImagePath';
import type { SupportTeamMember } from '@_types/support_team';

type Props = {
  members: SupportTeamMember[];
  isEnglish: boolean;
  loading?: boolean;
  /** คลาสความสูงของกรอบรายชื่อ (ค่าเริ่มต้นสูงสุด 440px) */
  className?: string;
};

// เลื่อนอัตโนมัติเมื่อมีสมาชิกมากกว่านี้ (น้อยกว่าแสดงนิ่ง ๆ ไม่ต้องวน)
const LOOP_MIN_MEMBERS = 4;
// ขอบบน/ล่างจางด้วย mask (โปร่งใส ไม่ใช่สีไล่ระดับ) → เข้ากับพื้นหลังทุกธีม
const FADE_MASK = 'linear-gradient(to bottom, transparent 0, #000 28px, #000 calc(100% - 28px), transparent 100%)';

export default function SupportTeamAutoScrollList({ members, isEnglish, loading = false, className = 'max-h-[440px]' }: Props) {
  const { t } = useTranslation();
  const pauseTimerRef = useRef<number | null>(null);
  const [hoverPaused, setHoverPaused] = useState(false);
  const [manualPaused, setManualPaused] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updatePreference = () => setPrefersReducedMotion(mediaQuery.matches);

    updatePreference();

    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', updatePreference);
      return () => mediaQuery.removeEventListener('change', updatePreference);
    }

    mediaQuery.addListener(updatePreference);
    return () => mediaQuery.removeListener(updatePreference);
  }, []);

  useEffect(() => {
    return () => {
      if (pauseTimerRef.current !== null) {
        window.clearTimeout(pauseTimerRef.current);
      }
    };
  }, []);

  const loopEnabled = members.length >= LOOP_MIN_MEMBERS && !prefersReducedMotion;
  const marqueeMembers = useMemo(() => (loopEnabled ? [...members, ...members] : members), [loopEnabled, members]);
  const isPaused = hoverPaused || manualPaused || !loopEnabled;
  // ความเร็วคงที่ต่อคน (ไม่ให้รายชื่อยาวแล้ววิ่งเร็วเกิน)
  const durationSec = Math.max(18, members.length * 4);

  const pauseTemporarily = (ms = 1200) => {
    if (!loopEnabled) return;

    setManualPaused(true);

    if (pauseTimerRef.current !== null) {
      window.clearTimeout(pauseTimerRef.current);
    }

    pauseTimerRef.current = window.setTimeout(() => {
      setManualPaused(false);
    }, ms);
  };

  if (loading) {
    return (
      <div className={`flex min-h-[200px] items-center justify-center gap-2 rounded-2xl border border-dashed border-gray-200 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400 ${className}`}>
        <Loader2 className="h-4 w-4 animate-spin" />
        {t('page.support.members.loading')}
      </div>
    );
  }

  if (members.length === 0) {
    return (
      <div className={`flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-gray-200 px-4 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400 ${className}`}>
        <UserRound className="h-6 w-6 text-gray-400" />
        {t('page.support.members.empty')}
      </div>
    );
  }

  return (
    <div
      className={`overflow-hidden ${className}`}
      style={loopEnabled ? { maskImage: FADE_MASK, WebkitMaskImage: FADE_MASK } : undefined}
      onMouseEnter={() => setHoverPaused(true)}
      onMouseLeave={() => setHoverPaused(false)}
      onFocusCapture={() => setHoverPaused(true)}
      onBlurCapture={() => setHoverPaused(false)}
      onWheel={() => pauseTemporarily()}
      onTouchStart={() => pauseTemporarily()}
    >
      {/* ใช้ padding แทน gap เพื่อให้รอบวน (-50%) ต่อกันพอดี ไม่กระตุก */}
      <div
        className={`flex flex-col will-change-transform ${loopEnabled ? 'animate-support-team-marquee-vertical py-1' : ''}`}
        style={{ animationPlayState: isPaused ? 'paused' : 'running', animationDuration: loopEnabled ? `${durationSec}s` : undefined }}
      >
        {marqueeMembers.map((member, index) => {
          const displayName = (isEnglish ? member.name_en : member.name_th) || member.name_th || member.name_en;
          const subName = isEnglish ? member.name_th : member.name_en;
          const displayRole = (isEnglish ? member.role_en : member.role_th) || member.role_th || member.role_en;
          const isClone = loopEnabled && index >= members.length;

          return (
            <div key={`${member.id}-${index}`} className="pb-3" aria-hidden={isClone || undefined}>
              <div className="group flex items-center gap-4 rounded-2xl border border-gray-200/80 bg-white/75 p-3.5 shadow-theme-xs transition duration-300 hover:border-brand-300 hover:bg-white/90 hover:shadow-theme-md dark:border-white/10 dark:bg-gray-900/60 dark:hover:border-brand-500/40 dark:hover:bg-gray-900/80">
                <div className="relative shrink-0">
                  <img
                    src={imagePath(member.profile_image)}
                    alt={displayName || 'support team member'}
                    className="h-16 w-16 rounded-2xl object-cover ring-2 ring-brand-500/15 transition group-hover:ring-brand-500/40 sm:h-[72px] sm:w-[72px]"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = '/polipharm.png';
                    }}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-gray-900 dark:text-white">{displayName}</p>
                  {subName && subName !== displayName && <p className="truncate text-xs text-gray-500 dark:text-gray-400">{subName}</p>}
                  {displayRole && (
                    <span className="mt-1.5 inline-flex max-w-full items-center truncate rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">
                      {displayRole}
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
