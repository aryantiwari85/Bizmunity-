import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, m as M } from 'motion/react';
import { Send, ImagePlus, X, Reply, Trash2, Pin, PinOff, MessageCircle, Loader2, VolumeX } from 'lucide-react';
import type { SubCommunity, SubMember, SubMessage } from '../../../types/subCommunity';
import {
  subscribeSubMessages, sendSubMessage, deleteSubMessage, pinSubMessage, imageToDataUrl, tsMillis, isChatMuted, Me, SUB_MSG_MAX,
} from '../../../firebase/subCommunityService';
import { ActionSheet, Avatar, EmptyState, Skeleton, Button, toast, confirmDialog, EASE } from '../../ds';
import { errText, PhotoOverlay } from './SubBits';

const dayLabel = (ms: number) => {
  const d = new Date(ms);
  const t = new Date();
  const y = new Date(Date.now() - 86400000);
  if (d.toDateString() === t.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: d.getFullYear() === t.getFullYear() ? undefined : 'numeric' });
};
const timeLabel = (ms: number) => new Date(ms).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

/** Real-time group chat with Instagram-style bubbles (same look as DMs): text, photo, reply, delete, pin. */
export const SubChat: React.FC<{ sub: SubCommunity; me: Me; myMember: SubMember | null; isAdmin: boolean; avatars: Record<string, string> }> = ({ sub, me, myMember, isAdmin, avatars }) => {
  const [msgs, setMsgs] = useState<SubMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [reply, setReply] = useState<SubMessage | null>(null);
  const [sending, setSending] = useState(false);
  const [menu, setMenu] = useState<SubMessage | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const muted = isChatMuted(myMember);
  const canWrite = myMember?.status === 'active' && !muted;

  useEffect(() => {
    setMsgs(null);
    return subscribeSubMessages(sub.id, (l) => {
      setMsgs(l);
      setError(null);
    }, (e) => {
      setError(errText(e, "Couldn't load the chat."));
      setMsgs([]);
    });
  }, [sub.id]);
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs?.length]);

  const send = async (imageUrl?: string, force = false) => {
    if ((sending && !force) || (!text.trim() && !imageUrl)) return;
    setSending(true);
    const t = text;
    try {
      await sendSubMessage(sub, me, { text: imageUrl ? '' : t, imageUrl, replyTo: reply });
      if (!imageUrl) setText('');
      setReply(null);
    } catch (e) {
      toast(errText(e, "Message not sent."), 'error');
    } finally {
      setSending(false);
    }
  };
  const pickImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setSending(true);
    try {
      const url = await imageToDataUrl(f, 1080, 300_000);
      await send(url, true);
    } catch (err) {
      toast(errText(err, "Couldn't send that photo."), 'error');
      setSending(false);
    }
  };

  const pinned = sub.pinnedMessage;
  const jumpTo = (id: string) => {
    const el = listRef.current?.querySelector(`[data-msg-id="${id}"]`) as HTMLElement | null;
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.animate?.([{ opacity: 0.4 }, { opacity: 1 }], { duration: 700 });
    } else toast('That message is older than what is loaded.', 'info');
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="sub-chat">
      {pinned && (
        <button type="button" onClick={() => jumpTo(pinned.id)} className="mx-3 mt-2 flex shrink-0 items-center gap-2.5 rounded-2xl bg-accent-soft px-3 py-2 text-left" data-testid="sub-pinned">
          <Pin className="h-4 w-4 shrink-0 text-accent" />
          <span className="min-w-0 flex-1">
            <span className="block text-[11px] font-semibold text-accent-dark">Pinned · {pinned.senderName}</span>
            <span className="block truncate text-sm text-ink">{pinned.text}</span>
          </span>
          {isAdmin && (
            <span
              role="button"
              aria-label="Unpin"
              onClick={(e) => {
                e.stopPropagation();
                void pinSubMessage(sub.id, null).catch((er) => toast(errText(er), 'error'));
              }}
              className="flex h-8 w-8 items-center justify-center rounded-full text-muted"
            >
              <X className="h-4 w-4" />
            </span>
          )}
        </button>
      )}
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3 pt-2" role="log" aria-live="polite">
        {msgs === null ? (
          <div className="space-y-3 pt-2">
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} className={`h-10 rounded-[20px] ${i % 2 ? 'ml-auto w-1/2' : 'w-2/3'}`} />)}
          </div>
        ) : error ? (
          <EmptyState icon={<MessageCircle />} title="Chat didn't load" text={error} />
        ) : msgs.length === 0 ? (
          <EmptyState icon={<MessageCircle />} title="Say hello 👋" text={`This is the start of ${sub.name}. Messages are only visible to its members.`} />
        ) : (
          msgs.map((m, i) => {
            const mine = m.senderId === me.uid;
            const prev = msgs[i - 1];
            const next = msgs[i + 1];
            const t = tsMillis(m.createdAt) || Date.now();
            const newDay = !prev || new Date(tsMillis(prev.createdAt)).toDateString() !== new Date(t).toDateString();
            const groupedWithPrev = !newDay && prev?.senderId === m.senderId && t - tsMillis(prev.createdAt) < 5 * 60000;
            const groupedWithNext = next && next.senderId === m.senderId && tsMillis(next.createdAt) - t < 5 * 60000;
            const tail = mine ? (groupedWithNext ? 'rounded-br-[8px]' : 'rounded-br-[6px]') : groupedWithNext ? 'rounded-bl-[8px]' : 'rounded-bl-[6px]';
            const bubble = mine ? `bg-navy text-white rounded-[20px] ${tail}` : `bg-surface text-ink rounded-[20px] ${tail}`;
            return (
              <React.Fragment key={m.id}>
                {newDay && <p className="py-3 text-center text-[11px] font-semibold text-subtle">{dayLabel(t)}</p>}
                <M.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, ease: EASE }}
                  className={`flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'} ${groupedWithPrev ? 'pt-1' : 'pt-3'}`}
                  data-msg-id={m.id}
                >
                  {!mine && (
                    <span className="w-7 shrink-0">{!groupedWithNext && <Avatar src={m.senderAvatar || avatars[m.senderId]} name={m.senderName} size={28} />}</span>
                  )}
                  <div className={`flex max-w-[78%] flex-col ${mine ? 'items-end' : 'items-start'}`}>
                    {!mine && !groupedWithPrev && <span className="mb-0.5 ml-3 text-[11px] font-semibold text-muted">{m.senderName}</span>}
                    {m.replyTo && (
                      <span className={`mb-[-6px] max-w-full truncate rounded-[16px] border border-divider bg-white px-3 pb-2.5 pt-1.5 text-xs text-muted ${mine ? 'mr-1' : 'ml-1'}`}>
                        <Reply className="mr-1 inline h-3 w-3" />
                        {m.replyTo.senderName}: {m.replyTo.text}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setMenu(m)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setMenu(m);
                      }}
                      className="relative text-left"
                      data-testid="sub-message"
                      data-mine={mine ? '1' : '0'}
                      aria-label={`Message from ${m.senderName}`}
                    >
                      {m.type === 'image' && m.imageUrl ? (
                        <span className={`block overflow-hidden ${bubble} p-1`}>
                          <img
                            src={m.imageUrl}
                            alt="Photo"
                            className="block max-h-[320px] w-[220px] rounded-[16px] object-cover"
                            onClick={(e) => {
                              e.stopPropagation();
                              setViewer(m.imageUrl!);
                            }}
                          />
                          {m.text && <span className="block px-2 py-1.5 text-[15px]">{m.text}</span>}
                        </span>
                      ) : (
                        <span className={`inline-block whitespace-pre-wrap break-words px-4 py-2.5 text-[15px] leading-[1.35] ${bubble}`}>{m.text}</span>
                      )}
                    </button>
                    {!groupedWithNext && <span className={`mt-1 text-[10px] text-subtle ${mine ? 'mr-1' : 'ml-1'}`}>{timeLabel(t)}</span>}
                  </div>
                </M.div>
              </React.Fragment>
            );
          })
        )}
      </div>

      <div className="shrink-0 border-t border-divider bg-white px-3 pb-safe pt-2">
        <AnimatePresence>
          {reply && (
            <M.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mb-2 flex items-center gap-2 rounded-2xl bg-surface px-3 py-2" data-testid="sub-reply-preview">
              <Reply className="h-4 w-4 shrink-0 text-accent" />
              <span className="min-w-0 flex-1 truncate text-xs text-muted">
                Replying to <strong className="text-ink">{reply.senderName}</strong>: {reply.text || 'Photo'}
              </span>
              <button type="button" aria-label="Cancel reply" onClick={() => setReply(null)} className="flex h-8 w-8 items-center justify-center rounded-full text-muted">
                <X className="h-4 w-4" />
              </button>
            </M.div>
          )}
        </AnimatePresence>
        {!canWrite ? (
          <div className="mb-2 flex items-center justify-center gap-2 rounded-2xl bg-surface px-3 py-3 text-sm text-muted" data-testid="sub-chat-muted">
            <VolumeX className="h-4 w-4" />
            {muted
              ? `An admin muted you in this chat until ${new Date(tsMillis(myMember?.chatMutedUntil)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}.`
              : 'Join to send messages.'}
          </div>
        ) : (
          <div className="mb-2 flex items-end gap-2">
            <label className={`flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-surface text-ink ${sending ? 'opacity-50' : ''}`} aria-label="Send a photo" data-testid="sub-chat-image">
              <ImagePlus className="h-5 w-5" />
              <input type="file" accept="image/*" className="hidden" onChange={pickImage} disabled={sending} />
            </label>
            <div className="ds-field relative flex min-h-11 flex-1 items-end rounded-[22px] bg-surface pl-4 pr-1">
              <textarea
                ref={inputRef}
                rows={1}
                value={text}
                maxLength={SUB_MSG_MAX}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
                placeholder="Message…"
                aria-label="Message"
                className="max-h-28 min-h-11 flex-1 resize-none bg-transparent py-[11px] text-[15px] text-ink placeholder:text-subtle focus:outline-none"
                data-testid="sub-chat-input"
              />
              <button
                type="button"
                onClick={() => void send()}
                disabled={!text.trim() || sending}
                aria-label="Send"
                className="mb-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-white disabled:bg-[#ffc999]"
                data-testid="sub-chat-send"
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </button>
            </div>
          </div>
        )}
      </div>

      <ActionSheet
        open={!!menu}
        onClose={() => setMenu(null)}
        title={menu ? `${menu.senderName}` : undefined}
        testId="sub-msg-menu"
        actions={
          menu
            ? [
                ...(canWrite ? [{ key: 'reply', label: 'Reply', icon: <Reply />, onSelect: () => { setReply(menu); inputRef.current?.focus(); } }] : []),
                ...(isAdmin
                  ? [
                      sub.pinnedMessage?.id === menu.id
                        ? { key: 'unpin', label: 'Unpin', icon: <PinOff />, onSelect: () => void pinSubMessage(sub.id, null).catch((e) => toast(errText(e), 'error')) }
                        : { key: 'pin', label: 'Pin message', hint: 'Shown at the top of the chat for everyone', icon: <Pin />, onSelect: () => void pinSubMessage(sub.id, menu).then(() => toast('Message pinned', 'success')).catch((e) => toast(errText(e), 'error')) },
                    ]
                  : []),
                ...(menu.senderId === me.uid || isAdmin
                  ? [
                      {
                        key: 'delete',
                        label: menu.senderId === me.uid ? 'Delete message' : 'Delete for everyone',
                        danger: true,
                        icon: <Trash2 />,
                        onSelect: async () => {
                          const target = menu;
                          const ok = await confirmDialog({ title: 'Delete this message?', description: 'It will be removed for everyone in the chat.', confirmLabel: 'Delete', variant: 'danger' });
                          if (!ok) return;
                          try {
                            await deleteSubMessage(sub.id, target.id);
                            if (sub.pinnedMessage?.id === target.id) await pinSubMessage(sub.id, null).catch(() => {});
                          } catch (e) {
                            toast(errText(e), 'error');
                          }
                        },
                      },
                    ]
                  : []),
              ]
            : []
        }
      />
      <PhotoOverlay src={viewer} onClose={() => setViewer(null)} />
    </div>
  );
};
