import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { m, animate, useMotionValue, useTransform, useReducedMotion, MotionValue, AnimatePresence } from 'motion/react';
import { ChevronLeft, ChevronRight, Heart } from 'lucide-react';
import type { PostImage } from '../../types/bizmunity';

/**
 * v3.2 fanned photo stack (replaces the old swipe carousel).
 * The front card is large and centred; the previous / next cards peek behind on the sides.
 * Dragging moves a single progress value; every card's x / scale / rotate / opacity / z-order is a
 * function of (slot − progress), so cards swing out, shrink and tuck behind with depth, and the next
 * one comes to the front. Transform + opacity only.
 */

const SLOTS = [-2, -1, 0, 1, 2] as const;
const DRAG_SPAN = 1.6; // px of drag per unit of progress, as a multiple of the card width

function shape(r: number, w: number) {
  const a = Math.abs(r);
  const s = Math.sign(r);
  const t = Math.min(a, 1);
  // swing out then tuck behind at 26% of the width
  const x = a <= 1 ? s * w * (0.26 * t + 0.5 * Math.sin(Math.PI * t)) : s * w * (0.26 + 0.14 * Math.min(a - 1, 1));
  const scale = 1 - 0.14 * t - 0.06 * Math.max(0, Math.min(a - 1, 1));
  const rotate = s * (5 * t + 2 * Math.max(0, Math.min(a - 1, 1)));
  const opacity = a <= 1 ? 1 - 0.25 * t : Math.max(0, 0.75 * (2 - a));
  const z = a < 0.5 ? 30 : a < 1.5 ? 20 : 10;
  return { x, scale, rotate, opacity, z };
}

const Slot: React.FC<{
  slot: number;
  progress: MotionValue<number>;
  width: number;
  image?: PostImage;
  onTap?: () => void;
  front: boolean;
  aspect: number;
  rounded: string;
}> = ({ slot, progress, width, image, onTap, front, aspect, rounded }) => {
  const x = useTransform(progress, (p) => shape(slot - p, width).x);
  const scale = useTransform(progress, (p) => shape(slot - p, width).scale);
  const rotate = useTransform(progress, (p) => shape(slot - p, width).rotate);
  const opacity = useTransform(progress, (p) => shape(slot - p, width).opacity);
  const zIndex = useTransform(progress, (p) => shape(slot - p, width).z);
  if (!image) return null;
  return (
    <m.div
      className={`absolute inset-0 overflow-hidden ${rounded} bg-surface-2 shadow-[0_12px_32px_rgb(11_27_63/0.16)]`}
      style={{ x, scale, rotate, opacity, zIndex, willChange: 'transform' }}
      onClick={front ? onTap : undefined}
      aria-hidden={!front}
    >
      <img
        src={image.url}
        alt=""
        draggable={false}
        loading={Math.abs(slot) <= 1 ? 'eager' : 'lazy'}
        decoding="async"
        className="h-full w-full select-none object-cover"
        style={{ aspectRatio: String(aspect) }}
      />
    </m.div>
  );
};

export interface PhotoStackProps {
  images: PostImage[];
  index: number;
  onIndexChange: (i: number) => void;
  onDoubleTap?: () => void;
  onTap?: () => void;
  aspect?: number;
  showArrows?: boolean;
  className?: string;
  rounded?: string;
}

