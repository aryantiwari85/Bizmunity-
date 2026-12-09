import React from 'react';
import { m } from 'motion/react';
import { ShieldCheck } from 'lucide-react';
import { Button, SPRING_SHEET } from '../ds';

/**
 * v3.1 one-time prompt for accounts created before username/password login existed:
 * asks them to add date of birth, gender and a password (username is kept).
 */
export const AccountCompletionPrompt: React.FC<{ onComplete: () => void; onLater: () => void }> = ({ onComplete, onLater }) => (
  <m.div
    className="absolute inset-0 z-[60] flex items-end bg-[#0b1b3f]/40"
    data-testid="completion-prompt"
    role="dialog"
    aria-modal="true"
    aria-labelledby="completion-title"
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
    transition={{ duration: 0.2 }}
  >
    <m.div
      className="w-full rounded-t-[28px] bg-white px-6 pt-2.5 shadow-float"
      style={{ paddingBottom: 'calc(24px + var(--sab, 0px))' }}
      initial={{ y: '100%' }}
      animate={{ y: 0 }}
      transition={SPRING_SHEET}
    >
      <div className="mx-auto mb-6 h-1.5 w-10 rounded-full bg-divider" />
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-accent-soft text-accent">
        <ShieldCheck className="h-7 w-7" />
      </div>
      <h2 id="completion-title" className="text-title font-bold text-ink">
        Finish setting up your account
      </h2>
      <p className="mt-1.5 text-sm leading-relaxed text-muted">
        Add your date of birth, gender and a password. Then you can also log in with your username and password.
      </p>
      <Button variant="primary" size="lg" arrow full className="mt-6" onClick={onComplete}>
        Complete now
      </Button>
      <Button variant="ghost" size="md" full className="mt-2 text-muted" onClick={onLater}>
        Not now
      </Button>
    </m.div>
  </m.div>
);
