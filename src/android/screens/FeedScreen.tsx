import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { Bell, QrCode, Plus, Send, Heart, MessageCircle, Bookmark, Share2, Trash2, Tag, Calendar, MapPin, Copy, Check, Sparkles, Lock, Loader2, MoreVertical, Maximize2 } from 'lucide-react';
import { PostAuthorAvatar } from '../components/CommunityAvatar';
import { usePostLogo, primeCommunity } from '../community/communityLogo';
import { CaptionBlock } from '../ds/Linkified';
import { ActionSheet, type SheetAction } from '../ds/Sheets';
import { Post, Community, NotificationItem, UserProfile } from '../../types/bizmunity';
import { useAuth } from '../../context/AuthContext';
import { toggleLikePost, toggleSavePost } from '../../firebase/firestoreService';
import { confirmAndDeletePost, useRemovedPostIds } from '../viewer/postActions';
import { filterFeedPosts } from '../viewer/viewerLists';
import { PostMedia, postImagesOf } from '../components/PostMedia';
import { ShareToChatSheet } from '../components/ShareToChatSheet';
import { BizmunityLogo } from '../../components/BizmunityLogo';
import { IconButton, Button } from '../ds/Button';
import { Chip, ChipRail } from '../ds/Chip';
import { Avatar } from '../ds/Avatar';
import { PostSkeleton, EmptyState } from '../ds/Card';
import { HeartIcon, RollingNumber, useOptimisticToggle } from '../ds/Like';
import { RichText } from '../ds/RichText';
import { toast } from '../ds/Toast';
import { haptic } from '../ds/haptics';
import { listItem } from '../ds/motion';
import { timeAgo } from '../ds/Bits';
import { PendingPostCard } from '../components/PendingPostCard';
import { usePostUploads } from '../../uploads/postUploadQueue';

interface FeedScreenProps {
  posts: Post[];
  communities: Community[];
  creators?: UserProfile[];
  notifications: NotificationItem[];
  likedPostIds: Set<string>;
  savedPostIds: Set<string>;
  loading: boolean;
  onRefresh: () => void;
  onOpenCreatePost: () => void;
  onOpenNotifications: () => void;
  onOpenQR: () => void;
  onCommunityClick: (communityId: string) => void;
  /** v3.4.0: opens the full-screen viewer with the list the person is looking at (active filter chip) */
  onPostClick?: (post: Post, ctx?: { list: Post[]; filter: string; rect?: DOMRect; slide?: number }) => void;
  onCreatorClick?: (userId: string) => void;
  onOpenComments: (post: Post) => void;
  onOpenAuth: () => void;
  onOpenMessages?: () => void;
  unreadMessages?: number;
}

type Filter = 'all' | 'trending' | 'announcements' | 'offers' | 'events';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'trending', label: 'Trending' },
  { id: 'announcements', label: 'Announcements' },
  { id: 'offers', label: 'Offers' },
  { id: 'events', label: 'Events' },
];

// stories the user has already opened (UI-only, kept on this device)
const SEEN_KEY = 'bz_seen_stories';
const loadSeen = (): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'));
  } catch {
    return new Set();
  }
};

