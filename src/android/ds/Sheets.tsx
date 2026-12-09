/**
 * v3.4.0 bottom-sheet building blocks on top of <BottomSheet/>:
 *  - <ActionSheet/>: a branded action menu (share, save, report, delete…), destructive rows in soft red.
 *  - <ReasonSheet/>: the warning flow for kick / block / report: warning card, preset reason chips,
 *    "Other" with a text field, and a full-width confirm pill.
 */
import React, { useEffect, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { primaryBtnClass, type DialogVariant } from './ConfirmDialog';

export interface SheetAction {
  key: string;
  label: string;
  icon?: React.ReactNode;
  danger?: boolean;
  hint?: string;
  onSelect: () => void;
  testId?: string;
}

export const ActionSheet: React.FC<{
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  actions: SheetAction[];
  testId?: string;
  zIndex?: number;
}> = ({ open, onClose, title, actions, testId = 'action-sheet', zIndex = 260 }) => (
  <BottomSheet open={open} onClose={onClose} title={title} testId={testId} zIndex={zIndex} maxHeight="70%">
    <div className="space-y-1 px-3 pb-3 pt-1" role="menu">
      {actions.map((a) => (
        <button
          key={a.key}
          type="button"
          role="menuitem"
          data-testid={a.testId || `sheet-action-${a.key}`}
          onClick={() => {
            onClose();
            // let the sheet start closing before the next layer opens
            window.setTimeout(a.onSelect, 140);
          }}
          className={`flex min-h-[54px] w-full items-center gap-3.5 rounded-2xl px-3.5 text-left text-[15px] font-semibold ${a.danger ? 'text-[#E5484D] active:bg-[#FDECEC]' : 'text-ink active:bg-surface'}`}
        >
          {a.icon && (
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${a.danger ? 'bg-[#FDECEC]' : 'bg-surface'} [&>svg]:h-[19px] [&>svg]:w-[19px]`}>{a.icon}</span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block truncate">{a.label}</span>
            {a.hint && <span className="block truncate text-xs font-normal text-muted">{a.hint}</span>}
          </span>
        </button>
      ))}
      <button type="button" onClick={onClose} className="mt-1 h-12 w-full rounded-full bg-surface text-[15px] font-semibold text-ink" data-testid="sheet-cancel">
        Cancel
      </button>
    </div>
  </BottomSheet>
);

export const DEFAULT_REASONS = ['Spam', 'Harassment or bullying', 'Inappropriate content', 'Fake account', 'Breaking community rules', 'Other'];

export interface ReasonSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  warning?: React.ReactNode;
  reasons?: string[];
  /** a reason must be picked before confirming (Other needs 3+ characters) */
  requireReason?: boolean;
  confirmLabel: string;
  variant?: DialogVariant;
  icon?: React.ReactNode;
  onConfirm: (reason: { preset: string; text: string; label: string }) => Promise<void> | void;
  testId?: string;
}

export const ReasonSheet: React.FC<ReasonSheetProps> = ({
  open,
  onClose,
  title,
  warning,
  reasons = DEFAULT_REASONS,
  requireReason = false,
  confirmLabel,
  variant = 'danger',
  icon,
  onConfirm,
  testId = 'reason-sheet',
}) => {
  const [preset, setPreset] = useState('');
  const [other, setOther] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setPreset('');
      setOther('');
      setBusy(false);
    }
  }, [open]);
  const otherOk = preset !== 'Other' || other.trim().length >= 3;
  const ok = (requireReason ? !!preset : true) && otherOk;
  const label = preset === 'Other' ? other.trim() : preset;
  const submit = async () => {
    if (!ok || busy) return;
    setBusy(true);
    try {
      await onConfirm({ preset, text: preset === 'Other' ? other.trim() : '', label });
      onClose();
    } catch {
      /* the caller shows a branded error toast */
    } finally {
      setBusy(false);
    }
  };
  const tint = variant === 'danger' ? 'bg-[#FDECEC] text-[#B4232A]' : variant === 'info' ? 'bg-[#e8ebf3] text-navy' : 'bg-accent-soft text-[#9a4a00]';
  return (
    <BottomSheet
      open={open}
      onClose={() => !busy && onClose()}
      title={title}
      testId={testId}
      zIndex={270}
      footer={
        <div className="shrink-0 border-t border-divider px-4 pb-3 pt-3">
          <button
            type="button"
            onClick={submit}
            disabled={!ok || busy}
            data-testid="reason-confirm"
            className={`flex h-[52px] w-full items-center justify-center gap-2 rounded-full text-[15px] font-semibold disabled:opacity-45 ${primaryBtnClass(variant)}`}
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      }
    >
      <div className="space-y-4 px-4 pb-4 pt-1">
        {warning && (
          <div className={`flex gap-3 rounded-[20px] p-3.5 text-[13.5px] leading-relaxed ${tint}`} data-testid="reason-warning">
            <span className="mt-0.5 shrink-0">{icon || <AlertTriangle className="h-[18px] w-[18px]" />}</span>
            <div>{warning}</div>
          </div>
        )}
        <div>
          <p className="mb-2 text-sm font-semibold text-ink">
            Reason{!requireReason && <span className="font-normal text-muted"> (optional)</span>}
          </p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Reason">
            {reasons.map((r) => {
              const on = preset === r;
              return (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setPreset(on ? '' : r)}
                  data-testid="reason-chip"
                  className={`h-10 rounded-full border px-4 text-[13.5px] font-semibold transition-colors ${on ? 'border-navy bg-navy text-white' : 'border-divider bg-white text-ink'}`}
                >
                  {r}
                </button>
              );
            })}
          </div>
        </div>
        <AnimatePresence initial={false}>
          {preset === 'Other' && (
            <m.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}>
              <textarea
                autoFocus
                rows={3}
                maxLength={300}
                value={other}
                onChange={(e) => setOther(e.target.value)}
                placeholder="Write the reason"
                data-testid="reason-other"
                className="w-full resize-none rounded-2xl border border-divider bg-surface px-4 py-3 text-[15px] text-ink placeholder:text-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
              />
            </m.div>
          )}
        </AnimatePresence>
      </div>
    </BottomSheet>
  );
};
