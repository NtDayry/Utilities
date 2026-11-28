import React from 'react';
import { useTranslation } from 'react-i18next';
import ThemeToggle from '@/components/common/toggles/ThemeToggle';
import { LanguageToggleButton } from '@/components/common/toggles/LanguageToggleButton';
import UtilityScene from '@/components/common/decor/UtilityScene';

const COPYRIGHT = import.meta.env.VITE_COPYRIGHT;
const PROJECT_NAME = import.meta.env.VITE_PROJECT_NAME || 'Utilities System';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const { t, i18n } = useTranslation();
  const isThai = (i18n.resolvedLanguage || i18n.language || 'th').startsWith('th');
  // ภาษาไทย: ชื่อใหญ่ = ระบบสาธารณูปโภค, บรรทัดรอง = Utilities System (ภาษาอื่นกลับกัน)
  const titleMain = isThai ? t('navbar.utilities_menu') : PROJECT_NAME;
  const titleSub = isThai ? PROJECT_NAME : t('navbar.utilities_menu');

  return (
    <div className="relative isolate h-screen w-full overflow-hidden bg-gray-50 dark:bg-gray-950">
      {/* ฉากระบบสาธารณูปโภค: ซ้าย = ระบบน้ำ, ขวา = พลังงาน, การ์ดฟอร์มวางบนถนนตรงกลาง */}
      <UtilityScene
        labels={{
          purified: t('navbar.purified_water'),
          water: t('navbar.water_supply'),
          wastewater: t('navbar.wastewater'),
          solar: t('navbar.solar'),
          electrical: t('navbar.electrical_system'),
          boiler: t('navbar.boiler'),
        }}
      />

      {/* ชื่อระบบ (เฉพาะจอสูงพอ ไม่ให้ทับการ์ด) */}
      <div className="pointer-events-none absolute inset-x-0 top-6 z-10 hidden text-center [@media(min-height:880px)]:lg:block">
        <h2 className="text-3xl font-bold tracking-tight text-gray-800 drop-shadow-sm dark:text-white/90 xl:text-4xl">{titleMain}</h2>
        <p className="mt-1.5 text-base font-medium text-gray-600 dark:text-white/70 xl:text-lg">{titleSub}</p>
      </div>

      <div className="relative z-10 flex h-full min-h-0 flex-col px-4 sm:px-6">{children}</div>

      <p className="pointer-events-none absolute inset-x-0 bottom-2 z-10 hidden text-center text-xs text-white/80 drop-shadow sm:block">{COPYRIGHT}</p>

      <div
        className="
          fixed top-2 right-4 z-50 
          p-1.5 rounded-xl
          scale-90 origin-top-right
          sm:top-5 sm:right-6 sm:p-0 sm:bg-transparent sm:dark:bg-transparent sm:backdrop-blur-none sm:border-0 sm:scale-100
          sm:opacity-50 hover:sm:opacity-100 transition-all duration-300
        "
      >
        <div className="flex items-center gap-3 sm:gap-2">
          <LanguageToggleButton size={10} />
          <ThemeToggle variant="floating" size={10} />
        </div>
      </div>
    </div>
  );
}
