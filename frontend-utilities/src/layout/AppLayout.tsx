import { Suspense, useEffect, useRef, useState } from 'react';
import RouteFallback from '@/components/common/loading/RouteFallback';
import { SidebarProvider, useSidebar } from '../context/SidebarContext';
import { Outlet, useLocation } from 'react-router';
import AppHeader from './AppHeader';
import Backdrop from './Backdrop';
import AppSidebar from './AppSidebar';
import { useLoading } from '@/context/LoadingContext';
// เดิมใช้รถบรรทุก (TruckLoading) + backdrop-blur — เปลี่ยนเป็นวงกลมหมุนเบา ๆ ไม่เบลอ (เบลอทับฉาก 3 มิติกิน GPU)
const Loading = () => <div className="size-10 animate-spin rounded-full border-[3px] border-brand-500/25 border-t-brand-500" />;
import { useInspectionTableStore } from '@/store/useInspectionTable';
import { useLotDetailStore } from '@/store/useLotDetailStore';
import { useAuditLogsTableStore } from '@/store/useAuditLogsTable';
import { FullscreenToggleButton } from '@/components/common/toggles/FullscreenToggleButton';
import { CloseIcon, MenuIcon, VideosIcon } from '@/icons';
import { URL } from '@/api';
import ConnectionWatchdog from '@/components/common/ConnectionWatchdog';
import { disposeFactoryScene, preloadFactoryScene } from '@/lib/factorySceneLoader';
import { disposePumpScene, preloadPumpScene } from '@/lib/pumpSceneLoader';
import AlarmBell from '@/components/common/alarm-center/AlarmBell';
import AlarmNotifier from '@/components/common/alarm-center/AlarmNotifier';
import { useActiveAlarms } from '@/lib/alarmCenter';

const COPYRIGHT = import.meta.env.VITE_COPYRIGHT;

