import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  icon?: React.ReactNode;
  /** element on the right (e.g. availability tick) */
  trailing?: React.ReactNode;
  error?: string | null | boolean;
  label?: string;
  /** password fields get the show/hide eye */
  reveal?: boolean;
  containerClassName?: string;
}

/** Light-grey rounded field with icon, animated focus ring, error state (red outline + shake). */
export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(
  { icon, trailing, error, label, reveal, className = '', containerClassName = '', type = 'text', id, ...rest },
  ref
) {
  const [show, setShow] = useState(false);
  // Shake on a new error WITHOUT remounting the field (a remount would drop focus mid-typing).
  const fieldRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = fieldRef.current;
    if (!error || !el || typeof el.animate !== 'function') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    el.animate(
      [{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' }],
      { duration: 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
  }, [error]);
  const inputId = id || (label ? `in-${label.replace(/\W+/g, '-').toLowerCase()}` : undefined);
  const hasError = !!error;
  return (
    <div className={containerClassName}>
      {label && (
        <label htmlFor={inputId} className="mb-1.5 block text-sm font-medium text-ink">
          {label}
        </label>
      )}
      <div
        ref={fieldRef}
        className={`ds-field group relative flex h-14 items-center gap-3 rounded-input bg-surface px-4 ${hasError ? 'ds-field-error' : ''}`}
      >
        {icon && <span className={`shrink-0 transition-colors duration-150 ${hasError ? 'text-error' : 'text-subtle group-focus-within:text-accent'} [&>svg]:h-5 [&>svg]:w-5`}>{icon}</span>}
        <input
          ref={ref}
          id={inputId}
          type={reveal ? (show ? 'text' : 'password') : type}
          aria-invalid={hasError || undefined}
          {...rest}
          className={`min-w-0 flex-1 bg-transparent text-base text-ink placeholder:text-subtle focus:outline-none ${className}`}
        />
        {trailing}
        {reveal && (
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            className="-mr-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-subtle"
            aria-label={show ? 'Hide password' : 'Show password'}
          >
            {show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
          </button>
        )}
      </div>
      {typeof error === 'string' && error && <p className="mt-1.5 px-1 text-xs font-medium text-error">{error}</p>}
    </div>
  );
});
