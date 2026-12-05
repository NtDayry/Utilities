import { useEffect, useState, useRef, memo } from 'react';
import { useTranslation } from 'react-i18next';
import { COLOR_PRESETS } from '@/components/common/reports/reportUtils';

// ตัวเลือกสีของกราฟ — แยกไฟล์จาก ReportCharts เพื่อให้หน้าที่ใช้แค่ตัวเลือกสี (เช่น TrendCard) ไม่ต้องโหลด ApexCharts ของกราฟรายงานไปด้วย
export const ColorPickerPopover = memo(
  ({ currentColor, onChange, onReset }: { currentColor: string; onChange: (color: string) => void; onReset: () => void }) => {
    const { t } = useTranslation();
    const [isOpen, setIsOpen] = useState(false);
    const popoverRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
      const handleClickOutside = (event: MouseEvent) => {
        if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
          setIsOpen(false);
        }
      };
      if (isOpen) {
        document.addEventListener('mousedown', handleClickOutside);
      }
      return () => {
        document.removeEventListener('mousedown', handleClickOutside);
      };
    }, [isOpen]);

    return (
      <div className="relative inline-block text-left" ref={popoverRef}>
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="flex items-center gap-1.5 px-2 py-1 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/80 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
          title={t('page.reports.charts.color_picker_title')}
        >
          <span className="w-3.5 h-3.5 rounded-full border border-white/50 shadow-sm" style={{ backgroundColor: currentColor }}></span>
          <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400">{t('page.reports.charts.color')}</span>
        </button>

        {isOpen && (
          <div className="absolute right-0 mt-2 w-48 p-3 bg-white dark:bg-gray-800 rounded-xl shadow-xl border border-gray-200 dark:border-gray-700 z-50 animate-fadeIn">
            <div className="text-xs font-semibold text-gray-700 dark:text-gray-200 mb-2 flex justify-between items-center">
              <span>{t('page.reports.charts.chart_color')}</span>
              <button
                type="button"
                onClick={() => {
                  onReset();
                  setIsOpen(false);
                }}
                className="text-[10px] text-gray-400 hover:text-brand-500 underline"
              >
                {t('page.reports.charts.reset')}
              </button>
            </div>
            <div className="grid grid-cols-5 gap-1.5 mb-2.5">
              {COLOR_PRESETS.map((color) => (
                <button
                  key={color}
                  type="button"
                  className={`w-6 h-6 rounded-full transition-transform hover:scale-110 flex items-center justify-center ${
                    currentColor.toLowerCase() === color.toLowerCase() ? 'ring-2 ring-offset-1 ring-brand-500' : ''
                  }`}
                  style={{ backgroundColor: color }}
                  onClick={() => {
                    onChange(color);
                    setIsOpen(false);
                  }}
                />
              ))}
            </div>
            <div className="flex items-center gap-2 pt-2 border-t border-gray-100 dark:border-gray-700/60">
              <span className="text-[11px] text-gray-500 dark:text-gray-400">{t('page.reports.charts.custom_color')}</span>
              <input
                type="color"
                value={currentColor}
                onChange={(e) => onChange(e.target.value)}
                className="w-7 h-7 p-0 border-0 rounded cursor-pointer bg-transparent"
              />
              <span className="text-[10px] font-mono text-gray-400 uppercase">{currentColor}</span>
            </div>
          </div>
        )}
      </div>
    );
  }
);
ColorPickerPopover.displayName = 'ColorPickerPopover';
