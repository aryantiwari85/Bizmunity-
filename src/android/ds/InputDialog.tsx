/** v3.4.0 <InputDialog/> + useInputDialog() / promptDialog(): the branded replacement for the native prompt box. */
import React, { useEffect, useId, useRef, useState } from 'react';
import { DialogFrame, IconBadge, DialogButtons } from './ConfirmDialog';
import { promptDialog, type InputOptions } from './dialogStore';

export { promptDialog };
export type { InputOptions };

export interface InputDialogProps extends InputOptions {
  open: boolean;
  onSubmit: (value: string) => void;
  onCancel: () => void;
  busy?: boolean;
}

export const InputDialog: React.FC<InputDialogProps> = ({
  open,
  title,
  description,
  placeholder,
  initialValue = '',
  confirmLabel = 'OK',
  cancelLabel = 'Cancel',
  variant = 'default',
  multiline = false,
  minLength = 1,
  maxLength = 500,
  onSubmit,
  onCancel,
  busy,
}) => {
  const uid = useId();
  const [value, setValue] = useState(initialValue);
  const field = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  useEffect(() => {
    if (open) setValue(initialValue);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const ok = value.trim().length >= minLength;
  const submit = () => ok && onSubmit(value.trim());
  const fieldCls =
    'mt-4 w-full rounded-2xl border border-divider bg-surface px-4 py-3 text-left text-[15px] text-ink placeholder:text-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25';
  return (
    <DialogFrame open={open} onDismiss={onCancel} dismissible={!busy} labelledBy={`${uid}-t`} testId="input-dialog" initialFocus={field}>
      <IconBadge variant={variant} />
      <h2 id={`${uid}-t`} className="text-[19px] font-bold leading-snug text-ink">
        {title}
      </h2>
      {description && <div className="mt-2 text-[14.5px] leading-relaxed text-muted">{description}</div>}
      {multiline ? (
        <textarea
          ref={field}
          rows={3}
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(e) => setValue(e.target.value)}
          className={`${fieldCls} resize-none`}
          data-testid="input-dialog-field"
        />
      ) : (
        <input
          ref={field}
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
          className={fieldCls}
          data-testid="input-dialog-field"
        />
      )}
      <DialogButtons variant={variant} confirmLabel={confirmLabel} cancelLabel={cancelLabel} onConfirm={submit} onCancel={onCancel} busy={busy} disabled={!ok} />
    </DialogFrame>
  );
};

/** `const ask = useInputDialog(); const reason = await ask({ title: 'Why are you reporting this?' });` */
export function useInputDialog() {
  return promptDialog;
}
