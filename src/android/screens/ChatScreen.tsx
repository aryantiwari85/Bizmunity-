import { CommunityLogo } from '../components/CommunityAvatar';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import {
  ArrowLeft, Send, Image as ImageIcon, Smile, MoreVertical, X, Reply, Copy, Trash2, Undo2, Flag, Ban, BellOff, Bell, User,
  Loader2, Clock, Check, CheckCheck, Lock, Users, AlertCircle, RotateCcw, ArrowUp, ChevronRight,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Chat, ChatMessage, UserProfile, Post } from '../../types/bizmunity';
import {
  subscribeChat, getChatPeerProfile, subscribeLatestMessages, loadOlderMessages, sendMessage, markChatRead, setTyping, reactToMessage,
  unsendMessage, deleteMessageForMe, setChatMuted, deleteChatForMe, respondToRequest, reportUser, uploadChatImage,
  newMessageId, otherParticipant, tsToMillis, MAX_TEXT, PAGE_SIZE, isMediaUnlocked, MEDIA_LOCKED_NOTE,
} from '../../firebase/chatService';
import { presenceLabel, blockUser, unblockUser, subscribeBlocked, isBusinessAccount } from '../../firebase/socialService';
import { validateImageFile } from '../../utils/imageCompressor';
import { ConfirmDialog, Sheet, OfflineBanner, ErrorBanner } from '../components/ui';
import { m as M, AnimatePresence } from 'motion/react';
import { Avatar, IconButton, Button, Skeleton, haptic, EASE } from '../ds';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../../firebase/config';

const ImageViewer = lazy(() => import('../components/ImageViewer'));

const QUICK_REACTIONS = ['❤️', '😂', '😮', '😢', '👍', '🔥'];
const EMOJIS = ['😀', '😂', '🥹', '😍', '😎', '🤩', '😅', '😊', '🙏', '👍', '👏', '🙌', '🔥', '❤️', '💯', '🎉', '☕', '🍕', '🛍️', '🎁', '⭐', '✅', '😮', '😢'];

interface LocalUpload {
  id: string;
  preview: string;
  progress: number;
  error?: string;
  file: File;
  cancel?: () => void;
}

const dayLabel = (ms: number) => {
  const d = new Date(ms);
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
};
const timeLabel = (ms: number) => new Date(ms).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

