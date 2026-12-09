/**
 * v3.4.0 Instagram-Reels-style full-screen post viewer.
 * Route: #/post-viewer/:postId?context=feed|community|profile (hash route, see viewerLists.ts).
 *
 * - Vertical pager: one post per screen, swipe up = next, down = previous, flick momentum, snap.
 *   Only the current post +/- 1 is rendered (virtualized); the next posts' first photos are preloaded.
 * - Horizontal: carousel slides of the current post. ONE pointer handler owns the screen and locks the
 *   axis after ~8 px (gesture.ts), so the two swipes never conflict; vertical always changes posts.
 * - Double-tap media = like with a heart burst. Wheel / arrow keys work on desktop.
 * - Infinite list: asks for more posts when 3 remain; skeleton while loading; error state with Retry;
 *   "You're all caught up" at the end. First-open "swipe up" hint, shown once (localStorage).
 * - Back arrow, Android back (back stack) and the browser back all close it; the feed below never unmounts,
 *   so its scroll position is exactly where it was.
 * Animations are transform/opacity only.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { m } from 'motion/react';
import { ArrowLeft, MoreVertical, ChevronUp, RotateCw, Share2, Bookmark, Flag, Trash2, Link2, CheckCircle2 } from 'lucide-react';
import type { Community, Post } from '../../types/bizmunity';
import { useAuth } from '../../context/AuthContext';
import { postImagesOf } from '../components/PostMedia';
import { loadInlinePhoto } from '../../uploads/inlinePhotos';
import { ShareToChatSheet } from '../components/ShareToChatSheet';
import { useBackHandler } from '../ds/backStack';
import { ActionSheet, ReasonSheet, type SheetAction } from '../ds/Sheets';
import { toast } from '../ds/Toast';
import { useOptimisticToggle } from '../ds/Like';
import { toggleLikePost, toggleSavePost } from '../../firebase/firestoreService';
import { reportUser } from '../../firebase/chatService';
import { ViewerPostPage, type SlideHandle } from './ViewerPostPage';
import { lockAxis, rubberBand, settleDirection, velocityOf, isDoubleTap, COVERFLOW, type Axis } from './gesture';
import { mergeStableIds, shouldPrefetch, type ViewerContext } from './viewerLists';
import { confirmAndDeletePost, useRemovedPostIds } from './postActions';

export const HINT_KEY = 'bz_viewer_swipe_hint_v1';

export interface PostViewerScreenProps {
  context: ViewerContext;
  title?: string;
  startId: string;
  /** the live list the viewer walks (same order as the screen it was opened from) */
  list: Post[];
  communities: Community[];
  likedPostIds: Set<string>;
  savedPostIds: Set<string>;
  hasMore: boolean;
  loadingMore: boolean;
  error?: string | null;
  originRect?: DOMRect | null;
  /** v3.5.0: the photo of the start post to open on (the one the Home card showed) */
  startSlide?: number;
  onLoadMore: () => void;
  onRetry: () => void;
  onClose: (lastPostId?: string) => void;
  onOpenComments: (post: Post) => void;
  onOpenAuth: () => void;
  onOpenProfile: (uid: string) => void;
  onOpenCommunity: (communityId: string) => void;
  onIndexChange?: (postId: string) => void;
}

const END = '__end__';

