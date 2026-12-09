import React, { useEffect, useState } from 'react';
import { Search, Send, Link2, Check, Loader2, Users } from 'lucide-react';
import { m } from 'motion/react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../../firebase/config';
import { useAuth } from '../../context/AuthContext';
import { Chat, Community, Post, UserProfile } from '../../types/bizmunity';
import { subscribeMyChats, otherParticipant, getOrCreateDirectChat, sendMessage, isHiddenForMe } from '../../firebase/chatService';
import { getConnections, getProfilesByIds } from '../../firebase/socialService';
import { postImagesOf } from './PostMedia';
import { PostAuthorAvatar } from './CommunityAvatar';
import { Avatar, Sheet } from './ui';
import { Input, Button, listItem, haptic, toast } from '../ds';

type Payload = { kind: 'post'; post: Post } | { kind: 'community'; community: Community };

/** "Send to…" — share a post or community into a direct chat (or copy a link). */
export const ShareToChatSheet: React.FC<{ payload: Payload | null; onClose: () => void }> = ({ payload, onClose }) => {
  const { currentUser, userProfile } = useAuth();
  const me = currentUser?.uid || '';
  const [chats, setChats] = useState<Chat[]>([]);
  const [following, setFollowing] = useState<UserProfile[]>([]);
  const [q, setQ] = useState('');
  const [sent, setSent] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!payload || !me) return;
    setSent(new Set());
    setError(null);
    const un = subscribeMyChats(me, setChats);
    getConnections(me, 'following')
      .then((e) => getProfilesByIds(e.map((x) => x.targetId).slice(0, 30)))
      .then(setFollowing)
      .catch(() => {});
    return un;
  }, [payload, me]);

  if (!payload) return null;

  // people: recent chats first, then people I follow
  const people = new Map<string, { uid: string; name: string; avatar?: string; username?: string; profile?: UserProfile }>();
  chats
    .filter((c) => !isHiddenForMe(c, me) && c.requestStatus !== 'declined')
    .forEach((c) => {
      const o = otherParticipant(c, me);
      const info = c.participantInfo?.[o];
      people.set(o, { uid: o, name: info?.name || 'Member', avatar: info?.avatar, username: info?.username });
    });
  following.forEach((p) => {
    if (!people.has(p.uid)) people.set(p.uid, { uid: p.uid, name: p.name, avatar: p.avatar, username: p.username, profile: p });
  });
  const term = q.trim().toLowerCase();
  const list = [...people.values()].filter((p) => !term || p.name.toLowerCase().includes(term) || (p.username || '').toLowerCase().includes(term));

  const sendTo = async (uid: string, profile?: UserProfile) => {
    if (!userProfile) return;
    setBusy(uid);
    setError(null);
    try {
      let target = profile;
      if (!target) {
        const s = await getDoc(doc(db, 'users', uid));
        target = { id: uid, uid, ...(s.data() as any) };
      }
      const chatId = await getOrCreateDirectChat(userProfile, target!);
      const cs = await getDoc(doc(db, 'chats', chatId));
      const chat = { id: chatId, ...(cs.data() as any) } as Chat;
      if (payload.kind === 'post') {
        const imgs = postImagesOf(payload.post);
        const cover = imgs[0]?.thumbUrl || imgs[0]?.url;
        await sendMessage(
          chat,
          {
            type: 'post',
            text: '',
            sharedPost: {
              id: payload.post.id,
              content: (payload.post.content || '').slice(0, 300),
              authorName: payload.post.authorName || '',
              // v3.5.0: the card in the chat shows the community's logo + name
              ...(payload.post.communityId ? { communityId: payload.post.communityId, communityName: payload.post.communityName || '' } : {}),
              ...(cover && cover.length < 400000 ? { image: cover } : {}),
              imageCount: imgs.length,
            },
          },
          { recipientIsPrivate: !!target?.isPrivate }
        );
      } else {
        const c = payload.community;
        await sendMessage(
          chat,
          {
            type: 'community',
            text: '',
            sharedCommunity: { id: c.id, name: c.name, handle: c.handle, logoUrl: c.logoUrl && c.logoUrl.length < 2048 ? c.logoUrl : '', type: c.type || 'public' },
          },
          { recipientIsPrivate: !!target?.isPrivate }
        );
      }
      haptic();
      setSent((s) => new Set(s).add(uid));
    } catch (e: any) {
      setError(e?.code === 'permission-denied' ? "Couldn't send — they may not accept messages from you." : e?.message || 'Could not send.');
    } finally {
      setBusy(null);
    }
  };

  const copyLink = async () => {
    const url = window.location.origin + (payload.kind === 'post' ? `/?post=${payload.post.id}` : `/?community=${payload.community.id}`);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      /* ignore */
    }
    setCopied(true);
    toast('Link copied', 'success');
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <Sheet open onClose={onClose} title={payload.kind === 'post' ? 'Share post' : 'Share community'} testId="share-sheet">
      <div className="space-y-3">
        {payload.kind === 'post' && (
          <div className="flex items-center gap-2.5 rounded-2xl bg-surface px-3 py-2.5" data-testid="share-post-preview">
            <PostAuthorAvatar post={payload.post} size={34} />
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-ink">{payload.post.communityName || payload.post.authorName}</p>
              <p className="truncate text-xs text-muted">{(payload.post.content || 'Photo post').split('\n')[0]}</p>
            </div>
          </div>
        )}
        <Input icon={<Search />} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search people" className="text-sm" />
        {error && <p className="px-1 text-xs font-medium text-error">{error}</p>}
        <div className="-mx-1 max-h-72 overflow-y-auto">
          {list.length === 0 && (
            <div className="flex flex-col items-center py-6 text-center">
              <span className="mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-surface text-subtle">
                <Users className="h-5 w-5" />
              </span>
              <p className="text-sm text-muted">Chats and people you follow appear here.</p>
            </div>
          )}
          {list.map((p, i) => {
            const isSent = sent.has(p.uid);
            return (
              <m.div key={p.uid} variants={listItem} initial="hidden" animate="show" custom={i} className="flex items-center gap-3 px-1 py-2">
                <Avatar src={p.avatar} name={p.name} size={44} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{p.name}</p>
                  {p.username && <p className="truncate text-xs text-muted">@{p.username}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => sendTo(p.uid, p.profile)}
                  disabled={busy === p.uid || isSent}
                  data-testid="share-send"
                  className={`flex h-9 min-w-[84px] shrink-0 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-semibold transition-colors duration-200 ${isSent ? 'bg-surface text-muted' : 'bg-navy text-white'}`}
                >
                  {busy === p.uid ? <Loader2 className="h-4 w-4 animate-spin" /> : isSent ? <Check className="h-4 w-4" /> : <Send className="h-3.5 w-3.5" />}
                  {isSent ? 'Sent' : 'Send'}
                </button>
              </m.div>
            );
          })}
        </div>
        <Button variant="secondary" size="lg" full onClick={copyLink} icon={copied ? <Check className="h-4 w-4 text-success" /> : <Link2 className="h-4 w-4" />}>
          {copied ? 'Link copied' : 'Copy link'}
        </Button>
      </div>
    </Sheet>
  );
};
