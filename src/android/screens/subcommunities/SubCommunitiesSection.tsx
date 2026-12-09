import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Users, ShieldCheck, ChevronRight } from 'lucide-react';
import { Community, CommunityMember } from '../../../types/bizmunity';
import type { SubCommunity, SubMember } from '../../../types/subCommunity';
import { useAuth } from '../../../context/AuthContext';
import {
  subscribeSubCommunities, subscribeMySubMemberships, canCreateSub, MAX_SUB_COMMUNITIES, setSubCreatorPermission,
} from '../../../firebase/subCommunityService';
import { subscribeMembers } from '../../../firebase/communityService';
import { BottomSheet, Button, Skeleton, Switch, plural, toast, Avatar } from '../../ds';
import { SubLogo, LockBadge, SubEmptyArt, errText } from './SubBits';
import { openSub } from './subNav';

/**
 * v3.5.0 "Sub-communities" section on the main community page: horizontal cards (logo, name,
 * lock if private, member count), "+ Create" for the owner and managers they allowed.
 * Only shown to members of the main community.
 */
export const SubCommunitiesSection: React.FC<{ community: Community & { subCommunityCreatorIds?: string[] } }> = ({ community }) => {
  const { currentUser } = useAuth();
  const uid = currentUser?.uid;
  const [subs, setSubs] = useState<SubCommunity[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mine, setMine] = useState<SubMember[]>([]);
  const [permOpen, setPermOpen] = useState(false);
  const [retry, setRetry] = useState(0);
  const isOwner = uid === community.ownerId;
  const canCreate = canCreateSub(community, uid);

  useEffect(() => {
    setSubs(null);
    setError(null);
    return subscribeSubCommunities(community, uid, setSubs, (e) => {
      console.warn('subCommunities', e);
      setError(errText(e, "Couldn't load sub-communities."));
      setSubs([]);
    });
  }, [community.id, community.ownerId, uid, retry]);
  useEffect(() => subscribeMySubMemberships(uid, setMine), [uid]);

  const statusOf = useMemo(() => {
    const m: Record<string, string> = {};
    mine.forEach((x) => (m[x.subId] = x.status));
    return m;
  }, [mine]);

  const count = subs?.length ?? 0;
  const atLimit = count >= MAX_SUB_COMMUNITIES;

  return (
    <section className="mt-3" data-testid="sub-communities-section" aria-label="Sub-communities">
      <div className="flex items-center justify-between px-4">
        <h2 className="text-base font-bold text-ink">
          Sub-communities {subs && subs.length > 0 && <span className="text-sm font-semibold text-muted">· {subs.length}</span>}
        </h2>
        <div className="flex items-center gap-1">
          {isOwner && (community.managerIds || []).length > 0 && (
            <button type="button" onClick={() => setPermOpen(true)} className="flex h-9 items-center gap-1 rounded-full px-2 text-xs font-semibold text-muted" data-testid="sub-perms">
              <ShieldCheck className="h-4 w-4" /> Who can create
            </button>
          )}
          {canCreate && subs && subs.length > 0 && (
            <button
              type="button"
              onClick={() => (atLimit ? toast(`You can have up to ${MAX_SUB_COMMUNITIES} sub-communities.`, 'info') : openSub({ view: 'create', parentId: community.id }))}
              className={`flex h-9 items-center gap-1 rounded-full px-3 text-sm font-semibold ${atLimit ? 'text-subtle' : 'text-accent'}`}
              data-testid="sub-create"
            >
              <Plus className="h-4 w-4" /> Create
            </button>
          )}
        </div>
      </div>

      {subs === null ? (
        <div className="flex gap-3 overflow-hidden px-4 pt-2" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-[148px] w-[132px] shrink-0 rounded-card" />
          ))}
        </div>
      ) : error ? (
        <div className="mx-4 mt-2 flex items-center justify-between gap-3 rounded-card bg-[#fdecec] p-3 text-sm text-error" role="alert">
          <span>{error}</span>
          <Button size="sm" variant="outline" onClick={() => setRetry((r) => r + 1)}>Retry</Button>
        </div>
      ) : subs.length === 0 ? (
        <div className="mx-4 mt-2 flex flex-col items-center rounded-card bg-surface px-6 py-5 text-center" data-testid="sub-empty">
          <SubEmptyArt size={110} />
          <p className="mt-2 text-[15px] font-bold text-ink">No sub-communities yet</p>
          <p className="mt-1 max-w-[260px] text-xs leading-snug text-muted">
            {canCreate
              ? 'Make smaller groups inside your community: an offers club, your regulars, or a staff room.'
              : `When ${community.name} creates smaller groups, you'll find them here.`}
          </p>
          {canCreate && (
            <Button className="mt-3" size="md" variant="accent" icon={<Plus className="h-4 w-4" />} onClick={() => openSub({ view: 'create', parentId: community.id })} data-testid="sub-create-empty">
              Create a sub-community
            </Button>
          )}
        </div>
      ) : (
        <div className="no-scrollbar flex snap-x gap-3 overflow-x-auto px-4 pb-1 pt-2" data-testid="sub-cards">
          {subs.map((s) => {
            const st = statusOf[s.id];
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => openSub({ view: 'page', subId: s.id, parentId: community.id })}
                className="press-soft flex w-[132px] shrink-0 snap-start flex-col items-start rounded-card bg-surface p-3 text-left"
                data-testid="sub-card"
                data-name={s.name}
              >
                <SubLogo sub={s} parentLogo={community.logoUrl} size={52} />
                <span className="mt-2 flex w-full items-center gap-1">
                  <span className="truncate text-sm font-semibold text-ink">{s.name}</span>
                  {s.type === 'private' && <LockBadge />}
                </span>
                <span className="mt-0.5 flex items-center gap-1 text-xs text-muted">
                  <Users className="h-3 w-3" /> {plural(s.memberCount || 0, 'member')}
                </span>
                <span
                  className={`mt-2 inline-flex h-6 items-center rounded-full px-2.5 text-[11px] font-semibold ${
                    st === 'active' ? 'bg-white text-ink' : st === 'invited' ? 'bg-accent text-white' : st === 'requested' ? 'bg-white text-muted' : 'bg-navy text-white'
                  }`}
                >
                  {st === 'active' ? 'Joined' : st === 'invited' ? 'Invited' : st === 'requested' ? 'Requested' : s.type === 'public' ? 'Join' : 'View'}
                </span>
              </button>
            );
          })}
          {canCreate && !atLimit && (
            <button
              type="button"
              onClick={() => openSub({ view: 'create', parentId: community.id })}
              className="press-soft flex w-[110px] shrink-0 flex-col items-center justify-center gap-2 rounded-card border-2 border-dashed border-divider p-3 text-sm font-semibold text-muted"
              aria-label="Create sub-community"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-accent-soft text-accent">
                <Plus className="h-5 w-5" />
              </span>
              New
            </button>
          )}
        </div>
      )}

      {isOwner && <CreatorPermissionsSheet open={permOpen} onClose={() => setPermOpen(false)} community={community} />}
    </section>
  );
};

