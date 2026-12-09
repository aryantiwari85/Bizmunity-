/** v3.4.0 pure logic behind the shared optimistic like/save toggle (unit tested in toggleLogic.test.ts). */
export type Override = { on: boolean; origOn: boolean; baseCount: number; pending: boolean; settledAt: number };

/** Pure read of what a toggle shows (exported for unit tests). */
export function resolveToggle(ov: Override | undefined, serverOn: boolean, serverCount: number, now = Date.now()) {
  const base = serverCount || 0;
  if (!ov) return { on: serverOn, count: base };
  // while saving (and a moment after, until the listener catches up) show the optimistic value
  const on = ov.pending || (ov.on !== serverOn && now - ov.settledAt < 3000) ? ov.on : serverOn;
  const count = base === ov.baseCount ? Math.max(0, ov.baseCount + (on ? 1 : 0) - (ov.origOn ? 1 : 0)) : base;
  return { on, count };
}

