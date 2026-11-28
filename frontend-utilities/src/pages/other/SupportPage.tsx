import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Headset, House, Phone } from 'lucide-react';
import PageMeta from '@/components/common/page/PageMeta';
import AuthLayout from '@/pages/auth/AuthPageLayout';
import { api, API_URL, URL } from '@/api';
import type { SupportTeamMember } from '@_types/support_team';
import SupportTeamAutoScrollList from '@/components/support/SupportTeamAutoScrollList';

/** "02-3169419 ต่อ 175" → "tel:023169419,175" (ต่อ / ext = เบอร์ต่อ, กดโทรแล้วต่อสายให้อัตโนมัติ) */
function toTelHref(phone: string): string | null {
  const [main, ext] = phone.split(/ต่อ|ext\.?|x/i);
  const mainDigits = (main || '').replace(/[^\d+]/g, '');
  if (!mainDigits) return null;
  const extDigits = (ext || '').replace(/\D/g, '');
  return `tel:${mainDigits}${extDigits ? `,${extDigits}` : ''}`;
}

export default function Support() {
  const { t, i18n } = useTranslation();
  const isEnglish = (i18n.resolvedLanguage || i18n.language || 'th').startsWith('en');
  const [supportTeam, setSupportTeam] = useState<SupportTeamMember[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // รายชื่อเรียงตาม sort_order จาก API (ตั้งที่ /settings → ทีม Support)
    const fetchSupportTeam = async () => {
      try {
        const response = await api.get(API_URL.SUPPORT_TEAM);
        setSupportTeam(Array.isArray(response.data) ? response.data : []);
      } catch (error) {
        console.error('Error fetching support team:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchSupportTeam();
  }, []);

  const phone = t('page.support.call_button');
  const telHref = toTelHref(phone);

  return (
    <>
      <PageMeta title={t('page.support.meta_title')} description={t('page.support.meta_description')} />

      {/* พื้นหลังเดียวกับหน้า Login (ฉากระบบสาธารณูปโภค + ปุ่มภาษา/ธีม) */}
      <AuthLayout>
        <div className="no-scrollbar flex min-h-0 flex-1 items-center justify-center overflow-y-auto py-14 sm:py-16 [@media(min-height:880px)]:lg:pt-32">
          <div className="animate-slideDown relative w-full max-w-5xl overflow-hidden rounded-3xl border border-white/60 bg-white/70 shadow-theme-xl backdrop-blur-md dark:border-white/10 dark:bg-gray-900/65">
            {/* แถบสีด้านบน (สีเดียว) */}
            <div aria-hidden className="absolute inset-x-0 top-0 h-1 bg-brand-500" />

            <div className="grid lg:grid-cols-[1.05fr_1fr]">
              {/* ฝั่งซ้าย: ข้อมูลติดต่อ */}
              <div className="flex flex-col p-6 sm:p-10">
                <div className="inline-flex w-fit items-center gap-2 rounded-full border border-brand-200 bg-brand-50 px-3.5 py-1.5 text-xs font-semibold text-brand-700 dark:border-brand-500/30 dark:bg-brand-500/10 dark:text-brand-200">
                  <Headset className="h-3.5 w-3.5" />
                  {t('page.support.badge')}
                </div>

                <h1 className="mt-5 text-2xl font-bold leading-tight tracking-tight text-gray-900 dark:text-white sm:text-3xl xl:text-4xl">
                  {t('page.support.title')}
                </h1>
                <p className="mt-3 text-sm leading-6 text-gray-600 dark:text-gray-300 sm:text-base">{t('page.support.subtitle')}</p>

                {/* เบอร์ติดต่อ — กดโทรได้ */}
                <div className="mt-7 rounded-2xl border border-brand-100/80 bg-brand-50/60 p-5 dark:border-brand-500/20 dark:bg-brand-500/[0.08]">
                  <p className="text-xs font-semibold uppercase tracking-wide text-brand-600 dark:text-brand-300">{t('page.support.contact.label')}</p>
                  <div className="mt-3 flex items-center gap-4">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-500 text-white shadow-theme-sm">
                      <Phone className="h-5 w-5" />
                    </span>
                    {telHref ? (
                      <a href={telHref} className="text-xl font-bold tracking-tight text-gray-900 hover:text-brand-600 dark:text-white dark:hover:text-brand-300 sm:text-2xl">
                        {phone}
                      </a>
                    ) : (
                      <span className="text-xl font-bold tracking-tight text-gray-900 dark:text-white sm:text-2xl">{phone}</span>
                    )}
                  </div>
                  <p className="mt-3 text-sm text-gray-600 dark:text-gray-300">{t('page.support.contact.description')}</p>
                </div>

                {/* สถานะบริการ */}
                <div className="mt-4 flex items-start gap-3 rounded-2xl border border-gray-200/80 bg-white/50 p-5 dark:border-white/10 dark:bg-white/[0.03]">
                  <span className="relative mt-1.5 flex h-2.5 w-2.5 shrink-0">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success-500 opacity-60" />
                    <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-success-500" />
                  </span>
                  <div>
                    <p className="text-xs font-medium text-gray-500 dark:text-gray-400">{t('page.support.status.label')}</p>
                    <p className="mt-0.5 font-semibold text-success-600 dark:text-success-400">{t('page.support.status.value')}</p>
                    <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">{t('page.support.status.description')}</p>
                  </div>
                </div>

                <div className="mt-6 lg:mt-auto lg:pt-6">
                  <Link
                    to={URL.HOME}
                    className="group inline-flex items-center gap-3 rounded-2xl bg-brand-500 py-2 pl-2 pr-5 text-sm font-semibold text-white shadow-theme-md transition duration-200 hover:-translate-y-0.5 hover:bg-brand-600 hover:shadow-theme-lg focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-500/30 active:translate-y-0"
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/20 transition group-hover:bg-white/25">
                      <House className="h-[18px] w-[18px]" />
                    </span>
                    {t('page.support.home_button')}
                    <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
                  </Link>
                </div>
              </div>

              {/* ฝั่งขวา: รายชื่อทีม */}
              <div className="flex flex-col border-t border-gray-200/70 bg-gray-50/40 p-6 dark:border-white/10 dark:bg-white/[0.02] sm:p-10 lg:border-l lg:border-t-0">
                <div className="mb-5 flex items-end justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-gray-900 dark:text-white sm:text-xl">{t('page.support.members.title')}</h2>
                    <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{t('page.support.members.subtitle')}</p>
                  </div>
                  {supportTeam.length > 0 && (
                    <span className="shrink-0 rounded-full bg-brand-500/10 px-2.5 py-1 text-xs font-semibold text-brand-600 dark:text-brand-300">
                      {t('page.support.members.count', { count: supportTeam.length })}
                    </span>
                  )}
                </div>

                {/* จอใหญ่: กรอบรายชื่อเต็มพื้นที่ที่เหลือถึงขอบล่างการ์ด แต่ไม่ดันความสูงการ์ด (absolute)
                    → ความสูงการ์ดยังตามฝั่งซ้ายเหมือนเดิม | จอเล็ก: สูงคงที่ 440px */}
                <div className="relative h-[440px] lg:h-auto lg:flex-1">
                  <SupportTeamAutoScrollList
                    members={supportTeam}
                    isEnglish={isEnglish}
                    loading={loading}
                    className="h-full lg:absolute lg:inset-0"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </AuthLayout>
    </>
  );
}
