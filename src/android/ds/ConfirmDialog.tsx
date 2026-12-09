/**
 * v3.4.0 branded dialogs: <ConfirmDialog/> (centered card) + useConfirm() / confirmDialog().
 * Dimmed blurred backdrop, 28px white card, round icon badge (red trash / orange / navy),
 * bold title, muted description, two pill buttons. Spring scale-in (~200ms), fading backdrop,
 * tap outside / ESC / Android back to dismiss, focus trap. Variants: danger, default, info.
 */
import React, { useEffect, useId, useRef } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { Trash2, AlertCircle, Info, Loader2 } from 'lucide-react';
import { useBackHandler } from './backStack';
import { confirmDialog, type DialogVariant, type ConfirmOptions } from './dialogStore';

export { confirmDialog };
export type { DialogVariant, ConfirmOptions };

export const DANGER = '#E5484D';

const BADGE: Record<DialogVariant, { cls: string; icon: React.ReactNode }> = {
  danger: { cls: 'bg-[#FDECEC] text-[#E5484D]', icon: <Trash2 className="h-6 w-6" strokeWidth={2.2} /> },
  default: { cls: 'bg-accent-soft text-accent', icon: <AlertCircle className="h-6 w-6" strokeWidth={2.2} /> },
  info: { cls: 'bg-[#e8ebf3] text-navy', icon: <Info className="h-6 w-6" strokeWidth={2.2} /> },
};

export const primaryBtnClass = (variant: DialogVariant) =>
  variant === 'danger'
    ? 'bg-[#E5484D] text-white shadow-[0_6px_16px_-6px_rgba(229,72,77,0.6)]'
    : variant === 'info'
      ? 'bg-navy text-white shadow-[0_6px_16px_-6px_rgba(11,27,63,0.55)]'
      : 'bg-gradient-to-br from-[#FF9A3D] to-[#FF7A00] text-white shadow-[0_6px_16px_-6px_rgba(255,122,0,0.65)]';

/** Shared frame for ConfirmDialog and InputDialog: backdrop, card, focus trap, back/ESC. */
export const DialogFrame: React.FC<{
  open: boolean;
  onDismiss: () => void;
  dismissible?: boolean;
  labelledBy: string;
  describedBy?: string;
  testId?: string;
  initialFocus?: React.RefObject<HTMLElement | null>;
  children: React.ReactNode;
  zIndex?: number;
}> = ({ open, onDismiss, dismissible = true, labelledBy, describedBy, testId = 'confirm-dialog', initialFocus, children, zIndex = 300 }) => {
  const card = useRef<HTMLDivElement>(null);
  useBackHandler(open, () => dismissible && onDismiss());
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const t = window.setTimeout(() => {
      (initialFocus?.current || card.current?.querySelector<HTMLElement>('button, input, textarea'))?.focus({ preventScroll: true });
    }, 30);
    return () => {
      window.clearTimeout(t);
      prev?.focus?.({ preventScroll: true });
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const trap = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab' || !card.current) return;
    const f = [...card.current.querySelectorAll<HTMLElement>('button:not([disabled]), input, textarea, [tabindex]:not([tabindex="-1"])')];
    if (!f.length) return;
    const first = f[0];
    const last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 flex items-center justify-center px-6" style={{ zIndex }} onKeyDown={trap}>
          <m.div
            className="absolute inset-0 bg-[#0b1b3f]/45 backdrop-blur-[6px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => dismissible && onDismiss()}
            data-testid="dialog-backdrop"
          />
          <m.div
            ref={card}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={labelledBy}
            aria-describedby={describedBy}
            data-testid={testId}
            className="relative w-full max-w-[340px] rounded-[28px] bg-white p-6 pt-7 text-center shadow-[0_24px_60px_-12px_rgba(11,27,63,0.35)]"
            initial={{ opacity: 0, scale: 0.88, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0, transition: { type: 'spring', stiffness: 520, damping: 30, mass: 0.8 } }}
            exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.14 } }}
          >
            {children}
          </m.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export const IconBadge: React.FC<{ variant: DialogVariant; icon?: React.ReactNode }> = ({ variant, icon }) => (
  <m.span
    className={`mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full ${BADGE[variant].cls}`}
    initial={{ scale: 0.6 }}
    animate={{ scale: 1, transition: { type: 'spring', stiffness: 600, damping: 18, delay: 0.04 } }}
    data-testid={`dialog-badge-${variant}`}
  >
    {icon || BADGE[variant].icon}
  </m.span>
);

export const DialogButtons: React.FC<{
  variant: DialogVariant;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
  disabled?: boolean;
  cancelRef?: React.RefObject<HTMLButtonElement | null>;
}> = ({ variant, confirmLabel, cancelLabel, onConfirm, onCancel, busy, disabled, cancelRef }) => (
  <div className="mt-6 flex gap-3">
    <button
      ref={cancelRef}
      type="button"
      onClick={onCancel}
      disabled={busy}
      data-testid="confirm-cancel"
      className="h-12 flex-1 rounded-full border border-divider bg-surface text-[15px] font-semibold text-ink disabled:opacity-60"
    >
      {cancelLabel}
    </button>
    <button
      type="button"
      onClick={onConfirm}
      disabled={busy || disabled}
      data-testid="confirm-ok"
      className={`flex h-12 flex-1 items-center justify-center gap-2 rounded-full text-[15px] font-semibold disabled:opacity-50 ${primaryBtnClass(variant)}`}
    >
      {busy && <Loader2 className="h-4 w-4 animate-spin" />}
      {confirmLabel}
    </button>
  </div>
);

export interface ConfirmDialogProps {
  open: boolean;
  title: React.ReactNode;
  description?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: DialogVariant;
  icon?: React.ReactNode;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
  testId?: string;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'default',
  icon,
  busy,
  onConfirm,
  onCancel,
  children,
  testId,
}) => {
  const uid = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  return (
    <DialogFrame
      open={open}
      onDismiss={onCancel}
      dismissible={!busy}
      labelledBy={`${uid}-t`}
      describedBy={description ? `${uid}-d` : undefined}
      testId={testId}
      // destructive dialogs focus Cancel first so a stray Enter never deletes anything
      initialFocus={variant === 'danger' ? cancelRef : undefined}
    >
      <IconBadge variant={variant} icon={icon} />
      <h2 id={`${uid}-t`} className="text-[19px] font-bold leading-snug text-ink">
        {title}
      </h2>
      {description && (
        <div id={`${uid}-d`} className="mt-2 text-[14.5px] leading-relaxed text-muted">
          {description}
        </div>
      )}
      {children}
      <DialogButtons variant={variant} confirmLabel={confirmLabel} cancelLabel={cancelLabel} onConfirm={onConfirm} onCancel={onCancel} busy={busy} cancelRef={cancelRef} />
    </DialogFrame>
  );
};

/** `const ask = useConfirm(); if (await ask({ title: 'Delete this post?', variant: 'danger' })) …` */
export function useConfirm() {
  return confirmDialog;
}
