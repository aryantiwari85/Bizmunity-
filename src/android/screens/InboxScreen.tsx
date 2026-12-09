import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PenSquare, Search, BellOff, MessageCircle, Inbox, MoreHorizontal, Trash2, Bell, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Chat, UserProfile } from '../../types/bizmunity';
import { otherParticipant, isIncomingRequest, isHiddenForMe, tsToMillis, setChatMuted, deleteChatForMe, respondToRequest } from '../../firebase/chatService';
import { getProfilesByIds, presenceLabel, isBusinessAccount } from '../../firebase/socialService';
import { OfflineBanner, ConfirmDialog, Sheet } from '../components/ui';
import { Avatar, Button, EmptyState, IconButton, Input, RowSkeleton, ScreenHeader, SegmentedControl, StaggerItem, toast } from '../ds';

/** "10:24 AM" today, "Yesterday", weekday this week, else "12 Oct". */
const chatTime = (ms: number) => {
  if (!ms) return '';
  const d = new Date(ms);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const y = new Date();
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  if (now.getTime() - ms < 6 * 86400000) return d.toLocaleDateString('en-US', { weekday: 'short' });
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

/** Messages inbox: Primary chats + Requests, search, mute, delete. */
const InboxScreen: React.FC<{
  chats: Chat[];
  onGoBack: () => void;
  onOpenChat: (chatId: string) => void;
  onNewMessage: () => void;
}> = ({ chats, onGoBack, onOpenChat, onNewMessage }) => {
  const { currentUser } = useAuth();
  const me = currentUser?.uid || '';
  const [tab, setTab] = useState<'primary' | 'requests'>('primary');
  const [search, setSearch] = useState('');
  const [profiles, setProfiles] = useState<Record<string, UserProfile>>({});
  const [menuFor, setMenuFor] = useState<Chat | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Chat | null>(null);
  // the chat list arrives from a live subscription; give it a moment before calling it empty
  const [settled, setSettled] = useState(chats.length > 0);
  // staggered fade-up only on the first load
  const [stagger, setStagger] = useState(true);
  const staggerTimer = useRef<number | null>(null);
  useEffect(() => {
    if (chats.length > 0) setSettled(true);
    const t = window.setTimeout(() => setSettled(true), 900);
    return () => window.clearTimeout(t);
  }, [chats.length]);
  useEffect(() => {
    if (!settled || staggerTimer.current) return;
    staggerTimer.current = window.setTimeout(() => setStagger(false), 900);
  }, [settled]);
  useEffect(() => () => void (staggerTimer.current && window.clearTimeout(staggerTimer.current)), []);

  const visible = useMemo(() => chats.filter((c) => !isHiddenForMe(c, me)), [chats, me]);
  const requests = visible.filter((c) => isIncomingRequest(c, me));
  const primary = visible.filter((c) => !isIncomingRequest(c, me) && !(c.isRequest && c.requestStatus === 'declined' && c.requestFrom !== me) && (c.lastMessage || c.createdBy === me));
  const list = (tab === 'primary' ? primary : requests).filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const info = c.participantInfo?.[otherParticipant(c, me)];
    return (info?.name || '').toLowerCase().includes(q) || (info?.username || '').toLowerCase().includes(q);
  });

  // presence (online dot / active Xm ago) for people in the list
  const otherIdsKey = visible.map((c) => otherParticipant(c, me)).sort().join(',');
  useEffect(() => {
    const ids = otherIdsKey ? otherIdsKey.split(',') : [];
    if (ids.length === 0) return;
    getProfilesByIds(ids.slice(0, 60)).then((ps) => setProfiles(Object.fromEntries(ps.map((p) => [p.uid || p.id, p]))));
  }, [otherIdsKey]);

  const respond = async (c: Chat, accept: boolean, name: string) => {
    try {
      await respondToRequest(c.id, accept);
      toast(accept ? `You can now chat with ${name}` : 'Request deleted', 'success');
      if (accept) onOpenChat(c.id);
    } catch (e: any) {
      toast(e?.message || 'Something went wrong. Try again.', 'error');
      throw e;
    }
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-white text-ink" data-testid="inbox-screen">
      <ScreenHeader
        title="Messages"
        onBack={onGoBack}
        right={
          <IconButton label="New message" onClick={onNewMessage} data-testid="new-message">
            <PenSquare className="h-5 w-5" />
          </IconButton>
        }
      />
      <OfflineBanner />
      <div className="shrink-0 space-y-3 px-4 pb-2 pt-1">
        <Input icon={<Search />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search chats and people" aria-label="Search chats and people" containerClassName="[&>div]:h-12" />
        <SegmentedControl
          id="inbox-tabs"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'primary', label: <span data-testid="inbox-tab-primary">Primary</span> },
            { value: 'requests', label: <span data-testid="inbox-tab-requests">Requests</span>, count: requests.length },
          ]}
        />
      </div>
      <div className="flex-1 overflow-y-auto pb-safe">
        {!settled && list.length === 0 ? (
          <RowSkeleton rows={6} />
        ) : list.length === 0 ? (
          tab === 'primary' ? (
            <EmptyState
              icon={<MessageCircle />}
              title={search ? 'No chats match' : 'No messages yet'}
              text={search ? 'Try a different name or @username.' : 'Message people you follow, or start a new chat.'}
              action={
                !search && (
                  <Button variant="primary" arrow onClick={onNewMessage}>
                    Start a chat
                  </Button>
                )
              }
            />
          ) : (
            <EmptyState icon={<Inbox />} title={search ? 'No requests match' : 'No message requests'} text="Messages from people who don't follow you (and you don't follow) show up here first." />
          )
        ) : (
          <>
            {tab === 'requests' && (
              <div className="mx-4 mb-1 mt-2 flex items-center gap-2.5 rounded-input bg-surface px-3.5 py-3 text-xs text-muted">
                <ShieldCheck className="h-4 w-4 shrink-0 text-navy" />
                <span>They won't know you've seen their message until you accept.</span>
              </div>
            )}
            <div className="py-1">
              {list.map((c, i) => {
                const other = otherParticipant(c, me);
                const info = c.participantInfo?.[other];
                const p = profiles[other];
                const name = p?.name || info?.name || 'Member';
                const unread = c.unreadCount?.[me] || 0;
                const muted = (c.mutedBy || []).includes(me);
                const presence = presenceLabel((p as any)?.lastSeenAt, (p as any)?.showActivityStatus !== false);
                const typing = tsToMillis(c.typing?.[other]) > Date.now() - 8000;
                const business = p ? isBusinessAccount(p) : info?.isBusiness;
                const preview = typing
                  ? 'typing…'
                  : c.lastMessage
                    ? `${c.lastMessage.senderId === me ? 'You: ' : ''}${c.lastMessage.text || 'Sent an attachment'}`
                    : c.isRequest && c.requestFrom === me
                      ? 'Request sent'
                      : 'Say hi';
                return (
                  <StaggerItem key={c.id} index={i} animate={stagger}>
                    {tab === 'requests' ? (
                      <div className="px-4 py-2.5" data-testid="request-row">
                        <div className="flex items-start gap-3">
                          <button type="button" onClick={() => onOpenChat(c.id)} data-testid="chat-row" className="flex min-w-0 flex-1 items-start gap-3 text-left" aria-label={`Open request from ${name}`}>
                            <Avatar src={p?.avatar || info?.avatar} name={name} size={52} online={presence.online} />
                            <div className="min-w-0 flex-1 pt-0.5">
                              <div className="flex items-center justify-between gap-2">
                                <p className="truncate text-base font-semibold text-ink">{name}</p>
                                <span className="shrink-0 text-xs text-subtle">{chatTime(tsToMillis(c.lastMessageAt))}</span>
                              </div>
                              {(p?.username || info?.username) && <p className="truncate text-xs text-muted">@{p?.username || info?.username}</p>}
                              <p className="mt-1 line-clamp-2 text-sm text-ink/80">{preview}</p>
                            </div>
                          </button>
                        </div>
                        <div className="mt-3 flex gap-2 pl-[64px]">
                          <Button size="sm" variant="primary" className="flex-1" haptics data-testid="inbox-accept-request" onClick={() => respond(c, true, name)}>
                            Accept
                          </Button>
                          <Button size="sm" variant="secondary" className="flex-1" data-testid="inbox-delete-request" onClick={() => respond(c, false, name)}>
                            Delete
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center pl-4 pr-1">
                        <button type="button" onClick={() => onOpenChat(c.id)} data-testid="chat-row" className="press-soft flex min-w-0 flex-1 items-center gap-3 py-2.5 text-left">
                          <Avatar src={p?.avatar || info?.avatar} name={name} size={52} online={presence.online} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className={`flex min-w-0 items-center gap-1.5 text-base text-ink ${unread ? 'font-bold' : 'font-semibold'}`}>
                                <span className="truncate">{name}</span>
                                {business && <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-semibold text-accent">Business</span>}
                              </p>
                              <span className={`shrink-0 text-xs ${unread ? 'font-semibold text-accent' : 'text-subtle'}`}>{chatTime(tsToMillis(c.lastMessageAt))}</span>
                            </div>
                            <div className="mt-0.5 flex items-center justify-between gap-2">
                              <p className={`truncate text-sm ${typing ? 'font-medium text-accent' : unread ? 'font-semibold text-ink' : 'text-muted'}`}>{preview}</p>
                              <span className="flex shrink-0 items-center gap-1.5">
                                {muted && <BellOff className="h-3.5 w-3.5 text-subtle" aria-label="Muted" />}
                                {unread > 0 && (
                                  <span data-testid="chat-unread" className="flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-[11px] font-bold text-white">
                                    {unread > 9 ? '9+' : unread}
                                  </span>
                                )}
                              </span>
                            </div>
                          </div>
                        </button>
                        <button type="button" onClick={() => setMenuFor(c)} className="flex h-11 w-10 shrink-0 items-center justify-center rounded-full text-subtle" aria-label="Chat options">
                          <MoreHorizontal className="h-5 w-5" />
                        </button>
                      </div>
                    )}
                  </StaggerItem>
                );
              })}
            </div>
          </>
        )}
      </div>

      <Sheet open={!!menuFor} onClose={() => setMenuFor(null)} title={menuFor ? menuFor.participantInfo?.[otherParticipant(menuFor, me)]?.name : ''}>
        {menuFor && (
          <div className="space-y-1 text-sm font-semibold">
            <button
              type="button"
              onClick={() => {
                const mute = !(menuFor.mutedBy || []).includes(me);
                setChatMuted(menuFor.id, mute)
                  .then(() => toast(mute ? 'Chat muted' : 'Chat unmuted', 'success'))
                  .catch(() => toast("Couldn't update the chat. Try again.", 'error'));
                setMenuFor(null);
              }}
              className="flex min-h-12 w-full items-center gap-3 rounded-input px-3 text-ink hover:bg-surface"
            >
              {(menuFor.mutedBy || []).includes(me) ? <Bell className="h-5 w-5" /> : <BellOff className="h-5 w-5" />}
              {(menuFor.mutedBy || []).includes(me) ? 'Unmute' : 'Mute notifications'}
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmDelete(menuFor);
                setMenuFor(null);
              }}
              className="flex min-h-12 w-full items-center gap-3 rounded-input px-3 text-error hover:bg-[#fdecec]"
            >
              <Trash2 className="h-5 w-5" /> Delete chat
            </button>
          </div>
        )}
      </Sheet>
      <ConfirmDialog
        open={!!confirmDelete}
        danger
        title="Delete this chat?"
        message="It is removed from your inbox only. The other person still has their copy. New messages will bring it back."
        confirmLabel="Delete"
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => {
          if (confirmDelete) deleteChatForMe(confirmDelete.id).catch(() => toast("Couldn't delete the chat. Try again.", 'error'));
          setConfirmDelete(null);
        }}
      />
    </div>
  );
};

export default InboxScreen;
