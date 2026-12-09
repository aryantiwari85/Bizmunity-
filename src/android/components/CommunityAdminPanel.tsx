import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { AnimatePresence, m as M } from 'motion/react';
import {
  Link2, Copy, Check, RefreshCw, Ban, Clock, UserX, Shield, ShieldOff, Search, UserPlus, ScrollText, QrCode as QrIcon,
  MoreVertical, Loader2, Users, Share2, X, CheckCircle2, ChevronRight, UserCheck,
} from 'lucide-react';
import { collection, getDocs, limit, orderBy, query, where, endAt, startAt } from 'firebase/firestore';
import { db } from '../../firebase/config';
import { useAuth } from '../../context/AuthContext';
import { Community, CommunityMember, CommunityInvite, JoinRequest, ModerationLogEntry, UserProfile } from '../../types/bizmunity';
import {
  subscribeMembers, subscribeInvites, subscribeJoinRequests, subscribeModerationLog, createInvite, revokeInvite,
  respondJoinRequest, setManager, inviteUser, moderateMember, inviteLinkFor, memberEffectiveStatus,
} from '../../firebase/communityService';
import { MedalBadge, ErrorBanner, SkeletonRows, ConfirmDialog, Sheet } from './ui';
import { Avatar, Button, Chip, ChipRail, Input, listItem, EASE } from '../ds';
import { ModerationFlow, ModAction, MOD_REASONS } from './ModerationFlow';
import { toast } from '../ds/Toast';
import { ReasonSheet } from '../ds/Sheets';

const EXPIRY = [
  { label: 'Never', hours: null },
  { label: '24 hours', hours: 24 },
  { label: '7 days', hours: 168 },
  { label: '30 days', hours: 720 },
];
const MAX_USES = [
  { label: 'Unlimited', value: null },
  { label: '1 use', value: 1 },
  { label: '10 uses', value: 10 },
  { label: '50 uses', value: 50 },
  { label: '100 uses', value: 100 },
];

