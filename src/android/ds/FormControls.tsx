/**
 * v3.4.0 branded form controls (replace the default Android/Chrome look):
 *  Switch, Checkbox, Radio + RadioGroup, Select (bottom-sheet picker), DateField (wheel picker in a
 *  bottom sheet for date / date + time), FilePickerButton (pill), Spinner.
 * Select and DateField keep a visually hidden native element with the same id/value so autofill,
 * form semantics and existing tests keep working; the person only ever sees the branded UI.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { m } from 'motion/react';
import { Check, ChevronDown, Calendar, Clock, Upload } from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { haptic } from './haptics';

/* ---------------- Switch ---------------- */
export const Switch: React.FC<{ checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string; testId?: string }> = ({ checked, onChange, disabled, label, testId }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    data-testid={testId}
    disabled={disabled}
    onClick={() => {
      haptic();
      onChange(!checked);
    }}
    className={`relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 disabled:opacity-50 ${checked ? 'bg-accent' : 'bg-[#d9dbe1]'}`}
  >
    <span
      className="absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white shadow-[0_1px_3px_rgba(11,27,63,0.25)] transition-transform duration-200"
      style={{ transform: `translateX(${checked ? 20 : 0}px)`, transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)' }}
    />
  </button>
);

/* ---------------- Checkbox ---------------- */
export const Checkbox: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label?: React.ReactNode; disabled?: boolean; testId?: string }> = ({ checked, onChange, label, disabled, testId }) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={checked}
    disabled={disabled}
    data-testid={testId}
    onClick={() => onChange(!checked)}
    className="inline-flex min-h-10 items-center gap-2.5 text-left text-sm text-ink disabled:opacity-50"
  >
    <span className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[7px] border-2 transition-colors duration-150 ${checked ? 'border-accent bg-accent text-white' : 'border-[#cfd2da] bg-white'}`}>
      {checked && (
        <m.span initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 700, damping: 20 }} className="inline-flex">
          <Check className="h-3.5 w-3.5" strokeWidth={3.2} />
        </m.span>
      )}
    </span>
    {label && <span>{label}</span>}
  </button>
);

/* ---------------- Radio ---------------- */
export const Radio: React.FC<{ checked: boolean; onSelect: () => void; label: React.ReactNode; disabled?: boolean; testId?: string }> = ({ checked, onSelect, label, disabled, testId }) => (
  <button type="button" role="radio" aria-checked={checked} disabled={disabled} data-testid={testId} onClick={onSelect} className="inline-flex min-h-10 items-center gap-2.5 text-left text-sm text-ink disabled:opacity-50">
    <span className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 transition-colors ${checked ? 'border-accent' : 'border-[#cfd2da]'}`}>
      <span className={`h-2.5 w-2.5 rounded-full bg-accent transition-transform duration-150 ${checked ? 'scale-100' : 'scale-0'}`} />
    </span>
    <span>{label}</span>
  </button>
);

export function RadioGroup<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode }[]; label?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-x-5 gap-y-1">
      {options.map((o) => (
        <Radio key={o.value} checked={value === o.value} onSelect={() => onChange(o.value)} label={o.label} />
      ))}
    </div>
  );
}

/* ---------------- Select (bottom-sheet picker) ---------------- */
export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
}

