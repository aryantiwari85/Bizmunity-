import React from 'react';
import { Flame, ChevronRight, Lock } from 'lucide-react';
import { Membership } from '../../types/bizmunity';
import { medalProgress } from '../../utils/medals';
import { MedalIcon, ProgressBar } from '../ds/Bits';

/** One community's points, streak, medal and progress — on the Rewards tab (v3.2 compact row). */
export const CommunityPointsCard: React.FC<{ m: Membership; onOpen: () => void }> = ({ m, onOpen }) => {
  const silver = m.silverThreshold || 10000;
  const gold = m.goldThreshold || 25000;
  const prog = medalProgress(m.points || 0, m.medal, silver, gold);
  const suspended = m.status === 'suspended';
  return (
    <button type="button" onClick={onOpen} data-testid="community-points-card" className="press-soft w-full rounded-card bg-surface p-3 text-left">
      <div className="flex items-center gap-3">
        <span className="h-12 w-12 shrink-0 overflow-hidden rounded-2xl bg-navy">
          {m.communityLogo ? (
            <img src={m.communityLogo} alt="" loading="lazy" className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-lg font-bold text-white">{(m.communityName || '?').charAt(0)}</span>
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1 text-[15px] font-semibold text-ink">
            <span className="truncate">{m.communityName}</span>
            {m.communityType === 'private' && <Lock className="h-3.5 w-3.5 shrink-0 text-muted" aria-label="Private" />}
          </p>
          <p className="flex items-center gap-1 truncate text-xs text-muted">
            {(m.points || 0).toLocaleString('en-IN')} pts · <Flame className="h-3.5 w-3.5 shrink-0 fill-accent text-accent" /> {m.currentStreak || 0} day streak
            {suspended && <span className="ml-1 font-semibold text-error">· Suspended</span>}
          </p>
        </div>
        {m.medal ? <MedalIcon level={m.medal} size={30} /> : <MedalIcon level="bronze" size={30} dim />}
        <ChevronRight className="h-5 w-5 shrink-0 text-subtle" />
      </div>
      <div className="mt-2.5 pl-[60px] pr-1">
        <ProgressBar pct={prog.pct} className="h-1.5 bg-white" />
        <p className="mt-1 truncate text-[11px] text-muted">{prog.label.replace(/\s*🏆/u, '')}</p>
      </div>
    </button>
  );
};
