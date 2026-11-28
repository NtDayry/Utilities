import { useMemo, useState, type ReactNode } from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { DayPicker } from 'react-day-picker';
import { enUS, th } from 'react-day-picker/locale';
import { format } from 'date-fns';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { CalenderLineIcon } from '@/icons';
import { cn } from '@/lib/utils';
import Label from './Label';

/**
 * ช่องเลือกวันที่ / เดือน / ปี ที่ใช้ร่วมกันทุกหน้า (react-day-picker + Radix Popover)
 *   ภาษาตามภาษาของระบบ (i18n): ไทย = ชื่อเดือน/วันภาษาไทย, อังกฤษ = English — ปีเป็น ค.ศ. ทั้งสองภาษา
 *   ค่าเป็น Date ตามเวลาท้องถิ่น (วัน = 00:00 ของวันนั้น, เดือน = วันที่ 1, ปี = 1 ม.ค.)
 *   min / max ใช้ตัดวัน/เดือน/ปีที่เลือกไม่ได้ (เทียบตามระดับของ mode)
 * สไตล์ของปฏิทินอยู่ที่ styles/thirdparty/daypicker.css
 */

export type DateFieldMode = 'day' | 'month' | 'year';

type Props = {
  value: Date | null | undefined;
  onChange: (date: Date) => void;
  mode?: DateFieldMode;
  min?: Date | null;
  max?: Date | null;
  id?: string;
  label?: ReactNode;
  placeholder?: string;
  /** form = ช่องกรอกขนาดปกติ (h-11 มีกรอบ) · compact = ช่องเล็กไม่มีกรอบ (วางในกลุ่มปุ่ม เช่น ก่อนหน้า/ถัดไป) · sm = ช่องกรอกขนาดเล็ก (h-9) */
  variant?: 'form' | 'compact' | 'sm';
  className?: string;
  disabled?: boolean;
  'aria-label'?: string;
};

const FORM_CLS =
  'h-11 w-full rounded-lg border px-4 py-2.5 pr-11 text-sm shadow-theme-xs bg-transparent text-gray-800 border-gray-300 focus:outline-hidden focus:ring-3 focus:border-brand-300 focus:ring-brand-500/20 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90 dark:focus:border-brand-800';
const SM_CLS =
  'h-9 rounded-lg border px-3 pr-9 text-sm bg-white text-gray-800 border-gray-300 focus:outline-hidden focus:ring-2 focus:border-brand-300 focus:ring-brand-500/20 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90';
const COMPACT_CLS =
  'h-8 px-2 text-sm bg-transparent text-gray-800 hover:bg-gray-100 rounded focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-500/30 dark:text-gray-100 dark:hover:bg-white/5';

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const monthKey = (d: Date) => d.getFullYear() * 12 + d.getMonth();

/** locale ของ date-fns ตามภาษาของระบบ (ไทย / อังกฤษ) — ปี ค.ศ. ทั้งคู่ */
export function useDateLocale() {
  const { i18n } = useTranslation();
  return i18n.language === 'en' ? enUS : th;
}

/** ข้อความแสดงค่าตาม mode เช่น "26 พ.ย. 2026" / "26 Nov 2026" · "พฤศจิกายน 2026" · "2026" */
export function useDateText() {
  const locale = useDateLocale();
  return (d: Date | null | undefined, mode: DateFieldMode = 'day') => {
    if (!d || Number.isNaN(d.getTime())) return '';
    if (mode === 'year') return String(d.getFullYear());
    return format(d, mode === 'month' ? 'LLLL yyyy' : 'd MMM yyyy', { locale });
  };
}

