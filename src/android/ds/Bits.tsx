import React, { useEffect, useRef, useState } from 'react';
import { m, useInView, animate, useReducedMotion } from 'motion/react';
import { ArrowLeft } from 'lucide-react';
import type { MedalLevel } from '../../types/bizmunity';

/** Counts up from 0 to `value` the first time it scrolls into view. */
export const CountUp: React.FC<{ value: number; className?: string; duration?: number }> = ({ value, className = '', duration = 0.9 }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(0);
  const started = useRef(false);
  useEffect(() => {
    if (!inView) return;
    if (reduce || started.current) {
      setShown(value);
      return;
    }
    started.current = true;
    const c = animate(0, value, { duration, ease: [0.22, 1, 0.36, 1], onUpdate: (v) => setShown(Math.round(v)) });
    return () => c.stop();
  }, [inView, value]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span ref={ref} className={`tabular-nums ${className}`}>
      {shown.toLocaleString('en-IN')}
    </span>
  );
};

/** Progress bar that fills smoothly (scaleX, so no layout work). */
export const ProgressBar: React.FC<{ pct: number; className?: string; barClassName?: string; delay?: number }> = ({ pct, className = '', barClassName = 'bg-accent', delay = 0.1 }) => (
  <div className={`h-2 overflow-hidden rounded-full bg-surface-2 ${className}`} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
    <m.div
      className={`h-full w-full origin-left rounded-full ${barClassName}`}
      initial={{ scaleX: 0 }}
      animate={{ scaleX: Math.max(0, Math.min(100, pct)) / 100 }}
      transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1], delay }}
    />
  </div>
);

const MEDAL_COLORS: Record<MedalLevel, { a: string; b: string; ribbon: string }> = {
  bronze: { a: '#E3A06B', b: '#B86B34', ribbon: '#FF7A00' },
  silver: { a: '#E4E8EF', b: '#9AA3B2', ribbon: '#0B1B3F' },
  gold: { a: '#FFD966', b: '#E0A400', ribbon: '#FF7A00' },
};
/** Custom flat medal icon (no emoji). */
export const MedalIcon: React.FC<{ level: MedalLevel; size?: number; dim?: boolean; className?: string }> = ({ level, size = 28, dim, className = '' }) => {
  const c = MEDAL_COLORS[level];
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={className} style={{ opacity: dim ? 0.35 : 1 }} aria-label={`${level} medal`} role="img">
      <path d="M10 2h5l3 8h-5z" fill={c.ribbon} opacity="0.9" />
      <path d="M22 2h-5l-3 8h5z" fill={c.ribbon} />
      <circle cx="16" cy="20" r="10" fill={c.b} />
      <circle cx="16" cy="20" r="7.6" fill={c.a} />
      <path d="M16 15.2l1.5 3 3.3.5-2.4 2.3.6 3.3-3-1.6-3 1.6.6-3.3-2.4-2.3 3.3-.5z" fill={c.b} opacity="0.85" />
    </svg>
  );
};

/** Sub-screen header: circular back button, centred/left title, optional right slot. */
export const ScreenHeader: React.FC<{ title?: React.ReactNode; onBack?: () => void; right?: React.ReactNode; subtitle?: React.ReactNode; className?: string; center?: boolean }> = ({
  title,
  onBack,
  right,
  subtitle,
  className = '',
  center = false,
}) => (
  <header className={`flex shrink-0 items-center gap-3 bg-white px-4 pb-2 pt-3 ${className}`}>
    {onBack && (
      <button type="button" onClick={onBack} aria-label="Back" className="-ml-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-ink border border-divider">
        <ArrowLeft className="h-5 w-5" />
      </button>
    )}
    <div className={`min-w-0 flex-1 ${center ? 'text-center' : ''}`}>
      {title && <h1 className="truncate text-title font-bold text-ink">{title}</h1>}
      {subtitle && <p className="truncate text-xs text-muted">{subtitle}</p>}
    </div>
    {right ? <div className="flex shrink-0 items-center gap-2">{right}</div> : center && onBack ? <span className="w-11" /> : null}
  </header>
);

/** Section title row ("Popular communities" · See all). */
export const SectionTitle: React.FC<{ title: string; action?: string; onAction?: () => void; className?: string }> = ({ title, action, onAction, className = '' }) => (
  <div className={`flex items-center justify-between px-4 ${className}`}>
    <h2 className="text-base font-bold text-ink">{title}</h2>
    {action && (
      <button type="button" onClick={onAction} className="-mr-2 h-9 rounded-full px-2 text-sm font-semibold text-accent">
        {action}
      </button>
    )}
  </div>
);

/** Small verified tick (orange filled). */
export const VerifiedTick: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={`inline-block shrink-0 ${className}`} aria-label="Verified" role="img">
    <path fill="#FF7A00" d="M12 1.5l2.6 2 3.3-.2 1 3.1 2.7 1.9-1 3.2 1 3.1-2.7 1.9-1 3.1-3.3-.1L12 22.5l-2.6-2-3.3.1-1-3.1-2.7-1.9 1-3.1-1-3.2 2.7-1.9 1-3.1 3.3.2z" />
    <path d="M8 12.3l2.6 2.6L16.2 9.3" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Pluralise counts ("1 member", "3 members"). */
export const plural = (n: number, one: string, many = `${one}s`) => `${(n || 0).toLocaleString('en-IN')} ${n === 1 ? one : many}`;

/** "2h", "3d", "Just now" */
export function timeAgo(input?: any): string {
  if (!input) return '';
  let d: Date;
  if (typeof input === 'object' && typeof input.toDate === 'function') d = input.toDate();
  else if (typeof input === 'object' && typeof input.seconds === 'number') d = new Date(input.seconds * 1000);
  else d = new Date(input);
  const s = Math.max(0, (Date.now() - d.getTime()) / 1000);
  if (!Number.isFinite(s)) return '';
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 604800) return `${Math.floor(s / 86400)}d`;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}