const ChatScreen: React.FC<{
  chatId: string;
  onGoBack: () => void;
  onOpenProfile: (uid: string) => void;
  onOpenCommunity: (cid: string) => void;
  onOpenInvite: (code: string) => void;
  onOpenPost: (post: Post) => void;
}> = ({ chatId, onGoBack, onOpenProfile, onOpenCommunity, onOpenInvite, onOpenPost }) => {
  const { currentUser } = useAuth();
  const me = currentUser?.uid || '';
  const [chat, setChat] = useState<Chat | null | undefined>(undefined);
  const [latest, setLatest] = useState<ChatMessage[]>([]);
  const [older, setOlder] = useState<ChatMessage[]>([]);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [hasMore, setHasMore] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [other, setOther] = useState<UserProfile | null>(null);
  const [blockedIds, setBlockedIds] = useState<Set<string>>(new Set());
  const [theyBlockedMe, setTheyBlockedMe] = useState(false);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [showEmoji, setShowEmoji] = useState(false);
  const [uploads, setUploads] = useState<LocalUpload[]>([]);
  const [menuMsg, setMenuMsg] = useState<ChatMessage | null>(null);
  const [headerMenu, setHeaderMenu] = useState(false);
  const [confirm, setConfirm] = useState<null | 'block' | 'unblock' | 'delete' | 'report'>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const scroller = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const prevHeight = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const longPress = useRef<{ timer: number; x: number; y: number } | null>(null);
  // messages created after the chat opened slide up; the history on first load does not animate
  const openedAt = useRef(Date.now());

  const otherUid = chat ? otherParticipant(chat, me) : '';
  const info = chat?.participantInfo?.[otherUid];

  useEffect(() => subscribeChat(chatId, setChat), [chatId]);
  useEffect(() => {
    setOlder([]);
    setHasMore(true);
    return subscribeLatestMessages(
      chatId,
      (msgs, pend) => {
        setLatest(msgs);
        setPending(pend);
        if (msgs.length < PAGE_SIZE) setHasMore(false);
      },
      (e) => setError(e.message)
    );
  }, [chatId]);
  useEffect(() => subscribeBlocked(me, setBlockedIds), [me]);
  useEffect(() => {
    if (!otherUid) return;
    getChatPeerProfile(otherUid)
      .then((p) => {
        setOther(p);
        setTheyBlockedMe(false);
      })
      .catch(() => setTheyBlockedMe(true)); // the rules refuse the profile when they blocked me
  }, [otherUid]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);

  // read receipts
  useEffect(() => {
    if (!chat || latest.length === 0 || document.visibilityState !== 'visible') return;
    const unread = (chat.unreadCount?.[me] || 0) > 0 || latest.some((m) => m.senderId !== me && !(m.seenBy || []).includes(me));
    if (unread && !(chat.isRequest && chat.requestStatus === 'pending' && chat.requestFrom !== me)) markChatRead(chat, latest);
  }, [chat, latest, me]);

  // stop "typing…" when leaving
  useEffect(() => () => void setTyping(chatId, false), [chatId]);

  const messages = useMemo(() => {
    const map = new Map<string, ChatMessage>();
    [...older, ...latest].forEach((m) => map.set(m.id, m));
    return [...map.values()]
      .filter((m) => !(m.deletedFor || []).includes(me))
      .filter((m) => tsToMillis(m.createdAt) > tsToMillis(chat?.deletedFor?.[me]) || pending.has(m.id))
      .sort((a, b) => tsToMillis(a.createdAt) - tsToMillis(b.createdAt));
  }, [older, latest, me, chat?.deletedFor, pending]);

  // the typing bubble also keeps the view pinned to the bottom
  const peerTypingForScroll = tsToMillis(chat?.typing?.[otherUid]) > now - 8000;
  // keep the view pinned to the bottom for new messages, keep position when loading older
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (prevHeight.current && loadingOlder === false && el.scrollHeight > prevHeight.current && el.scrollTop < 50) {
      el.scrollTop = el.scrollHeight - prevHeight.current;
    } else if (stickToBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
    prevHeight.current = el.scrollHeight;
  }, [messages.length, uploads.length, loadingOlder, peerTypingForScroll]);

  const onScroll = async () => {
    const el = scroller.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (el.scrollTop < 40 && hasMore && !loadingOlder && messages.length > 0) {
      setLoadingOlder(true);
      prevHeight.current = el.scrollHeight;
      try {
        const page = await loadOlderMessages(chatId, messages[0]);
        if (page.length < PAGE_SIZE) setHasMore(false);
        setOlder((o) => [...page, ...o]);
      } catch {
        setHasMore(false);
      } finally {
        setLoadingOlder(false);
      }
    }
  };

  const iBlocked = blockedIds.has(otherUid);
  const incomingRequest = !!chat && chat.isRequest && chat.requestStatus === 'pending' && chat.requestFrom !== me;
  const outgoingPending = !!chat && chat.isRequest && chat.requestStatus === 'pending' && chat.requestFrom === me;
  const declined = !!chat && chat.requestStatus === 'declined';
  const otherIsPrivate = !!other?.isPrivate && !isBusinessAccount(other);
  // v3.2.1: text to anyone; photos & videos only once the request is accepted (rules enforce it too)
  const mediaLocked = !!chat && !isMediaUnlocked(chat);
  const muted = !!chat && (chat.mutedBy || []).includes(me);
  const canSend = !!chat && !iBlocked && !theyBlockedMe && !incomingRequest && !(declined && chat.requestFrom === me);
  const presence = presenceLabel((other as any)?.lastSeenAt, (other as any)?.showActivityStatus !== false);
  const otherTyping = tsToMillis(chat?.typing?.[otherUid]) > now - 8000;

  const doSend = async (payload: Parameters<typeof sendMessage>[1], messageId?: string) => {
    if (!chat) return;
    setError(null);
    try {
      stickToBottom.current = true;
      await sendMessage(chat, payload, { recipientIsPrivate: otherIsPrivate, messageId });
    } catch (e: any) {
      setError(
        e?.code === 'permission-denied'
          ? outgoingPending && payload.type === 'image'
            ? MEDIA_LOCKED_NOTE + '.'
            : "You can't message this account."
          : e?.message || 'Message not sent.'
      );
      throw e;
    }
  };

  const submitText = async () => {
    const t = text.trim();
    if (!t || !canSend) return;
    const onlyEmoji = /^(\p{Extended_Pictographic}|\u200d|\ufe0f|\s){1,8}$/u.test(t);
    setText('');
    setShowEmoji(false);
    const reply = replyTo;
    setReplyTo(null);
    setTyping(chatId, false);
    await doSend({
      type: onlyEmoji ? 'emoji' : 'text',
      text: t,
      replyTo: reply ? { id: reply.id, text: (reply.text || (reply.type === 'image' ? '📷 Photo' : '')).slice(0, 120), senderId: reply.senderId } : undefined,
    }).catch(() => setText(t));
  };

  const startUpload = (u: LocalUpload) => {
    const h = uploadChatImage(chatId, u.id, u.file, (pct) => setUploads((list) => list.map((x) => (x.id === u.id ? { ...x, progress: pct } : x))));
    setUploads((list) => list.map((x) => (x.id === u.id ? { ...x, cancel: h.cancel, error: undefined, progress: 0 } : x)));
    h.promise
      .then(async (res) => {
        await doSend({ type: 'image', text: '', mediaUrl: res.url, mediaWidth: res.width, mediaHeight: res.height }, u.id);
        setUploads((list) => list.filter((x) => x.id !== u.id));
        URL.revokeObjectURL(u.preview);
      })
      .catch((e) => {
        if (e?.message === 'cancelled') {
          setUploads((list) => list.filter((x) => x.id !== u.id));
          return;
        }
        setUploads((list) => list.map((x) => (x.id === u.id ? { ...x, error: e?.message || 'Upload failed' } : x)));
      });
  };

  const onPickImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f || !chat) return;
    if (mediaLocked) return setError(MEDIA_LOCKED_NOTE + '.');
    const err = validateImageFile(f);
    if (err) return setError(err);
    const u: LocalUpload = { id: newMessageId(chatId), preview: URL.createObjectURL(f), progress: 0, file: f };
    stickToBottom.current = true;
    setUploads((list) => [...list, u]);
    startUpload(u);
  };

  const openSharedPost = async (id: string) => {
    try {
      const snap = await getDoc(doc(db, 'posts', id));
      if (snap.exists()) onOpenPost({ id: snap.id, ...(snap.data() as any) });
      else setNotice('This post is no longer available.');
    } catch {
      setNotice("You can't see this post (it may be private).");
    }
  };

  const status = useCallback(
    (m: ChatMessage) => {
      if (pending.has(m.id)) return 'pending';
      if ((m.seenBy || []).includes(otherUid)) return 'seen';
      if (tsToMillis(chat?.lastDeliveredAt?.[otherUid]) >= tsToMillis(m.createdAt)) return 'delivered';
      return 'sent';
    },
    [pending, otherUid, chat?.lastDeliveredAt]
  );
  const lastMine = [...messages].reverse().find((m) => m.senderId === me);

  if (chat === undefined) {
    return (
      <div className="flex flex-1 flex-col bg-white" data-testid="chat-loading">
        <div className="flex items-center gap-3 border-b border-divider px-4 pb-3 pt-3">
          <Skeleton className="h-11 w-11 rounded-full" />
          <Skeleton className="h-10 w-10 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-1/3 rounded-full" />
            <Skeleton className="h-3 w-1/5 rounded-full" />
          </div>
        </div>
        <div className="flex-1 space-y-3 px-4 py-6">
          {[56, 40, 64, 48, 36].map((w, i) => (
            <div key={i} className={`flex ${i % 2 ? 'justify-end' : 'justify-start'}`}>
              <Skeleton className="h-10 rounded-[20px]" style={{ width: `${w}%` }} />
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (chat === null) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 bg-white p-6 text-center text-sm text-muted">
        This chat isn't available.
        <Button variant="secondary" onClick={onGoBack}>Back</Button>
      </div>
    );
  }

  const peerName = other?.name || info?.name || 'Member';
  const statusLine = otherTyping ? 'typing…' : theyBlockedMe ? '' : presence.label;
  const sheetRow = 'flex min-h-12 w-full items-center gap-3 rounded-2xl px-3 text-[15px] font-medium text-ink hover:bg-surface';
  const sheetRowDanger = 'flex min-h-12 w-full items-center gap-3 rounded-2xl px-3 text-[15px] font-medium text-error hover:bg-[#fdecec]';

  let lastDay = '';
  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-white text-ink" data-testid="chat-screen">
      {/* Header */}
      <header className="flex shrink-0 items-center gap-2 border-b border-divider bg-white px-3 pb-2.5 pt-3">
        <IconButton label="Back" onClick={onGoBack}>
          <ArrowLeft className="h-5 w-5" />
        </IconButton>
        <button onClick={() => onOpenProfile(otherUid)} className="press-soft flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-2xl px-1 text-left">
          <Avatar src={other?.avatar || info?.avatar} name={peerName} size={42} online={presence.online && !theyBlockedMe} />
          <div className="min-w-0">
            <p className="truncate text-base font-bold leading-tight text-ink">{peerName}</p>
            <p className={`truncate text-xs leading-tight ${otherTyping ? 'font-semibold text-accent' : presence.online ? 'font-medium text-success' : 'text-muted'}`} data-testid="chat-presence">
              {statusLine}
            </p>
          </div>
        </button>
        {muted && <BellOff className="h-4 w-4 shrink-0 text-subtle" aria-label="Muted" />}
        <IconButton label="Chat options" onClick={() => setHeaderMenu(true)} data-testid="chat-menu" className="!border-0">
          <MoreVertical className="h-5 w-5" />
        </IconButton>
      </header>
      <OfflineBanner />

      {/* Messages */}
      <div ref={scroller} onScroll={onScroll} className="flex-1 overflow-y-auto overscroll-contain px-4 py-3" data-testid="chat-messages">
        {loadingOlder && (
          <div className="flex justify-center py-2">
            <Loader2 className="h-4 w-4 animate-spin text-subtle" />
          </div>
        )}
        {!hasMore && (
          <div className="flex flex-col items-center gap-1 pb-6 pt-4 text-center">
            <Avatar src={other?.avatar || info?.avatar} name={peerName} size={72} />
            <p className="mt-2 text-base font-bold text-ink">{peerName}</p>
            <p className="text-xs text-muted">@{other?.username || info?.username}</p>
            <Button variant="secondary" size="sm" onClick={() => onOpenProfile(otherUid)} className="mt-2">
              View profile
            </Button>
          </div>
        )}

        {messages.map((m, idx) => {
          const mine = m.senderId === me;
          const ms = tsToMillis(m.createdAt) || Date.now();
          const day = dayLabel(ms);
          const showDay = day !== lastDay;
          lastDay = day;
          const prev = messages[idx - 1];
          const next = messages[idx + 1];
          const groupedWithPrev = prev && prev.senderId === m.senderId && ms - (tsToMillis(prev.createdAt) || 0) < 120000 && !showDay;
          const groupedWithNext = next && next.senderId === m.senderId && (tsToMillis(next.createdAt) || Date.now()) - ms < 120000 && dayLabel(tsToMillis(next.createdAt) || Date.now()) === day;
          const reactions = Object.values(m.reactions || {});
          // 20px corners, the tail corner smaller on the last bubble of a run
          const tail = mine ? (groupedWithNext ? 'rounded-br-[8px]' : 'rounded-br-[6px]') : groupedWithNext ? 'rounded-bl-[8px]' : 'rounded-bl-[6px]';
          const bubble = mine ? `bg-navy text-white rounded-[20px] ${tail}` : `bg-surface text-ink rounded-[20px] ${tail}`;
          const isNew = ms > openedAt.current || pending.has(m.id);
          return (
            <React.Fragment key={m.id}>
              {showDay && (
                <div className="flex justify-center py-3">
                  <span className="rounded-full bg-surface px-3 py-1 text-[11px] font-semibold text-muted">{day}</span>
                </div>
              )}
              <M.div
                initial={isNew ? { opacity: 0, y: 14, scale: 0.98 } : false}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.26, ease: EASE }}
                style={{ transformOrigin: mine ? '100% 100%' : '0% 100%' }}
                className={`flex ${mine ? 'justify-end' : 'justify-start'} ${groupedWithPrev ? 'pt-1' : 'pt-3'}`}
              >
                <div
                  className={`flex max-w-[78%] flex-col ${mine ? 'items-end' : 'items-start'}`}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    if (!m.isUnsent) setMenuMsg(m);
                  }}
                >
                  {m.replyTo && !m.isUnsent && (
                    <div className="mb-1 flex max-w-full items-center gap-1.5 truncate rounded-2xl border border-divider bg-white px-3 py-1.5 text-xs text-muted">
                      <Reply className="h-3 w-3 shrink-0 text-subtle" />
                      <span className="truncate">
                        {m.replyTo.senderId === me ? 'You' : other?.name || 'They'}: {m.replyTo.text}
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    data-testid="message-bubble"
                    data-mine={mine}
                    onPointerDown={(e) => {
                      if (m.isUnsent) return;
                      const x = e.clientX;
                      const y = e.clientY;
                      longPress.current = { timer: window.setTimeout(() => setMenuMsg(m), 450), x, y };
                    }}
                    onPointerMove={(e) => {
                      const lp = longPress.current;
                      if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) {
                        window.clearTimeout(lp.timer);
                        longPress.current = null;
                      }
                    }}
                    onPointerUp={() => {
                      if (longPress.current) window.clearTimeout(longPress.current.timer);
                      longPress.current = null;
                    }}
                    onPointerCancel={() => {
                      if (longPress.current) window.clearTimeout(longPress.current.timer);
                      longPress.current = null;
                    }}
                    className="max-w-full select-none text-left"
                  >
                    {m.isUnsent ? (
                      <span className="inline-block rounded-[20px] border border-divider px-4 py-2.5 text-[13px] italic text-subtle">
                        {mine ? 'You unsent a message' : 'Message unsent'}
                      </span>
                    ) : m.type === 'image' && m.mediaUrl ? (
                      <span
                        className={`block overflow-hidden bg-surface rounded-[20px] ${tail}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setViewer(m.mediaUrl!);
                        }}
                      >
                        <img
                          src={m.mediaUrl}
                          alt="Photo"
                          loading="lazy"
                          className="max-h-72 w-auto object-cover"
                          style={m.mediaWidth && m.mediaHeight ? { aspectRatio: `${m.mediaWidth}/${m.mediaHeight}`, width: Math.min(240, m.mediaWidth) } : { width: 220 }}
                        />
                      </span>
                    ) : m.type === 'emoji' ? (
                      <span className="px-1 text-4xl leading-tight">{m.text}</span>
                    ) : m.type === 'post' && m.sharedPost ? (
                      <span
                        className={`block w-[240px] overflow-hidden border border-divider bg-white p-1.5 text-ink shadow-[0_2px_10px_rgb(11_27_63/0.06)] rounded-[22px] ${mine ? 'rounded-br-[8px]' : 'rounded-bl-[8px]'}`}
                        data-testid="shared-post-card"
                        onClick={(e) => {
                          e.stopPropagation();
                          openSharedPost(m.sharedPost!.id);
                        }}
                      >
                        {m.sharedPost.image && <img src={m.sharedPost.image} alt="" loading="lazy" className="h-36 w-full rounded-[16px] object-cover" />}
                        <span className="block px-2 pb-1.5 pt-2">
                          <span className="flex min-w-0 items-center gap-1.5">
                            {(m.sharedPost as any).communityId && <CommunityLogo communityId={(m.sharedPost as any).communityId} name={(m.sharedPost as any).communityName} size={20} />}
                            <span className="block truncate text-[13px] font-semibold">{(m.sharedPost as any).communityName || m.sharedPost.authorName}</span>
                          </span>
                          <span className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-muted">{m.sharedPost.content}</span>
                          <span className="mt-2 flex items-center gap-0.5 text-[13px] font-semibold text-accent">
                            View post <ChevronRight className="h-3.5 w-3.5" />
                          </span>
                        </span>
                      </span>
                    ) : (m.type === 'community' || m.type === 'invite') && m.sharedCommunity ? (
                      <span className={`block w-[240px] space-y-2.5 p-3 ${bubble}`} data-testid={m.type === 'invite' ? 'invite-card' : 'community-card'}>
                        {m.text && <span className="block text-[14px] leading-snug">{m.text}</span>}
                        <span className={`flex items-center gap-2.5 rounded-2xl p-2 ${mine ? 'bg-white/12' : 'bg-white'}`}>
                          <Avatar src={m.sharedCommunity.logoUrl} name={m.sharedCommunity.name} size={36} rounded="tile" />
                          <span className="min-w-0">
                            <span className="flex items-center gap-1 truncate text-[13px] font-semibold">
                              <span className="truncate">{m.sharedCommunity.name}</span> {m.sharedCommunity.type === 'private' && <Lock className="h-3 w-3 shrink-0" />}
                            </span>
                            {m.sharedCommunity.handle && <span className="block truncate text-[11px] opacity-70">@{m.sharedCommunity.handle}</span>}
                          </span>
                        </span>
                        <span
                          className={`flex min-h-10 items-center justify-center gap-1.5 rounded-full text-[13px] font-semibold ${mine ? 'bg-white text-ink' : 'bg-navy text-white'}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (m.type === 'invite' && m.invite?.code && !mine) onOpenInvite(m.invite.code);
                            else onOpenCommunity(m.sharedCommunity!.id);
                          }}
                        >
                          <Users className="h-4 w-4" /> {m.type === 'invite' && !mine ? 'Join community' : 'View community'}
                        </span>
                      </span>
                    ) : (
                      <span className={`inline-block whitespace-pre-wrap break-words px-4 py-2.5 text-[15px] leading-[1.35] ${bubble}`}>{m.text}</span>
                    )}
                  </button>
                  {reactions.length > 0 && (
                    <span className={`relative -mt-2 rounded-full border border-divider bg-white px-1.5 py-0.5 text-xs shadow-sm ${mine ? 'mr-2' : 'ml-2'}`} data-testid="message-reactions">
                      {[...new Set(reactions)].join('')}
                      {reactions.length > 1 ? ` ${reactions.length}` : ''}
                    </span>
                  )}
                  {(mine && lastMine?.id === m.id) || pending.has(m.id) ? (
                    <span className="mt-1 flex items-center gap-1 px-1 text-[11px] font-medium text-subtle" data-testid="message-status">
                      {status(m) === 'pending' ? (
                        <>
                          <Clock className="h-3 w-3" /> Sending…
                        </>
                      ) : status(m) === 'seen' ? (
                        <>
                          <CheckCheck className="h-3.5 w-3.5 text-accent" /> <span className="text-muted">Seen</span>
                        </>
                      ) : status(m) === 'delivered' ? (
                        <>
                          <CheckCheck className="h-3.5 w-3.5" /> Delivered
                        </>
                      ) : (
                        <>
                          <Check className="h-3.5 w-3.5" /> Sent
                        </>
                      )}
                      <span className="ml-0.5">· {timeLabel(ms)}</span>
                    </span>
                  ) : !groupedWithNext || idx === messages.length - 1 ? (
                    <span className="mt-1 px-1 text-[11px] text-subtle">{timeLabel(ms)}</span>
                  ) : null}
                </div>
              </M.div>
            </React.Fragment>
          );
        })}

        {/* local uploads with progress / retry / cancel */}
        {uploads.map((u) => (
          <M.div key={u.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.26, ease: EASE }} className="flex justify-end pt-3" data-testid="upload-bubble">
            <div className="relative w-48 overflow-hidden rounded-[20px] rounded-br-[6px] bg-surface">
              <img src={u.preview} alt="Uploading" className="h-40 w-full object-cover opacity-70" />
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-navy/35 text-xs font-semibold text-white">
                {u.error ? (
                  <>
                    <AlertCircle className="h-5 w-5" />
                    <span>Not sent</span>
                    <div className="flex gap-1.5">
                      <button onClick={() => startUpload(u)} className="flex min-h-9 items-center gap-1 rounded-full bg-white px-3 text-ink">
                        <RotateCcw className="h-3.5 w-3.5" /> Retry
                      </button>
                      <button onClick={() => setUploads((l) => l.filter((x) => x.id !== u.id))} className="min-h-9 rounded-full bg-black/40 px-3">
                        Remove
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <span>{u.progress}%</span>
                    <div className="h-1.5 w-28 overflow-hidden rounded-full bg-white/30">
                      <div className="h-full w-full origin-left bg-white transition-transform duration-200" style={{ transform: `scaleX(${u.progress / 100})` }} />
                    </div>
                    <button onClick={() => u.cancel?.()} className="flex min-h-9 items-center gap-1 rounded-full bg-black/40 px-3">
                      <X className="h-3.5 w-3.5" /> Cancel
                    </button>
                  </>
                )}
              </div>
            </div>
          </M.div>
        ))}

        <AnimatePresence>
          {otherTyping && (
            <M.div
              key="typing"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6, transition: { duration: 0.15 } }}
              transition={{ duration: 0.22, ease: EASE }}
              className="flex items-end gap-2 pt-3"
              data-testid="typing-indicator"
              aria-label={`${peerName} is typing`}
            >
              <span className="flex h-10 items-center gap-1 rounded-[20px] rounded-bl-[6px] bg-surface px-4">
                {[0, 1, 2].map((i) => (
                  <M.span
                    key={i}
                    className="h-2 w-2 rounded-full bg-subtle"
                    animate={{ y: [0, -4, 0], opacity: [0.5, 1, 0.5] }}
                    transition={{ duration: 0.9, repeat: Infinity, ease: 'easeInOut', delay: i * 0.15 }}
                  />
                ))}
              </span>
            </M.div>
          )}
        </AnimatePresence>
      </div>

      <div className="space-y-1.5 px-4 empty:hidden">
        <ErrorBanner message={error} onClose={() => setError(null)} />
        {notice && (
          <div className="flex items-center justify-between gap-2 rounded-2xl bg-surface px-3.5 py-2.5 text-[13px] text-ink">
            <span>{notice}</span>
            <button onClick={() => setNotice(null)} aria-label="Dismiss" className="-mr-1 flex h-8 w-8 items-center justify-center rounded-full text-muted">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {/* Request / blocked banners or the composer */}
      {incomingRequest ? (
        <div className="shrink-0 space-y-3 border-t border-divider bg-white px-4 pt-4" data-testid="request-banner" style={{ paddingBottom: 'calc(var(--sab) + 14px)' }}>
          <div className="flex items-center gap-3">
            <Avatar src={other?.avatar || info?.avatar} name={peerName} size={40} />
            <p className="min-w-0 flex-1 text-[13px] leading-snug text-muted">
              <strong className="font-semibold text-ink">{peerName}</strong> wants to send you a message. They won't know you've seen it until you accept.
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="danger" onClick={() => setConfirm('block')} className="px-4">
              Block
            </Button>
            <Button variant="secondary" full onClick={() => respondToRequest(chatId, false).catch((e) => setError(e.message))} data-testid="decline-request" className="flex-1">
              Decline
            </Button>
            <Button variant="primary" full onClick={() => respondToRequest(chatId, true).catch((e) => setError(e.message))} data-testid="accept-request" className="flex-1">
              Accept
            </Button>
          </div>
        </div>
      ) : !canSend ? (
        <div className="shrink-0 border-t border-divider bg-white px-6 pt-4 text-center text-[13px] text-muted" data-testid="composer-disabled" style={{ paddingBottom: 'calc(var(--sab) + 14px)' }}>
          {iBlocked ? (
            <>
              You blocked this account.{' '}
              <button onClick={() => setConfirm('unblock')} className="font-semibold text-accent">
                Unblock
              </button>
            </>
          ) : theyBlockedMe ? (
            "You can't message this account."
          ) : declined ? (
            "Your message request wasn't accepted."
          ) : (
            "You can't reply in this chat."
          )}
        </div>
      ) : (
        <div className="shrink-0 border-t border-divider bg-white" style={{ paddingBottom: 'var(--sab)' }}>
          {outgoingPending && (
            <div className="px-4 pt-2.5 text-xs text-muted" data-testid="request-note">
              <p>This goes to their message requests until they accept.</p>
              <p className="mt-1 flex items-center gap-1.5 font-medium text-ink/70" data-testid="media-locked-note">
                <Lock className="h-3.5 w-3.5 shrink-0" />
                {MEDIA_LOCKED_NOTE}
              </p>
            </div>
          )}
          <AnimatePresence initial={false}>
            {replyTo && (
              <M.div
                key="reply"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8, transition: { duration: 0.12 } }}
                className="mx-3 mt-2 flex items-center gap-2 rounded-2xl bg-surface py-1.5 pl-3 pr-1 text-[13px]"
              >
                <Reply className="h-4 w-4 shrink-0 text-accent" />
                <span className="flex-1 truncate text-muted">
                  Replying to <span className="font-semibold text-ink">{replyTo.senderId === me ? 'yourself' : other?.name}</span>: {replyTo.text || '📷 Photo'}
                </span>
                <button onClick={() => setReplyTo(null)} aria-label="Cancel reply" className="flex h-9 w-9 items-center justify-center rounded-full text-muted">
                  <X className="h-4 w-4" />
                </button>
              </M.div>
            )}
          </AnimatePresence>
          <AnimatePresence initial={false}>
            {showEmoji && (
              <M.div
                key="emoji"
                initial={{ opacity: 0, y: 10, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, transition: { duration: 0.12 } }}
                transition={{ duration: 0.2, ease: EASE }}
                className="mx-3 mt-2 grid grid-cols-8 gap-1 rounded-card bg-surface p-2"
                data-testid="emoji-picker"
              >
                {EMOJIS.map((e) => (
                  <button key={e} onClick={() => setText((t) => (t + e).slice(0, MAX_TEXT))} className="h-10 rounded-xl text-xl hover:bg-white">
                    {e}
                  </button>
                ))}
              </M.div>
            )}
          </AnimatePresence>
          <div className="flex items-end gap-2 px-3 py-2.5">
            <button
              onClick={() => (mediaLocked ? setError(MEDIA_LOCKED_NOTE + '.') : fileInput.current?.click())}
              aria-disabled={mediaLocked}
              data-locked={mediaLocked ? 'true' : 'false'}
              className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface ${mediaLocked ? 'text-subtle opacity-50' : 'text-ink'}`}
              aria-label="Send photo"
              title={mediaLocked ? MEDIA_LOCKED_NOTE : undefined}
              data-testid="chat-attach"
            >
              <ImageIcon className="h-5 w-5" />
              {mediaLocked && <Lock className="absolute bottom-1.5 right-1.5 h-3 w-3" />}
            </button>
            <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={onPickImage} data-testid="chat-image-input" />
            <div className="ds-field relative flex min-h-11 flex-1 items-end rounded-[22px] bg-surface pl-4 pr-1">
              <textarea
                value={text}
                onChange={(e) => {
                  setText(e.target.value.slice(0, MAX_TEXT));
                  if (e.target.value) setTyping(chatId, true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    submitText();
                  }
                }}
                onBlur={() => setTyping(chatId, false)}
                rows={1}
                placeholder="Message…"
                data-testid="chat-input"
                style={{ outline: 'none' }}
                className="max-h-32 min-h-11 flex-1 resize-none bg-transparent py-[11px] text-[15px] leading-[22px] text-ink placeholder:text-subtle focus:outline-none"
              />
              <button
                onClick={() => setShowEmoji((v) => !v)}
                className={`flex h-11 w-10 shrink-0 items-center justify-center rounded-full ${showEmoji ? 'text-accent' : 'text-subtle'}`}
                aria-label="Emoji"
              >
                <Smile className="h-5 w-5" />
              </button>
            </div>
            <M.button
              onClick={() => {
                if (text.trim()) haptic();
                submitText();
              }}
              disabled={!text.trim()}
              data-testid="chat-send"
              animate={{ scale: text.trim() ? 1 : 0.9, opacity: text.trim() ? 1 : 0.45 }}
              transition={{ type: 'spring', stiffness: 520, damping: 30 }}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-white shadow-[0_4px_14px_rgb(255_122_0/0.35)]"
              aria-label="Send"
            >
              <Send className="h-[18px] w-[18px] -translate-x-px translate-y-px" />
            </M.button>
          </div>
          {text.length > MAX_TEXT - 200 && <p className="px-4 pb-1 text-right text-[11px] text-subtle">{text.length}/{MAX_TEXT}</p>}
        </div>
      )}
      {/* Message actions */}
      <Sheet open={!!menuMsg} onClose={() => setMenuMsg(null)} testId="message-actions">
        {menuMsg && (
          <div className="space-y-4">
            <div className="flex justify-between rounded-full bg-surface p-1">
              {QUICK_REACTIONS.map((e) => {
                const mineReaction = menuMsg.reactions?.[me] === e;
                return (
                  <button
                    key={e}
                    data-testid="react-emoji"
                    onClick={() => {
                      reactToMessage(chatId, menuMsg, mineReaction ? null : e).catch((er) => setError(er.message));
                      setMenuMsg(null);
                    }}
                    className={`flex h-11 w-11 items-center justify-center rounded-full text-2xl ${mineReaction ? 'bg-accent-soft' : 'hover:bg-white'}`}
                  >
                    {e}
                  </button>
                );
              })}
            </div>
            <div className="space-y-0.5">
              {canSend && (
                <button onClick={() => { setReplyTo(menuMsg); setMenuMsg(null); }} className={sheetRow}>
                  <Reply className="h-5 w-5" /> Reply
                </button>
              )}
              {menuMsg.text && (
                <button onClick={() => { navigator.clipboard?.writeText(menuMsg.text || '').catch(() => {}); setMenuMsg(null); }} className={sheetRow}>
                  <Copy className="h-5 w-5" /> Copy
                </button>
              )}
              {menuMsg.senderId === me && (
                <button onClick={() => { unsendMessage(chatId, menuMsg).catch((e) => setError(e.message)); setMenuMsg(null); }} data-testid="unsend-message" className={sheetRow}>
                  <Undo2 className="h-5 w-5" /> Unsend for everyone
                </button>
              )}
              <button onClick={() => { deleteMessageForMe(chatId, menuMsg).catch((e) => setError(e.message)); setMenuMsg(null); }} className={sheetRow}>
                <Trash2 className="h-5 w-5" /> Delete for me
              </button>
              {menuMsg.senderId !== me && (
                <button
                  onClick={() => {
                    reportUser('message', menuMsg.id, 'Reported from chat', { chatId, reportedUserId: otherUid }).catch(() => {});
                    setMenuMsg(null);
                    setNotice('Thanks — the message was reported.');
                  }}
                  className={sheetRowDanger}
                >
                  <Flag className="h-5 w-5" /> Report
                </button>
              )}
            </div>
          </div>
        )}
      </Sheet>

      {/* Chat menu */}
      <Sheet open={headerMenu} onClose={() => setHeaderMenu(false)} title={other?.name || info?.name}>
        <div className="space-y-0.5">
          <button onClick={() => { setHeaderMenu(false); onOpenProfile(otherUid); }} className={sheetRow}>
            <User className="h-5 w-5" /> View profile
          </button>
          <button onClick={() => { setChatMuted(chatId, !muted); setHeaderMenu(false); }} className={sheetRow}>
            {muted ? <Bell className="h-5 w-5" /> : <BellOff className="h-5 w-5" />} {muted ? 'Unmute' : 'Mute notifications'}
          </button>
          <button onClick={() => { setHeaderMenu(false); setConfirm(iBlocked ? 'unblock' : 'block'); }} data-testid="chat-block" className={sheetRowDanger}>
            <Ban className="h-5 w-5" /> {iBlocked ? 'Unblock' : 'Block'}
          </button>
          <button onClick={() => { setHeaderMenu(false); setConfirm('report'); }} className={sheetRowDanger}>
            <Flag className="h-5 w-5" /> Report
          </button>
          <button onClick={() => { setHeaderMenu(false); setConfirm('delete'); }} className={sheetRowDanger}>
            <Trash2 className="h-5 w-5" /> Delete chat
          </button>
        </div>
      </Sheet>

      <ConfirmDialog
        open={!!confirm}
        danger={confirm !== 'unblock'}
        title={
          confirm === 'block' ? `Block ${other?.name || info?.name || 'this account'}?` : confirm === 'unblock' ? 'Unblock?' : confirm === 'report' ? 'Report this account?' : 'Delete this chat?'
        }
        message={
          confirm === 'block'
            ? "They won't be able to message you, follow you or see your profile. They won't be told."
            : confirm === 'unblock'
              ? 'They will be able to message you again.'
              : confirm === 'report'
                ? 'The Bizmunity team will review this conversation.'
                : 'It is removed from your inbox only.'
        }
        confirmLabel={confirm === 'block' ? 'Block' : confirm === 'unblock' ? 'Unblock' : confirm === 'report' ? 'Report' : 'Delete'}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          const c = confirm;
          setConfirm(null);
          try {
            if (c === 'block') {
              await blockUser(otherUid);
              if (incomingRequest) await respondToRequest(chatId, false).catch(() => {});
            }
            if (c === 'unblock') await unblockUser(otherUid);
            if (c === 'report') {
              await reportUser('user', otherUid, 'Reported from chat', { chatId });
              setNotice('Thanks — the account was reported.');
            }
            if (c === 'delete') {
              await deleteChatForMe(chatId);
              onGoBack();
            }
          } catch (e: any) {
            setError(e?.message || 'Action failed.');
          }
        }}
      />

      {viewer && (
        <Suspense fallback={null}>
          <ImageViewer images={[{ url: viewer }]} startIndex={0} onClose={() => setViewer(null)} />
        </Suspense>
      )}
    </div>
  );
};

export default ChatScreen;
