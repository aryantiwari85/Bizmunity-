import React, { useEffect, useState } from 'react';
import { CornerDownRight, Lock } from 'lucide-react';
import type { SubCommunity, SubMember } from '../../../types/subCommunity';
import { subscribeMySubMemberships, subscribeSub } from '../../../firebase/subCommunityService';
import { SubLogo } from './SubBits';
import { openSub } from './subNav';

/** One subscription for the whole Communities list: my active sub-communities, grouped by parent. */
export function useMySubCommunities(uid?: string | null) {
  const [mems, setMems] = useState<SubMember[]>([]);
  const [subs, setSubs] = useState<Record<string, SubCommunity>>({});
  useEffect(() => subscribeMySubMemberships(uid, setMems), [uid]);
  const ids = mems.filter((m) => m.status === 'active').map((m) => m.subId).sort().join(',');
  useEffect(() => {
    if (!ids) {
      setSubs({});
      return;
    }
    const uns = ids.split(',').map((id) =>
      subscribeSub(id, (s) => setSubs((prev) => {
        const next = { ...prev };
        if (s && !s.deleting) next[id] = s;
        else delete next[id];
        return next;
      }), () => setSubs((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      })),
    );
    return () => uns.forEach((u) => u());
  }, [ids]);
  const byParent: Record<string, SubCommunity[]> = {};
  Object.values(subs).forEach((s) => (byParent[s.parentCommunityId] ||= []).push(s));
  Object.values(byParent).forEach((l) => l.sort((a, b) => a.name.localeCompare(b.name)));
  return byParent;
}

/** Sub-communities nested under their parent in the member's communities list. */
export const NestedSubCommunities: React.FC<{ parentId: string; parentLogo?: string; subs?: SubCommunity[] }> = ({ parentId, parentLogo, subs }) => {
  if (!subs || subs.length === 0) return null;
  return (
    <div className="mt-1 space-y-1 pl-6" data-testid="nested-subs">
      {subs.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => openSub({ view: 'page', subId: s.id, parentId })}
          className="press-soft flex w-full items-center gap-2.5 rounded-2xl bg-surface/70 px-2.5 py-2 text-left"
          data-testid="nested-sub"
        >
          <CornerDownRight className="h-4 w-4 shrink-0 text-subtle" />
          <SubLogo sub={s} parentLogo={parentLogo} size={30} />
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{s.name}</span>
          {s.type === 'private' && <Lock className="h-3.5 w-3.5 shrink-0 text-muted" aria-label="Private" />}
          <span className="shrink-0 text-xs text-muted">{s.memberCount}</span>
        </button>
      ))}
    </div>
  );
};
