import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'react-day-picker/style.css';
import './styles/index.css';
import App from './App.tsx';
import { installSelectWidthLock } from '@/lib/selectWidthLock';
import { AppWrapper } from '@/components/common/page/PageMeta';
import { ThemeProvider } from '@/context/ThemeContext';
import { LoadingProvider } from '@/context/LoadingContext';
import { ModalProvider } from '@/context/ModalContext';
import { FullScreenProvider } from '@/context/FullScreenContext';

// fonts
import '@fontsource/noto-sans-thai/400.css';
import '@fontsource/noto-sans-thai/500.css';
import '@fontsource/noto-sans-thai/700.css';

import i18n from './i18n';
import { useLanguageStore } from './store/language';

// ----------------------
// language init
// ----------------------
const language = useLanguageStore.getState().language;
i18n.changeLanguage(language);

// ----------------------
// RENDER
// ----------------------
// <select> แบบ base-select (การ์ดรายการของระบบ): ล็อกความกว้างไม่ให้ยืด/หดตามตัวเลือก — styles/others/select.css
installSelectWidthLock();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
      <FullScreenProvider>
        <ThemeProvider>
          <LoadingProvider>
            <ModalProvider>
              <AppWrapper>
                <App />
              </AppWrapper>
            </ModalProvider>
          </LoadingProvider>
        </ThemeProvider>
      </FullScreenProvider>
  </StrictMode>
);
