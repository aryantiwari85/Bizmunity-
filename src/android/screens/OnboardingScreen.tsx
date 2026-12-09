import React, { useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { Users, Megaphone, Award, Check, Sparkles, Store, Gift } from 'lucide-react';
import { Button, EASE } from '../ds';
import { BizmunityLogo } from '../../components/BizmunityLogo';

interface OnboardingScreenProps {
  onComplete: () => void;
}

const SLIDES = [
  {
    icon: Users,
    badge: Store,
    gradient: 'from-amber-500 to-orange-600',
    title: 'Founder & Business Communities',
    description:
      'Join curated circles of verified entrepreneurs, local businesses, and digital creators to collaborate, share knowledge, and scale.',
  },
  {
    icon: Megaphone,
    badge: Sparkles,
    gradient: 'from-orange-500 to-rose-600',
    title: 'Real-time Feed & Announcements',
    description:
      'Share business updates, product launches, special offers, and RSVP to offline & online networking meetups in realtime.',
  },
  {
    icon: Award,
    badge: Gift,
    gradient: 'from-rose-500 to-purple-600',
    title: 'Loyalty Rewards & Streaks',
    description:
      'Earn points every day, build consecutive login streaks, unlock VIP tier badges, and redeem exclusive business coupons.',
  },
];

export const OnboardingScreen: React.FC<OnboardingScreenProps> = ({ onComplete }) => {
  const [currentSlide, setCurrentSlide] = useState(0);
  const [dir, setDir] = useState(1);

  const handleNext = () => {
    if (currentSlide < SLIDES.length - 1) {
      setDir(1);
      setCurrentSlide(currentSlide + 1);
    } else {
      onComplete();
    }
  };

  // swipe back (UI only: just shows the previous slide)
  const handlePrev = () => {
    if (currentSlide > 0) {
      setDir(-1);
      setCurrentSlide(currentSlide - 1);
    }
  };

  const slide = SLIDES[currentSlide];
  const Icon = slide.icon;
  const Badge = slide.badge;
  const last = currentSlide === SLIDES.length - 1;

  return (
    <div className="flex flex-1 select-none flex-col overflow-hidden bg-white px-6 pt-4 text-ink" data-testid="onboarding" style={{ paddingBottom: 'calc(var(--sab) + 24px)' }}>
      {/* Top bar: logo + Skip */}
      <div className="flex items-center justify-between">
        <BizmunityLogo size="sm" tone="light" />
        <button onClick={onComplete} className="min-h-11 rounded-full px-4 text-sm font-semibold text-muted">
          Skip
        </button>
      </div>

      {/* Slide */}
      <div className="relative flex flex-1 items-center">
        <AnimatePresence mode="wait" initial={false} custom={dir}>
          <m.div
            key={currentSlide}
            custom={dir}
            variants={{
              enter: (d: number) => ({ opacity: 0, x: d > 0 ? 48 : -48 }),
              center: { opacity: 1, x: 0, transition: { duration: 0.32, ease: EASE } },
              exit: (d: number) => ({ opacity: 0, x: d > 0 ? -36 : 36, transition: { duration: 0.18, ease: EASE } }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.25}
            onDragEnd={(_, info) => {
              if (info.offset.x < -60 || info.velocity.x < -400) handleNext();
              else if (info.offset.x > 60 || info.velocity.x > 400) handlePrev();
            }}
            className="flex w-full touch-pan-y flex-col items-center text-center"
          >
            {/* Illustration: concentric discs + icon tile + floating badge */}
            <div className="relative mb-10 flex h-60 w-60 items-center justify-center">
              <m.span initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.5, ease: EASE }} className="absolute inset-0 rounded-full bg-accent-soft" />
              <m.span initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.5, ease: EASE, delay: 0.06 }} className="absolute inset-9 rounded-full bg-white shadow-[0_10px_30px_rgb(11_27_63/0.08)]" />
              <m.span
                initial={{ scale: 0.6, opacity: 0, rotate: -8 }}
                animate={{ scale: 1, opacity: 1, rotate: 0 }}
                transition={{ type: 'spring', stiffness: 380, damping: 20, delay: 0.12 }}
                className="relative flex h-24 w-24 items-center justify-center rounded-[28px] bg-navy text-white shadow-float"
              >
                <Icon className="h-11 w-11" strokeWidth={1.8} />
              </m.span>
              <m.span
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 1, y: [0, -5, 0] }}
                transition={{ scale: { type: 'spring', stiffness: 500, damping: 18, delay: 0.28 }, opacity: { delay: 0.28 }, y: { duration: 3, repeat: Infinity, ease: 'easeInOut', delay: 0.8 } }}
                className="absolute right-6 top-10 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent text-white shadow-[0_8px_20px_rgb(255_122_0/0.35)]"
              >
                <Badge className="h-6 w-6" />
              </m.span>
            </div>

            <h2 className="mb-3 max-w-[320px] text-display font-bold leading-tight tracking-tight text-navy">{slide.title}</h2>
            <p className="max-w-[310px] text-[15px] leading-relaxed text-muted">{slide.description}</p>
          </m.div>
        </AnimatePresence>
      </div>

      {/* Bottom: dots + action */}
      <div className="space-y-6">
        <div className="flex items-center justify-center gap-1.5" aria-label={`Slide ${currentSlide + 1} of ${SLIDES.length}`}>
          {SLIDES.map((_, idx) => (
            <span key={idx} className="flex h-2 w-6 justify-center" aria-hidden="true">
              <m.span
                className={`h-2 w-6 rounded-full ${idx === currentSlide ? 'bg-accent' : 'bg-surface-2'}`}
                initial={false}
                animate={{ scaleX: idx === currentSlide ? 1 : 1 / 3 }}
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              />
            </span>
          ))}
        </div>

        <Button size="lg" full onClick={handleNext} arrow={!last} className="!text-[15px]">
          {last ? (
            <>
              Get Started <Check className="h-4 w-4" strokeWidth={2.6} />
            </>
          ) : (
            'Next'
          )}
        </Button>
      </div>
    </div>
  );
};