export const FeedScreen: React.FC<FeedScreenProps> = ({
  posts,
  communities,
  notifications,
  likedPostIds,
  savedPostIds,
  loading,
  onRefresh,
  onOpenCreatePost,
  onOpenNotifications,
  onOpenQR,
  onCommunityClick,
  onPostClick,
  onCreatorClick,
  onOpenComments,
  onOpenAuth,
  onOpenMessages = () => {},
  unreadMessages = 0,
}) => {
  // v3.5.0 Fix 1: the communities list already holds every logo; seed the shared logo cache with it
  useEffect(() => {
    communities.forEach((c) => primeCommunity(c));
  }, [communities]);
  const { currentUser, userProfile } = useAuth();
  // v3.3.0: my own posts that are still uploading (author view only; nobody else can see them)
  const uploads = usePostUploads().filter((j) => j.uid === currentUser?.uid);
  const [sharePost, setSharePost] = useState<Post | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [seen, setSeen] = useState<Set<string>>(loadSeen);
  const firstLoad = useRef(true);
  useEffect(() => {
    if (!loading) {
      const t = window.setTimeout(() => (firstLoad.current = false), 1200);
      return () => window.clearTimeout(t);
    }
  }, [loading]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const handlePullRefresh = () => {
    setIsRefreshing(true);
    onRefresh();
    setTimeout(() => setIsRefreshing(false), 700);
  };

  const uploadIds = uploads.map((j) => j.postId).join(',');
  const removedIds = useRemovedPostIds();
  const filteredPosts = useMemo(() => {
    // a post that just finished uploading shows as its "Posted" card for a moment, not twice;
    // a post deleted here (feed or viewer) leaves at once with an exit animation
    const hidden = new Set(uploadIds ? uploadIds.split(',') : []);
    removedIds.forEach((id) => hidden.add(id));
    return filterFeedPosts(posts, filter, hidden);
  }, [posts, filter, uploadIds, removedIds]);

  const openStory = (c: Community) => {
    const next = new Set(seen);
    next.add(c.id);
    setSeen(next);
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify([...next].slice(-200)));
    } catch {
      /* ignore */
    }
    onCommunityClick(c.id);
  };

  // ---- pull to refresh (transform only) ----
  const scroller = useRef<HTMLDivElement>(null);
  const pull = useRef<{ y0: number; active: boolean }>({ y0: 0, active: false });
  const [pullY, setPullY] = useState(0);
  const onTouchStart = (e: React.TouchEvent) => {
    if ((scroller.current?.scrollTop || 0) <= 0) pull.current = { y0: e.touches[0].clientY, active: true };
  };
  const onTouchMove = (e: React.TouchEvent) => {
    if (!pull.current.active) return;
    const dy = e.touches[0].clientY - pull.current.y0;
    if (dy <= 0 || (scroller.current?.scrollTop || 0) > 0) {
      if (pullY) setPullY(0);
      return;
    }
    setPullY(Math.min(110, dy * 0.5));
  };
  const onTouchEnd = () => {
    if (pull.current.active && pullY > 64) {
      haptic();
      handlePullRefresh();
    }
    pull.current.active = false;
    setPullY(0);
  };

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden bg-white" data-testid="feed-screen">
      {/* top app bar: logo left, circular icon buttons right (no search here, it lives in Explore) */}
      <header className="z-30 flex h-16 shrink-0 items-center justify-between bg-white px-4">
        <BizmunityLogo variant="horizontal" size="sm" tone="light" />
        <div className="flex items-center gap-2">
          <IconButton label="Messages" badge={unreadMessages} onClick={currentUser ? onOpenMessages : onOpenAuth} data-testid="header-dm">
            <Send className="h-5 w-5" />
          </IconButton>
          <IconButton label="My QR code" onClick={onOpenQR}>
            <QrCode className="h-5 w-5" />
          </IconButton>
          <IconButton label="Notifications" badge={unreadCount} onClick={onOpenNotifications}>
            <Bell className="h-5 w-5" />
          </IconButton>
        </div>
      </header>

      {/* pull-to-refresh spinner */}
      <div className="pointer-events-none absolute inset-x-0 top-16 z-20 flex justify-center">
        <m.div
          className="mt-2 flex h-9 w-9 items-center justify-center rounded-full bg-white text-accent shadow-float"
          animate={{ y: isRefreshing ? 8 : pullY - 44, opacity: isRefreshing || pullY > 8 ? 1 : 0, rotate: isRefreshing ? 0 : pullY * 3 }}
          transition={{ type: 'spring', stiffness: 500, damping: 34 }}
        >
          <Loader2 className={`h-5 w-5 ${isRefreshing ? 'animate-spin' : ''}`} />
        </m.div>
      </div>

      <div
        ref={scroller}
        className="flex-1 overflow-y-auto overscroll-contain pb-nav"
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
      >
        <m.div animate={{ y: isRefreshing ? 36 : pullY }} transition={{ type: 'spring', stiffness: 500, damping: 40 }}>
          {/* stories: + New Post, then community tiles (orange ring = not opened yet) */}
          <div className="no-scrollbar flex gap-3 overflow-x-auto px-4 pb-4 pt-1" aria-label="Stories">
            <button type="button" onClick={currentUser ? onOpenCreatePost : onOpenAuth} className="flex w-[72px] shrink-0 flex-col items-center gap-1.5" data-testid="story-new-post">
              <span className="flex h-[72px] w-[72px] items-center justify-center rounded-tile border-[1.5px] border-dashed border-accent/60 bg-accent-soft text-accent">
                <Plus className="h-7 w-7" strokeWidth={2.2} />
              </span>
              <span className="w-full truncate text-center text-xs font-medium text-ink">New Post</span>
            </button>
            {communities.map((c, i) => {
              const unseen = !seen.has(c.id);
              return (
                <button key={c.id} type="button" onClick={() => openStory(c)} className="flex w-[72px] shrink-0 flex-col items-center gap-1.5">
                  <span className="relative h-[72px] w-[72px]">
                    <span className={`absolute inset-0 rounded-[20px] ${unseen ? 'bg-accent story-ring-in' : 'bg-divider'}`} style={unseen ? { animationDelay: `${i * 60}ms` } : undefined} />
                    <span className="absolute inset-[2.5px] overflow-hidden rounded-[17.5px] border-2 border-white bg-surface">
                      {c.logoUrl || c.coverUrl ? (
                        <img src={c.logoUrl || c.coverUrl} alt="" decoding="async" className="h-full w-full object-cover" />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center bg-navy text-lg font-bold text-white">{c.name.charAt(0)}</span>
                      )}
                    </span>
                    {c.type === 'private' && (
                      <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-navy text-white ring-2 ring-white">
                        <Lock className="h-2.5 w-2.5" />
                      </span>
                    )}
                  </span>
                  <span className="w-full truncate text-center text-xs font-medium text-ink">{c.name}</span>
                </button>
              );
            })}
          </div>

          {/* filter chips */}
          <ChipRail className="pb-3">
            {FILTERS.map((fl) => (
              <Chip key={fl.id} active={filter === fl.id} onClick={() => setFilter(fl.id)}>
                {fl.label}
              </Chip>
            ))}
          </ChipRail>

          {/* posts */}
          <div className="space-y-5 px-4 pt-1">
            <AnimatePresence initial={false}>
              {uploads.map((job) => (
                <PendingPostCard key={job.postId} job={job} authorAvatar={userProfile?.avatar} authorName={userProfile?.name} />
              ))}
            </AnimatePresence>
            {loading ? (
              <>
                <PostSkeleton />
                <PostSkeleton />
              </>
            ) : filteredPosts.length === 0 && uploads.length === 0 ? (
              <EmptyState
                icon={<Sparkles />}
                title={filter === 'all' ? 'Your feed is quiet' : 'Nothing here yet'}
                text="Be the first to share an announcement, offer or event with your community."
                action={
                  <Button variant="primary" arrow onClick={currentUser ? onOpenCreatePost : onOpenAuth}>
                    Create a post
                  </Button>
                }
              />
            ) : (
              <AnimatePresence initial={false}>
              {filteredPosts.map((post, i) => (
                <m.div
                  key={post.id}
                  data-testid="post-card-wrap"
                  className="overflow-hidden"
                  exit={{ opacity: 0, scale: 0.9, height: 0, marginBottom: 0, transition: { duration: 0.32, ease: [0.4, 0, 0.2, 1] } }}
                  style={{ transformOrigin: '50% 30%' }}
                >
                <FeedPostCard
                  post={post}
                  index={i}
                  animateIn={firstLoad.current}
                  liked={likedPostIds.has(post.id)}
                  saved={savedPostIds.has(post.id)}
                  isAuthor={currentUser?.uid === post.authorId}
                  signedIn={!!currentUser}
                  onOpen={(rect, slide) => onPostClick?.(post, { list: filteredPosts, filter, rect, slide })}
                  onComments={() => onOpenComments(post)}
                  onAuth={onOpenAuth}
                  onCreator={() => onCreatorClick?.(post.authorId)}
                  onCommunity={() => post.communityId && onCommunityClick(post.communityId)}
                  onShare={() => setSharePost(post)}
                />
                </m.div>
              ))}
              </AnimatePresence>
            )}
          </div>
        </m.div>
      </div>

      <ShareToChatSheet payload={sharePost ? { kind: 'post', post: sharePost } : null} onClose={() => setSharePost(null)} />
    </div>
  );
};