export default function DateField({
  value,
  onChange,
  mode = 'day',
  min,
  max,
  id,
  label,
  placeholder,
  variant = 'form',
  className,
  disabled,
  'aria-label': ariaLabel,
}: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const text = useDateText()(value, mode);
  const ph = placeholder ?? t(mode === 'year' ? 'form.date_field.placeholder_year' : mode === 'month' ? 'form.date_field.placeholder_month' : 'form.date_field.placeholder');
  const pick = (d: Date) => {
    onChange(d);
    setOpen(false);
  };

  const trigger = (
    <button
      id={id}
      type="button"
      disabled={disabled}
      aria-label={ariaLabel ?? (typeof label === 'string' ? label : t('form.date_field.open'))}
      className={cn(
        'relative inline-flex items-center text-left tabular-nums disabled:cursor-not-allowed disabled:opacity-50',
        variant === 'form' ? FORM_CLS : variant === 'sm' ? SM_CLS : COMPACT_CLS,
        variant === 'compact' && 'justify-center',
        className
      )}
    >
      <span className={cn('truncate', !text && 'text-gray-400 dark:text-white/30')}>{text || ph}</span>
      {variant !== 'compact' && (
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400">
          <CalenderLineIcon className={variant === 'sm' ? 'size-4' : 'size-5'} />
        </span>
      )}
    </button>
  );

  return (
    <div className={variant === 'form' ? 'w-full' : 'inline-block'}>
      {label && <Label htmlFor={id}>{label}</Label>}
      <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
        <PopoverPrimitive.Trigger asChild>{trigger}</PopoverPrimitive.Trigger>
        <PopoverPrimitive.Portal>
          <PopoverPrimitive.Content
            align="start"
            sideOffset={6}
            collisionPadding={8}
            className="z-[10050] rounded-xl border border-gray-200 bg-white p-3 shadow-theme-lg outline-none dark:border-gray-700 dark:bg-gray-dark"
          >
            {mode === 'day' ? (
              <DayPanel value={value} min={min} max={max} onPick={pick} />
            ) : mode === 'month' ? (
              <MonthPanel value={value} min={min} max={max} onPick={pick} />
            ) : (
              <YearPanel value={value} min={min} max={max} onPick={pick} />
            )}
          </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
      </PopoverPrimitive.Root>
    </div>
  );
}

type PanelProps = { value: Date | null | undefined; min?: Date | null; max?: Date | null; onPick: (d: Date) => void };

// ---------------------------------------------------------------- วัน
/**
 * ปฏิทินรายวัน — หัวปฏิทินเป็นปุ่ม "เดือน ปี" (แทน dropdown ของเบราว์เซอร์ที่หน้าตาไม่เข้ากับธีม)
 *   กดชื่อเดือน → ตารางเลือกเดือน · กดปีในตารางเดือน → ตารางเลือกปี · เลือกแล้วกลับมาที่ปฏิทินวันของเดือนนั้น
 */