export const PostViewerScreen: React.FC<PostViewerScreenProps> = ({
  context,
  title,
  startId,
  list,
  communities,
  likedPostIds,
  savedPostIds,
  hasMore,
  loadingMore,
  error,
  originRect,
  startSlide,
  onLoadMore,
  onRetry,
  onClose,
  onOpenComments,
  onOpenAuth,
  onOpenProfile,
  onOpenCommunity,
  onIndexChange,
}) => {
  const { currentUser } = useAuth();
  const removed = useRemovedPostIds();

  // ---------- stable list ----------
  const byId = useRef(new Map<string, Post>());
  list.forEach((p) => byId.current.set(p.id, p));
  const liveIds = useMemo(() => list.map((p) => p.id), [list]);
  const [ids, setIds] = useState<string[]>(() => mergeStableIds([], liveIds, removed));
  useEffect(() => {
    setIds((cur) => {
      const next = mergeStableIds(cur, liveIds, removed);
      return next.length === cur.length && next.every((x, i) => x === cur[i]) ? cur : next;
    });
  }, [liveIds, removed]);
  const pages = useMemo(() => [...ids, END], [ids]);

  // ---------- index ----------
  const [idx, setIdx] = useState(() => Math.max(0, ids.indexOf(startId)));
  const curId = pages[Math.min(idx, pages.length - 1)];
  // keep the same post on screen when the list above it changes (a deletion keeps the index -> next post)
  const lastIdRef = useRef(curId);
  useEffect(() => {
    const keep = lastIdRef.current;
    const at = keep && keep !== END ? ids.indexOf(keep) : -1;
    if (at >= 0 && at !== idx) setIdx(at);
    else if (idx > pages.length - 1) setIdx(pages.length - 1);
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    lastIdRef.current = curId;
    if (curId !== END) onIndexChange?.(curId);
  }, [curId]); // eslint-disable-line react-hooks/exhaustive-deps

  // per-post slide index (kept when you swipe away and back)
  const [slideOf, setSlideOf] = useState<Record<string, number>>(() => (startSlide ? { [startId]: startSlide } : {}));
  const slideHandles = useRef<Record<string, SlideHandle | null>>({});
  const registerSlides = useCallback((postId: string, h: SlideHandle | null) => {
    slideHandles.current[postId] = h;
  }, []);

  // ---------- size ----------
  const root = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 360, h: 800 });
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth || 360, h: el.clientHeight || 800 });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = size.h;

  // apply the pager position (transform only)
  const animateNext = useRef(false);
  useLayoutEffect(() => {
    const el = track.current;
    if (!el) return;
    el.style.transition = animateNext.current ? 'transform 360ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
    el.style.transform = `translate3d(0, ${-idx * H}px, 0)`;
    animateNext.current = false;
  }, [idx, H]);

  const go = useCallback(
    (dir: -1 | 1) => {
      setIdx((i) => {
        const n = Math.min(pages.length - 1, Math.max(0, i + dir));
        if (n !== i) animateNext.current = true;
        return n;
      });
    },
    [pages.length]
  );

  // ---------- pagination + preloading ----------
  useEffect(() => {
    if (shouldPrefetch(idx, ids.length, hasMore, loadingMore)) onLoadMore();
  }, [idx, ids.length, hasMore, loadingMore]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    [idx + 1, idx + 2].forEach((i) => {
      const p = byId.current.get(pages[i]);
      const first = p ? postImagesOf(p)[0] : null;
      if (!first) return;
      if (first.path?.startsWith('postPhotos/')) void loadInlinePhoto(first.path);
      else if (first.url && !first.url.startsWith('data:')) {
        const img = new Image();
        img.decoding = 'async';
        img.src = first.url;
      }
    });
  }, [idx, pages]);

  // ---------- first-open hint ----------
  const [hint, setHint] = useState(false);
  useEffect(() => {
    let seen = false;
    try {
      seen = localStorage.getItem(HINT_KEY) === '1';
    } catch {
      /* ignore */
    }
    if (seen || ids.length < 2) return;
    setHint(true);
    try {
      localStorage.setItem(HINT_KEY, '1');
    } catch {
      /* ignore */
    }
    const t = window.setTimeout(() => setHint(false), 3600);
    return () => window.clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (idx > 0) setHint(false);
  }, [idx]);

  // ---------- overlays inside the viewer ----------
  const [menuPost, setMenuPost] = useState<Post | null>(null);
  const [reportPost, setReportPost] = useState<Post | null>(null);
  const [sharePost, setSharePost] = useState<Post | null>(null);
  const close = useCallback(() => onClose(curId !== END ? curId : undefined), [onClose, curId]);
  useBackHandler(true, close);

  // ---------- gestures (one handler, axis lock) ----------
  const g = useRef<{
    id: number;
    x0: number;
    y0: number;
    t0: number;
    axis: Axis | 'none';
    samples: { t: number; v: number }[];
    slide: SlideHandle | null;
  } | null>(null);
  const suppressClick = useRef(0);
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);
  const [heart, setHeart] = useState<{ x: number; y: number; key: number } | null>(null);
  const curPost = curId !== END ? byId.current.get(curId) || null : null;
  const like = useOptimisticToggle(
    curPost ? likedPostIds.has(curPost.id) : false,
    curPost?.likesCount || 0,
    (on) => (curPost ? toggleLikePost(curPost, on) : Promise.resolve()),
    () => toast('Could not update like. Try again.', 'error'),
    curPost ? `like:${curPost.id}` : undefined
  );
  const save = useOptimisticToggle(
    curPost ? savedPostIds.has(curPost.id) : false,
    curPost?.savesCount || 0,
    (on) => (curPost ? toggleSavePost(curPost.id, on) : Promise.resolve()),
    () => toast('Could not save. Try again.', 'error'),
    curPost ? `save:${curPost.id}` : undefined
  );

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const t = e.target as HTMLElement;
    if (t.closest('[data-viewer-noswipe]') || t.closest('[role="dialog"]')) return;
    g.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: performance.now(), axis: null, samples: [{ t: performance.now(), v: 0 }], slide: slideHandles.current[curId] || null };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x0;
    const dy = e.clientY - s.y0;
    if (!s.axis) {
      const a = lockAxis(dx, dy);
      if (!a) return;
      // horizontal on a post without slides does nothing (no conflict, no accidental paging)
      s.axis = a === 'x' && !(s.slide && s.slide.count > 1) ? 'none' : a;
      try {
        root.current?.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      setHint(false);
    }
    const now = performance.now();
    if (s.axis === 'y') {
      s.samples.push({ t: now, v: dy });
      const atEdge = (dy > 0 && idx === 0) || (dy < 0 && idx >= pages.length - 1);
      const off = rubberBand(dy, atEdge, H);
      if (track.current) {
        track.current.style.transition = 'none';
        track.current.style.transform = `translate3d(0, ${-idx * H + off}px, 0)`;
      }
    } else if (s.axis === 'x' && s.slide?.el) {
      s.samples.push({ t: now, v: dx });
      const atEdge = (dx > 0 && s.slide.index === 0) || (dx < 0 && s.slide.index >= s.slide.count - 1);
      if (s.slide.drag) {
        // v3.4.1 cover-flow carousel paints its own cards (tilt / scale / fade) every frame
        s.slide.drag(rubberBand(dx, atEdge, s.slide.pitch || size.w));
        return;
      }
      const off = rubberBand(dx, atEdge, size.w);
      s.slide.el.style.transition = 'none';
      s.slide.el.style.transform = `translate3d(${-s.slide.index * size.w + off}px, 0, 0)`;
    }
  };
  const finish = (e: React.PointerEvent, cancelled = false) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    g.current = null;
    const dx = e.clientX - s.x0;
    const dy = e.clientY - s.y0;
    if (s.axis === 'y') {
      suppressClick.current = performance.now() + 80;
      const v = velocityOf(s.samples);
      const dir = cancelled ? 0 : settleDirection(dy, v, H, idx > 0, idx < pages.length - 1);
      if (dir) go(dir);
      else if (track.current) {
        track.current.style.transition = 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1)';
        track.current.style.transform = `translate3d(0, ${-idx * H}px, 0)`;
      }
      return;
    }
    if (s.axis === 'x' && s.slide) {
      suppressClick.current = performance.now() + 80;
      const v = velocityOf(s.samples);
      const dir = cancelled
        ? 0
        : s.slide.drag
          ? settleDirection(dx, v, s.slide.cardW || size.w, s.slide.index > 0, s.slide.index < s.slide.count - 1, COVERFLOW.commit)
          : settleDirection(dx, v, size.w, s.slide.index > 0, s.slide.index < s.slide.count - 1);
      const next = s.slide.index + dir;
      if (dir) {
        const pid = curId;
        setSlideOf((m0) => ({ ...m0, [pid]: next }));
      } else if (s.slide.spring) {
        s.slide.spring();
      } else if (s.slide.el) {
        s.slide.el.style.transition = 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1)';
        s.slide.el.style.transform = `translate3d(${-s.slide.index * size.w}px, 0, 0)`;
      }
      return;
    }
    if (s.axis === 'none') {
      suppressClick.current = performance.now() + 80;
      return;
    }
    // a tap: double-tap on the media likes the post
    const t = e.target as HTMLElement;
    if (cancelled || t.closest('[data-viewer-ui]') || t.closest('button') || !curPost) return;
    const rect = root.current!.getBoundingClientRect();
    const tap = { t: performance.now(), x: e.clientX - rect.left, y: e.clientY - rect.top };
    if (isDoubleTap(lastTap.current, tap)) {
      lastTap.current = null;
      if (!currentUser) {
        toast('Sign in to like posts', 'info', 2500, { label: 'Sign in', onClick: onOpenAuth });
        return;
      }
      setHeart({ x: tap.x, y: tap.y, key: Date.now() });
      if (!like.on) void like.toggle();
    } else lastTap.current = tap;
  };
  // swallow the click that follows a swipe so a button under the finger never fires
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onClick = (e: MouseEvent) => {
      if (performance.now() < suppressClick.current) {
        e.stopPropagation();
        e.preventDefault();
      }
    };
    el.addEventListener('click', onClick, true);
    return () => el.removeEventListener('click', onClick, true);
  }, []);

  // desktop: wheel + arrow keys
  const wheel = useRef({ acc: 0, until: 0 });
  const onWheel = (e: React.WheelEvent) => {
    if ((e.target as HTMLElement).closest('[data-viewer-noswipe],[role="dialog"]')) return;
    const now = performance.now();
    if (now < wheel.current.until) return;
    if (Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
      wheel.current.acc += e.deltaY;
      if (Math.abs(wheel.current.acc) > 60) {
        go(wheel.current.acc > 0 ? 1 : -1);
        wheel.current = { acc: 0, until: now + 450 };
      }
    } else {
      const sl = slideHandles.current[curId];
      if (sl && Math.abs(e.deltaX) > 30) {
        const n = Math.min(sl.count - 1, Math.max(0, sl.index + (e.deltaX > 0 ? 1 : -1)));
        setSlideOf((m0) => ({ ...m0, [curId]: n }));
        wheel.current = { acc: 0, until: now + 450 };
      }
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const a = document.activeElement as HTMLElement | null;
      if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) return;
      if (document.querySelector('[role="alertdialog"]') || root.current?.querySelector('[role="dialog"]') || document.querySelector('[data-testid="comments-title"]')) return;
      if (e.key === 'ArrowDown') go(1);
      else if (e.key === 'ArrowUp') go(-1);
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const sl = slideHandles.current[curId];
        if (!sl) return;
        const n = Math.min(sl.count - 1, Math.max(0, sl.index + (e.key === 'ArrowRight' ? 1 : -1)));
        setSlideOf((m0) => ({ ...m0, [curId]: n }));
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, curId]);

  // ---------- menu actions ----------
  const shareLink = async (p: Post) => {
    const text = `${p.communityName || p.authorName || 'Bizmunity'}: ${(p.content || '').slice(0, 120)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Bizmunity', text });
        return;
      }
    } catch {
      return; // the person closed the share sheet
    }
    navigator.clipboard?.writeText(text).catch(() => undefined);
    toast('Copied to share', 'success');
  };
  const menuActions = (p: Post): SheetAction[] => {
    const own = currentUser?.uid === p.authorId;
    const acts: SheetAction[] = [
      { key: 'share', label: 'Send in a message', icon: <Share2 />, onSelect: () => (currentUser ? setSharePost(p) : onOpenAuth()) },
      { key: 'copy', label: 'Share via…', icon: <Link2 />, onSelect: () => shareLink(p) },
      {
        key: 'save',
        label: save.on ? 'Remove from saved' : 'Save post',
        icon: <Bookmark />,
        onSelect: () => {
          if (!currentUser) return onOpenAuth();
          const was = save.on;
          void save.toggle().then(() => toast(was ? 'Removed from saved' : 'Saved', 'success'));
        },
      },
    ];
    if (!own) acts.push({ key: 'report', label: 'Report post', icon: <Flag />, onSelect: () => (currentUser ? setReportPost(p) : onOpenAuth()) });
    if (own) acts.push({ key: 'delete', label: 'Delete post', icon: <Trash2 />, danger: true, onSelect: () => void confirmAndDeletePost(p) });
    return acts;
  };

  // ---------- origin (shared-element-ish fade/scale from the tapped card) ----------
  const origin = useMemo(() => {
    const r = root.current?.getBoundingClientRect();
    if (!originRect || !r) return '50% 50%';
    return `${originRect.left - r.left + originRect.width / 2}px ${originRect.top - r.top + originRect.height / 2}px`;
  }, [originRect]); // eslint-disable-line react-hooks/exhaustive-deps

  const communityOf = (p: Post) => communities.find((c) => c.id === p.communityId) || null;
  const lo = Math.max(0, idx - 1);
  const hi = Math.min(pages.length - 1, idx + 1);

  return (
    <m.div
      className="absolute inset-0 z-[125] overflow-hidden bg-black text-white"
      style={{ transformOrigin: origin }}
      initial={{ opacity: 0, scale: originRect ? 0.86 : 0.96 }}
      animate={{ opacity: 1, scale: 1, transition: { type: 'spring', stiffness: 380, damping: 34, mass: 0.9 } }}
      exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.2 } }}
    >
    <div
      ref={root}
      className="absolute inset-0 overflow-hidden"
      style={{ touchAction: 'none' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => finish(e)}
      onPointerCancel={(e) => finish(e, true)}
      onWheel={onWheel}
      role="region"
      aria-roledescription="post viewer"
      aria-label="Post viewer"
      data-testid="post-viewer"
      data-context={context}
      data-index={idx}
      data-current={curId}
    >
      <div ref={track} className="absolute inset-0 will-change-transform">
        {pages.slice(lo, hi + 1).map((pid, k) => {
          const i = lo + k;
          const style = { top: i * H, height: H } as React.CSSProperties;
          if (pid === END) {
            return (
              <div key={END} className="absolute inset-x-0" style={style}>
                <EndPage loading={hasMore || loadingMore} error={error || null} onRetry={onRetry} onBack={close} empty={ids.length === 0} />
              </div>
            );
          }
          const p = byId.current.get(pid);
          if (!p) return null;
          return (
            <div key={pid} className="absolute inset-x-0" style={style} aria-hidden={i !== idx}>
              <ViewerPostPage
                post={p}
                community={communityOf(p)}
                active={i === idx}
                near
                liked={likedPostIds.has(p.id)}
                saved={savedPostIds.has(p.id)}
                signedIn={!!currentUser}
                slideIndex={slideOf[p.id] || 0}
                onSlideIndex={(n) => setSlideOf((m0) => ({ ...m0, [p.id]: n }))}
                registerSlides={registerSlides}
                heart={i === idx ? heart : null}
                onComments={() => onOpenComments(p)}
                onShare={() => (currentUser ? setSharePost(p) : shareLink(p))}
                onMenu={() => setMenuPost(p)}
                onAuth={onOpenAuth}
                onCommunity={() => p.communityId && onOpenCommunity(p.communityId)}
                onProfile={() => onOpenProfile(p.authorId)}
                width={size.w}
              />
            </div>
          );
        })}
      </div>

      {/* top bar: back arrow, context, three-dot menu */}
      <div data-viewer-ui className="absolute inset-x-0 top-0 z-20 flex items-center justify-between px-2" style={{ paddingTop: 'calc(var(--sat) + 8px)' }}>
        <button type="button" onClick={close} aria-label="Back" data-testid="viewer-back" className="flex h-11 w-11 items-center justify-center rounded-full bg-black/25 text-white backdrop-blur-md">
          <ArrowLeft className="h-6 w-6" />
        </button>
        <span className="truncate px-2 text-[15px] font-bold text-white drop-shadow" data-testid="viewer-title">
          {title || (context === 'community' ? 'Community' : context === 'profile' ? 'Posts' : 'Feed')}
        </span>
        <button
          type="button"
          onClick={() => curPost && setMenuPost(curPost)}
          disabled={!curPost}
          aria-label="More options"
          data-testid="viewer-menu"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-black/25 text-white backdrop-blur-md disabled:opacity-0"
        >
          <MoreVertical className="h-6 w-6" />
        </button>
      </div>

      {/* first-open hint */}
      {hint && (
        <div className="pointer-events-none absolute inset-x-0 z-20 flex flex-col items-center gap-1 text-white" style={{ bottom: 'calc(var(--sab) + 44%)' }} data-testid="viewer-hint">
          <ChevronUp className="bz-hint-bob h-8 w-8 drop-shadow" strokeWidth={2.6} />
          <span className="rounded-full bg-black/45 px-3 py-1 text-xs font-semibold backdrop-blur-md">Swipe up for next post</span>
        </div>
      )}

    </div>

      <ActionSheet open={!!menuPost} onClose={() => setMenuPost(null)} actions={menuPost ? menuActions(menuPost) : []} testId="viewer-menu-sheet" />
      <ReasonSheet
        open={!!reportPost}
        onClose={() => setReportPost(null)}
        title="Report post"
        requireReason
        variant="danger"
        icon={<Flag className="h-[18px] w-[18px]" />}
        warning="Reports are private. The Bizmunity team reviews them; the author won't know who reported the post."
        confirmLabel="Send report"
        onConfirm={async (r) => {
          if (!reportPost) return;
          try {
            await reportUser('post', reportPost.id, r.label.slice(0, 500), { communityId: reportPost.communityId || null, reportedUserId: reportPost.authorId || null });
            toast('Thanks, the post was reported', 'success');
          } catch (e) {
            toast('Could not send the report. Try again.', 'error');
            throw e;
          }
        }}
      />
      <ShareToChatSheet payload={sharePost ? { kind: 'post', post: sharePost } : null} onClose={() => setSharePost(null)} />
    </m.div>
  );
};

/** End of the list: skeleton while more load, an error with Retry, or "You're all caught up". */
const EndPage: React.FC<{ loading: boolean; error: string | null; onRetry: () => void; onBack: () => void; empty: boolean }> = ({ loading, error, onRetry, onBack, empty }) => {
  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 bg-navy px-8 text-center" data-testid="viewer-error">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white/10">
          <RotateCw className="h-7 w-7 text-[#FFB875]" />
        </span>
        <p className="text-lg font-bold">Couldn't load more posts</p>
        <p className="text-sm text-white/70">{error}</p>
        <button type="button" onClick={onRetry} data-testid="viewer-retry" className="h-12 rounded-full bg-gradient-to-br from-[#FF9A3D] to-[#FF7A00] px-8 text-[15px] font-semibold text-white">
          Retry
        </button>
      </div>
    );
  }
  if (loading) {
    return (
      <div className="relative h-full bg-[#0d1530]" data-testid="viewer-loading">
        <div className="bz-skeleton bz-skeleton-dark absolute inset-x-6 top-[22%] h-[38%] rounded-[28px]" />
        <div className="absolute bottom-24 left-4 right-24 space-y-2.5">
          <div className="flex items-center gap-2.5">
            <div className="bz-skeleton bz-skeleton-dark h-10 w-10 rounded-full" />
            <div className="bz-skeleton bz-skeleton-dark h-4 w-32 rounded-full" />
          </div>
          <div className="bz-skeleton bz-skeleton-dark h-3.5 w-full rounded-full" />
          <div className="bz-skeleton bz-skeleton-dark h-3.5 w-2/3 rounded-full" />
        </div>
        <div className="absolute bottom-28 right-4 space-y-5">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="bz-skeleton bz-skeleton-dark h-11 w-11 rounded-full" />
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col items-center justify-center bg-gradient-to-b from-[#0B1B3F] to-[#16275A] px-8 text-center" data-testid="viewer-caught-up">
      <CaughtUpArt />
      <p className="mt-6 text-[22px] font-bold">{empty ? 'Nothing to show here' : "You're all caught up"}</p>
      <p className="mt-2 max-w-[260px] text-sm leading-relaxed text-white/70">{empty ? 'This post is no longer available.' : "You've seen every post here. Check back later for new ones from your communities."}</p>
      <button type="button" onClick={onBack} data-testid="viewer-caught-up-back" className="mt-7 h-12 rounded-full bg-white px-8 text-[15px] font-semibold text-navy">
        Back to feed
      </button>
    </div>
  );
};

/** small branded illustration: orange ring with a tick and two navy sparkles */
const CaughtUpArt: React.FC = () => (
  <m.div initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 320, damping: 18 }} className="relative h-32 w-32">
    <svg viewBox="0 0 128 128" className="h-full w-full">
      <defs>
        <linearGradient id="bzcu" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFB875" />
          <stop offset="1" stopColor="#FF7A00" />
        </linearGradient>
      </defs>
      <circle cx="64" cy="64" r="54" fill="rgba(255,255,255,0.06)" />
      <circle cx="64" cy="64" r="40" fill="none" stroke="url(#bzcu)" strokeWidth="8" strokeLinecap="round" strokeDasharray="230 30" transform="rotate(-70 64 64)" />
      <path d="M47 65 l11 11 l23 -25" fill="none" stroke="#fff" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M106 22 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3z" fill="#FFB875" />
      <path d="M20 96 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2z" fill="#fff" opacity="0.7" />
    </svg>
    <CheckCircle2 className="sr-only" />
  </m.div>
);

export default PostViewerScreen;
