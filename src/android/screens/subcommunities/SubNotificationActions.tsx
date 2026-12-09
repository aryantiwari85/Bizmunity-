import React, { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import type { SubMember } from '../../../types/subCommunity';
import { SUB_NOTIFICATION_TYPES } from '../../../types/subCommunity';
import { acceptSubInvite, declineSubInvite, approveJoinRequest, rejectJoinRequest, subscribeMySubMember, getSubOnce, meFrom } from '../../../firebase/subCommunityService';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../../../firebase/config';
import { Button, toast } from '../../ds';
import { errText } from './SubBits';
import { openSub } from './subNav';

type N = { id: string; type: string; data?: Record<string, any>; actorName?: string };

export const isSubNotification = (n: { type: string }) => (SUB_NOTIFICATION_TYPES as string[]).includes(n.type);

/** Tap on a sub-community notification: open that sub-community (announcements / offers tab when relevant). */
export function openSubNotification(n: N) {
  const d = n.data || {};
  if (!d.subId || !d.parentCommunityId) return;
  openSub({
    view: 'page',
    subId: d.subId,
    parentId: d.parentCommunityId,
    tab: n.type === 'sub_announcement' ? 'announcements' : n.type === 'sub_offer' ? 'offers' : n.type === 'sub_join_request' ? 'members' : 'chat',
  });
}

/** Accept / Decline (invite) and Approve / Reject (join request) right inside the notification row. */
export const SubNotificationActions: React.FC<{ n: N }> = ({ n }) => {
  const { currentUser, userProfile } = useAuth();
  const uid = currentUser?.uid;
  const subId = n.data?.subId as string | undefined;
  const requesterId = n.data?.requesterId as string | undefined;
  const [mine, setMine] = useState<SubMember | null | undefined>(undefined);
  const [req, setReq] = useState<SubMember | null | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (n.type !== 'sub_invite' || !subId) return;
    return subscribeMySubMember(subId, uid, setMine);
  }, [n.type, subId, uid]);
  useEffect(() => {
    if (n.type !== 'sub_join_request' || !subId || !requesterId) return;
    return onSnapshot(
      doc(db, 'subCommunities', subId, 'subMembers', requesterId),
      (d) => setReq(d.exists() ? (d.data() as SubMember) : null),
      () => setReq(null),
    );
  }, [n.type, subId, requesterId]);

  if (!subId || (n.type !== 'sub_invite' && n.type !== 'sub_join_request')) return null;
  const me = meFrom(currentUser, userProfile);
  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try {
      await fn();
      toast(ok, 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusy(null);
    }
  };
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  const name = n.data?.subName || 'the sub-community';

  if (n.type === 'sub_invite') {
    if (mine === undefined) return <div className="mt-2 h-9" />;
    if (!mine || mine.status !== 'invited') {
      return (
        <p className="mt-1.5 text-xs font-semibold text-muted" data-testid="sub-notif-state">
          {mine?.status === 'active' ? '✓ Joined' : 'Invite no longer open'}
        </p>
      );
    }
    return (
      <div className="mt-2 flex gap-2" onClick={stop} data-testid="sub-notif-actions">
        <Button size="sm" variant="accent" loading={busy === 'a'} disabled={!!busy} icon={<Check className="h-4 w-4" />} data-testid="sub-notif-accept"
          onClick={() => run('a', () => acceptSubInvite(subId, me!), `You joined ${name}`).then(() => openSubNotification(n))}>
          Accept
        </Button>
        <Button size="sm" variant="outline" loading={busy === 'd'} disabled={!!busy} icon={<X className="h-4 w-4" />} data-testid="sub-notif-decline"
          onClick={() => run('d', () => declineSubInvite(subId, uid!), 'Invite declined')}>
          Decline
        </Button>
      </div>
    );
  }
  // join request (owner / managers)
  if (req === undefined) return <div className="mt-2 h-9" />;
  if (!req || req.status !== 'requested') {
    return (
      <p className="mt-1.5 text-xs font-semibold text-muted" data-testid="sub-notif-state">
        {req?.status === 'active' ? '✓ Approved' : 'Request handled'}
      </p>
    );
  }
  return (
    <div className="mt-2 flex gap-2" onClick={stop} data-testid="sub-notif-actions">
      <Button size="sm" variant="primary" loading={busy === 'a'} disabled={!!busy} icon={<Check className="h-4 w-4" />} data-testid="sub-notif-approve"
        onClick={() =>
          run('a', async () => {
            const sub = await getSubOnce(subId);
            if (!sub) throw new Error('That sub-community no longer exists.');
            await approveJoinRequest(sub, me!, requesterId!);
          }, `${n.actorName || 'They'} joined ${name}`)
        }>
        Approve
      </Button>
      <Button size="sm" variant="outline" loading={busy === 'r'} disabled={!!busy} icon={<X className="h-4 w-4" />} data-testid="sub-notif-reject"
        onClick={() => run('r', () => rejectJoinRequest(subId, requesterId!), 'Request rejected')}>
        Reject
      </Button>
    </div>
  );
};
