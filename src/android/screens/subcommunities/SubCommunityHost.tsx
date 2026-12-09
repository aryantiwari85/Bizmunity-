import React, { useEffect, useMemo, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { KeyRound, Lock } from 'lucide-react';
import { db } from '../../../firebase/config';
import type { Community, CommunityMember } from '../../../types/bizmunity';
import type { SubCommunity, SubInviteCode, SubMember } from '../../../types/subCommunity';
import { useAuth } from '../../../context/AuthContext';
import { subscribeMyMember, isCurrentMember } from '../../../firebase/communityService';
import { lookupInviteCode, requestToJoinByCode, subscribeSub, subscribeMySubMember, meFrom } from '../../../firebase/subCommunityService';
import { Button, ScreenHeader, RowSkeleton, toast } from '../../ds';
import { CreateSubCommunity } from './CreateSubCommunity';
import { InviteMembers } from './InviteMembers';
import { SubCommunityPage } from './SubCommunityPage';
import { SubLogo, errText } from './SubBits';
import type { SubNav } from './subNav';

/** Loads the main community (from the in-memory list, else Firestore). */
function useParent(parentId: string | undefined, communities: Community[]) {
  const fromList = parentId ? communities.find((c) => c.id === parentId) : undefined;
  const [fetched, setFetched] = useState<Community | null | undefined>(undefined);
  useEffect(() => {
    if (!parentId || fromList) return;
    let alive = true;
    getDoc(doc(db, 'communities', parentId))
      .then((d) => alive && setFetched(d.exists() ? ({ id: d.id, ...(d.data() as any) } as Community) : null))
      .catch(() => alive && setFetched(null));
    return () => {
      alive = false;
    };
  }, [parentId, !!fromList]); // eslint-disable-line react-hooks/exhaustive-deps
  return fromList || fetched;
}

/**
 * v3.5.0 the "sub-community" screen: create, invite step, the sub-community page, and the
 * invite-link / QR landing ("Request to join"). AndroidApp keeps the little navigation stack.
 */
export const SubCommunityHost: React.FC<{
  nav: SubNav;
  communities: Community[];
  onBack: () => void;
  onReplace: (n: SubNav) => void;
  onOpenCommunity: (c: Community) => void;
  onOpenProfile?: (uid: string) => void;
}> = ({ nav, communities, onBack, onReplace, onOpenCommunity, onOpenProfile }) => {
  if (nav.view === 'code') return <JoinByCode code={nav.code} communities={communities} onBack={onBack} onReplace={onReplace} onOpenCommunity={onOpenCommunity} />;
  return <WithParent nav={nav} communities={communities} onBack={onBack} onReplace={onReplace} onOpenCommunity={onOpenCommunity} onOpenProfile={onOpenProfile} />;
};

const WithParent: React.FC<{
  nav: Exclude<SubNav, { view: 'code' }>;
  communities: Community[];
  onBack: () => void;
  onReplace: (n: SubNav) => void;
  onOpenCommunity: (c: Community) => void;
  onOpenProfile?: (uid: string) => void;
}> = ({ nav, communities, onBack, onReplace, onOpenCommunity, onOpenProfile }) => {
  const parent = useParent(nav.parentId, communities);
  if (parent === undefined) {
    return (
      <div className="flex flex-1 flex-col bg-white">
        <ScreenHeader title="Loading…" onBack={onBack} />
        <RowSkeleton rows={6} />
      </div>
    );
  }
  if (parent === null) {
    return (
      <div className="flex flex-1 flex-col bg-white" data-testid="sub-blocked">
        <ScreenHeader title="Not found" onBack={onBack} />
        <p className="px-8 pt-16 text-center text-sm text-muted">This community no longer exists.</p>
      </div>
    );
  }
  if (nav.view === 'create') {
    return (
      <CreateSubCommunity
        parent={parent}
        onBack={onBack}
        onCreated={(s) =>
          onReplace(s.type === 'private' ? { view: 'invite', subId: s.id, parentId: parent.id, fromCreate: true } : { view: 'page', subId: s.id, parentId: parent.id })
        }
      />
    );
  }
  if (nav.view === 'invite') {
    return <InviteLoader nav={nav} parent={parent} onBack={nav.fromCreate ? () => onReplace({ view: 'page', subId: nav.subId, parentId: parent.id }) : onBack} onDone={() => (nav.fromCreate ? onReplace({ view: 'page', subId: nav.subId, parentId: parent.id }) : onBack())} />;
  }
  return <SubCommunityPage key={nav.subId} subId={nav.subId} parent={parent} initialTab={nav.tab} onBack={onBack} onOpenParent={() => onOpenCommunity(parent)} onOpenProfile={onOpenProfile} />;
};

const InviteLoader: React.FC<{ nav: { subId: string; fromCreate?: boolean }; parent: Community; onBack: () => void; onDone: () => void }> = ({ nav, parent, onBack, onDone }) => {
  const [sub, setSub] = useState<SubCommunity | null | undefined>(undefined);
  useEffect(() => subscribeSub(nav.subId, setSub, () => setSub(null)), [nav.subId]);
  if (sub === undefined) return <div className="flex flex-1 flex-col bg-white"><ScreenHeader title="Invite members" onBack={onBack} /><RowSkeleton rows={6} /></div>;
  if (sub === null) return <div className="flex flex-1 flex-col bg-white"><ScreenHeader title="Invite members" onBack={onBack} /><p className="px-8 pt-16 text-center text-sm text-muted">This sub-community isn't available.</p></div>;
  return <InviteMembers sub={sub} parent={parent} fromCreate={nav.fromCreate} onBack={onBack} onDone={onDone} />;
};

/** Invite link / QR landing: look the code up, then "Request to join" (the owner approves). */
const JoinByCode: React.FC<{ code: string; communities: Community[]; onBack: () => void; onReplace: (n: SubNav) => void; onOpenCommunity: (c: Community) => void }> = ({
  code,
  communities,
  onBack,
  onReplace,
  onOpenCommunity,
}) => {
  const { currentUser, userProfile } = useAuth();
  const uid = currentUser?.uid;
  const [info, setInfo] = useState<(SubInviteCode & { code: string }) | null | undefined>(undefined);
  const [parentMember, setParentMember] = useState<CommunityMember | null | undefined>(undefined);
  const [mySub, setMySub] = useState<SubMember | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    lookupInviteCode(code).then(setInfo).catch(() => setInfo(null));
  }, [code]);
  const parent = useParent(info?.parentCommunityId, communities);
  useEffect(() => {
    if (!info) return;
    return subscribeMyMember(info.parentCommunityId, uid || '', setParentMember);
  }, [info?.parentCommunityId, uid]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!info) return;
    return subscribeMySubMember(info.subId, uid, setMySub);
  }, [info?.subId, uid]); // eslint-disable-line react-hooks/exhaustive-deps

  const inParent = !!parent && (parent.ownerId === uid || isCurrentMember(parentMember));
  const st = mySub?.status;
  useEffect(() => {
    if (info && st === 'active') onReplace({ view: 'page', subId: info.subId, parentId: info.parentCommunityId });
  }, [st, info]); // eslint-disable-line react-hooks/exhaustive-deps

  const request = async () => {
    const me = meFrom(currentUser, userProfile);
    if (!me || !info) return;
    setBusy(true);
    try {
      await requestToJoinByCode(info, me);
      toast('Request sent. The owner will review it.', 'success');
    } catch (e) {
      toast(errText(e, "Couldn't send the request."), 'error');
    } finally {
      setBusy(false);
    }
  };

  const loading = info === undefined || (info && (parent === undefined || parentMember === undefined || mySub === undefined));
  return (
    <div className="flex flex-1 flex-col bg-white" data-testid="sub-code-screen">
      <ScreenHeader title="Invite" onBack={onBack} />
      {loading ? (
        <RowSkeleton rows={4} />
      ) : !info || !parent ? (
        <div className="flex flex-col items-center px-8 pt-16 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-accent-soft text-accent"><KeyRound className="h-7 w-7" /></span>
          <p className="mt-4 text-base font-bold text-ink">This invite link isn't valid</p>
          <p className="mt-1 max-w-[280px] text-sm text-muted">It may have been replaced with a new one. Ask the owner for a fresh link.</p>
        </div>
      ) : (
        <div className="px-4 pt-4">
          <div className="flex flex-col items-center rounded-card bg-surface px-6 py-7 text-center">
            <SubLogo sub={{ name: info.subName, logoUrl: null }} parentLogo={parent.logoUrl} size={80} />
            <p className="mt-3 flex items-center gap-1.5 text-lg font-bold text-ink">{info.subName} <Lock className="h-4 w-4 text-muted" /></p>
            <p className="text-xs text-muted">Private sub-community of {parent.name}</p>
            <div className="mt-5 w-full">
              {!inParent ? (
                <>
                  <p className="mb-3 text-sm text-muted">Join {parent.name} first, then open this link again to ask to join.</p>
                  <Button full arrow onClick={() => onOpenCommunity(parent)} data-testid="sub-code-parent">Go to {parent.name}</Button>
                </>
              ) : st === 'requested' ? (
                <p className="text-sm font-semibold text-ink" data-testid="sub-code-requested">Request sent. You'll get a notification when the owner approves it.</p>
              ) : st === 'invited' ? (
                <Button full variant="accent" arrow onClick={() => onReplace({ view: 'page', subId: info.subId, parentId: info.parentCommunityId })}>You're invited, open it</Button>
              ) : st === 'removed' && mySub?.removedVia !== 'parent' ? (
                <p className="text-sm text-muted">You were removed from this sub-community. An admin can invite you again.</p>
              ) : (
                <Button full size="lg" variant="accent" loading={busy} onClick={() => void request()} data-testid="sub-code-request">Request to join</Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SubCommunityHost;