function DayPanel({ value, min, max, onPick }: PanelProps) {
  const { t } = useTranslation();
  const locale = useDateLocale();
  const today = startOfDay(new Date());
  const selected = value && !Number.isNaN(value.getTime()) ? value : undefined;
  const disabled = useMemo(
    () => [...(min ? [{ before: startOfDay(min) }] : []), ...(max ? [{ after: startOfDay(max) }] : [])],
    [min, max]
  );
  const todayOk = (!min || today >= startOfDay(min)) && (!max || today <= startOfDay(max));
  const startMonth = min ?? new Date(today.getFullYear() - 10, 0);
  const endMonth = max ?? new Date(today.getFullYear() + 1, 11);
  const [shown, setShown] = useState(() => {
    const d = selected ?? (max && max < today ? max : today);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [view, setView] = useState<'day' | 'month' | 'year'>('day');
  const [gridYear, setGridYear] = useState(shown.getFullYear());
  const shownKey = monthKey(shown);
  const canPrev = shownKey > monthKey(startMonth);
  const canNext = shownKey < monthKey(endMonth);
  const go = (d: Date) => {
    setShown(new Date(d.getFullYear(), d.getMonth(), 1));
    setView('day');
  };

  if (view === 'month')
    return (
      <MonthGrid
        year={gridYear}
        setYear={setGridYear}
        value={shown}
        min={startMonth}
        max={endMonth}
        onPick={go}
        onTitle={() => setView('year')}
        onBack={() => setView('day')}
      />
    );
  if (view === 'year')
    return (
      <YearGrid
        value={new Date(gridYear, 0, 1)}
        min={startMonth}
        max={endMonth}
        onPick={(d) => {
          setGridYear(d.getFullYear());
          setView('month');
        }}
        onBack={() => setView('month')}
      />
    );

  return (
    <div>
      <PanelHeader
        title={format(shown, 'LLLL yyyy', { locale })}
        onTitle={() => {
          setGridYear(shown.getFullYear());
          setView('month');
        }}
        titleLabel={t('form.date_field.pick_month')}
        onPrev={canPrev ? () => setShown(new Date(shown.getFullYear(), shown.getMonth() - 1, 1)) : undefined}
        onNext={canNext ? () => setShown(new Date(shown.getFullYear(), shown.getMonth() + 1, 1)) : undefined}
        prevLabel={t('form.date_field.prev_month')}
        nextLabel={t('form.date_field.next_month')}
      />
      <DayPicker
        className="df-cal df-cal-nocap"
        mode="single"
        required
        locale={locale}
        selected={selected}
        month={shown}
        onMonthChange={setShown}
        onSelect={(d) => d && onPick(startOfDay(d))}
        startMonth={startMonth}
        endMonth={endMonth}
        disabled={disabled}
        hideNavigation
        showOutsideDays
        fixedWeeks
      />
      {todayOk && (
        <PanelFooter>
          <button type="button" onClick={() => onPick(today)} className={FOOTER_BTN}>
            {t('form.date_field.today')}
          </button>
        </PanelFooter>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- เดือน
function MonthPanel({ value, min, max, onPick }: PanelProps) {
  const now = new Date();
  const [year, setYear] = useState(() => (value ?? (max && max < now ? max : now)).getFullYear());
  const [view, setView] = useState<'month' | 'year'>('month');
  if (view === 'year')
    return (
      <YearGrid
        value={new Date(year, 0, 1)}
        min={min}
        max={max}
        onPick={(d) => {
          setYear(d.getFullYear());
          setView('month');
        }}
        onBack={() => setView('month')}
      />
    );
  return <MonthGrid year={year} setYear={setYear} value={value} min={min} max={max} onPick={onPick} onTitle={() => setView('year')} showThis />;
}

function MonthGrid({
  year,
  setYear,
  value,
  min,
  max,
  onPick,
  onTitle,
  onBack,
  showThis,
}: PanelProps & { year: number; setYear: (y: number) => void; onTitle?: () => void; onBack?: () => void; showThis?: boolean }) {
  const { t } = useTranslation();
  const locale = useDateLocale();
  const now = new Date();
  const ok = (y: number, m: number) => {
    const k = y * 12 + m;
    return (!min || k >= monthKey(min)) && (!max || k <= monthKey(max));
  };
  const canPrev = !min || year > min.getFullYear();
  const canNext = !max || year < max.getFullYear();
  const thisOk = ok(now.getFullYear(), now.getMonth());
  return (
    <div className="w-72">
      <PanelHeader
        title={String(year)}
        onTitle={onTitle}
        titleLabel={t('form.date_field.pick_year')}
        onPrev={canPrev ? () => setYear(year - 1) : undefined}
        onNext={canNext ? () => setYear(year + 1) : undefined}
        prevLabel={t('form.date_field.prev_year')}
        nextLabel={t('form.date_field.next_year')}
      />
      <div className="grid grid-cols-3 gap-2">
        {Array.from({ length: 12 }, (_, m) => {
          const d = new Date(year, m, 1);
          const sel = !!value && value.getFullYear() === year && value.getMonth() === m;
          const cur = now.getFullYear() === year && now.getMonth() === m;
          return (
            <GridButton key={m} selected={sel} current={cur} disabled={!ok(year, m)} onClick={() => onPick(d)}>
              {format(d, 'LLLL', { locale })}
            </GridButton>
          );
        })}
      </div>
      {(onBack || (showThis && thisOk)) && (
        <PanelFooter>
          {onBack && (
            <button type="button" onClick={onBack} className={FOOTER_BTN_MUTED}>
              {t('form.date_field.back')}
            </button>
          )}
          {showThis && thisOk && (
            <button type="button" onClick={() => onPick(new Date(now.getFullYear(), now.getMonth(), 1))} className={FOOTER_BTN}>
              {t('form.date_field.this_month')}
            </button>
          )}
        </PanelFooter>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- ปี
function YearPanel({ value, min, max, onPick }: PanelProps) {
  return <YearGrid value={value} min={min} max={max} onPick={onPick} showThis />;
}

function YearGrid({ value, min, max, onPick, onBack, showThis }: PanelProps & { onBack?: () => void; showThis?: boolean }) {
  const { t } = useTranslation();
  const now = new Date();
  const anchor = (value ?? (max && max < now ? max : now)).getFullYear();
  // หน้าละ 12 ปี — หน้าแรกมีปีที่เลือกอยู่ และไม่เกินปีของ max (ถ้ามี) เพื่อไม่ให้มีแต่ปีที่เลือกไม่ได้
  const [last, setLast] = useState(() => anchor + (max ? Math.max(0, Math.min(5, max.getFullYear() - anchor)) : 5));
  const first = last - 11;
  const ok = (y: number) => (!min || y >= min.getFullYear()) && (!max || y <= max.getFullYear());
  const thisOk = ok(now.getFullYear());
  return (
    <div className="w-72">
      <PanelHeader
        title={`${first} – ${last}`}
        onPrev={!min || first > min.getFullYear() ? () => setLast(last - 12) : undefined}
        onNext={!max || last < max.getFullYear() ? () => setLast(last + 12) : undefined}
        prevLabel={t('form.date_field.prev_years')}
        nextLabel={t('form.date_field.next_years')}
      />
      <div className="grid grid-cols-3 gap-2">
        {Array.from({ length: 12 }, (_, i) => {
          const y = first + i;
          return (
            <GridButton key={y} selected={value?.getFullYear() === y} current={now.getFullYear() === y} disabled={!ok(y)} onClick={() => onPick(new Date(y, 0, 1))}>
              {y}
            </GridButton>
          );
        })}
      </div>
      {(onBack || (showThis && thisOk)) && (
        <PanelFooter>
          {onBack && (
            <button type="button" onClick={onBack} className={FOOTER_BTN_MUTED}>
              {t('form.date_field.back')}
            </button>
          )}
          {showThis && thisOk && (
            <button type="button" onClick={() => onPick(new Date(now.getFullYear(), 0, 1))} className={FOOTER_BTN}>
              {t('form.date_field.this_year')}
            </button>
          )}
        </PanelFooter>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- ส่วนประกอบร่วม
const FOOTER_BTN = 'rounded-md px-2.5 py-1 text-xs font-semibold text-brand-600 hover:bg-brand-50 dark:text-brand-400 dark:hover:bg-brand-500/10';
const FOOTER_BTN_MUTED = 'mr-auto rounded-md px-2.5 py-1 text-xs font-medium text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-white/5';

function PanelFooter({ children }: { children: ReactNode }) {
  return <div className="mt-3 flex items-center justify-end gap-2 border-t border-gray-100 pt-2 dark:border-gray-700">{children}</div>;
}

function PanelHeader({
  title,
  onTitle,
  titleLabel,
  onPrev,
  onNext,
  prevLabel,
  nextLabel,
}: {
  title: string;
  onTitle?: () => void;
  titleLabel?: string;
  onPrev?: () => void;
  onNext?: () => void;
  prevLabel: string;
  nextLabel: string;
}) {
  const btn =
    'flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 transition hover:bg-gray-100 hover:text-brand-500 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-gray-500 dark:text-gray-400 dark:hover:bg-white/5';
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <button type="button" aria-label={prevLabel} disabled={!onPrev} onClick={onPrev} className={btn}>
        <ChevronLeft className="h-4 w-4" />
      </button>
      {onTitle ? (
        <button
          type="button"
          onClick={onTitle}
          aria-label={titleLabel}
          title={titleLabel}
          className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm font-semibold tabular-nums text-gray-800 transition hover:bg-brand-50 hover:text-brand-600 dark:text-white/90 dark:hover:bg-brand-500/10 dark:hover:text-brand-400"
        >
          {title}
          <ChevronDown className="h-3.5 w-3.5 opacity-60" />
        </button>
      ) : (
        <span className="px-3 py-1.5 text-sm font-semibold tabular-nums text-gray-800 dark:text-white/90">{title}</span>
      )}
      <button type="button" aria-label={nextLabel} disabled={!onNext} onClick={onNext} className={btn}>
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}

function GridButton({ selected, current, disabled, onClick, children }: { selected: boolean; current: boolean; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        'relative h-11 truncate rounded-xl px-1 text-sm tabular-nums transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:cursor-not-allowed disabled:opacity-30',
        selected
          ? 'bg-brand-500 font-semibold text-white shadow-sm shadow-brand-500/30 hover:bg-brand-600'
          : cn(
              'border border-gray-100 bg-gray-50/60 text-gray-700 hover:border-brand-200 hover:bg-brand-50 hover:text-brand-600 dark:border-white/5 dark:bg-white/[0.03] dark:text-gray-300 dark:hover:border-brand-500/30 dark:hover:bg-brand-500/10 dark:hover:text-brand-400',
              current && 'border-brand-300 font-bold text-brand-600 dark:border-brand-500/50 dark:text-brand-400'
            )
      )}
    >
      {children}
      {current && !selected && <span className="absolute bottom-1.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-brand-500" />}
    </button>
  );
}
