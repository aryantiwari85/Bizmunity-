/**
 * Older shared pieces used across the v3 screens, restyled onto the v3.2 design system
 * (white surfaces, thin dividers, navy pill buttons, one orange accent, lucide icons).
 * Every export keeps its original props and behaviour.
 */
import React, { useEffect, useState } from 'react';
import { AnimatePresence, m, useDragControls, PanInfo } from 'motion/react';
import { Lock, WifiOff, AlertCircle, X, Loader2 } from 'lucide-react';
import { MedalLevel } from '../../types/bizmunity';
import { MEDAL_STYLE } from '../../utils/medals';
import { ConfirmDialog as DsConfirmDialog, type DialogVariant } from '../ds/ConfirmDialog';
import { useBackHandler } from '../ds/backStack';
import { Avatar as DsAvatar, MedalIcon, Skeleton, EmptyState as DsEmptyState, SPRING_SHEET } from '../ds';

export const LockBadge: React.FC<{ className?: string; label?: boolean }> = ({ className = '', label = false }) => (
  <span
    title="Private · invite only"
    data-testid="lock-badge"
    className={`inline-flex items-center gap-1 rounded-full bg-navy px-2 py-0.5 text-[10px] font-semibold leading-4 text-white ${className}`}
  >
    <Lock className="h-2.5 w-2.5" strokeWidth={2.6} />
    {label && <span>Private</span>}
  </span>
);

const MEDAL_CHIP: Record<MedalLevel, string> = {
  bronze: 'bg-[#f8ece2] text-[#8a4f22]',
  silver: 'bg-surface-2 text-[#4b5563]',
  gold: 'bg-[#fff6d6] text-[#8a6500]',
};

export const MedalBadge: React.FC<{ medal?: MedalLevel | null; small?: boolean }> = ({ medal, small }) => {
  if (!medal) return null;
  const s = MEDAL_STYLE[medal];
  return (
    <span
      data-testid={`medal-${medal}`}
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full font-semibold ${MEDAL_CHIP[medal]} ${small ? 'py-0 pl-0.5 pr-1.5 text-[10px]' : 'py-0.5 pl-1 pr-2 text-xs'}`}
    >
      <MedalIcon level={medal} size={small ? 14 : 16} />
      <span>{s.label}</span>
    </span>
  );
};

export const Toggle: React.FC<{ checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; testId?: string; label?: string }> = ({ checked, onChange, disabled, testId, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    data-testid={testId}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 disabled:opacity-50 ${checked ? 'bg-accent' : 'bg-[#d9dbe1]'}`}
  >
    <span
      className="absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white shadow-[0_1px_3px_rgba(11,27,63,0.25)] transition-transform duration-200"
      style={{ transform: `translateX(${checked ? 20 : 0}px)`, transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)' }}
    />
  </button>
);

export const Avatar: React.FC<{ src?: string; name?: string; size?: number; online?: boolean; rounded?: string }> = ({ src, name = '', size = 40, online, rounded = 'rounded-full' }) => (
  <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
    <DsAvatar src={src} name={name} size={size} rounded={rounded === 'rounded-full' ? 'full' : 'tile'} />
    {online && (
      <span
        data-testid="online-dot"
        className="absolute bottom-0 right-0 rounded-full bg-success ring-2 ring-white"
        style={{ width: Math.max(9, size * 0.26), height: Math.max(9, size * 0.26) }}
      />
    )}
  </span>
);

export function useOnline() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

export const OfflineBanner: React.FC = () => {
  const online = useOnline();
  return (
    <AnimatePresence initial={false}>
      {!online && (
        <m.div
          key="offline"
          role="status"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.2 }}
          className="mx-4 my-2 flex shrink-0 items-center gap-2 rounded-full bg-navy px-4 py-2 text-xs font-medium text-white"
        >
          <WifiOff className="h-3.5 w-3.5 shrink-0 text-accent" />
          <span className="min-w-0">You're offline. Changes will sync when you're back.</span>
        </m.div>
      )}
    </AnimatePresence>
  );
};

export const ErrorBanner: React.FC<{ message?: string | null; onClose?: () => void }> = ({ message, onClose }) => (
  <AnimatePresence initial={false}>
    {message ? (
      <m.div
        key="err"
        role="alert"
        initial={{ opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }}
        className="flex items-start gap-2.5 rounded-input bg-[#fdecec] px-4 py-3 text-sm text-error"
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
        <span className="min-w-0 flex-1 break-words">{message}</span>
        {onClose && (
          <button type="button" onClick={onClose} className="-my-2 -mr-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-full" aria-label="Dismiss">
            <X className="h-4 w-4" />
          </button>
        )}
      </m.div>
    ) : null}
  </AnimatePresence>
);

