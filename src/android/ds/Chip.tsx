import React from 'react';
import { m } from 'motion/react';
import { SPRING } from './motion';

export interface ChipProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
  /** 'solid' = filled black when active (feed filters); 'outline' = minimal outlined (topics); 'soft' = orange tint when active */
  tone?: 'solid' | 'outline' | 'soft';
  icon?: React.ReactNode;
  count?: number;
}
/** Pill chip. Labels never wrap. */
export const Chip: React.FC<ChipProps> = ({ active, tone = 'solid', icon, count, className = '', children, type = 'button', ...rest }) => {
  const styles =
    tone === 'outline'
      ? active
        ? 'bg-navy text-white border border-navy'
        : 'bg-white text-ink border border-divider'
      : tone === 'soft'
        ? active
          ? 'bg-accent-soft text-accent'
          : 'bg-surface text-muted'
        : active
          ? 'bg-ink text-white'
          : 'bg-surface text-ink';
  return (
    <button
      type={type}
      role="tab"
      aria-selected={!!active}
      {...rest}
      className={`inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-sm font-medium transition-colors duration-150 ${styles} ${className}`}
    >
      {icon}
      {children}
      {count !== undefined && count > 0 && (
        <span className={`ml-0.5 rounded-full px-1.5 text-[11px] font-bold leading-[18px] ${active ? 'bg-white/20 text-white' : 'bg-accent text-white'}`}>{count}</span>
      )}
    </button>
  );
};

/** Horizontally scrolling chip rail; last chip always scrolls fully into view (trailing padding). */
export const ChipRail: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <div role="tablist" className={`no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pr-6 ${className}`}>
    {children}
    <span className="w-2 shrink-0" aria-hidden />
  </div>
);

/** Segmented control: grey track with a white sliding thumb (shared layoutId). */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  id,
  className = '',
}: {
  options: { value: T; label: React.ReactNode; count?: number }[];
  value: T;
  onChange: (v: T) => void;
  id: string;
  className?: string;
}) {
  return (
    <div role="tablist" className={`flex rounded-full bg-surface p-1 ${className}`}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            role="tab"
            aria-selected={active}
            type="button"
            onClick={() => onChange(o.value)}
            className={`relative flex h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full text-sm font-semibold transition-colors duration-150 ${active ? 'text-ink' : 'text-muted'}`}
          >
            {active && <m.span layoutId={`seg-${id}`} transition={SPRING} className="absolute inset-0 rounded-full bg-white shadow-[0_1px_4px_rgb(11_27_63/0.08)]" />}
            <span className="relative z-10">{o.label}</span>
            {!!o.count && <span className="relative z-10 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-white">{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Underline tabs with an orange indicator that slides (Profile / Community). */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  id,
  className = '',
}: {
  tabs: { value: T; label: React.ReactNode; icon?: React.ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  id: string;
  className?: string;
}) {
  return (
    <div role="tablist" className={`flex border-b border-divider ${className}`}>
      {tabs.map((t) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(t.value)}
            className={`relative flex h-12 flex-1 items-center justify-center gap-1.5 whitespace-nowrap text-sm font-semibold transition-colors duration-150 ${active ? 'text-ink' : 'text-muted'}`}
          >
            {t.icon}
            {t.label}
            {active && <m.span layoutId={`tab-${id}`} transition={SPRING} className="absolute inset-x-3 -bottom-px h-[2.5px] rounded-full bg-accent" />}
          </button>
        );
      })}
    </div>
  );
}
