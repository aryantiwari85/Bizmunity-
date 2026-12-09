import React, { useEffect, useState } from 'react';
import { m } from 'motion/react';
import { BizmunityLogo } from '../../components/BizmunityLogo';
import { EASE } from '../ds';

interface SplashScreenProps {
  onComplete: () => void;
}

/** White splash with the real logo: short fade + scale-in, then a fade-out. Timing unchanged (complete at 2550 ms). */
export const SplashScreen: React.FC<SplashScreenProps> = ({ onComplete }) => {
  const [fadingOut, setFadingOut] = useState(false);

  useEffect(() => {
    // Fade-out trigger after ~2200ms
    const fadeTimer = setTimeout(() => {
      setFadingOut(true);
    }, 2200);

    // Complete splash
    const completeTimer = setTimeout(() => {
      onComplete();
    }, 2550);

    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(completeTimer);
    };
  }, [onComplete]);

  return (
    <m.div
      className="flex flex-1 select-none flex-col items-center justify-center bg-white p-8"
      animate={{ opacity: fadingOut ? 0 : 1 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
    >
      <m.div
        className="flex flex-col items-center text-center"
        initial={{ opacity: 0, scale: 0.88 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.7, ease: EASE, delay: 0.05 }}
      >
        <BizmunityLogo size="hero" tone="light" />
        <m.p
          className="mt-5 text-xs font-semibold uppercase tracking-[0.18em] text-muted"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: EASE, delay: 0.35 }}
        >
          Business &amp; Creator Network
        </m.p>
      </m.div>
    </m.div>
  );
};
