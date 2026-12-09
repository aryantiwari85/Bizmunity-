import React, { useState } from 'react';
import { m } from 'motion/react';
import { Users, Plus, Lock, Check } from 'lucide-react';
import { Community } from '../../types/bizmunity';
import { useAuth } from '../../context/AuthContext';
import { joinCommunity, leaveCommunity } from '../../firebase/firestoreService';
import { Avatar, Chip, ChipRail, SegmentedControl, EmptyState, StaggerItem, VerifiedTick, plural, toast, SPRING } from '../ds';
import { NestedSubCommunities, useMySubCommunities } from './subcommunities/NestedSubCommunities';

interface CommunitiesScreenProps {
  communities: Community[];
  joinedCommunityIds: string[];
  onSelectCommunity: (community: Community) => void;
  onOpenCreateCommunity: () => void;
  onOpenAuth: () => void;
}

const CATEGORIES = [
  'All',
  'Tech & Startups',
  'Creators & Media',
  'Retail & E-commerce',
  'Local Business',
  'Health & Fitness',
  'Finance & Crypto',
];

export const CommunitiesScreen: React.FC<CommunitiesScreenProps> = ({
  communities,
  joinedCommunityIds,
  onSelectCommunity,
  onOpenCreateCommunity,
  onOpenAuth,
}) => {
  const { currentUser } = useAuth();
  // v3.5.0: my sub-communities, shown nested under their parent community
  const subsByParent = useMySubCommunities(currentUser?.uid);
  const [activeTab, setActiveTab] = useState<'all' | 'joined'>('all');
  const [selectedCat, setSelectedCat] = useState('All');

  const joinedSet = new Set(joinedCommunityIds);

  const filtered = communities.filter((c) => {
    if (activeTab === 'joined' && !joinedSet.has(c.id)) return false;
    if (selectedCat !== 'All' && c.category !== selectedCat) return false;
    return true;
  });

  const handleToggleJoin = async (e: React.MouseEvent, c: Community) => {
    e.stopPropagation();
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    try {
      if (joinedSet.has(c.id)) {
        await leaveCommunity(c.id);
      } else {
        await joinCommunity(c.id, c.name);
      }
    } catch (err: any) {
      toast(err?.message || 'Could not update membership.', 'error');
    }
  };

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden bg-white" data-testid="communities-screen">
      <div className="space-y-3 px-4 pb-2 pt-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-display font-bold text-ink">Communities</h2>
        </div>
        <SegmentedControl
          id="communities"
          value={activeTab}
          onChange={setActiveTab}
          options={[
            { value: 'all', label: 'Discover' },
            { value: 'joined', label: `Joined (${joinedCommunityIds.length})` },
          ]}
        />
      </div>
      <div className="px-4"><ChipRail className="pb-2">
        {CATEGORIES.map((cat) => (
          <Chip key={cat} active={selectedCat === cat} onClick={() => setSelectedCat(cat)}>
            {cat}
          </Chip>
        ))}
      </ChipRail></div>

      <div className="flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-4 pt-2 pb-nav">
        {filtered.length === 0 ? (
          <EmptyState
            icon={<Users />}
            title={activeTab === 'joined' ? "You haven't joined any circles yet" : 'No communities in this category'}
            text="Explore communities or create a private or public circle for your brand."
          />
        ) : (
          filtered.map((comm, i) => {
            const isMember = joinedSet.has(comm.id);
            return (
              <StaggerItem key={comm.id} index={i}>
                <div role="button" tabIndex={0} onClick={() => onSelectCommunity(comm)} className="press-soft flex cursor-pointer items-center gap-3 rounded-card bg-surface p-3">
                  <Avatar src={comm.logoUrl} name={comm.name} size={56} rounded="tile" />
                  <div className="min-w-0 flex-1">
                    <h3 className="flex items-center gap-1 text-[15px] font-semibold text-ink">
                      <span className="truncate">{comm.name}</span>
                      {comm.verified && <VerifiedTick size={15} />}
                      {comm.type === 'private' && <Lock className="h-3.5 w-3.5 shrink-0 text-muted" aria-label="Private" />}
                    </h3>
                    <p className="truncate text-xs text-muted">@{comm.handle} · {comm.category}</p>
                    <p className="truncate text-xs text-muted">{plural(comm.memberCount || 1, 'member')}</p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => handleToggleJoin(e, comm)}
                    aria-pressed={isMember}
                    className={`h-10 shrink-0 rounded-full px-5 text-sm font-semibold transition-colors duration-200 ${isMember ? 'border border-divider bg-white text-ink' : 'bg-navy text-white'}`}
                  >
                    <m.span key={isMember ? 'j' : 'n'} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="flex items-center gap-1">
                      {isMember ? (<><Check className="h-4 w-4" />Joined</>) : 'Join'}
                    </m.span>
                  </button>
                </div>
                <NestedSubCommunities parentId={comm.id} parentLogo={comm.logoUrl} subs={subsByParent[comm.id]} />
              </StaggerItem>
            );
          })
        )}
      </div>

      <m.button
        type="button"
        initial={{ scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={SPRING}
        onClick={currentUser ? onOpenCreateCommunity : onOpenAuth}
        className="absolute right-4 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-navy text-white shadow-float"
        style={{ bottom: 'calc(var(--nav-space) + 8px)' }}
        aria-label="Create Community"
      >
        <Plus className="h-6 w-6" />
      </m.button>
    </div>
  );
};
