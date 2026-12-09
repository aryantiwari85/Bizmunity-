import React from 'react';
import { Lock, X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { Avatar, useBackHandler } from '../../ds';
import type { SubCommunity, SubRole } from '../../../types/subCommunity';
import { subLogo } from '../../../firebase/subCommunityService';

/** Sub-community logo; falls back to the parent community's logo, then initials. */
export const SubLogo: React.FC<{ sub: Pick<SubCommunity, 'logoUrl' | 'name'>; parentLogo?: string; size?: number }> = ({ sub, parentLogo, size = 48 }) => (
  <Avatar src={subLogo(sub, { logoUrl: parentLogo })} name={sub.name} size={size} rounded="tile" />
);

export const LockBadge: React.FC<{ className?: string }> = ({ className = '' }) => (
  <Lock className={`h-3.5 w-3.5 shrink-0 text-muted ${className}`} aria-label="Private" />
);

export const RoleBadge: React.FC<{ role: SubRole }> = ({ role }) =>
  role === 'member' ? null : (
    <span
      className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[10px] font-bold uppercase tracking-wide ${role === 'owner' ? 'bg-navy text-white' : 'bg-accent-soft text-accent-dark'}`}
      data-testid={`role-${role}`}
    >
      {role}
    </span>
  );

/** Friendly flat illustration for the empty state (navy + marigold, no external asset). */
export const SubEmptyArt: React.FC<{ size?: number }> = ({ size = 120 }) => (
  <svg width={size} height={size * 0.75} viewBox="0 0 160 120" aria-hidden="true">
    <ellipse cx="80" cy="108" rx="62" ry="8" fill="#F1F1F3" />
    <rect x="46" y="22" width="68" height="58" rx="18" fill="#0B1B3F" />
    <circle cx="68" cy="48" r="6" fill="#fff" />
    <circle cx="92" cy="48" r="6" fill="#fff" />
    <path d="M68 62c6 6 18 6 24 0" stroke="#FF7A00" strokeWidth="4" fill="none" strokeLinecap="round" />
    <rect x="14" y="56" width="34" height="30" rx="10" fill="#FFEDD9" />
    <circle cx="31" cy="71" r="7" fill="#FF7A00" />
    <rect x="112" y="56" width="34" height="30" rx="10" fill="#FFEDD9" />
    <circle cx="129" cy="71" r="7" fill="#FF9A3D" />
    <path d="M48 70h-0M112 70h0" stroke="#FF7A00" strokeWidth="3" />
    <path d="M48 64c-4 0-6 3-6 6M112 64c4 0 6 3 6 6" stroke="#FFB875" strokeWidth="3" fill="none" strokeLinecap="round" strokeDasharray="2 4" />
    <circle cx="80" cy="14" r="5" fill="#FF7A00" />
    <path d="M80 4v4M86 8l-2 3M74 8l2 3" stroke="#FF7A00" strokeWidth="2.5" strokeLinecap="round" />
  </svg>
);

export const errText = (e: any, fallback = 'Something went wrong. Please try again.') => {
  const code = e?.code || '';
  if (code === 'permission-denied' || /permission/i.test(e?.message || '')) return "You don't have permission to do that.";
  if (code === 'unavailable') return "You're offline. Check your connection and try again.";
  return e?.message && !/^\[?FirebaseError/.test(e.message) && e.message.length < 140 ? e.message : fallback;
};

/** Full-screen photo (chat / announcement / offer images). Back, ESC or a tap closes it. */
export const PhotoOverlay: React.FC<{ src: string | null; onClose: () => void }> = ({ src, onClose }) => {
  useBackHandler(!!src, onClose);
  return (
    <AnimatePresence>
      {src && (
        <m.div
          key="photo"
          className="fixed inset-0 z-[200] flex items-center justify-center bg-black/90"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          role="dialog"
          aria-label="Photo"
          data-testid="sub-photo-overlay"
        >
          <img src={src} alt="" className="max-h-full max-w-full object-contain" />
          <button type="button" aria-label="Close" onClick={onClose} className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white" style={{ marginTop: 'var(--sat, 0px)' }}>
            <X className="h-5 w-5" />
          </button>
        </m.div>
      )}
    </AnimatePresence>
  );
};