const ms = (v: any) => (v?.toMillis ? v.toMillis() : typeof v === 'number' ? v : v?.seconds ? v.seconds * 1000 : 0);
const fmtDate = (v: any) => (ms(v) ? new Date(ms(v)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

function inviteState(inv: CommunityInvite): { label: string; usable: boolean } {
  if (inv.revoked) return { label: 'Revoked', usable: false };
  if (inv.expiresAt && ms(inv.expiresAt) <= Date.now()) return { label: 'Expired', usable: false };
  if (inv.maxUses != null && inv.usesCount >= inv.maxUses) return { label: 'Used up', usable: false };
  return { label: 'Active', usable: true };
}

const CommunityAdminPanel: React.FC<{ community: Community; onOpenProfile?: (uid: string) => void }> = ({ community, onOpenProfile }) => {
  const { currentUser } = useAuth();
  const isOwner = currentUser?.uid === community.ownerId;
  const [members, setMembers] = useState<CommunityMember[] | null>(null);
  const [invites, setInvites] = useState<CommunityInvite[]>([]);
  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [log, setLog] = useState<ModerationLogEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [expiry, setExpiry] = useState<number | null>(168);
  const [maxUses, setMaxUses] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [qrFor, setQrFor] = useState<{ code: string; url: string } | null>(null);
  const [memberSearch, setMemberSearch] = useState('');
  const [menuFor, setMenuFor] = useState<CommunityMember | null>(null);
  const [flow, setFlow] = useState<{ action: ModAction; member: CommunityMember } | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'kick' | 'unsuspend' | 'make' | 'unmake'; member: CommunityMember } | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [userQuery, setUserQuery] = useState('');
  const [userResults, setUserResults] = useState<UserProfile[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => subscribeMembers(community.id, setMembers, (e) => setError(e?.message)), [community.id]);
  useEffect(() => subscribeInvites(community.id, setInvites), [community.id]);
  useEffect(() => subscribeJoinRequests(community.id, setRequests), [community.id]);
  useEffect(() => (isOwner ? subscribeModerationLog(community.id, setLog) : undefined), [community.id, isOwner]);

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    const list = [...(members || [])].sort((a, b) => {
      const r = (m: CommunityMember) => (m.uid === community.ownerId ? 0 : m.role === 'manager' ? 1 : 2);
      return r(a) - r(b) || (b.points || 0) - (a.points || 0);
    });
    if (!q) return list;
    return list.filter((m) => (m.name || '').toLowerCase().includes(q) || (m.username || '').toLowerCase().includes(q));
  }, [members, memberSearch, community.ownerId]);

  const doCreate = async (revokeExisting = false) => {
    setCreating(true);
    setError(null);
    try {
      const res = await createInvite({ communityId: community.id, expiresInHours: expiry, maxUses, revokeExisting });
      setNotice(revokeExisting ? `New code ${res.code} created; older links/codes were revoked.` : `Invite code ${res.code} created.`);
    } catch (e: any) {
      setError(e?.message || 'Could not create the invite.');
    } finally {
      setCreating(false);
    }
  };

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      /* clipboard may be blocked */
    }
    setCopied(key);
    setTimeout(() => setCopied(null), 1500);
  };

  const share = async (inv: CommunityInvite) => {
    const url = inviteLinkFor(inv.code);
    const text = `Join ${community.name} on Bizmunity: ${url} (code ${inv.code})`;
    if (navigator.share) await navigator.share({ title: community.name, text, url }).catch(() => {});
    else copy(text, inv.id);
  };

  const showQr = async (inv: CommunityInvite) => {
    const payload = JSON.stringify({ type: 'invite', communityId: community.id, name: community.name, code: inv.code, timestamp: Date.now() });
    const url = await QRCode.toDataURL(payload, { width: 480, margin: 2, color: { dark: '#0A1C3E', light: '#FFFFFF' }, errorCorrectionLevel: 'M' });
    setQrFor({ code: inv.code, url });
  };

  const runConfirm = async () => {
    if (!confirm) return;
    const { kind, member } = confirm;
    setConfirm(null);
    setBusy(member.uid);
    setError(null);
    try {
      if (kind === 'kick') await moderateMember({ communityId: community.id, uid: member.uid, action: 'kick' });
      if (kind === 'unsuspend') await moderateMember({ communityId: community.id, uid: member.uid, action: 'unsuspend' });
      if (kind === 'make') await setManager({ communityId: community.id, uid: member.uid, make: true });
      if (kind === 'unmake') await setManager({ communityId: community.id, uid: member.uid, make: false });
      setNotice(
        kind === 'kick' ? `${member.name} was removed.` : kind === 'unsuspend' ? `${member.name}'s suspension was lifted.` : kind === 'make' ? `${member.name} is now a manager.` : `${member.name} is no longer a manager.`
      );
    } catch (e: any) {
      setError(e?.message || 'Action failed.');
    } finally {
      setBusy(null);
    }
  };

  const searchUsers = async (q: string) => {
    setUserQuery(q);
    const term = q.trim().toLowerCase().replace(/^@/, '');
    if (term.length < 2) return setUserResults([]);
    try {
      const snap = await getDocs(query(collection(db, 'users'), orderBy('username'), startAt(term), endAt(term + '\uf8ff'), limit(10)));
      const memberIds = new Set((members || []).map((m) => m.uid));
      setUserResults(snap.docs.map((d) => ({ id: d.id, uid: d.id, ...(d.data() as any) })).filter((u) => !memberIds.has(u.uid)));
    } catch {
      setUserResults([]);
    }
  };

  const sendDirectInvite = async (u: UserProfile) => {
    setBusy(u.uid);
    try {
      await inviteUser({ communityId: community.id, uid: u.uid });
      setNotice(`Invite sent to ${u.name} (notification + chat message).`);
      setInviteOpen(false);
    } catch (e: any) {
      setError(e?.message || 'Could not send the invite.');
    } finally {
      setBusy(null);
    }
  };

  const roleChip = (m: CommunityMember) =>
    m.uid === community.ownerId ? (
      <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold leading-4 text-white">Owner</span>
    ) : m.role === 'manager' ? (
      <span className="shrink-0 rounded-full bg-navy px-2 py-0.5 text-[10px] font-semibold leading-4 text-white">Manager</span>
    ) : null;

  const canActOn = (m: CommunityMember) => m.uid !== currentUser?.uid && m.uid !== community.ownerId && (isOwner || m.role !== 'manager');

  const sectionCls = 'rounded-card bg-surface p-4';
  const sectionTitle = (icon: React.ReactNode, text: React.ReactNode, right?: React.ReactNode) => (
    <div className="flex min-h-9 items-center justify-between gap-2">
      <h4 className="flex min-w-0 items-center gap-2 text-base font-bold text-ink">
        <span className="shrink-0 text-accent [&>svg]:h-[18px] [&>svg]:w-[18px]">{icon}</span>
        <span className="truncate">{text}</span>
      </h4>
      {right}
    </div>
  );
  const sheetRow = 'press-soft flex min-h-[52px] w-full items-center gap-3 rounded-2xl px-3 text-left text-[15px] font-medium';

  return (
    <div className="space-y-4" data-testid="admin-panel">
      <ErrorBanner message={error} onClose={() => setError(null)} />
      <AnimatePresence initial={false}>
        {notice && (
          <M.div
            key="notice"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="flex items-start gap-2.5 rounded-input bg-[#e8f6ee] px-4 py-3 text-sm font-medium text-success"
            data-testid="admin-notice"
            role="status"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1 break-words">{notice}</span>
            <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss" className="-my-2 -mr-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-full">
              <X className="h-4 w-4" />
            </button>
          </M.div>
        )}
      </AnimatePresence>

      {/* Invites */}
      <M.section variants={listItem} initial="hidden" animate="show" custom={0} className={`${sectionCls} space-y-3`}>
        {sectionTitle(
          <Link2 />,
          'Invites',
          <button
            type="button"
            onClick={() => setInviteOpen(true)}
            data-testid="invite-user-open"
            className="-mr-1 flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-3 text-sm font-semibold text-ink"
          >
            <UserPlus className="h-4 w-4 text-accent" /> Invite a person
          </button>
        )}
        <div>
          <p className="mb-1.5 text-xs font-medium text-muted">Expires</p>
          <ChipRail>
            <span className="contents" data-testid="invite-expiry">
              {EXPIRY.map((o) => (
                <Chip key={o.label} tone="outline" active={expiry === o.hours} onClick={() => setExpiry(o.hours)}>
                  {o.label}
                </Chip>
              ))}
            </span>
          </ChipRail>
        </div>
        <div>
          <p className="mb-1.5 text-xs font-medium text-muted">Max uses</p>
          <ChipRail>
            <span className="contents" data-testid="invite-max-uses">
              {MAX_USES.map((o) => (
                <Chip key={o.label} tone="outline" active={maxUses === o.value} onClick={() => setMaxUses(o.value)}>
                  {o.label}
                </Chip>
              ))}
            </span>
          </ChipRail>
        </div>
        <div className="flex gap-2 pt-1">
          <Button
            className="flex-1"
            onClick={() => {
              void doCreate(false);
            }}
            loading={creating}
            disabled={creating}
            data-testid="create-invite"
            icon={<Link2 className="h-4 w-4" />}
          >
            Generate invite
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              void doCreate(true);
            }}
            disabled={creating}
            title="Revoke older links and create a new one"
            icon={<RefreshCw className="h-4 w-4" />}
          >
            Regenerate
          </Button>
        </div>
        <div className="space-y-2">
          {invites.length === 0 && <p className="py-1 text-sm text-muted">No invites yet. Generate one to share your community.</p>}
          {invites.map((inv) => {
            const st = inviteState(inv);
            return (
              <div key={inv.id} data-testid="invite-row" className={`rounded-2xl bg-white p-3.5 ${st.usable ? '' : 'opacity-60'}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-lg font-bold tracking-[0.18em] text-ink" data-testid="invite-code">
                    {inv.code}
                  </span>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${st.usable ? 'bg-[#e8f6ee] text-success' : 'bg-surface text-muted'}`}
                  >
                    {st.label}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-muted">
                  {(inv as any).invitedUid ? 'Personal invite · ' : ''}
                  {inv.usesCount}/{inv.maxUses ?? '∞'} uses · {inv.expiresAt ? `expires ${fmtDate(inv.expiresAt)}` : 'never expires'}
                </p>
                {st.usable && (
                  <div className="mt-3 grid grid-cols-4 gap-1.5">
                    <button type="button" onClick={() => copy(inviteLinkFor(inv.code), inv.id)} className="flex h-10 items-center justify-center gap-1 rounded-full bg-surface text-xs font-semibold text-ink">
                      {copied === inv.id ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />} {copied === inv.id ? 'Copied' : 'Link'}
                    </button>
                    <button type="button" onClick={() => share(inv)} className="flex h-10 items-center justify-center gap-1 rounded-full bg-surface text-xs font-semibold text-ink">
                      <Share2 className="h-3.5 w-3.5" /> Share
                    </button>
                    <button type="button" onClick={() => showQr(inv)} className="flex h-10 items-center justify-center gap-1 rounded-full bg-surface text-xs font-semibold text-ink">
                      <QrIcon className="h-3.5 w-3.5" /> QR
                    </button>
                    <button
                      type="button"
                      onClick={() => revokeInvite({ inviteId: inv.id }).catch((e) => setError(e.message))}
                      data-testid="revoke-invite"
                      className="flex h-10 items-center justify-center rounded-full bg-[#fdecec] text-xs font-semibold text-error"
                    >
                      Revoke
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </M.section>

      {/* Join requests */}
      {(community.requireApproval || requests.length > 0) && (
        <M.section variants={listItem} initial="hidden" animate="show" custom={1} className={`${sectionCls} space-y-2`}>
          {sectionTitle(
            <UserCheck />,
            <>
              Join requests{' '}
              {requests.length > 0 && <span className="ml-1 rounded-full bg-accent px-2 py-0.5 align-middle text-[11px] font-bold text-white">{requests.length}</span>}
            </>
          )}
          {requests.length === 0 && <p className="text-sm text-muted">No pending requests.</p>}
          <AnimatePresence initial={false}>
            {requests.map((r) => (
              <M.div
                key={r.id}
                layout="position"
                exit={{ opacity: 0, x: 40, transition: { duration: 0.2, ease: EASE } }}
                className="flex items-center gap-3 rounded-2xl bg-white p-3"
                data-testid="join-request-row"
              >
                <Avatar src={r.avatar} name={r.name} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{r.name}</p>
                  <p className="truncate text-xs text-muted">@{r.username}</p>
                </div>
                <Button
                  size="sm"
                  onClick={() => respondJoinRequest({ communityId: community.id, uid: r.uid, approve: true }).catch((e) => setError(e.message))}
                  data-testid="approve-request"
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => respondJoinRequest({ communityId: community.id, uid: r.uid, approve: false }).catch((e) => setError(e.message))}
                >
                  Decline
                </Button>
              </M.div>
            ))}
          </AnimatePresence>
        </M.section>
      )}

      {/* Members, roles & moderation */}
      <M.section variants={listItem} initial="hidden" animate="show" custom={2} className={`${sectionCls} space-y-3`}>
        {sectionTitle(<Users />, `Members${members ? ` (${members.length})` : ''}`)}
        <Input
          icon={<Search />}
          value={memberSearch}
          onChange={(e) => setMemberSearch(e.target.value)}
          placeholder="Search members"
          data-testid="member-search"
          aria-label="Search members"
          containerClassName="[&_.ds-field]:bg-white [&_.ds-field]:h-12"
        />
        {members === null ? (
          <SkeletonRows rows={3} />
        ) : filteredMembers.length === 0 ? (
          <p className="py-2 text-center text-sm text-muted">No members match "{memberSearch}".</p>
        ) : (
          <div className="divide-y divide-divider overflow-hidden rounded-2xl bg-white">
            {filteredMembers.map((m, i) => {
              const st = memberEffectiveStatus(m);
              return (
                <M.div
                  key={m.uid}
                  variants={listItem}
                  initial="hidden"
                  animate="show"
                  custom={i}
                  data-testid="member-row"
                  data-uid={m.uid}
                  className="flex items-center gap-2 py-1 pl-3 pr-1"
                >
                  <button type="button" onClick={() => onOpenProfile?.(m.uid)} className="press-soft flex min-h-[56px] min-w-0 flex-1 items-center gap-3 text-left">
                    <Avatar src={m.avatar} name={m.name} size={40} />
                    <div className="min-w-0">
                      <p className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-ink">
                        <span className="truncate">{m.name || 'Member'}</span> {roleChip(m)} <MedalBadge medal={m.medal} small />
                      </p>
                      <p className="truncate text-xs text-muted">
                        {(m.points || 0).toLocaleString('en-IN')} pts
                        {st === 'suspended' && <span className="font-semibold text-accent"> · suspended until {fmtDate(m.suspendedUntil)}</span>}
                      </p>
                    </div>
                  </button>
                  {canActOn(m) && (
                    <button
                      type="button"
                      onClick={() => setMenuFor(m)}
                      disabled={busy === m.uid}
                      data-testid="member-actions"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted"
                      aria-label="Member actions"
                    >
                      {busy === m.uid ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreVertical className="h-5 w-5" />}
                    </button>
                  )}
                </M.div>
              );
            })}
          </div>
        )}
      </M.section>

      {/* Moderation log (owner) */}
      {isOwner && (
        <M.section variants={listItem} initial="hidden" animate="show" custom={3} className={`${sectionCls} space-y-2`} data-testid="moderation-log">
          {sectionTitle(<ScrollText />, 'Moderation log')}
          {log.length === 0 && <p className="text-sm text-muted">No moderation actions yet.</p>}
          {log.length > 0 && (
            <div className="divide-y divide-divider overflow-hidden rounded-2xl bg-white">
              {log.map((e) => (
                <div key={e.id} className="px-3.5 py-3 text-sm" data-testid="log-row">
                  <p className="flex flex-wrap items-center gap-x-1.5 font-semibold text-ink">
                    <span>{e.actorName || 'Admin'}</span>
                    <span className="rounded-full bg-accent-soft px-2 py-px text-[10px] font-bold uppercase tracking-wide text-accent">{e.action.replace('_', ' ')}</span>
                    <span className="min-w-0 truncate">{e.targetName || e.targetId}</span>
                  </p>
                  {e.reason && <p className="mt-0.5 text-xs text-muted">Reason: {e.reason}</p>}
                  <p className="mt-0.5 text-xs text-subtle">
                    {e.duration ? `${e.duration} day(s) · ` : ''}
                    {fmtDate(e.createdAt)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </M.section>
      )}

      {/* Member action sheet */}
      <Sheet open={!!menuFor} onClose={() => setMenuFor(null)} title={menuFor?.name || 'Member'} testId="member-action-sheet">
        {menuFor && (
          <div className="space-y-1">
            <div className="mb-2 flex items-center gap-3 rounded-2xl bg-surface p-3">
              <Avatar src={menuFor.avatar} name={menuFor.name} size={40} />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink">@{menuFor.username || menuFor.name}</p>
                <p className="text-xs text-muted">{(menuFor.points || 0).toLocaleString('en-IN')} pts</p>
              </div>
            </div>
            {isOwner && menuFor.role !== 'manager' && (
              <button type="button" onClick={() => { setConfirm({ kind: 'make', member: menuFor }); setMenuFor(null); }} data-testid="action-make-manager" className={`${sheetRow} text-ink`}>
                <Shield className="h-5 w-5 text-accent" /> <span className="flex-1">Make manager</span> <ChevronRight className="h-4 w-4 text-subtle" />
              </button>
            )}
            {isOwner && menuFor.role === 'manager' && (
              <button type="button" onClick={() => { setConfirm({ kind: 'unmake', member: menuFor }); setMenuFor(null); }} data-testid="action-remove-manager" className={`${sheetRow} text-ink`}>
                <ShieldOff className="h-5 w-5 text-muted" /> <span className="flex-1">Remove manager</span> <ChevronRight className="h-4 w-4 text-subtle" />
              </button>
            )}
            <button type="button" onClick={() => { setConfirm({ kind: 'kick', member: menuFor }); setMenuFor(null); }} data-testid="action-kick" className={`${sheetRow} text-ink`}>
              <UserX className="h-5 w-5 text-muted" /> <span className="flex-1">Kick</span> <ChevronRight className="h-4 w-4 text-subtle" />
            </button>
            {memberEffectiveStatus(menuFor) === 'suspended' ? (
              <button type="button" onClick={() => { setConfirm({ kind: 'unsuspend', member: menuFor }); setMenuFor(null); }} className={`${sheetRow} text-ink`}>
                <Clock className="h-5 w-5 text-muted" /> <span className="flex-1">Lift suspension</span> <ChevronRight className="h-4 w-4 text-subtle" />
              </button>
            ) : (
              <button type="button" onClick={() => { setFlow({ action: 'suspend', member: menuFor }); setMenuFor(null); }} data-testid="action-suspend" className={`${sheetRow} text-accent`}>
                <Clock className="h-5 w-5" /> <span className="flex-1">Suspend</span> <ChevronRight className="h-4 w-4 text-subtle" />
              </button>
            )}
            {isOwner && (
              <button type="button" onClick={() => { setFlow({ action: 'ban', member: menuFor }); setMenuFor(null); }} data-testid="action-ban" className={`${sheetRow} text-error`}>
                <Ban className="h-5 w-5" /> <span className="flex-1">Ban</span> <ChevronRight className="h-4 w-4 text-subtle" />
              </button>
            )}
          </div>
        )}
      </Sheet>

      {flow && (
        <ModerationFlow
          community={community}
          member={flow.member}
          action={flow.action}
          onClose={() => setFlow(null)}
          onDone={(msg) => {
            setFlow(null);
            setNotice(msg);
          }}
        />
      )}

      {/* v3.4.0: kick is a warning bottom sheet with preset reason chips + "Other" (the reason is sent with the action) */}
      <ReasonSheet
        open={confirm?.kind === 'kick'}
        onClose={() => setConfirm(null)}
        title={confirm?.kind === 'kick' ? `Kick ${confirm.member.name}?` : 'Kick member'}
        warning={
          (community.type || 'public') === 'private'
            ? 'They will be removed and need a new invite to come back. Their points are kept if they return.'
            : 'They will be removed but can rejoin later. Their points are kept.'
        }
        reasons={MOD_REASONS as unknown as string[]}
        confirmLabel="Kick member"
        variant="danger"
        testId="kick-sheet"
        onConfirm={async (r) => {
          if (!confirm || confirm.kind !== 'kick') return;
          const member = confirm.member;
          setBusy(member.uid);
          setError(null);
          try {
            await moderateMember({ communityId: community.id, uid: member.uid, action: 'kick', reasonPreset: r.preset, reasonText: r.text });
            setConfirm(null);
            setNotice(`${member.name} was removed.`);
          } catch (e: any) {
            toast(e?.message || 'Could not remove the member.', 'error');
            throw e;
          } finally {
            setBusy(null);
          }
        }}
      />

      <ConfirmDialog
        open={!!confirm && confirm.kind !== 'kick'}
        variant={confirm?.kind === 'make' ? 'info' : 'default'}
        title={
          confirm?.kind === 'kick' ? `Kick ${confirm.member.name}?` : confirm?.kind === 'unsuspend' ? 'Lift suspension?' : confirm?.kind === 'make' ? `Make ${confirm?.member.name} a manager?` : 'Remove manager?'
        }
        message={
          confirm?.kind === 'kick'
            ? (community.type || 'public') === 'private'
              ? 'They will be removed and need a new invite to come back. Their points are kept if they return.'
              : 'They will be removed but can rejoin later. Their points are kept.'
            : confirm?.kind === 'make'
              ? 'Managers can kick, suspend and delete posts/comments. They cannot ban, change settings or manage other managers.'
              : confirm?.kind === 'unmake'
                ? 'They will become a regular member.'
                : 'They will be able to post and comment again right away.'
        }
        confirmLabel={confirm?.kind === 'kick' ? 'Kick' : confirm?.kind === 'make' ? 'Make manager' : confirm?.kind === 'unmake' ? 'Remove' : 'Lift'}
        onCancel={() => setConfirm(null)}
        onConfirm={runConfirm}
      />

      <Sheet open={inviteOpen} onClose={() => setInviteOpen(false)} title="Invite a person">
        <div className="space-y-3">
          <Input
            autoFocus
            icon={<Search />}
            value={userQuery}
            onChange={(e) => searchUsers(e.target.value)}
            placeholder="Search by @username"
            data-testid="invite-user-search"
            aria-label="Search by username"
          />
          <div className="divide-y divide-divider">
            {userResults.map((u, i) => (
              <M.div key={u.uid} variants={listItem} initial="hidden" animate="show" custom={i} className="flex items-center gap-3 py-2.5">
                <Avatar src={u.avatar} name={u.name} size={44} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{u.name}</p>
                  <p className="truncate text-xs text-muted">@{u.username}</p>
                </div>
                <Button size="sm" variant="accent" onClick={() => { void sendDirectInvite(u); }} loading={busy === u.uid} disabled={busy === u.uid} data-testid="send-direct-invite">
                  Invite
                </Button>
              </M.div>
            ))}
          </div>
          {userQuery.trim().length >= 2 && userResults.length === 0 && <p className="py-4 text-center text-sm text-muted">No matching people.</p>}
          {userQuery.trim().length < 2 && <p className="py-4 text-center text-sm text-muted">Type at least 2 letters of their username.</p>}
        </div>
      </Sheet>

      <Sheet open={!!qrFor} onClose={() => setQrFor(null)} title="Invite QR code">
        {qrFor && (
          <M.div initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.25, ease: EASE }} className="space-y-3 pb-2 text-center">
            <div className="mx-auto w-fit rounded-card border border-divider bg-white p-3 shadow-float">
              <img src={qrFor.url} alt="Invite QR" className="h-56 w-56" />
            </div>
            <p className="text-xl font-bold tracking-[0.2em] text-ink">{qrFor.code}</p>
            <p className="text-sm text-muted">Scan with Bizmunity's Scan tab to join {community.name}.</p>
          </M.div>
        )}
      </Sheet>
    </div>
  );
};

export default CommunityAdminPanel;
