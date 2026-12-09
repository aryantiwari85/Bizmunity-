import React, { useEffect, useMemo, useState } from 'react';
import { Lock, Users, ShieldAlert, Check, X, Clock, Globe2 } from 'lucide-react';
import type { Community } from '../../../types/bizmunity';
import type { SubCommunity, SubMember } from '../../../types/subCommunity';
import { useAuth } from '../../../context/AuthContext';
import {
  subscribeSub, subscribeMySubMember, subscribeSubMembers, joinPublicSub, acceptSubInvite, declineSubInvite, cancelMyRequest, meFrom, isSubAdminRole,
} from '../../../firebase/subCommunityService';
import { Button, ScreenHeader, Skeleton, Tabs, toast, plural, RowSkeleton } from '../../ds';
import { SubLogo, errText } from './SubBits';
import { SubChat } from './SubChat';
import { SubAnnouncements } from './SubAnnouncements';
import { SubOffers } from './SubOffers';
import { SubMembersTab } from './SubMembersTab';
import { SubSettings } from './SubSettings';
import type { SubTab } from './subNav';

export const SubCommunityPage: React.FC<{
  subId: string;
  parent: Community;
  initialTab?: SubTab;
  onBack: () => void;
  onOpenParent: () => void;
  onOpenProfile?: (uid: string) => void;
}> = ({ subId, parent, initialTab, onBack, onOpenParent, onOpenProfile }) => {
  const { currentUser, userProfile } = useAuth();
  const uid = currentUser?.uid;
  const me = useMemo(() => meFrom(currentUser, userProfile), [currentUser, userProfile]);
  const [sub, setSub] = useState<SubCommunity | null | undefined>(undefined);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [myMember, setMyMember] = useState<SubMember | null | undefined>(undefined);
  const [members, setMembers] = useState<SubMember[] | null>(null);
  const [tab, setTab] = useState<SubTab>(initialTab || 'chat');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSub(undefined);
    setBlocked(null);
    return subscribeSub(subId, (s) => setSub(s), (e) => {
      setBlocked(e?.code === 'permission-denied' ? 'denied' : errText(e, "Couldn't open this sub-community."));
      setSub(null);
    });
  }, [subId]);
  useEffect(() => subscribeMySubMember(subId, uid, setMyMember), [subId, uid]);

  const isMainOwner = !!uid && parent.ownerId === uid;
  const active = myMember?.status === 'active';
  const canRead = active || isMainOwner;
  const isAdmin = isMainOwner || isSubAdminRole(myMember);
  const isOwner = isMainOwner || (active && myMember?.role === 'owner');

  useEffect(() => {
    if (!canRead) {
      setMembers(null);
      return;
    }
    return subscribeSubMembers(subId, setMembers, () => setMembers([]));
  }, [subId, canRead]);
  const avatars = useMemo(() => {
    const a: Record<string, string> = {};
    (members || []).forEach((m) => m.avatar && (a[m.uid] = m.avatar));
    return a;
  }, [members]);

  const act = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast(ok, 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  // ---------- loading / blocked / deleted ----------
  if (sub === undefined || (sub && myMember === undefined)) {
    return (
      <div className="flex flex-1 flex-col bg-white" data-testid="sub-page-loading">
        <ScreenHeader title={<Skeleton className="h-5 w-40 rounded-full" />} onBack={onBack} />
        <RowSkeleton rows={6} />
      </div>
    );
  }
  if (!sub || sub.deleting) {
    const denied = blocked === 'denied';
    return (
      <div className="flex flex-1 flex-col bg-white" data-testid="sub-blocked">
        <ScreenHeader title="Sub-community" onBack={onBack} />
        <div className="flex flex-1 flex-col items-center px-8 pt-14 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-accent-soft text-accent">
            {denied ? <Lock className="h-7 w-7" /> : <ShieldAlert className="h-7 w-7" />}
          </span>
          <p className="mt-4 text-base font-bold text-ink">{denied ? "You can't open this one" : blocked ? 'Something went wrong' : 'This sub-community no longer exists'}</p>
          <p className="mt-1 max-w-[280px] text-sm text-muted">
            {denied
              ? `It's private (invite-only), or it's only for members of ${parent.name}. Join ${parent.name} first, or ask an admin for an invite.`
              : blocked || 'It may have been deleted by its owner.'}
          </p>
          <Button className="mt-5" arrow onClick={onOpenParent} data-testid="sub-blocked-parent">Go to {parent.name}</Button>
        </div>
      </div>
    );
  }

  const header = (
    <ScreenHeader
      onBack={onBack}
      title={
        <span className="flex items-center gap-2.5">
          <SubLogo sub={sub} parentLogo={parent.logoUrl} size={34} />
          <span className="min-w-0">
            <span className="flex items-center gap-1 truncate text-[17px] font-bold leading-tight text-ink">
              <span className="truncate" data-testid="sub-title">{sub.name}</span>
              {sub.type === 'private' && <Lock className="h-3.5 w-3.5 shrink-0 text-muted" aria-label="Private" />}
            </span>
            <span className="block truncate text-xs font-normal text-muted">
              {plural(sub.memberCount || 0, 'member')} · in {parent.name}
            </span>
          </span>
        </span>
      }
    />
  );

  // ---------- not a member yet ----------
  if (!canRead) {
    const st = myMember?.status;
    return (
      <div className="flex flex-1 flex-col overflow-y-auto bg-white" data-testid="sub-join-view">
        {header}
        <div className="px-4 pt-4">
          <div className="flex flex-col items-center rounded-card bg-surface px-6 py-7 text-center">
            <SubLogo sub={sub} parentLogo={parent.logoUrl} size={84} />
            <p className="mt-3 flex items-center gap-1.5 text-lg font-bold text-ink">
              {sub.name} {sub.type === 'private' ? <Lock className="h-4 w-4 text-muted" /> : <Globe2 className="h-4 w-4 text-muted" />}
            </p>
            <p className="mt-0.5 flex items-center gap-1 text-xs text-muted"><Users className="h-3.5 w-3.5" />{plural(sub.memberCount || 0, 'member')}</p>
            {sub.description && <p className="mt-3 whitespace-pre-wrap text-sm text-ink">{sub.description}</p>}
            <div className="mt-5 w-full space-y-2">
              {st === 'invited' ? (
                <>
                  <p className="text-sm font-semibold text-ink">You're invited to join</p>
                  <div className="flex gap-2">
                    <Button full variant="outline" disabled={busy} icon={<X className="h-4 w-4" />} onClick={() => act(() => declineSubInvite(sub.id, uid!), 'Invite declined')} data-testid="sub-decline">Decline</Button>
                    <Button full variant="accent" loading={busy} icon={<Check className="h-4 w-4" />} onClick={() => act(() => acceptSubInvite(sub.id, me!), `Welcome to ${sub.name}!`)} data-testid="sub-accept">Accept</Button>
                  </div>
                </>
              ) : st === 'requested' ? (
                <>
                  <p className="flex items-center justify-center gap-1.5 text-sm font-semibold text-ink"><Clock className="h-4 w-4 text-accent" /> Request sent. The owner will review it.</p>
                  <Button full variant="ghost" disabled={busy} onClick={() => act(() => cancelMyRequest(sub.id, uid!), 'Request cancelled')}>Cancel request</Button>
                </>
              ) : sub.type === 'public' && (st !== 'removed' || myMember?.removedVia === 'parent') ? (
                <Button full size="lg" variant="accent" loading={busy} onClick={() => act(() => joinPublicSub(sub, me!, myMember), `You joined ${sub.name}`)} data-testid="sub-join">
                  Join {sub.name}
                </Button>
              ) : (
                <p className="text-sm text-muted" data-testid="sub-private-note">
                  {st === 'removed' ? 'You were removed from this sub-community. An admin can invite you again.' : 'This sub-community is invite-only. Ask an admin for an invite.'}
                </p>
              )}
            </div>
          </div>
          <p className="mt-3 px-2 text-center text-xs text-muted">Chat, announcements and offers are visible to members only.</p>
        </div>
      </div>
    );
  }

  // ---------- member view ----------
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white" data-testid="sub-page">
      {header}
      <Tabs
        id="sub"
        value={tab}
        onChange={setTab}
        className="shrink-0 [&_button]:text-[13px]"
        tabs={[
          { value: 'chat', label: 'Chat' },
          { value: 'announcements', label: 'News' },
          { value: 'offers', label: 'Offers' },
          { value: 'members', label: 'Members' },
          { value: 'settings', label: 'Settings' },
        ]}
      />
      <div className="flex min-h-0 flex-1 flex-col">
        {tab === 'chat' && me && <SubChat sub={sub} me={me} myMember={myMember || null} isAdmin={isAdmin} avatars={avatars} />}
        {tab === 'announcements' && me && <SubAnnouncements sub={sub} me={me} isAdmin={isAdmin} />}
        {tab === 'offers' && me && <SubOffers sub={sub} me={me} isAdmin={isAdmin} />}
        {tab === 'members' && me && <SubMembersTab sub={sub} parent={parent} me={me} members={members} isAdmin={isAdmin} isOwner={isOwner} onOpenProfile={onOpenProfile} />}
        {tab === 'settings' && me && (
          <SubSettings sub={sub} parent={parent} me={me} myMember={myMember || null} isAdmin={isAdmin} isOwner={isOwner} onLeft={() => setTab('chat')} onDeleted={onOpenParent} />
        )}
      </div>
    </div>
  );
};
