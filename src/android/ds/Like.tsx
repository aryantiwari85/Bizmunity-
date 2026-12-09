import React, { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { Heart } from 'lucide-react';
import { haptic } from './haptics';

/** Rolling number: the old value rolls out and the new one rolls in (transform + opacity only). */
export const RollingNumber: React.FC<{ value: number; className?: string; format?: (n: number) => string }> = ({ value, className = '', format }) => {
  const prev = useRef(value);
  const dir = value >= prev.current ? 1 : -1;
  useEffect(() => {
    prev.current = value;
  }, [value]);
  const text = format ? format(value) : compact(value);
  return (
    <span className={`relative inline-flex overflow-hidden tabular-nums ${className}`} style={{ height: '1.25em', lineHeight: '1.25em' }}>
      <AnimatePresence initial={false} mode="popLayout">
        <m.span
          key={text}
          initial={{ y: dir > 0 ? '100%' : '-100%', opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: dir > 0 ? '-100%' : '100%', opacity: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="inline-block"
        >
          {text}
        </m.span>
      </AnimatePresence>
    </span>
  );
};

export function compact(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
  if (n >= 10_000) return `${(n / 1000).toFixed(0)}K`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.max(0, Math.round(n)));
}

const BURST = Array.from({ length: 8 }, (_, i) => (i / 8) * Math.PI * 2);

/** Heart that pops 0.8 → 1.3 → 1, fills red and throws a small burst of dots. */
export const HeartIcon: React.FC<{ liked: boolean; size?: number; className?: string; idleClass?: string }> = ({ liked, size = 20, className = '', idleClass = 'text-current' }) => {
  const [burstKey, setBurstKey] = useState(0);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (liked) setBurstKey((k) => k + 1);
  }, [liked]);
  return (
    <span className={`relative inline-flex items-center justify-center ${className}`} style={{ width: size, height: size }}>
      <m.span key={liked ? `on${burstKey}` : 'off'} initial={liked && burstKey ? { scale: 0.8 } : false} animate={{ scale: liked && burstKey ? [0.8, 1.3, 1] : 1 }} transition={{ duration: 0.36, times: [0, 0.45, 1], ease: 'easeOut' }} className="inline-flex">
        <Heart style={{ width: size, height: size }} className={liked ? 'fill-like text-like' : idleClass} strokeWidth={2} />
      </m.span>
      <AnimatePresence>
        {burstKey > 0 && liked && (
          <span key={burstKey} className="pointer-events-none absolute inset-0">
            {BURST.map((a, i) => (
              <m.span
                key={i}
                className={`absolute left-1/2 top-1/2 h-1.5 w-1.5 rounded-full ${i % 2 ? 'bg-accent' : 'bg-like'}`}
                style={{ marginLeft: -3, marginTop: -3 }}
                initial={{ x: 0, y: 0, scale: 0.6, opacity: 1 }}
                animate={{ x: Math.cos(a) * size * 0.95, y: Math.sin(a) * size * 0.95, scale: 0, opacity: 0 }}
                transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              />
            ))}
          </span>
        )}
      </AnimatePresence>
    </span>
  );
};

/**
 * Optimistic like/save toggle: flips instantly, animates, calls the existing service, and rolls back if it fails.
 * `serverOn` is the truth from Firestore; `onToggle(currentlyOn)` is the existing handler.
 *
 * v3.4.0: pass a `key` (e.g. `like:<postId>`) and every component using the same key shares one optimistic
 * state, so a like in the full-screen viewer shows on the feed card instantly (and the other way round).
 * The count keeps the optimistic +1/-1 until the server count itself moves (likes/saves counters are kept
 * by Cloud Functions), so the number never jumps back while the counter catches up.
 */
import { resolveToggle, type Override } from './toggleLogic';
const overrides = new Map<string, Override>();
let ovListeners: (() => void)[] = [];
const ovEmit = () => ovListeners.forEach((l) => l());
const ovSubscribe = (l: () => void) => {
  ovListeners.push(l);
  return () => {
    ovListeners = ovListeners.filter((x) => x !== l);
  };
};
function setOverride(key: string, v: Override | null) {
  if (v) overrides.set(key, v);
  else overrides.delete(key);
  ovEmit();
}
/** test/diagnostic helper */
export function _resetToggleOverrides() {
  overrides.clear();
  ovEmit();
}

export { resolveToggle } from './toggleLogic';

export function useOptimisticToggle(serverOn: boolean, serverCount: number, onToggle: (currentlyOn: boolean) => Promise<unknown>, onError?: () => void, key?: string) {
  const autoKey = useId();
  const k = key || `auto:${autoKey}`;
  const ov = useSyncExternalStore(ovSubscribe, () => overrides.get(k));
  const [, tick] = useState(0);
  useEffect(() => {
    if (!ov || ov.pending || ov.on === serverOn) return;
    // re-check once the 3 s grace ends so the server value wins if it never agreed
    const t = window.setTimeout(() => tick((n) => n + 1), Math.max(0, 3000 - (Date.now() - ov.settledAt)) + 20);
    return () => window.clearTimeout(t);
  }, [ov, serverOn]);
  useEffect(() => {
    // an auto-keyed (unshared) override is dropped when the component goes away
    return () => {
      if (!key) overrides.delete(k);
    };
  }, [k, key]);
  const { on, count } = resolveToggle(ov, serverOn, serverCount);
  const toggle = async () => {
    const cur = overrides.get(k);
    if (cur?.pending) return;
    const was = on;
    haptic();
    const origOn = cur && (serverCount || 0) === cur.baseCount ? cur.origOn : serverOn;
    setOverride(k, { on: !was, origOn, baseCount: serverCount || 0, pending: true, settledAt: 0 });
    try {
      await onToggle(was);
      const now = overrides.get(k);
      if (now) setOverride(k, { ...now, pending: false, settledAt: Date.now() });
    } catch {
      // rollback: the server never changed
      const now = overrides.get(k);
      if (now) setOverride(k, now.origOn === was ? null : { ...now, on: was, pending: false, settledAt: Date.now() });
      onError?.();
    }
  };
  return { on, count, toggle };
}
