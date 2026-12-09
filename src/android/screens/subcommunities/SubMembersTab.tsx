import React, { useMemo, useState } from 'react';
import { MoreVertical, UserPlus, Shield, ShieldOff, VolumeX, Volume2, UserX, Check, X, Users } from 'lucide-react';
import type { Community, CommunityMember } from '../../../types/bizmunity';
import type { SubCommunity, SubMember } from '../../../types/subCommunity';
import {
  removeSubMember, muteSubMember, setSubRole, approveJoinRequest, rejectJoinRequest, cancelInvite, isChatMuted, tsMillis, Me,
} from '../../../firebase/subCommunityService';
import { ActionSheet, Avatar, Button, EmptyState, Skeleton, toast, confirmDialog } from '../../ds';
import { ModerationFlow, ModFlowCustom } from '../../components/ModerationFlow';
import { RoleBadge, errText } from './SubBits';
import { openSub } from './subNav';

const ROLE_ORDER = { owner: 0, manager: 1, member: 2 } as const;

/** Members with roles; owner/managers remove, mute and (owner) promote, reusing the moderation flow. */
export const SubMembersTab: React.FC<{
  sub: SubCommunity;
  parent: Community;
  me: Me;
  members: SubMember[] | null;
  isAdmin: boolean;
  isOwner: boolean;
  onOpenProfile?: (uid: string) => void;
}> = ({ sub, parent, me, members, isAdmin, isOwner, onOpenProfile }) => {
  const [menu, setMenu] = useState<SubMember | null>(null);
  const [flow, setFlow] = useState<{ m: SubMember; kind: 'remove' | 'mute' } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const active = useMemo(
    () => (members || []).filter((m) => m.status === 'active').sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || (a.name || '').localeCompare(b.name || '')),
    [members],
  );
  const requests = (members || []).filter((m) => m.status === 'requested');
  const invited = (members || []).filter((m) => m.status === 'invited');
  const myRole = active.find((m) => m.uid === me.uid)?.role;
  const canManage = (m: SubMember) => m.uid !== me.uid && ((isOwner && m.role !== 'owner') || (isAdmin && m.role === 'member'));

  const run = async (uid: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(uid);
    try {
      await fn();
      toast(ok, 'success');
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const custom = (m: SubMember, kind: 'remove' | 'mute'): ModFlowCustom =>
    kind === 'remove'
      ? {
          title: 'Remove member',
          danger: true,
          durations: false,
          contextLine: `${m.role === 'manager' ? 'Manager' : 'Member'} of ${sub.name}`,
          warnings: [
            <>{m.name} is removed from {sub.name} and loses access to its chat, announcements and offers.</>,
            <>They stay a member of {parent.name}. You can invite them again later.</>,
            <>Their old messages stay in the chat.</>,
          ],
          actionLabel: () => `Remove from ${sub.name}`,
          onSubmit: async (r) => {
            await removeSubMember(sub, me, m, r.text);
            return `${m.name} was removed from ${sub.name}.`;
          },
        }
      : {
          title: 'Mute in chat',
          danger: false,
          durations: true,
          contextLine: `${m.role === 'manager' ? 'Manager' : 'Member'} of ${sub.name}`,
          warnings: [
            <>{m.name} can still read everything in {sub.name} but can't send chat messages until the mute ends.</>,
            <>You can unmute them early at any time.</>,
          ],
          actionLabel: (d) => `Mute for ${d} day${d > 1 ? 's' : ''}`,
          onSubmit: async (r) => {
            await muteSubMember(sub.id, m, r.days);
            return `${m.name} is muted for ${r.days} day${r.days > 1 ? 's' : ''}.`;
          },
        };

  return (
    <div className="flex-1 space-y-4 overflow-y-auto px-4 pb-8 pt-3" data-testid="sub-members">
      {isAdmin && (
        <Button full variant="secondary" icon={<UserPlus className="h-4 w-4" />} onClick={() => openSub({ view: 'invite', subId: sub.id, parentId: sub.parentCommunityId })} data-testid="sub-members-invite">
          Invite members
        </Button>
      )}

      {isAdmin && requests.length > 0 && (
        <section className="space-y-1" data-testid="sub-requests">
          <h3 className="px-1 text-sm font-bold text-ink">Requests · {requests.length}</h3>
          {requests.map((m) => (
            <div key={m.uid} className="flex items-center gap-3 rounded-2xl bg-accent-soft/60 px-2 py-2">
              <Avatar src={m.avatar} name={m.name} size={40} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink">{m.name}</p>
                <p className="truncate text-xs text-muted">@{m.username} · wants to join</p>
              </div>
              <Button size="sm" variant="primary" loading={busy === m.uid} onClick={() => run(m.uid, () => approveJoinRequest(sub, me, m.uid), `${m.name} joined`)} icon={<Check className="h-4 w-4" />} data-testid="sub-approve">
                Approve
              </Button>
              <button type="button" aria-label="Reject" onClick={() => run(m.uid, () => rejectJoinRequest(sub.id, m.uid), 'Request rejected')} className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-muted">
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </section>
      )}

      <section className="space-y-1">
        <h3 className="px-1 text-sm font-bold text-ink">Members · {active.length}</h3>
        {members === null ? (
          [0, 1, 2].map((i) => <Skeleton key={i} className="h-14 w-full rounded-card" />)
        ) : active.length === 0 ? (
          <EmptyState icon={<Users />} title="No members yet" />
        ) : (
          active.map((m) => {
            const mutedNow = isChatMuted(m);
            return (
              <div key={m.uid} className="flex items-center gap-3 rounded-2xl px-1 py-1.5" data-testid="sub-member-row" data-name={m.name}>
                <button type="button" onClick={() => onOpenProfile?.(m.uid)} className="shrink-0">
                  <Avatar src={m.avatar} name={m.name} size={44} />
                </button>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                    <span className="truncate">{m.uid === me.uid ? `${m.name} (you)` : m.name}</span>
                    <RoleBadge role={m.role} />
                  </p>
                  <p className="truncate text-xs text-muted">
                    @{m.username}
                    {mutedNow && <span className="ml-1 font-semibold text-accent-dark">· muted until {new Date(tsMillis(m.chatMutedUntil)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>}
                  </p>
                </div>
                {isAdmin && canManage(m) && (
                  <button type="button" aria-label={`Manage ${m.name}`} onClick={() => setMenu(m)} className="flex h-10 w-10 items-center justify-center rounded-full text-muted" data-testid="sub-member-menu">
                    <MoreVertical className="h-5 w-5" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </section>

      {isAdmin && invited.length > 0 && (
        <section className="space-y-1">
          <h3 className="px-1 text-sm font-bold text-ink">Invited · {invited.length}</h3>
          {invited.map((m) => (
            <div key={m.uid} className="flex items-center gap-3 rounded-2xl px-1 py-1.5 opacity-80">
              <Avatar src={m.avatar} name={m.name} size={40} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink">{m.name}</p>
                <p className="truncate text-xs text-muted">@{m.username} · invite pending</p>
              </div>
              <Button size="sm" variant="ghost" loading={busy === m.uid} onClick={() => run(m.uid, () => cancelInvite(sub.id, m.uid), 'Invite cancelled')}>
                Cancel
              </Button>
            </div>
          ))}
        </section>
      )}
      {!isAdmin && myRole && <p className="px-1 text-xs text-muted">Only the owner and managers can manage members.</p>}

      <ActionSheet
        open={!!menu}
        onClose={() => setMenu(null)}
        title={menu?.name}
        testId="sub-member-actions"
        actions={
          menu
            ? [
                ...(isOwner
                  ? [
                      menu.role === 'manager'
                        ? { key: 'demote', label: 'Remove as manager', icon: <ShieldOff />, onSelect: () => void run(menu.uid, () => setSubRole(sub.id, menu, 'member'), `${menu.name} is now a member`) }
                        : {
                            key: 'promote',
                            label: 'Make manager',
                            hint: 'Can post announcements and offers, pin, remove and mute members',
                            icon: <Shield />,
                            onSelect: async () => {
                              const target = menu;
                              if (await confirmDialog({ title: `Make ${target.name} a manager?`, description: `They can post announcements and offers, pin messages, and remove or mute members in ${sub.name}.`, confirmLabel: 'Make manager', variant: 'info' })) {
                                void run(target.uid, () => setSubRole(sub.id, target, 'manager'), `${target.name} is now a manager`);
                              }
                            },
                          },
                    ]
                  : []),
                isChatMuted(menu)
                  ? { key: 'unmute', label: 'Unmute in chat', icon: <Volume2 />, onSelect: () => void run(menu.uid, () => muteSubMember(sub.id, menu, null), `${menu.name} can chat again`) }
                  : { key: 'mute', label: 'Mute in chat', hint: '1, 7 or 30 days', icon: <VolumeX />, onSelect: () => setFlow({ m: menu, kind: 'mute' }) },
                { key: 'remove', label: `Remove from ${sub.name}`, danger: true, icon: <UserX />, onSelect: () => setFlow({ m: menu, kind: 'remove' }) },
              ]
            : []
        }
      />
      {flow && (
        <ModerationFlow
          community={{ ...parent, id: sub.id, name: sub.name, rules: undefined } as Community}
          member={{ ...(flow.m as any), points: 0, medal: null } as CommunityMember}
          action={flow.kind === 'remove' ? 'ban' : 'suspend'}
          custom={custom(flow.m, flow.kind)}
          onClose={() => setFlow(null)}
          onDone={(msg) => {
            setFlow(null);
            toast(msg, 'success');
          }}
        />
      )}
    </div>
  );
};
