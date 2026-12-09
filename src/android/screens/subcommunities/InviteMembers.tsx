import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Search, Link2, QrCode as QrIcon, Copy, Share2, Check, UserPlus, RefreshCw } from 'lucide-react';
import { Community, CommunityMember } from '../../../types/bizmunity';
import type { SubCommunity, SubMember } from '../../../types/subCommunity';
import { useAuth } from '../../../context/AuthContext';
import { subscribeMembers } from '../../../firebase/communityService';
import { inviteToSub, approveJoinRequest, meFrom, subInviteLink, subscribeSubMembers, regenerateInviteCode } from '../../../firebase/subCommunityService';
import { Avatar, Button, Input, ScreenHeader, Tabs, Skeleton, toast, EmptyState, confirmDialog } from '../../ds';
import { errText } from './SubBits';

type Mode = 'search' | 'link' | 'qr';

/** Invite step: search members of the main community by name/username, share a link, show a QR. */
export const InviteMembers: React.FC<{ sub: SubCommunity; parent: Community; fromCreate?: boolean; onBack: () => void; onDone: () => void }> = ({
  sub,
  parent,
  fromCreate,
  onBack,
  onDone,
}) => {
  const { currentUser, userProfile } = useAuth();
  const [mode, setMode] = useState<Mode>('search');
  const [q, setQ] = useState('');
  const [members, setMembers] = useState<CommunityMember[] | null>(null);
  const [subMembers, setSubMembers] = useState<SubMember[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  const [code, setCode] = useState(sub.inviteCode || '');
  useEffect(() => setCode(sub.inviteCode || ''), [sub.inviteCode]);
  const link = code ? subInviteLink(code) : '';

  useEffect(() => subscribeMembers(parent.id, setMembers, () => setMembers([])), [parent.id]);
  useEffect(() => subscribeSubMembers(sub.id, setSubMembers), [sub.id]);
  useEffect(() => {
    if (mode !== 'qr' || !link) return;
    QRCode.toDataURL(link, { width: 520, margin: 2, color: { dark: '#0A1C3E', light: '#FFFFFF' }, errorCorrectionLevel: 'M' }).then(setQr).catch(() => setQr(''));
  }, [mode, link]);

  const statusOf = useMemo(() => {
    const m: Record<string, SubMember> = {};
    subMembers.forEach((x) => (m[x.uid] = x));
    return m;
  }, [subMembers]);

  const list = useMemo(() => {
    const t = q.trim().replace(/^@/, '').toLowerCase();
    return (members || [])
      .filter((m) => m.uid !== currentUser?.uid)
      .filter((m) => !t || (m.username || '').toLowerCase().includes(t) || (m.name || '').toLowerCase().includes(t))
      .slice(0, 60);
  }, [members, q, currentUser?.uid]);

  const invite = async (m: CommunityMember) => {
    const me = meFrom(currentUser, userProfile);
    if (!me) return;
    setBusy(m.uid);
    try {
      if (statusOf[m.uid]?.status === 'requested') {
        await approveJoinRequest(sub, me, m.uid);
        toast(`${m.name || '@' + m.username} joined ${sub.name}`, 'success');
        return;
      }
      await inviteToSub(sub, me, { uid: m.uid, name: m.name || m.username || 'Member', username: m.username || '', avatar: (m.avatar || '').length <= 2000 ? m.avatar || '' : '' }, statusOf[m.uid] || null);
      toast(`Invite sent to ${m.name || '@' + m.username}`, 'success');
    } catch (e) {
      toast(errText(e, "Couldn't send the invite."), 'error');
    } finally {
      setBusy(null);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      toast(link, 'info', 5000);
    }
  };
  const share = async () => {
    const text = `Join ${sub.name} on Bizmunity (${parent.name}): ${link}`;
    if (navigator.share) await navigator.share({ title: sub.name, text, url: link }).catch(() => {});
    else void copy();
  };
  const rotate = async () => {
    const ok = await confirmDialog({ title: 'Make a new invite link?', description: 'The current link and QR code stop working. People who already joined stay in.', confirmLabel: 'New link', variant: 'default' });
    if (!ok) return;
    const me = meFrom(currentUser, userProfile);
    if (!me) return;
    try {
      setCode(await regenerateInviteCode(sub, me));
      toast('New invite link ready', 'success');
    } catch (e) {
      toast(errText(e), 'error');
    }
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-white" data-testid="sub-invite-screen">
      <ScreenHeader
        title="Invite members"
        subtitle={fromCreate ? `${sub.name} is ready. Who should be in it?` : sub.name}
        onBack={onBack}
        right={fromCreate ? <Button size="sm" variant="ghost" className="text-accent" onClick={onDone} data-testid="sub-invite-skip">Skip</Button> : undefined}
      />
      <Tabs
        id="sub-invite"
        value={mode}
        onChange={setMode}
        tabs={[
          { value: 'search', label: 'Search', icon: <Search className="h-4 w-4" /> },
          ...(link ? [{ value: 'link' as Mode, label: 'Link', icon: <Link2 className="h-4 w-4" /> }, { value: 'qr' as Mode, label: 'QR code', icon: <QrIcon className="h-4 w-4" /> }] : []),
        ]}
      />
      <div className="flex-1 overflow-y-auto px-4 pb-6 pt-3">
        {mode === 'search' && (
          <div className="space-y-2">
            <Input icon={<Search className="h-4 w-4" />} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or @username" aria-label="Search members" data-testid="sub-invite-search" />
            <p className="px-1 text-xs text-muted">Only members of {parent.name} can be invited.</p>
            {members === null ? (
              <div className="space-y-2 pt-1">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14 w-full rounded-card" />)}</div>
            ) : list.length === 0 ? (
              <EmptyState icon={<UserPlus />} title={q ? 'No one matches that' : 'No other members yet'} text={q ? 'Check the spelling of the username.' : `Invite people to ${parent.name} first.`} />
            ) : (
              list.map((m) => {
                const st = statusOf[m.uid]?.status;
                const done = st === 'active' || st === 'invited';
                return (
                  <div key={m.uid} className="flex items-center gap-3 rounded-2xl px-1 py-1.5" data-testid="sub-invite-row" data-username={m.username}>
                    <Avatar src={m.avatar} name={m.name} size={44} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">{m.name || m.username}</p>
                      <p className="truncate text-xs text-muted">@{m.username}</p>
                    </div>
                    <Button
                      size="sm"
                      variant={done ? 'secondary' : 'primary'}
                      disabled={done || busy === m.uid}
                      loading={busy === m.uid}
                      icon={done ? <Check className="h-4 w-4" /> : undefined}
                      onClick={() => void invite(m)}
                      data-testid="sub-invite-btn"
                    >
                      {st === 'active' ? 'Member' : st === 'invited' ? 'Invited' : st === 'requested' ? 'Approve' : 'Invite'}
                    </Button>
                  </div>
                );
              })
            )}
          </div>
        )}
        {mode === 'link' && link && (
          <div className="space-y-3">
            <div className="rounded-card bg-surface p-4">
              <p className="text-sm font-semibold text-ink">Invite link</p>
              <p className="mt-1 text-xs text-muted">Members of {parent.name} who open it can ask to join. You approve or reject each request.</p>
              <p className="mt-3 break-all rounded-input bg-white px-3 py-2.5 font-mono text-[13px] text-ink" data-testid="sub-invite-link">{link}</p>
            </div>
            <div className="flex gap-2">
              <Button full variant="secondary" icon={copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} onClick={() => void copy()}>
                {copied ? 'Copied' : 'Copy'}
              </Button>
              <Button full icon={<Share2 className="h-4 w-4" />} onClick={() => void share()}>Share</Button>
            </div>
            <button type="button" onClick={() => void rotate()} className="mx-auto flex h-10 items-center gap-1.5 text-sm font-semibold text-muted">
              <RefreshCw className="h-4 w-4" /> Make a new link
            </button>
          </div>
        )}
        {mode === 'qr' && link && (
          <div className="flex flex-col items-center gap-3 pt-2" data-testid="sub-invite-qr">
            <div className="rounded-[28px] bg-white p-4 shadow-float">
              {qr ? <img src={qr} alt={`QR code to join ${sub.name}`} width={240} height={240} className="h-60 w-60" /> : <Skeleton className="h-60 w-60 rounded-2xl" />}
            </div>
            <p className="text-base font-bold text-ink">{sub.name}</p>
            <p className="max-w-[280px] text-center text-xs text-muted">Let them scan this with their phone camera. They'll be asked to request to join.</p>
          </div>
        )}
      </div>
      {fromCreate && (
        <div className="shrink-0 border-t border-divider p-4 pb-safe">
          <Button full size="lg" arrow onClick={onDone} data-testid="sub-invite-done">Go to {sub.name}</Button>
        </div>
      )}
    </div>
  );
};
