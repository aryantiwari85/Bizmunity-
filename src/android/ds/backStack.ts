/**
 * v3.4.0 one back stack for every overlay (dialogs, sheets, the post viewer).
 * The Android hardware back button / back gesture and the ESC key close the top-most
 * overlay first; AndroidApp only falls back to screen navigation when the stack is empty.
 */
import { useEffect, useRef } from 'react';

type Entry = { id: number; close: () => void };
const stack: Entry[] = [];
let nextId = 1;

export function pushBack(close: () => void): () => void {
  const id = nextId++;
  stack.push({ id, close });
  return () => {
    const i = stack.findIndex((e) => e.id === id);
    if (i >= 0) stack.splice(i, 1);
  };
}

/** Close the top-most overlay. Returns false when nothing was open. */
export function popBack(): boolean {
  const top = stack[stack.length - 1];
  if (!top) return false;
  top.close();
  return true;
}

export function backStackDepth(): number {
  return stack.length;
}

/** While `active`, this overlay is on the back stack; back / ESC calls `onBack`. */
export function useBackHandler(active: boolean, onBack: () => void) {
  const ref = useRef(onBack);
  ref.current = onBack;
  useEffect(() => {
    if (!active) return;
    return pushBack(() => ref.current());
  }, [active]);
}

// ESC closes only the top-most overlay (not every open sheet at once).
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && stack.length) {
      e.preventDefault();
      popBack();
    }
  });
}