export const Select: React.FC<{
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  sheetTitle?: string;
  /** classes for the visible trigger (defaults to a full ds field) */
  className?: string;
  /** render only the trigger text + chevron, for use inside an existing field shell */
  bare?: boolean;
  disabled?: boolean;
  testId?: string;
  required?: boolean;
}> = ({ id, value, onChange, options, placeholder = 'Select', sheetTitle, className, bare = false, disabled, testId, required }) => {
  const [open, setOpen] = useState(false);
  const cur = options.find((o) => o.value === value);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'center' }), 60);
    return () => window.clearTimeout(t);
  }, [open]);
  const triggerCls = bare
    ? `flex min-w-0 flex-1 items-center justify-between gap-2 bg-transparent text-left text-base ${cur ? 'text-ink' : 'text-subtle'} ${className || ''}`
    : `flex h-14 w-full items-center justify-between gap-2 rounded-input bg-surface px-4 text-left text-base ${cur ? 'text-ink' : 'text-subtle'} ${className || ''}`;
  return (
    <>
      {/* hidden native select: keeps the id/value for labels, autofill and tests */}
      <select id={id} value={value} required={required} onChange={(e) => onChange(e.target.value)} className="sr-only" tabIndex={-1} aria-hidden="true">
        {!cur && <option value={value}>{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <button type="button" disabled={disabled} onClick={() => setOpen(true)} className={`${triggerCls} disabled:opacity-50`} aria-haspopup="listbox" aria-expanded={open} data-testid={testId || (id ? `${id}-trigger` : 'select-trigger')}>
        <span className="min-w-0 truncate">{cur ? cur.label : placeholder}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-subtle transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>
      <BottomSheet open={open} onClose={() => setOpen(false)} title={sheetTitle || placeholder} testId="select-sheet" zIndex={280} maxHeight="70%" portal>
        <div ref={listRef} role="listbox" className="space-y-1 px-3 pb-4 pt-1">
          {options.map((o) => {
            const on = o.value === value;
            return (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={on}
                data-testid="select-option"
                onClick={() => {
                  haptic();
                  onChange(o.value);
                  setOpen(false);
                }}
                className={`flex min-h-[52px] w-full items-center gap-3 rounded-2xl px-4 text-left text-[15px] ${on ? 'bg-accent-soft font-semibold text-ink' : 'text-ink active:bg-surface'}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{o.label}</span>
                  {o.hint && <span className="block truncate text-xs text-muted">{o.hint}</span>}
                </span>
                {on && <Check className="h-5 w-5 shrink-0 text-accent" strokeWidth={2.6} />}
              </button>
            );
          })}
        </div>
      </BottomSheet>
    </>
  );
};

/* ---------------- Wheel column (scroll-snap) ---------------- */
const ROW = 44;
export const WheelColumn: React.FC<{ items: { value: number; label: string }[]; value: number; onChange: (v: number) => void; label: string; width?: string }> = ({ items, value, onChange, label, width = 'flex-1' }) => {
  const ref = useRef<HTMLDivElement>(null);
  const idx = Math.max(0, items.findIndex((i) => i.value === value));
  const settle = useRef<number>(0);
  const lastIdx = useRef(idx);
  useEffect(() => {
    const el = ref.current;
    if (el && Math.round(el.scrollTop / ROW) !== idx) el.scrollTop = idx * ROW;
    lastIdx.current = idx;
  }, [idx, items.length]);
  const onScroll = () => {
    const el = ref.current;
    if (!el) return;
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      const i = Math.min(items.length - 1, Math.max(0, Math.round(el.scrollTop / ROW)));
      if (i !== lastIdx.current) {
        lastIdx.current = i;
        haptic();
        onChange(items[i].value);
      }
    }, 90);
  };
  return (
    <div className={`relative ${width}`}>
      <div
        ref={ref}
        onScroll={onScroll}
        role="listbox"
        aria-label={label}
        data-testid={`wheel-${label.toLowerCase()}`}
        className="no-scrollbar h-[220px] snap-y snap-mandatory overflow-y-auto overscroll-contain"
        style={{ paddingTop: ROW * 2, paddingBottom: ROW * 2, maskImage: 'linear-gradient(to bottom, transparent, #000 30%, #000 70%, transparent)', WebkitMaskImage: 'linear-gradient(to bottom, transparent, #000 30%, #000 70%, transparent)' }}
      >
        {items.map((it, i) => (
          <button
            key={it.value}
            type="button"
            role="option"
            aria-selected={i === idx}
            onClick={() => ref.current?.scrollTo({ top: i * ROW, behavior: 'smooth' })}
            className={`flex w-full snap-center items-center justify-center text-[17px] tabular-nums transition-colors ${i === idx ? 'font-bold text-ink' : 'text-subtle'}`}
            style={{ height: ROW }}
          >
            {it.label}
          </button>
        ))}
      </div>
    </div>
  );
};

/* ---------------- DateField ---------------- */
import { MONTHS, pad, daysIn, parseDateValue, formatDateValue, displayDateValue, type DateParts } from './dateValue';
export { parseDateValue, formatDateValue, displayDateValue };
export type { DateParts };

export const DateField: React.FC<{
  id?: string;
  name?: string;
  label?: string;
  value: string;
  onChange: (v: string) => void;
  mode?: 'date' | 'datetime';
  min?: string;
  max?: string;
  icon?: React.ReactNode;
  placeholder?: string;
  error?: string | boolean | null;
  autoComplete?: string;
  required?: boolean;
  onFocus?: React.FocusEventHandler<HTMLElement>;
  /** default the picker to this date when empty */
  defaultPick?: Date;
  containerClassName?: string;
}> = ({ id, name, label, value, onChange, mode = 'date', min, max, icon, placeholder, error, autoComplete, required, onFocus, defaultPick, containerClassName = '' }) => {
  const [open, setOpen] = useState(false);
  const now = new Date();
  const minP = parseDateValue(min || `${now.getFullYear() - 100}-01-01`, now);
  const maxP = parseDateValue(max || `${now.getFullYear() + 5}-12-31`, now);
  const [draft, setDraft] = useState<DateParts>(() => parseDateValue(value, defaultPick || now));
  useEffect(() => {
    if (open) setDraft(parseDateValue(value, defaultPick || now));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const years = useMemo(() => {
    const out = [];
    for (let y = maxP.y; y >= minP.y; y--) out.push({ value: y, label: String(y) });
    return out;
  }, [minP.y, maxP.y]);
  const months = MONTHS.map((l, i) => ({ value: i + 1, label: l }));
  const days = Array.from({ length: daysIn(draft.y, draft.mo) }, (_, i) => ({ value: i + 1, label: String(i + 1) }));
  const hours = Array.from({ length: 24 }, (_, i) => ({ value: i, label: pad(i) }));
  const mins = Array.from({ length: 12 }, (_, i) => ({ value: i * 5, label: pad(i * 5) }));
  const inputType = mode === 'datetime' ? 'datetime-local' : 'date';
  const clamp = (v: string) => {
    const lo = formatDateValue(minP, mode);
    const hi = formatDateValue(maxP, mode);
    return v < lo ? lo : v > hi ? hi : v;
  };
  const hasError = !!error;
  const fid = id || (label ? `df-${label.replace(/\W+/g, '-').toLowerCase()}` : undefined);
  return (
    <div className={containerClassName}>
      {label && (
        <label htmlFor={fid} className="mb-1.5 block text-sm font-medium text-ink">
          {label}
        </label>
      )}
      {/* hidden native input: same id/name/value (autofill "bday", form semantics, tests) */}
      <input id={fid} name={name} type={inputType} value={value} min={min} max={max} required={required} autoComplete={autoComplete} onChange={(e) => onChange(e.target.value)} className="sr-only" tabIndex={-1} aria-hidden="true" />
      <button
        type="button"
        onClick={(e) => {
          onFocus?.(e as any);
          setOpen(true);
        }}
        aria-invalid={hasError || undefined}
        data-testid={fid ? `${fid}-trigger` : 'date-trigger'}
        className={`ds-field group relative flex h-14 w-full items-center gap-3 rounded-input bg-surface px-4 text-left ${hasError ? 'ds-field-error' : ''}`}
      >
        <span className={`shrink-0 ${hasError ? 'text-error' : 'text-subtle'} [&>svg]:h-5 [&>svg]:w-5`}>{icon || (mode === 'datetime' ? <Clock /> : <Calendar />)}</span>
        <span className={`min-w-0 flex-1 truncate text-base ${value ? 'text-ink' : 'text-subtle'}`}>{value ? displayDateValue(value, mode) : placeholder || (mode === 'datetime' ? 'Pick date & time' : 'Pick a date')}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-subtle" />
      </button>
      {typeof error === 'string' && error && <p className="mt-1.5 px-1 text-xs font-medium text-error">{error}</p>}
      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title={label || (mode === 'datetime' ? 'Date & time' : 'Date')}
        testId="date-sheet"
        zIndex={280}
        portal
        footer={
          <div className="flex shrink-0 gap-3 border-t border-divider px-4 pb-3 pt-3">
            <button type="button" onClick={() => setOpen(false)} className="h-12 flex-1 rounded-full border border-divider bg-surface text-[15px] font-semibold text-ink">
              Cancel
            </button>
            <button
              type="button"
              data-testid="date-done"
              onClick={() => {
                onChange(clamp(formatDateValue(draft, mode)));
                setOpen(false);
              }}
              className="h-12 flex-1 rounded-full bg-gradient-to-br from-[#FF9A3D] to-[#FF7A00] text-[15px] font-semibold text-white"
            >
              Done
            </button>
          </div>
        }
      >
        <div className="relative px-3 pb-3">
          <div className="pointer-events-none absolute inset-x-4 top-1/2 h-11 -translate-y-1/2 rounded-2xl bg-accent-soft" />
          <div className="relative flex gap-1">
            <WheelColumn label="Day" items={days} value={Math.min(draft.d, days.length)} onChange={(d) => setDraft((p) => ({ ...p, d }))} />
            <WheelColumn label="Month" items={months} value={draft.mo} onChange={(mo) => setDraft((p) => ({ ...p, mo }))} />
            <WheelColumn label="Year" items={years} value={draft.y} onChange={(y) => setDraft((p) => ({ ...p, y }))} width="flex-[1.3]" />
            {mode === 'datetime' && (
              <>
                <WheelColumn label="Hour" items={hours} value={draft.h} onChange={(h) => setDraft((p) => ({ ...p, h }))} />
                <WheelColumn label="Minute" items={mins} value={draft.mi - (draft.mi % 5)} onChange={(mi) => setDraft((p) => ({ ...p, mi }))} />
              </>
            )}
          </div>
        </div>
      </BottomSheet>
    </div>
  );
};

/* ---------------- FilePickerButton ---------------- */
export const FilePickerButton: React.FC<{
  accept?: string;
  multiple?: boolean;
  onFiles: (e: React.ChangeEvent<HTMLInputElement>) => void;
  label?: string;
  icon?: React.ReactNode;
  className?: string;
  testId?: string;
}> = ({ accept = 'image/*', multiple, onFiles, label = 'Choose file', icon, className = '', testId }) => (
  <label className={`inline-flex h-11 cursor-pointer items-center gap-2 rounded-full bg-navy px-5 text-sm font-semibold text-white active:scale-[0.97] ${className}`} data-testid={testId}>
    {icon || <Upload className="h-4 w-4" />}
    {label}
    <input type="file" accept={accept} multiple={multiple} onChange={onFiles} className="hidden" />
  </label>
);

/* ---------------- Spinner ---------------- */
export const Spinner: React.FC<{ size?: number; className?: string; tone?: 'accent' | 'white' | 'navy' }> = ({ size = 22, className = '', tone = 'accent' }) => (
  <span role="status" aria-label="Loading" className={`bz-spinner bz-spinner-${tone} ${className}`} style={{ width: size, height: size }} />
);
