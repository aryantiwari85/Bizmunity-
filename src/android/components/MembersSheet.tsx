import React, { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { Community, CommunityMember } from '../../types/bizmunity';
import { subscribeMembers } from '../../firebase/communityService';
import { Avatar, MedalBadge, Sheet, SkeletonRows } from './ui';

/** Members list with each member's medal (visible to members; to everyone for public communities). */
export const MembersSheet: React.FC<{ community: Community; open: boolean; canView: boolean; onClose: () => void; onOpenProfile?: (uid: string) => void }> = ({
  community,
  open,
  canView,
  onClose,
  onOpenProfile,
}) => {
  const [members, setMembers] = useState<CommunityMember[] | null>(null);
  useEffect(() => {
    if (!open || !canView) return;
    return subscribeMembers(community.id, setMembers, () => setMembers([]));
  }, [open, canView, community.id]);
  const sorted = [...(members || [])].sort((a, b) => {
    const r = (m: CommunityMember) => (m.uid === community.ownerId ? 0 : m.role === 'manager' ? 1 : 2);
    return r(a) - r(b) || (b.points || 0) - (a.points || 0);
  });
  return (
    <Sheet open={open} onClose={onClose} title={`Members · ${community.name}`} testId="members-sheet">
      {!canView ? (
        <p className="text-xs text-zinc-500 text-center py-6 flex items-center justify-center gap-1.5">
          <Lock className="w-4 h-4" /> Members are visible to members only.
        </p>
      ) : members === null ? (
        <SkeletonRows rows={4} />
      ) : (
        <div className="space-y-1.5">
          {sorted.map((m) => (
            <button key={m.uid} onClick={() => onOpenProfile?.(m.uid)} className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-zinc-50 dark:hover:bg-zinc-800 text-left" data-testid="member-entry">
              <Avatar src={m.avatar} name={m.name} size={38} />
              <div className="flex-1 min-w-0">
                <p className="text-xs font-bold truncate flex items-center gap-1">
                  {m.name || 'Member'}
                  {m.uid === community.ownerId && <span className="px-1.5 rounded-full bg-orange-500 text-white text-[9px]">Owner</span>}
                  {m.role === 'manager' && m.uid !== community.ownerId && <span className="px-1.5 rounded-full bg-zinc-900 text-white text-[9px]">Manager</span>}
                </p>
                <p className="text-[10px] text-zinc-400">@{m.username}</p>
              </div>
              <MedalBadge medal={m.medal} small />
            </button>
          ))}
        </div>
      )}
    </Sheet>
  );
};
