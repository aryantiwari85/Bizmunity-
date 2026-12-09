import React, { useEffect, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { Membership, MedalLevel } from '../../types/bizmunity';
import { MEDAL_STYLE, medalRank } from '../../utils/medals';
import { Button, MedalIcon, haptic } from '../ds';

const GLOW: Record<MedalLevel, string> = {
  bronze: 'bg-[#f8ece2]',
  silver: 'bg-surface-2',
  gold: 'bg-[#fff6d6]',
};

/**
 * Shows a one-time celebration when one of my community medals goes up.
 * The last medal seen per community is remembered on this device; the first time a membership is
 * seen nothing is shown (so existing medals don't all celebrate at once).
 */
export const MedalCelebration: React.FC<{ uid?: string; memberships: Membership[]; onOpen?: (cid: string) => void }> = ({ uid, memberships, onOpen }) => {
  const [show, setShow] = useState<{ cid: string; name: string; medal: MedalLevel } | null>(null);
  useEffect(() => {
    if (!uid) return;
    for (const m of memberships) {
      if (!m.medal) continue;
      const key = `bizmunity_medal_${uid}_${m.communityId}`;
      const seen = localStorage.getItem(key) as MedalLevel | null;
      if (seen === null) {
        localStorage.setItem(key, m.medal);
        continue;
      }
      if (medalRank(m.medal) > medalRank(seen)) {
        localStorage.setItem(key, m.medal);
        setShow({ cid: m.communityId, name: m.communityName, medal: m.medal });
        break;
      }
    }
  }, [uid, memberships]);
  useEffect(() => {
    if (show) haptic('success');
  }, [show]);
  const s = show ? MEDAL_STYLE[show.medal] : null;
  return (
    <AnimatePresence>
      {show && s && (
        <m.div
          key="medal"
          className="fixed inset-0 z-[90] flex items-center justify-center bg-[#0b1b3f]/55 p-6"
          data-testid="medal-celebration"
          role="dialog"
          aria-modal="true"
          aria-label={`${s.label} medal unlocked`}
          onClick={() => setShow(null)}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        >
          <m.div
            className="w-full max-w-[320px] rounded-card bg-white p-6 text-center shadow-float"
            onClick={(e) => e.stopPropagation()}
            initial={{ opacity: 0, scale: 0.85, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 420, damping: 26 }}
          >
            <div className="relative mx-auto h-28 w-28">
              {/* soft halo ring pops behind the medal */}
              <m.span
                className={`absolute inset-0 rounded-full ${GLOW[show.medal]}`}
                initial={{ scale: 0.4, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 300, damping: 16, delay: 0.05 }}
              />
              <m.span
                className="absolute inset-0 rounded-full border-2 border-accent"
                initial={{ scale: 0.8, opacity: 0.8 }}
                animate={{ scale: 1.35, opacity: 0 }}
                transition={{ duration: 0.9, ease: 'easeOut', delay: 0.25 }}
              />
              {/* medal pops 0.4 → 1.15 → 1 */}
              <m.div
                className="absolute inset-0 flex items-center justify-center overflow-hidden rounded-full"
                initial={{ scale: 0.4, opacity: 0, rotate: -12 }}
                animate={{ scale: [0.4, 1.15, 1], opacity: 1, rotate: 0 }}
                transition={{ duration: 0.55, times: [0, 0.6, 1], ease: [0.22, 1, 0.36, 1], delay: 0.1 }}
              >
                <MedalIcon level={show.medal} size={76} />
                {/* shine sweep (transform only) */}
                <m.span
                  aria-hidden
                  className="pointer-events-none absolute inset-y-0 w-8 bg-gradient-to-r from-transparent via-white/80 to-transparent"
                  style={{ left: 0, skewX: -18 }}
                  initial={{ x: -60 }}
                  animate={{ x: 150 }}
                  transition={{ duration: 0.8, ease: 'easeInOut', delay: 0.6 }}
                />
              </m.div>
            </div>
            <m.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3, duration: 0.3 }}>
              <h3 className="mt-4 text-title font-bold text-ink">{s.label} medal!</h3>
              <p className="mt-1 text-sm text-muted">
                You reached {s.label} in <strong className="font-semibold text-ink">{show.name}</strong>.{show.medal === 'gold' ? ' VIP perks are unlocked.' : ''}
              </p>
              <div className="mt-6 flex gap-2">
                <Button variant="secondary" className="flex-1" onClick={() => setShow(null)}>
                  Close
                </Button>
                <Button
                  variant="primary"
                  arrow
                  className="flex-1"
                  onClick={() => {
                    setShow(null);
                    onOpen?.(show.cid);
                  }}
                >
                  View
                </Button>
              </div>
            </m.div>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
};
