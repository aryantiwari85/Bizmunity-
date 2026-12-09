import React from 'react';
import { m } from 'motion/react';
import { Home, Compass, Trophy, User, ScanLine } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { haptic } from './ds/haptics';
import { SPRING } from './ds/motion';

export type AndroidTab = 'feed' | 'explore' | 'communities' | 'loyalty' | 'profile';

interface AndroidBottomNavProps {
  currentTab: AndroidTab;
  onSelectTab: (tab: AndroidTab) => void;
  onOpenScanner?: () => void;
  unreadCount?: number;
}

type Item = { id: AndroidTab; label: string; Icon: React.ComponentType<any> };
const LEFT: Item[] = [
  { id: 'feed', label: 'Feed', Icon: Home },
  { id: 'explore', label: 'Explore', Icon: Compass },
];
const RIGHT: Item[] = [
  { id: 'loyalty', label: 'Rewards', Icon: Trophy },
  { id: 'profile', label: 'Profile', Icon: User },
];

/**
 * Floating pill navigation (v3.2): Feed · Explore · big orange Scan · Rewards · Profile.
 * The active tab sits in a soft orange pill that slides between tabs with a spring; its icon bounces.
 * The Communities list (opened from Explore) keeps Explore highlighted.
 */
export const AndroidBottomNav: React.FC<AndroidBottomNavProps> = ({ currentTab, onSelectTab, onOpenScanner }) => {
  const { userProfile } = useAuth();
  const active: AndroidTab = currentTab === 'communities' ? 'explore' : currentTab;

  const renderTab = (item: Item) => {
    const on = active === item.id;
    const showAvatar = item.id === 'profile' && userProfile?.avatar;
    return (
      <button
        key={item.id}
        type="button"
        role="tab"
        aria-selected={on}
        aria-label={item.label}
        onClick={() => onSelectTab(item.id)}
        className="relative flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full"
      >
        {on && <m.span layoutId="nav-pill" transition={SPRING} className="absolute inset-x-0.5 inset-y-1 rounded-full bg-accent-soft" />}
        <m.span
          key={on ? 'on' : 'off'}
          initial={on ? { scale: 0.7, y: 2 } : false}
          animate={{ scale: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 700, damping: 16 }}
          className={`relative z-10 flex h-6 items-center justify-center ${on ? 'text-accent' : 'text-muted'}`}
        >
          {showAvatar ? (
            <span className={`block h-6 w-6 overflow-hidden rounded-full ring-2 ${on ? 'ring-accent' : 'ring-transparent'}`}>
              <img src={userProfile!.avatar} alt="" className="h-full w-full object-cover" />
            </span>
          ) : (
            <item.Icon className="h-[22px] w-[22px]" strokeWidth={on ? 2.4 : 1.9} />
          )}
        </m.span>
        <span className={`relative z-10 text-[11px] leading-none ${on ? 'font-bold text-accent' : 'font-medium text-muted'}`}>{item.label}</span>
      </button>
    );
  };

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-40 px-3" style={{ paddingBottom: 'calc(var(--sab) + 10px)' }}>
      <nav
        role="tablist"
        aria-label="Main"
        className="pointer-events-auto relative mx-auto flex h-[68px] max-w-[440px] items-center rounded-full border border-divider/60 bg-white/[0.97] px-1.5 shadow-float backdrop-blur-md"
      >
        {LEFT.map(renderTab)}
        <div className="relative flex w-[76px] shrink-0 justify-center">
          <span className="pointer-events-none absolute -top-[30px] h-[72px] w-[72px] rounded-full bg-accent/15 animate-breathe" aria-hidden />
          <button
            type="button"
            onClick={() => {
              haptic('medium');
              onOpenScanner?.();
            }}
            aria-label="Scan QR code"
            title="Scan QR code"
            className="absolute -top-[26px] flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-b from-[#ff9a3d] to-accent text-white ring-[5px] ring-white shadow-[0_8px_20px_rgb(255_122_0/0.35)]"
          >
            <ScanLine className="h-7 w-7" strokeWidth={2.2} />
          </button>
        </div>
        {RIGHT.map(renderTab)}
      </nav>
    </div>
  );
};