/** v3.2 post card: big rounded photo with the business chip, a frosted counts pill and a "1/4" badge; caption panel below. */
const FeedPostCard: React.FC<{
  post: Post;
  index: number;
  animateIn: boolean;
  liked: boolean;
  saved: boolean;
  isAuthor: boolean;
  signedIn: boolean;
  onOpen: (rect?: DOMRect, slide?: number) => void;
  onComments: () => void;
  onAuth: () => void;
  onCreator: () => void;
  onCommunity: () => void;
  onShare: () => void;
}> = React.memo(({ post, index, animateIn, liked, saved, isAuthor, signedIn, onOpen, onComments, onAuth, onCreator, onCommunity, onShare }) => {
  // v3.4.0: shared keys keep this card and the full-screen viewer in sync
  const like = useOptimisticToggle(liked, post.likesCount, (on) => toggleLikePost(post, on), () => toast('Could not update like. Try again.', 'error'), `like:${post.id}`);
  const save = useOptimisticToggle(saved, post.savesCount, (on) => toggleSavePost(post.id, on), () => toast('Could not save. Try again.', 'error'), `save:${post.id}`);
  const [copied, setCopied] = useState(false);
  const hasImages = postImagesOf(post).length > 0;
  const cardRef = useRef<HTMLElement>(null);
  const open = () => onOpen(cardRef.current?.getBoundingClientRect());
  const guard = (fn: () => void) => () => (signedIn ? fn() : onAuth());
  const title = post.communityName || post.authorName;

  const { brief } = usePostLogo(post);
  const isOwnerPost = !!brief?.ownerId && brief.ownerId === post.authorId;
  const [menuOpen, setMenuOpen] = useState(false);
  const [slide, setSlide] = useState(0);
  const typeLabel = post.type !== 'text' && post.type !== 'image' ? (post.type === 'announcement' ? 'Announcement' : post.type === 'offer' ? 'Offer' : post.type === 'event' ? 'Event' : post.type) : '';
  const menuActions: SheetAction[] = [
    { key: 'open', label: 'Open post', icon: <Maximize2 />, onSelect: () => onOpen(cardRef.current?.getBoundingClientRect(), slide) },
    { key: 'share', label: 'Send in a message', icon: <Send />, onSelect: () => (signedIn ? onShare() : onAuth()) },
    ...(post.content
      ? [{ key: 'copy', label: 'Copy text', icon: <Copy />, onSelect: () => { navigator.clipboard?.writeText(post.content).catch(() => undefined); toast('Text copied', 'success'); } }]
      : []),
    { key: 'save', label: save.on ? 'Remove from saved' : 'Save post', icon: <Bookmark />, onSelect: guard(save.toggle) },
    ...(isAuthor ? [{ key: 'delete', label: 'Delete post', icon: <Trash2 />, danger: true, onSelect: () => void confirmAndDeletePost(post) }] : []),
  ];

  const Wrapper: any = animateIn ? m.article : 'article';
  const wrapperProps = animateIn ? { variants: listItem, initial: 'hidden', animate: 'show', custom: index } : {};

  return (
    <Wrapper ref={cardRef} {...wrapperProps} className="overflow-hidden rounded-card bg-surface" data-testid="post-card" data-post-id={post.id}>
      {/* 1. header: community logo · name · OWNER · @username · time · ⋯ */}
      <div className="flex items-center gap-2.5 px-4 pt-3.5" data-testid="post-header">
        <button type="button" onClick={(e) => { e.stopPropagation(); post.communityId ? onCommunity() : onCreator(); }} aria-label={`Open ${title}`} className="shrink-0 rounded-full">
          <PostAuthorAvatar post={post} size={40} />
        </button>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="flex min-w-0 items-center gap-1.5">
            <button type="button" onClick={(e) => { e.stopPropagation(); post.communityId ? onCommunity() : onCreator(); }} className="truncate text-left text-[15px] font-semibold text-ink" data-testid="post-community-name">
              {title}
            </button>
            {isOwnerPost && (
              <span className="shrink-0 rounded-full bg-accent px-1.5 py-[1px] text-[10px] font-bold uppercase tracking-wide text-white" data-testid="post-owner-badge">
                Owner
              </span>
            )}
          </div>
          <button type="button" onClick={(e) => { e.stopPropagation(); onCreator(); }} className="block max-w-full truncate text-left text-[12px] text-muted">
            {post.authorUsername ? `@${post.authorUsername}` : post.authorName}
            {' · '}
            {timeAgo(post.createdAt || post.timestamp)}
            {typeLabel ? ` · ${typeLabel}` : ''}
          </button>
        </div>
        <button type="button" aria-label="Post options" data-testid="post-menu" onClick={(e) => { e.stopPropagation(); setMenuOpen(true); }} className="-mr-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink">
          <MoreVertical className="h-5 w-5" />
        </button>
      </div>

      {/* 2. caption, above the media (readable size, "more" / "less", tappable phone / link / email) */}
      {post.content && <CaptionBlock text={post.content} className="px-4 pt-2.5" />}

      {(post.offerDetails || post.eventDetails) && (
        <div className="space-y-3 px-4 pt-3">
          {post.offerDetails && (
          <div className="flex items-center gap-3 rounded-2xl bg-white p-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
              <Tag className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-ink">{post.offerDetails.discount || `${post.offerDetails.discountPercent || ''}% off`}</p>
              {post.offerDetails.code && <p className="truncate text-xs tracking-wide text-muted">Code {post.offerDetails.code}</p>}
            </div>
            {post.offerDetails.code && (
              <Button
                size="sm"
                variant={copied ? 'secondary' : 'accent'}
                icon={copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                onClick={() => {
                  navigator.clipboard?.writeText(post.offerDetails!.code!).catch(() => undefined);
                  haptic();
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1600);
                }}
              >
                {copied ? 'Copied' : 'Copy'}
              </Button>
            )}
          </div>
        )}

        {post.eventDetails && (
          <div className="space-y-1 rounded-2xl bg-white p-3 text-sm">
            <p className="flex items-center gap-2 font-semibold text-ink">
              <Calendar className="h-4 w-4 text-accent" /> {post.eventDetails.title || 'Community event'}
            </p>
            <p className="pl-6 text-xs text-muted">
              {post.eventDetails.date}
              {post.eventDetails.time ? ` · ${post.eventDetails.time}` : ''}
            </p>
            {post.eventDetails.location && (
              <p className="flex items-center gap-1.5 pl-6 text-xs text-muted">
                <MapPin className="h-3.5 w-3.5" /> {post.eventDetails.location}
              </p>
            )}
          </div>
        )}
        </div>
      )}

      {/* 3. media in its saved ratio (swipeable carousel) */}
      {hasImages && (
        <div className="px-3 pt-3">
          <PostMedia
            post={post}
            dots
            onIndexChange={setSlide}
            onOpen={(i) => onOpen(cardRef.current?.getBoundingClientRect(), i)}
            onDoubleTapLike={guard(() => {
              if (!like.on) like.toggle();
            })}
          />
        </div>
      )}

      {/* 4. action row: like · comment · share · (delete) · save */}
      <div className="flex items-center px-2 pt-1.5" data-testid="post-actions">
        <button type="button" onClick={guard(like.toggle)} aria-label={like.on ? 'Unlike' : 'Like'} aria-pressed={like.on} className="flex h-11 items-center gap-1.5 rounded-full px-2 text-sm font-semibold text-ink" data-testid="like-post">
          <HeartIcon liked={like.on} size={22} />
          <RollingNumber value={like.count} />
        </button>
        <button type="button" onClick={onComments} aria-label="Comments" className="flex h-11 items-center gap-1.5 rounded-full px-2 text-sm font-semibold text-ink" data-testid="comment-post">
          <MessageCircle className="h-[22px] w-[22px]" />
          <RollingNumber value={post.commentsCount || 0} />
        </button>
        <button
          type="button"
          onClick={() => {
            if (!signedIn) {
              navigator.clipboard?.writeText(window.location.href).catch(() => undefined);
              toast('Link copied', 'success');
              return;
            }
            onShare();
          }}
          data-testid="share-post"
          aria-label="Share"
          className="flex h-11 w-11 items-center justify-center rounded-full text-ink"
        >
          <Send className="h-[21px] w-[21px]" />
        </button>
        <span className="flex-1" />
        {isAuthor && (
          <button type="button" aria-label="Delete post" data-testid="delete-post" onClick={() => confirmAndDeletePost(post)} className="flex h-11 w-11 items-center justify-center rounded-full text-muted">
            <Trash2 className="h-[19px] w-[19px]" />
          </button>
        )}
        <button type="button" onClick={guard(save.toggle)} aria-label={save.on ? 'Unsave' : 'Save'} aria-pressed={save.on} className="flex h-11 w-11 items-center justify-center rounded-full text-ink" data-testid="save-post">
          <m.span key={save.on ? 's1' : 's0'} initial={save.on ? { scale: 0.5, y: -3 } : false} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 700, damping: 14 }} className="inline-flex">
            <Bookmark className={`h-[21px] w-[21px] ${save.on ? 'fill-navy text-navy' : ''}`} />
          </m.span>
        </button>
      </div>

      {/* 5. likes + comments preview */}
      <div className="space-y-0.5 px-4 pb-3.5" data-testid="post-meta">
        {like.count > 0 && (
          <p className="text-[13.5px] font-semibold text-ink">
            {like.count === 1 ? '1 like' : `${like.count.toLocaleString()} likes`}
          </p>
        )}
        {(post.commentsCount || 0) > 0 ? (
          <button type="button" onClick={onComments} className="text-[13.5px] text-muted" data-testid="post-comments-preview">
            {post.commentsCount === 1 ? 'View 1 comment' : `View all ${post.commentsCount} comments`}
          </button>
        ) : (
          <button type="button" onClick={signedIn ? onComments : onAuth} className="text-[13.5px] text-subtle">
            Add a comment…
          </button>
        )}
      </div>
      <ActionSheet open={menuOpen} onClose={() => setMenuOpen(false)} actions={menuActions} testId="post-menu-sheet" />
    </Wrapper>
  );
});
FeedPostCard.displayName = 'FeedPostCard';

export default FeedScreen;
