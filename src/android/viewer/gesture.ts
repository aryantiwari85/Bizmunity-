/**
 * v3.4.0 gesture maths for the post viewer (pure, unit tested in gesture.test.ts).
 * One pointer handler owns the whole screen; after ~8 px of movement the axis locks, so a horizontal
 * carousel swipe and a vertical post swipe can never fight. Vertical always changes posts, even on a carousel.
 */
export type Axis = 'x' | 'y' | null;
export const AXIS_LOCK_PX = 8;

export function lockAxis(dx: number, dy: number, threshold = AXIS_LOCK_PX): Axis {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (Math.max(ax, ay) < threshold) return null;
  // a slight bias toward vertical: diagonal-ish drags page between posts (the primary gesture)
  return ax > ay * 1.15 ? 'x' : 'y';
}

/** Rubber-band resistance past the first/last page. */
export function rubberBand(offset: number, atEdge: boolean, size: number): number {
  if (!atEdge) return offset;
  const c = 0.55;
  const s = Math.abs(offset);
  return Math.sign(offset) * ((1 - 1 / ((s * c) / Math.max(1, size) + 1)) * size) * 0.5;
}

/**
 * Where to settle after a release. offset: px dragged (negative = toward the next page),
 * velocity: px/ms (same sign convention), size: page size in px. Returns -1 (previous), 0 (stay) or +1 (next).
 */
export function settleDirection(offset: number, velocity: number, size: number, canPrev: boolean, canNext: boolean, distanceFraction = 0.2): -1 | 0 | 1 {
  const distanceFlip = Math.abs(offset) > size * distanceFraction;
  const flick = Math.abs(velocity) > 0.45 && Math.abs(offset) > 12;
  if (!distanceFlip && !flick) return 0;
  // a flick decides by its own direction; otherwise by the distance
  const dirSource = flick ? velocity : offset;
  if (dirSource < 0 && canNext) return 1;
  if (dirSource > 0 && canPrev) return -1;
  return 0;
}

/** Velocity from the last ~100 ms of samples. */
export function velocityOf(samples: { t: number; v: number }[], windowMs = 100): number {
  if (samples.length < 2) return 0;
  const last = samples[samples.length - 1];
  let first = samples[0];
  for (let i = samples.length - 1; i >= 0; i--) {
    if (last.t - samples[i].t > windowMs) break;
    first = samples[i];
  }
  const dt = last.t - first.t;
  return dt > 0 ? (last.v - first.v) / dt : 0;
}

/** Two taps within 300 ms and 40 px = double tap. */
export function isDoubleTap(prev: { t: number; x: number; y: number } | null, cur: { t: number; x: number; y: number }): boolean {
  if (!prev) return false;
  return cur.t - prev.t < 300 && Math.hypot(cur.x - prev.x, cur.y - prev.y) < 40;
}

/**
 * v3.4.1 cover-flow carousel (horizontal slides of a multi-image post), restored from the old viewer's feel.
 * Rounded cards 84% of the screen wide, neighbours peeking ~8% each side, 12px gap. For every card a
 * normalised offset d = (cardCentre - screenCentre) / cardWidth in [-1, 1]; the card gets
 * perspective(1000px) rotateY(-d*25deg) scale(1 - 0.10|d|) and opacity 1 - 0.45|d|.
 */
export const COVERFLOW = { card: 0.84, gap: 12, radius: 28, tilt: 25, shrink: 0.1, fade: 0.45, perspective: 1000, commit: 0.35, settleMs: 320 } as const;

export function coverflowLayout(width: number): { cardW: number; side: number; pitch: number } {
  const cardW = Math.round(width * COVERFLOW.card);
  return { cardW, side: (width - cardW) / 2, pitch: cardW + COVERFLOW.gap };
}

/** d for card i when the track rests at (fractional) slide position p. */
export function coverflowOffset(i: number, p: number, pitch: number, cardW: number): number {
  const d = ((i - p) * pitch) / Math.max(1, cardW);
  return Math.max(-1, Math.min(1, d));
}

/**
 * Per-card transform + opacity. The tilt and shrink pull a neighbour's inner edge outward (off-screen at
 * rest), so a small translateX keeps that inner edge where the 12px-gap layout put it: the neighbours
 * really peek. reduced = prefers-reduced-motion: no rotate/scale/fade, a plain slide.
 */
export function coverflowStyle(d: number, cardW: number, reduced = false): { transform: string; opacity: number } {
  if (reduced || d === 0) return { transform: 'none', opacity: 1 };
  const a = Math.abs(d);
  const sign = Math.sign(d);
  const scale = 1 - COVERFLOW.shrink * a;
  const deg = -d * COVERFLOW.tilt;
  const th = (deg * Math.PI) / 180;
  const P = COVERFLOW.perspective;
  const xi = -sign * (cardW / 2) * scale; // inner edge after scale (local px)
  const xr = xi * Math.cos(th);
  const zr = -xi * Math.sin(th);
  const projected = (xr * P) / (P - zr);
  const shift = -sign * (cardW / 2) - projected;
  const r = (n: number) => Math.round(n * 1000) / 1000;
  return {
    transform: `translate3d(${r(shift)}px, 0, 0) perspective(${P}px) rotateY(${r(deg)}deg) scale(${r(scale)})`,
    opacity: r(1 - COVERFLOW.fade * a),
  };
}

/** easeOutCubic, for programmatic slide moves (~320ms). */
export const easeOutCubic = (t: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