/** Owner: choose which managers may create sub-communities. */
const CreatorPermissionsSheet: React.FC<{ open: boolean; onClose: () => void; community: Community & { subCommunityCreatorIds?: string[] } }> = ({ open, onClose, community }) => {
  const [members, setMembers] = useState<CommunityMember[] | null>(null);
  const [allowed, setAllowed] = useState<string[]>(community.subCommunityCreatorIds || []);
  useEffect(() => setAllowed(community.subCommunityCreatorIds || []), [community.subCommunityCreatorIds]);
  useEffect(() => {
    if (!open) return;
    return subscribeMembers(community.id, setMembers, () => setMembers([]));
  }, [open, community.id]);
  const managers = (members || []).filter((m) => (community.managerIds || []).includes(m.uid));
  return (
    <BottomSheet open={open} onClose={onClose} title="Who can create sub-communities" testId="sub-perm-sheet">
      <div className="space-y-1 px-4 pb-4">
        <p className="pb-2 text-sm text-muted">You (the owner) can always create them. Turn this on for managers you trust.</p>
        {members === null ? (
          <Skeleton className="h-14 w-full rounded-card" />
        ) : managers.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted">No managers yet. Make someone a manager in Members first.</p>
        ) : (
          managers.map((m) => (
            <div key={m.uid} className="flex items-center gap-3 rounded-2xl px-1 py-2">
              <Avatar src={m.avatar} name={m.name} size={40} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink">{m.name}</p>
                <p className="truncate text-xs text-muted">@{m.username}</p>
              </div>
              <Switch
                checked={allowed.includes(m.uid)}
                label={`Allow ${m.name} to create sub-communities`}
                testId={`perm-${m.uid}`}
                onChange={async (v) => {
                  const prev = allowed;
                  const next = v ? [...prev, m.uid] : prev.filter((x) => x !== m.uid);
                  setAllowed(next);
                  try {
                    await setSubCreatorPermission(community.id, m.uid, v, prev);
                    toast(v ? `${m.name} can create sub-communities` : `${m.name} can no longer create them`, 'success');
                  } catch (e) {
                    setAllowed(prev);
                    toast(errText(e), 'error');
                  }
                }}
              />
            </div>
          ))
        )}
        <Button full variant="secondary" className="mt-2" onClick={onClose} icon={<ChevronRight className="h-4 w-4" />}>Done</Button>
      </div>
    </BottomSheet>
  );
};

export default SubCommunitiesSection;