export const EmptyState: React.FC<{ icon: React.ReactNode; title: string; text?: string; action?: React.ReactNode }> = ({ icon, title, text, action }) => (
  <DsEmptyState icon={icon} title={title} text={text} action={action} className="rounded-card bg-surface" />
);

export const SkeletonRows: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <div className="space-y-4 py-1" aria-busy="true">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="flex items-center gap-3">
        <Skeleton className="h-11 w-11 shrink-0 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-3 w-1/3 rounded-full" />
          <Skeleton className="h-3 w-2/3 rounded-full" />
        </div>
      </div>
    ))}
  </div>
);

export const PrimaryButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }> = ({ loading, children, className = '', ...rest }) => (
  <button
    {...rest}
    disabled={rest.disabled || loading}
    aria-busy={loading || undefined}
    className={`relative flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-navy px-5 py-2.5 text-sm font-semibold text-white transition-opacity disabled:opacity-50 ${className}`}
  >
    {loading && <Loader2 className="h-4 w-4 animate-spin" />}
    {children}
  </button>
);

export const SecondaryButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({ children, className = '', ...rest }) => (
  <button
    {...rest}
    className={`flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-surface px-5 py-2.5 text-sm font-semibold text-ink transition-opacity disabled:opacity-50 ${className}`}
  >
    {children}
  </button>
);

/** Bottom sheet: rounded top, drag handle, dimmed backdrop, spring slide-up, drag down / backdrop / X to dismiss. */
export const Sheet: React.FC<{ open: boolean; onClose: () => void; title?: string; children: React.ReactNode; testId?: string }> = ({ open, onClose, title, children, testId }) => {
  const controls = useDragControls();
  // v3.4.0: Android back / ESC close the top-most sheet only
  useBackHandler(open, onClose);
  const onDragEnd = (_: any, info: PanInfo) => {
    if (info.offset.y > 110 || info.velocity.y > 600) onClose();
  };
  return (
    <AnimatePresence>
      {open && (
        <m.div
          key="sheet"
          className="fixed inset-0 z-[60] flex items-end justify-center bg-[#0b1b3f]/40"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.2, delay: 0.05 } }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
          data-testid={testId}
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <m.div
            className="flex max-h-[88vh] w-full max-w-[520px] flex-col rounded-t-[28px] bg-white shadow-float"
            style={{ paddingBottom: 'var(--sab, env(safe-area-inset-bottom))' }}
            initial={{ y: '100%' }}
            animate={{ y: 0, transition: SPRING_SHEET }}
            exit={{ y: '100%', transition: { duration: 0.22, ease: [0.4, 0, 1, 1] } }}
            drag="y"
            dragControls={controls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.05, bottom: 0.9 }}
            onDragEnd={onDragEnd}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={`relative flex shrink-0 touch-none flex-col items-center px-14 pb-2 pt-2.5 no-press ${title ? '' : 'min-h-[60px]'}`} onPointerDown={(e) => controls.start(e)}>
              <span className="h-1.5 w-10 rounded-full bg-divider" />
              {title && <span className="mt-3 truncate text-base font-semibold text-ink">{title}</span>}
              <button
                type="button"
                onClick={onClose}
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-surface text-muted"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 pt-2">{children}</div>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
};

/**
 * v3.4.0: the older confirm dialog now renders the branded ds ConfirmDialog (icon badge, 28px card,
 * blurred backdrop, spring, back/ESC/tap-outside, focus trap). Same props as before, plus an optional
 * `variant` / `description` node; `danger` maps to the red destructive variant.
 */
export const ConfirmDialog: React.FC<{
  open: boolean;
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  variant?: DialogVariant;
  icon?: React.ReactNode;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ open, title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger, variant, icon, busy, onConfirm, onCancel }) => (
  <DsConfirmDialog
    open={open}
    title={title}
    description={message}
    confirmLabel={confirmLabel}
    cancelLabel={cancelLabel}
    variant={variant || (danger ? 'danger' : 'default')}
    icon={icon}
    busy={busy}
    onConfirm={onConfirm}
    onCancel={onCancel}
  />
);

export function timeAgoShort(ms: number): string {
  if (!ms) return '';
  const d = Date.now() - ms;
  if (d < 60000) return 'now';
  if (d < 3600000) return `${Math.floor(d / 60000)}m`;
  if (d < 86400000) return `${Math.floor(d / 3600000)}h`;
  if (d < 7 * 86400000) return `${Math.floor(d / 86400000)}d`;
  return new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}
