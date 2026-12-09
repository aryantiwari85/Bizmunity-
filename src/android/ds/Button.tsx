import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { ArrowRight, Check, Loader2 } from 'lucide-react';
import { haptic } from './haptics';

type Variant = 'primary' | 'secondary' | 'accent' | 'ghost' | 'danger' | 'outline';
type Size = 'sm' | 'md' | 'lg';

export interface ButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
  variant?: Variant;
  size?: Size;
  /** show the arrow on the right (primary navy pill in the mockups) */
  arrow?: boolean;
  icon?: React.ReactNode;
  /** controlled loading (label morphs into a spinner, width kept, taps blocked) */
  loading?: boolean;
  /** controlled success tick */
  success?: boolean;
  /** async-aware: if it returns a promise the button shows spinner → check automatically */
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => unknown;
  haptics?: boolean;
  full?: boolean;
}

const VARIANT: Record<Variant, string> = {
  primary: 'bg-navy text-white disabled:bg-[#c9cdd6]',
  secondary: 'bg-surface text-ink hover:bg-surface-2 disabled:text-subtle',
  accent: 'bg-accent text-white disabled:bg-[#ffc999]',
  ghost: 'bg-transparent text-ink hover:bg-surface',
  danger: 'bg-[#fdecec] text-error',
  outline: 'bg-white text-ink border border-divider',
};
const SIZE: Record<Size, string> = {
  sm: 'h-9 px-4 text-sm gap-1.5',
  md: 'h-11 px-5 text-sm gap-2',
  lg: 'h-14 px-6 text-base gap-2',
};

/** Pill button: primary (navy), secondary (light grey), accent (orange), with press scale, ripple, loading → check. */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', arrow, icon, loading, success, onClick, haptics, full, className = '', children, disabled, type = 'button', ...rest },
  ref
) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [ripples, setRipples] = useState<{ id: number; x: number; y: number; s: number }[]>([]);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const isLoading = !!loading || busy;
  const isDone = !!success || done;

  const handleClick = async (e: React.MouseEvent<HTMLButtonElement>) => {
    if (isLoading || disabled) return;
    if (haptics) haptic();
    const r = onClick?.(e);
    if (r && typeof (r as any).then === 'function') {
      setBusy(true);
      try {
        await r;
        if (!alive.current) return;
        setBusy(false);
        setDone(true);
        setTimeout(() => alive.current && setDone(false), 900);
      } catch {
        if (alive.current) setBusy(false);
      }
    }
  };
  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (variant !== 'primary' && variant !== 'accent') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const s = Math.max(rect.width, rect.height) * 2;
    const id = Date.now() + Math.random();
    setRipples((rs) => [...rs.slice(-2), { id, x: e.clientX - rect.left, y: e.clientY - rect.top, s }]);
    setTimeout(() => alive.current && setRipples((rs) => rs.filter((r) => r.id !== id)), 520);
    rest.onPointerDown?.(e);
  };

  return (
    <button
      ref={ref}
      type={type}
      {...rest}
      disabled={disabled}
      aria-busy={isLoading || undefined}
      onClick={handleClick}
      onPointerDown={onPointerDown}
      className={`relative inline-flex select-none items-center justify-center overflow-hidden rounded-full font-semibold whitespace-nowrap ${VARIANT[variant]} ${SIZE[size]} ${full ? 'w-full' : ''} ${isLoading ? 'pointer-events-none' : ''} ${className}`}
    >
      {ripples.map((r) => (
        <span
          key={r.id}
          className="pointer-events-none absolute rounded-full bg-white/25 ds-ripple"
          style={{ left: r.x - r.s / 2, top: r.y - r.s / 2, width: r.s, height: r.s }}
        />
      ))}
      {/* label stays in the flow (invisible while loading) so the width never changes */}
      <span className={`inline-flex items-center gap-[inherit] transition-opacity duration-150 ${isLoading || isDone ? 'opacity-0' : 'opacity-100'}`}>
        {icon}
        {children}
        {arrow && <ArrowRight className="h-4 w-4" strokeWidth={2.4} />}
      </span>
      <AnimatePresence>
        {isLoading && (
          <m.span key="l" className="absolute inset-0 flex items-center justify-center" initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6 }} transition={{ duration: 0.15 }}>
            <Loader2 className="h-5 w-5 animate-spin" />
          </m.span>
        )}
        {!isLoading && isDone && (
          <m.span key="d" className="absolute inset-0 flex items-center justify-center" initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ type: 'spring', stiffness: 600, damping: 20 }}>
            <Check className="h-5 w-5" strokeWidth={3} />
          </m.span>
        )}
      </AnimatePresence>
    </button>
  );
});

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  badge?: number;
  tone?: 'white' | 'surface' | 'glass' | 'navy' | 'accent';
  size?: 'sm' | 'md' | 'lg';
  haptics?: boolean;
}
const TONE = {
  white: 'bg-white text-ink border border-divider',
  surface: 'bg-surface text-ink',
  glass: 'bg-white/70 text-ink backdrop-blur-md',
  navy: 'bg-navy text-white',
  accent: 'bg-accent text-white',
};
/** Circular icon button (min 44x44 touch target) with an optional orange count badge. */
export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, badge, tone = 'white', size = 'md', haptics, className = '', children, onClick, type = 'button', ...rest },
  ref
) {
  const dim = size === 'sm' ? 'h-9 w-9' : size === 'lg' ? 'h-12 w-12' : 'h-11 w-11';
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      {...rest}
      onClick={(e) => {
        if (haptics) haptic();
        onClick?.(e);
      }}
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full ${dim} ${TONE[tone]} ${className}`}
    >
      {children}
      {!!badge && badge > 0 && (
        <m.span
          key={badge}
          initial={{ scale: 0.4 }}
          animate={{ scale: 1 }}
          transition={{ type: 'spring', stiffness: 600, damping: 18 }}
          className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold leading-none text-white ring-2 ring-white"
        >
          {badge > 99 ? '99+' : badge}
        </m.span>
      )}
    </button>
  );
});