const LayoutContent: React.FC = () => {
  const { loading } = useLoading();
  const { isExpanded, isHovered, isMobileOpen } = useSidebar();
  const location = useLocation();
  const [isHmiMode, setIsHmiMode] = useState(false);
  const [isHmiMenuOpen, setIsHmiMenuOpen] = useState(false);
  // โหมด HMI: มี alarm → แถบควบคุมมุมขวาบนแสดงชัด (ปกติจางไว้ไม่บังจอ)
  const hasAlarm = useActiveAlarms().alarms.length > 0;
  const previousPathRef = useRef(location.pathname);
  // หน้าที่ออกแบบให้พอดีจอ (ไม่ scroll) ในโหมด HMI
  // หน้า Purified Water แบบใหม่ยาวกว่าหนึ่งจอ → เลื่อนได้ในโหมด HMI (ไม่ใช่หน้า fit จอแบบเดิม)
  const isHmiFitPage = location.pathname === URL.HOME;
  // หน้าผัง 3 มิติเต็มจอ (HMI): แถบปุ่มมุมขวาบนซ่อนเอง — แสดงเมื่อขยับเมาส์ แล้วหายเมื่อเมาส์นิ่ง 2.5 วิ
  // (มี alarm / เปิดเมนูอยู่ / เมาส์อยู่บนแถบ → แสดงค้าง)
  const [hmiBarShow, setHmiBarShow] = useState(false);
  const overHmiBar = useRef(false);
  useEffect(() => {
    if (!isHmiMode || !isHmiFitPage) return;
    let timer: number | undefined;
    const arm = () => {
      setHmiBarShow(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!overHmiBar.current) setHmiBarShow(false);
      }, 2500);
    };
    const hide = () => {
      window.clearTimeout(timer);
      setHmiBarShow(false);
    };
    window.addEventListener('mousemove', arm);
    document.documentElement.addEventListener('mouseleave', hide);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('mousemove', arm);
      document.documentElement.removeEventListener('mouseleave', hide);
    };
  }, [isHmiMode, isHmiFitPage]);
  // แถบปุ่ม HMI แสดงอยู่หรือไม่ (ส่งให้หน้าผัง 3D ย้ายป้ายรายละเอียดหลบแถบ / ขึ้นไปชิดบนเมื่อแถบซ่อน)
  const hmiBarVisible = hasAlarm || isHmiMenuOpen || !isHmiFitPage || hmiBarShow;
  const hmiBarOpacity = hasAlarm || isHmiMenuOpen ? 'opacity-100' : isHmiFitPage ? (hmiBarShow ? 'opacity-100' : 'pointer-events-none opacity-0') : 'opacity-35';

  useEffect(() => {
    const previousPath = previousPathRef.current;
    const currentPath = location.pathname;
    const routeResetRules = [
      {
        prefix: '/inspection-lists',
        reset: () => useInspectionTableStore.getState().reset(),
      },
      {
        prefix: '/dashboard/lots/',
        reset: () => useLotDetailStore.getState().reset(),
      },
      {
        prefix: '/audit-logs',
        reset: () => useAuditLogsTableStore.getState().reset(),
      },
    ];

    routeResetRules.forEach(({ prefix, reset }) => {
      if (previousPath.startsWith(prefix) && !currentPath.startsWith(prefix)) {
        reset();
      }
    });

    previousPathRef.current = currentPath;
  }, [location.pathname]);

  useEffect(() => {
    // เปลี่ยนหน้าไม่เปลี่ยนโหมด: เข้า/ออก HMI ได้จากปุ่ม HMI / Exit HMI เท่านั้น
    setIsHmiMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!isHmiMode) return;

    const handleFirstUserClick = () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    };

    window.addEventListener('click', handleFirstUserClick, { once: true });
    return () => {
      window.removeEventListener('click', handleFirstUserClick);
    };
  }, [isHmiMode]);

  const handleEnterHmi = () => {
    setIsHmiMode(true);
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  };

  // ออกจาก HMI → ออกจากโหมดเต็มจอของเบราว์เซอร์ด้วย
  const handleExitHmi = () => {
    setIsHmiMode(false);
    if (document.fullscreenElement) {
      document.exitFullscreen().catch((err) => console.error('Exit fullscreen error:', err));
    }
  };

  if (isHmiMode) {
    return (
      <div className="relative flex h-screen min-h-screen flex-col overflow-hidden bg-gray-50 text-gray-900 dark:bg-gray-950 dark:text-white">
        {isHmiMenuOpen && (
          <>
            <div className="fixed inset-0 z-10 bg-gray-950/45 backdrop-blur-[2px]" onClick={() => setIsHmiMenuOpen(false)} />
            <AppSidebar presentation="floating" onNavigate={() => setIsHmiMenuOpen(false)} />
          </>
        )}

        <div
          onMouseEnter={() => (overHmiBar.current = true)}
          onMouseLeave={() => (overHmiBar.current = false)}
          className={`fixed right-4 top-4 z-20 flex items-center gap-2 rounded-full border border-gray-200/70 bg-white/35 p-1 ${hmiBarOpacity} shadow-lg shadow-gray-900/10 backdrop-blur-md transition-all duration-200 hover:bg-white/90 hover:opacity-100 has-[:focus-visible]:bg-white/90 has-[:focus-visible]:opacity-100 dark:border-white/10 dark:bg-gray-950/35 dark:hover:bg-gray-900/95 dark:has-[:focus-visible]:bg-gray-900/95`}
        >
          <AlarmBell variant="hmi" />
          <button
            type="button"
            onClick={() => setIsHmiMenuOpen((open) => !open)}
            aria-label={isHmiMenuOpen ? 'Close menu' : 'Open menu'}
            title={isHmiMenuOpen ? 'Close menu' : 'Open menu'}
            className="relative flex h-11 w-11 items-center justify-center rounded-full border border-gray-200 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-700 focus:outline-none focus:ring-2 focus:ring-brand-500/40 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-white"
          >
            {isHmiMenuOpen ? <CloseIcon className="h-5 w-5" /> : <MenuIcon className="h-5 w-5" />}
          </button>
          <button
            type="button"
            onClick={handleExitHmi}
            aria-label="Exit HMI"
            title="Exit HMI"
            className="relative flex h-11 w-11 items-center justify-center rounded-full border border-gray-200 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-700 focus:outline-none focus:ring-2 focus:ring-brand-500/40 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-white"
          >
            <VideosIcon className="h-5 w-5" />
          </button>
          <FullscreenToggleButton />
        </div>

        {loading && (
          <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-white/40 dark:bg-black/50">
            <Loading />
          </div>
        )}

        {/* หน้าผัง 3 มิติ (HOME) ในโหมด HMI: เต็มจอไร้ขอบ — ไม่มี padding และไม่มี footer */}
        <main className={`min-h-0 w-screen flex-1 ${isHmiFitPage ? 'overflow-hidden p-0' : 'overflow-y-auto custom-scrollbar overflow-x-hidden p-2 pt-16 md:p-3 md:pt-16'}`}>
          <Suspense fallback={<RouteFallback />}>
            <Outlet context={{ isHmiMode, hmiBarVisible }} />
          </Suspense>
        </main>
        {!isHmiFitPage && (
          <footer className="shrink-0 px-3 pb-2 text-center text-xs font-medium text-gray-500 dark:text-green-500">
            {COPYRIGHT}
          </footer>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen xl:flex">
      <div>
        <AppSidebar />
        <Backdrop />
      </div>
      <div
        className={`min-w-0 flex-1 transition-all duration-300 ease-in-out ${
          isExpanded || isHovered ? 'lg:ml-[320px]' : 'lg:ml-[90px]'
        } ${isMobileOpen ? 'ml-0' : ''}`}
      >
        <AppHeader showHmiButton onEnterHmi={handleEnterHmi} />
        <div className="min-h-[calc(100vh-5rem)] flex flex-col p-4 pb-0 mx-auto w-full max-w-(--breakpoint-3xl) md:p-6 md:pb-0">
          <div className="min-w-0 flex-grow">
            {loading && (
              <div
                className={`fixed top-0 bottom-0 left-0 top-19 right-0 z-[99999] flex items-center justify-center bg-white/40 dark:bg-black/50  
                   transition-all duration-300 ease-in-out
                  ${isExpanded || isHovered ? 'lg:ml-[320px]' : 'lg:ml-[90px]'} ${isMobileOpen ? 'ml-0' : ''}`}
              >
                <Loading />
              </div>
            )}
            <Suspense fallback={<RouteFallback />}>
            <Outlet context={{ isHmiMode: false }} />
          </Suspense>
          </div>
          <footer className="footer text-center sm:footer-horizontal footer-center text-base-content text-gray-500 p-4 mt-5 dark:text-white-500 dark:text-green-500">
            <aside>
              <p>{COPYRIGHT}</p>
            </aside>
          </footer>
        </div>
      </div>
    </div>
  );
};

const AppLayout: React.FC = () => {
  // หลัง login: โหลดโค้ดฉาก 3 มิติผังโรงงานล่วงหน้าตอนเบราว์เซอร์ว่าง ; ออกจาก layout (logout) → ทำลายฉากที่เก็บไว้
  useEffect(() => {
    const cancel = preloadFactoryScene();
    const cancelPump = preloadPumpScene(); // ฉากระบบปั๊มน้ำ (หน้ารายละเอียดระบบประปา)
    return () => {
      cancel();
      cancelPump();
      disposeFactoryScene();
      disposePumpScene();
    };
  }, []);
  return (
    <SidebarProvider>
      <ConnectionWatchdog />
      {/* เสียง / popup / การแจ้งเตือนของ Windows เมื่อมี alarm (ทั้งโหมดปกติและ HMI) */}
      <AlarmNotifier />
      <LayoutContent />
    </SidebarProvider>
  );
};

export default AppLayout;
