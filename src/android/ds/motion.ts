import type { Transition, Variants } from 'motion/react';

/** One source of truth for motion timings (brief: micro 100-200ms, screens 220-300ms, ease (0.22,1,0.36,1)). */
export const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
export const T_MICRO: Transition = { duration: 0.16, ease: EASE };
export const T_SCREEN: Transition = { duration: 0.26, ease: EASE };
export const T_FADE: Transition = { duration: 0.15, ease: 'easeOut' };
export const SPRING: Transition = { type: 'spring', stiffness: 520, damping: 34, mass: 0.8 };
export const SPRING_SOFT: Transition = { type: 'spring', stiffness: 380, damping: 32 };
export const SPRING_SHEET: Transition = { type: 'spring', stiffness: 420, damping: 38, mass: 0.9 };

/** Staggered fade-up for list items (first load only: pass custom=index). */
export const listItem: Variants = {
  hidden: { opacity: 0, y: 12 },
  show: (i: number = 0) => ({ opacity: 1, y: 0, transition: { duration: 0.32, ease: EASE, delay: Math.min(i, 10) * 0.035 } }),
};

/** Screen slide: forward comes from the right, back leaves to the right. custom = 1 (forward) | -1 (back) | 0 (fade). */
export const screenVariants: Variants = {
  enter: (dir: number) => (dir === 0 ? { opacity: 0 } : { x: dir > 0 ? '28%' : '-12%', opacity: dir > 0 ? 0 : 0.6 }),
  center: { x: 0, opacity: 1, transition: { duration: 0.26, ease: EASE } },
  exit: (dir: number) =>
    dir === 0
      ? { opacity: 0, transition: { duration: 0.15 } }
      : { x: dir > 0 ? '-12%' : '28%', opacity: dir > 0 ? 0.6 : 0, transition: { duration: 0.24, ease: EASE } },
};