export const PhotoStack: React.FC<PhotoStackProps> = ({ images, index, onIndexChange, onDoubleTap, onTap, aspect = 4 / 5, showArrows = true, className = '', rounded = 'rounded-[28px]' }) => {
  const n = images.length;
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(300);
  const progress = useMotionValue(0);
  const reduce = useReducedMotion();
  const committing = useRef(false);
  const [heart, setHeart] = useState(0);
  const lastTap = useRef(0);
  const tapTimer = useRef<number | null>(null);
  const panned = useRef(false);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth || 300));
    ro.observe(el);
    setWidth(el.clientWidth || 300);
    return () => ro.disconnect();
  }, []);

  // after the index changes (DOM already shows the new images) put progress back to rest before paint
  useLayoutEffect(() => {
    progress.set(0);
    committing.current = false;
  }, [index, progress]);

  const go = useCallback(
    (dir: 1 | -1) => {
      if (committing.current) return;
      const target = index + dir;
      if (target < 0 || target > n - 1) {
        animate(progress, 0, { type: 'spring', stiffness: 500, damping: 30 });
        return;
      }
      committing.current = true;
      if (reduce) {
        onIndexChange(target);
        return;
      }
      animate(progress, dir, { type: 'spring', stiffness: 360, damping: 34, restDelta: 0.002, onComplete: () => onIndexChange(target) });
    },
    [index, n, onIndexChange, progress, reduce]
  );

  const onPan = (_: any, info: { offset: { x: number } }) => {
    if (Math.abs(info.offset.x) > 8) panned.current = true;
    if (committing.current) return;
    let p = -info.offset.x / (width * DRAG_SPAN);
    // rubber-band at the ends
    if ((index === 0 && p < 0) || (index === n - 1 && p > 0)) p = p * 0.25;
    progress.set(Math.max(-1, Math.min(1, p)));
  };
  const onPanEnd = (_: any, info: { offset: { x: number }; velocity: { x: number } }) => {
    if (committing.current) return;
    const dx = info.offset.x;
    const vx = info.velocity.x;
    if (dx < -width * 0.16 || vx < -450) go(1);
    else if (dx > width * 0.16 || vx > 450) go(-1);
    else animate(progress, 0, { type: 'spring', stiffness: 520, damping: 32 });
  };

  const handleTap = () => {
    if (panned.current) return;
    const now = Date.now();
    if (now - lastTap.current < 280) {
      if (tapTimer.current) window.clearTimeout(tapTimer.current);
      tapTimer.current = null;
      lastTap.current = 0;
      setHeart((h) => h + 1);
      onDoubleTap?.();
    } else {
      lastTap.current = now;
      tapTimer.current = window.setTimeout(() => {
        tapTimer.current = null;
        onTap?.();
      }, 290);
    }
  };

  useEffect(() => () => { if (tapTimer.current) window.clearTimeout(tapTimer.current); }, []);

  return (
    <div className={`relative ${className}`}>
      <m.div
        ref={box}
        className="relative mx-auto w-[78%] select-none"
        style={{ aspectRatio: String(aspect), touchAction: 'pan-y' }}
        onPointerDown={() => { panned.current = false; }}
        onPan={n > 1 ? onPan : undefined}
        onPanEnd={n > 1 ? onPanEnd : undefined}
        data-testid="photo-stack"
      >
        {SLOTS.map((s) => (
          <Slot key={s} slot={s} progress={progress} width={width} image={images[index + s]} front={s === 0} onTap={handleTap} aspect={aspect} rounded={rounded} />
        ))}
        <AnimatePresence>
          {heart > 0 && (
            <m.div
              key={heart}
              className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center"
              initial={{ scale: 0.3, opacity: 0 }}
              animate={{ scale: [0.3, 1.15, 1], opacity: [0, 1, 1] }}
              exit={{ scale: 1.3, opacity: 0, transition: { duration: 0.25 } }}
              transition={{ duration: 0.4 }}
              onAnimationComplete={() => setTimeout(() => setHeart(0), 250)}
            >
              <Heart className="h-24 w-24 fill-white text-white drop-shadow-[0_6px_18px_rgba(0,0,0,0.35)]" />
            </m.div>
          )}
        </AnimatePresence>
      </m.div>
      {showArrows && n > 1 && (
        <>
          <button
            type="button"
            aria-label="Previous photo"
            onClick={() => go(-1)}
            disabled={index === 0}
            className="absolute left-1 top-1/2 z-40 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-ink shadow-float backdrop-blur-md transition-opacity disabled:opacity-0"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            aria-label="Next photo"
            onClick={() => go(1)}
            disabled={index === n - 1}
            className="absolute right-1 top-1/2 z-40 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-ink shadow-float backdrop-blur-md transition-opacity disabled:opacity-0"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}
    </div>
  );
};

/** Dots: the active one is orange and scaled up (no width animation, so no layout work). */
export const StackDots: React.FC<{ count: number; index: number; className?: string }> = ({ count, index, className = '' }) =>
  count > 1 ? (
    <div className={`flex items-center justify-center gap-1.5 ${className}`} aria-label={`Photo ${index + 1} of ${count}`}>
      {Array.from({ length: count }).map((_, i) => (
        <m.span
          key={i}
          className="h-1.5 w-1.5 rounded-full"
          animate={{ scale: i === index ? 1.35 : 1, backgroundColor: i === index ? '#FF7A00' : '#D9D9DE' }}
          transition={{ duration: 0.2 }}
        />
      ))}
    </div>
  ) : null;
