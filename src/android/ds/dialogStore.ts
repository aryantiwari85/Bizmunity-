/**
 * v3.4.0 imperative dialog queue behind useConfirm() / confirmDialog() and useInputDialog() / promptDialog().
 * Every old native confirm / prompt call becomes one awaited line; <DialogHost/> (mounted once in the
 * shell) renders the branded dialog. Requests queue so two at once never stack on top of each other.
 */
import type React from 'react';

export type DialogVariant = 'danger' | 'default' | 'info';

export interface ConfirmOptions {
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: DialogVariant;
  icon?: React.ReactNode;
}

export interface InputOptions {
  title: string;
  description?: React.ReactNode;
  placeholder?: string;
  initialValue?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: DialogVariant;
  multiline?: boolean;
  minLength?: number;
  maxLength?: number;
}

export type DialogRequest =
  | { id: number; kind: 'confirm'; opts: ConfirmOptions; resolve: (v: boolean) => void }
  | { id: number; kind: 'input'; opts: InputOptions; resolve: (v: string | null) => void };

let queue: DialogRequest[] = [];
let listeners: ((q: DialogRequest[]) => void)[] = [];
let nextId = 1;
const emit = () => listeners.forEach((l) => l([...queue]));

export function subscribeDialogs(l: (q: DialogRequest[]) => void) {
  listeners.push(l);
  l([...queue]);
  return () => {
    listeners = listeners.filter((x) => x !== l);
  };
}

export function settleDialog(id: number, value: any) {
  const req = queue.find((r) => r.id === id);
  if (!req) return;
  queue = queue.filter((r) => r.id !== id);
  emit();
  (req.resolve as (v: any) => void)(value);
}

/** Branded replacement for the native confirm box: resolves true on the primary action, false on cancel / back / tap outside. */
export function confirmDialog(opts: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    queue = [...queue, { id: nextId++, kind: 'confirm', opts, resolve }];
    emit();
  });
}

/** Branded replacement for the native prompt box: resolves the text, or null when cancelled. */
export function promptDialog(opts: InputOptions): Promise<string | null> {
  return new Promise((resolve) => {
    queue = [...queue, { id: nextId++, kind: 'input', opts, resolve }];
    emit();
  });
}

/** Test helper (unit tests): number of open requests. */
export function pendingDialogCount() {
  return queue.length;
}
