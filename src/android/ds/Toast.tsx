import React, { useEffect, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { CheckCircle2, AlertCircle, Info } from 'lucide-react';
import { SPRING } from './motion';

type ToastKind = 'success' | 'error' | 'info';
interface ToastAction { label: string; onClick: () => void }
interface ToastItem { id: number; text: string; kind: ToastKind; action?: ToastAction }
let listeners: ((t: ToastItem[]) => void)[] = [];
let items: ToastItem[] = [];
let nextId = 1;
const emit = () => listeners.forEach((l) => l([...items]));

/** v3.4.0: show a pill toast (navy, white text, icon) that rises above the bottom nav and auto-dismisses after 2.5 s. */
export function toast(text: string, kind: ToastKind = 'info', ms = 2500, action?: ToastAction) {
  const id = nextId++;
  items = [...items.slice(-2), { id, text, kind, action }];
  emit();
  setTimeout(() => {
    items = items.filter((t) => t.id !== id);
    emit();
  }, ms);
}

export const Toaster: React.FC = () => {
  const [list, setList] = useState<ToastItem[]>([]);
  useEffect(() => {
    listeners.push(setList);
    return () => {
      listeners = listeners.filter((l) => l !== setList);
    };
  }, []);
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[400] flex flex-col-reverse items-center gap-2 px-4" style={{ paddingBottom: 'calc(var(--nav-space) + 4px)' }} aria-live="polite" data-testid="toaster">
      <AnimatePresence initial={false}>
        {list.map((t) => (
          <m.div
            key={t.id}
            layout
            initial={{ y: 28, opacity: 0, scale: 0.96 }}
            animate={{ y: 0, opacity: 1, scale: 1, transition: SPRING }}
            exit={{ y: 16, opacity: 0, scale: 0.98, transition: { duration: 0.18 } }}
            className="pointer-events-auto flex max-w-[92%] items-center gap-2.5 rounded-full bg-navy px-4 py-2.5 text-sm font-medium text-white shadow-float"
            role="status"
            data-testid="toast"
            data-kind={t.kind}
          >
            {t.kind === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#4ade80]" />
            ) : t.kind === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0 text-[#fca5a5]" />
            ) : (
              <Info className="h-4 w-4 shrink-0 text-accent" />
            )}
            <span className="truncate">{t.text}</span>
            {t.action && (
              <button
                type="button"
                onClick={() => {
                  items = items.filter((x) => x.id !== t.id);
                  emit();
                  t.action!.onClick();
                }}
                className="-my-1 -mr-2 shrink-0 rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-white"
                data-testid="toast-action"
              >
                {t.action.label}
              </button>
            )}
          </m.div>
        ))}
      </AnimatePresence>
    </div>
  );
};

/** v3.4.0 hook form of the same toast system: `const toast = useToast(); toast.success('Post deleted')`. */
export function useToast() {
  return TOAST_API;
}
const TOAST_API = {
  show: toast,
  success: (text: string, action?: ToastAction) => toast(text, 'success', 2500, action),
  error: (text: string, action?: ToastAction) => toast(text, 'error', 3200, action),
  info: (text: string, action?: ToastAction) => toast(text, 'info', 2500, action),
};
