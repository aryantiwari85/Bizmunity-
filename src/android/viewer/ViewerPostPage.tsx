/**
 * v3.4.0 one full-screen page of the post viewer (Reels style).
 * Image posts: object-fit contain over a blurred copy of the same photo. Carousel posts (v3.4.1): the old
 * cover-flow card strip (84% rounded cards, peeking neighbours, 3D tilt/scale/fade, ‹ › arrows, orange dots
 * below the card), moved by the viewer's single gesture handler through `registerSlides`. Text posts: big centered text on
 * a navy/orange gradient. Overlay: top/bottom gradients, community + role badge + date + caption ("more"),
 * right action column (like with pop, comment, share, save), dots + "1/3" counter.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MessageCircle, Send, Bookmark, Tag, Calendar, MapPin, ChevronLeft, ChevronRight } from 'lucide-react';
import type { Community, Post } from '../../types/bizmunity';
import { postImagesOf } from '../components/PostMedia';
import { useFullResImages } from '../../uploads/inlinePhotos';
import { Avatar } from '../ds/Avatar';
import { HeartIcon, RollingNumber, useOptimisticToggle, compact } from '../ds/Like';
import { RichText } from '../ds/RichText';
import { timeAgo } from '../ds/Bits';
import { toast } from '../ds/Toast';
import { toggleLikePost, toggleSavePost } from '../../firebase/firestoreService';
import { COVERFLOW, coverflowLayout, coverflowOffset, coverflowStyle, easeOutCubic } from './gesture';
import { postBoxOf } from '../media/postRatio';
import { PostAuthorAvatar } from '../components/CommunityAvatar';
import { CaptionBlock } from '../ds/Linkified';

export interface SlideHandle {
  el: HTMLDivElement | null;
  count: number;
  index: number;
  setIndex: (i: number) => void;
  /** v3.4.1 cover-flow carousel: slide pitch (card + gap), card width, live drag + spring back */
  pitch?: number;
  cardW?: number;
  drag?: (offsetPx: number) => void;
  spring?: () => void;
}

function usePrefersReducedMotion(): boolean {
  const q = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(q).matches);
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia(q);
    const on = () => setReduced(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return reduced;
}

export function roleBadgeOf(post: Post, community?: Community | null): string | null {
  if (community && post.authorId && post.authorId === community.ownerId) return 'Owner';
  if (community && (community as any).type === 'private') return 'Inner Circle';
  if (post.type === 'announcement') return 'Announcement';
  if (post.type === 'offer') return 'Offer';
  if (post.type === 'event') return 'Event';
  return community ? 'Member' : null;
}

export function textSizeFor(text: string): string {
  const n = (text || '').length;
  if (n <= 60) return 'text-[30px] leading-[1.2]';
  if (n <= 140) return 'text-[24px] leading-[1.3]';
  if (n <= 320) return 'text-[19px] leading-[1.45]';
  return 'text-[16px] leading-[1.55]';
}

/**
 * ‹ › arrow of the cover-flow carousel. Fires on pointer-up (a tap that did not move), so a tap right after
 * a fast flick still works (the browser may swallow that first click); keyboard / mouse clicks still work.
 */
const CarouselArrow: React.FC<{ dir: -1 | 1; onGo: () => void; style: React.CSSProperties }> = ({ dir, onGo, style }) => {
  const down = useRef<{ x: number; y: number } | null>(null);
  const firedAt = useRef(0);
  const Icon = dir < 0 ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      aria-label={dir < 0 ? 'Previous photo' : 'Next photo'}
      onPointerDown={(e) => {
        down.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={(e) => {
        const d = down.current;
        down.current = null;
        if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8) {
          firedAt.current = performance.now();
          onGo();
        }
      }}
      onClick={() => {
        if (performance.now() - firedAt.current > 500) onGo();
      }}
      className="absolute z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#0B1B3F] shadow-[0_6px_18px_rgba(0,0,0,0.28)] active:scale-95"
      style={style}
      data-testid={dir < 0 ? 'viewer-arrow-prev' : 'viewer-arrow-next'}
    >
      <Icon className="h-5 w-5" strokeWidth={2.5} />
    </button>
  );
};

export const ViewerPostPage: React.FC<{
  post: Post;
  community?: Community | null;
  active: boolean;
  near: boolean;
  liked: boolean;
  saved: boolean;
  signedIn: boolean;
  slideIndex: number;
  onSlideIndex: (i: number) => void;
  registerSlides: (postId: string, h: SlideHandle | null) => void;
  heart: { x: number; y: number; key: number } | null;
  onComments: () => void;
  onShare: () => void;
  onMenu: () => void;
  onAuth: () => void;
  onCommunity: () => void;
  onProfile: () => void;
  width: number;
}> = ({ post, community, active, near, liked, saved, signedIn, slideIndex, onSlideIndex, registerSlides, heart, onComments, onShare, onMenu, onAuth, onCommunity, onProfile, width }) => {
  const baseImages = postImagesOf(post);
  // Firestore-stored photos (v3.3.0 fallback) swap in their full-resolution copy; Storage URLs pass through
  const images = useFullResImages(near ? baseImages : []);
  const shown = near ? images : baseImages;
  const count = baseImages.length;
  const like = useOptimisticToggle(liked, post.likesCount, (on) => toggleLikePost(post, on), () => toast('Could not update like. Try again.', 'error'), `like:${post.id}`);
  const save = useOptimisticToggle(saved, post.savesCount, (on) => toggleSavePost(post.id, on), () => toast('Could not save. Try again.', 'error'), `save:${post.id}`);
  const [expanded, setExpanded] = useState(false);
  const slides = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const isCarousel = count > 1;

  // ---------- v3.4.1 cover-flow carousel (multi-image posts only) ----------
  const reduced = usePrefersReducedMotion();
  const { cardW, side, pitch } = coverflowLayout(width);
  const [pageH, setPageH] = useState(0);
  useLayoutEffect(() => {
    setPageH(page.current?.clientHeight || 0);
  }, [width]);
  const H = pageH || Math.round(width * 2);
  // v3.5.0: the post's ratio box (saved aspectRatio; old posts: closest of 4:5 / 9:16 / 16:9)
  const pbox = postBoxOf(post as any);
  const aspect = pbox.value;
  // v3.5.0 layout, top to bottom: header + caption (top block) · media · action row (bottom block).
  // The media area is what is left between the two blocks, so the caption and the buttons never cover the photo.
  const topBlock = useRef<HTMLDivElement>(null);
  const bottomBlock = useRef<HTMLDivElement>(null);
  const [blocks, setBlocks] = useState({ top: 150, bottom: 120 });
  const expandedRef = useRef(false);
  useLayoutEffect(() => {
    const measure = () => {
      const pg = page.current;
      if (!pg || expandedRef.current) return;
      const pr = pg.getBoundingClientRect();
      const tb = topBlock.current?.getBoundingClientRect();
      const bb = bottomBlock.current?.getBoundingClientRect();
      const top = tb ? Math.round(tb.bottom - pr.top) : 150;
      const bottom = bb ? Math.round(pr.bottom - bb.top) : 120;
      setBlocks((b) => (b.top === top && b.bottom === bottom ? b : { top, bottom }));
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (ro) {
      if (topBlock.current) ro.observe(topBlock.current);
      if (bottomBlock.current) ro.observe(bottomBlock.current);
      if (page.current) ro.observe(page.current);
    }
    return () => ro?.disconnect();
  }, [width, pageH, post.id]);
  const dotsSpace = count > 1 ? 30 : 0;
  const areaTop = blocks.top + 10;
  const areaBottom = Math.max(areaTop + 160, H - blocks.bottom - 8 - dotsSpace);
  const cardH = Math.round(Math.max(140, Math.min(cardW / aspect, areaBottom - areaTop)));
  const cardTop = Math.round((areaTop + areaBottom) / 2 - cardH / 2);
  const singleH = Math.round(Math.max(140, Math.min(width / aspect, areaBottom - areaTop)));
  const singleTop = Math.round((areaTop + areaBottom) / 2 - singleH / 2);
  const pos = useRef(slideIndex); // fractional slide position of the track
  const cards = useRef<(HTMLDivElement | null)[]>([]);
  const anim = useRef<number | null>(null);
  const [live, setLive] = useState(slideIndex); // slide closest to centre (dots, counter, arrows, backdrop)
  const liveRef = useRef(slideIndex);
  const geo = useRef({ cardW, pitch, reduced });
  geo.current = { cardW, pitch, reduced };

  const paint = (p: number) => {
    pos.current = p;
    const { cardW: cw, pitch: pt, reduced: rm } = geo.current;
    if (slides.current) slides.current.style.transform = `translate3d(${-p * pt}px, 0, 0)`;
    cards.current.forEach((el, i) => {
      if (!el) return;
      const st = coverflowStyle(coverflowOffset(i, p, pt, cw), cw, rm);
      el.style.transform = st.transform;
      el.style.opacity = String(st.opacity);
    });
    const near0 = Math.max(0, Math.min(count - 1, Math.round(p)));
    if (near0 !== liveRef.current) {
      liveRef.current = near0;
      setLive(near0);
    }
  };
  const pending = useRef<number | null>(null);
  const dragTo = useRef(0);
  const stop = () => {
    if (anim.current != null) cancelAnimationFrame(anim.current);
    if (pending.current != null) cancelAnimationFrame(pending.current);
    anim.current = null;
    pending.current = null;
  };
  const animateTo = (target: number) => {
    stop();
    const from = pos.current;
    if (Math.abs(from - target) < 0.001) return paint(target);
    const t0 = performance.now();
    const step = (now: number) => {
      const k = easeOutCubic((now - t0) / COVERFLOW.settleMs);
      paint(from + (target - from) * k);
      anim.current = k < 1 ? requestAnimationFrame(step) : null;
    };
    anim.current = requestAnimationFrame(step);
  };
  // live drag from the viewer's pointer handler: one paint per frame (requestAnimationFrame)
  const drag = (offsetPx: number) => {
    if (anim.current != null) {
      cancelAnimationFrame(anim.current);
      anim.current = null;
    }
    dragTo.current = slideIndex - offsetPx / geo.current.pitch;
    if (pending.current == null)
      pending.current = requestAnimationFrame(() => {
        pending.current = null;
        paint(dragTo.current);
      });
  };
  useEffect(() => () => stop(), []);

  // expose the slide track to the viewer's gesture handler
  useEffect(() => {
    if (!active || count < 2) {
      registerSlides(post.id, null);
      return;
    }
    registerSlides(post.id, { el: slides.current, count, index: slideIndex, setIndex: onSlideIndex, pitch, cardW, drag, spring: () => animateTo(slideIndex) });
    return () => registerSlides(post.id, null);
  }, [active, count, slideIndex, post.id, pitch, cardW]); // eslint-disable-line react-hooks/exhaustive-deps

  // settle the slide track on the current slide (transform only); opening / coming back = no animation
  const firstPaint = useRef(true);
  const lastW = useRef(width);
  useLayoutEffect(() => {
    const el = slides.current;
    if (!el) return;
    if (isCarousel) {
      if (firstPaint.current || lastW.current !== width) {
        stop();
        paint(slideIndex);
      } else animateTo(slideIndex);
      lastW.current = width;
      firstPaint.current = false;
      return;
    }
    el.style.transition = firstPaint.current ? 'none' : 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)';
    el.style.transform = `translate3d(${-slideIndex * width}px, 0, 0)`;
    firstPaint.current = false;
  }, [slideIndex, width, isCarousel, cardH, reduced]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!active) {
      expandedRef.current = false;
      setExpanded(false);
    }
  }, [active]);

  const guard = (fn: () => void) => () => (signedIn ? fn() : onAuth());
  const role = roleBadgeOf(post, community);
  const title = post.communityName || community?.name || post.authorName;
  const avatarSrc = community?.logoUrl || (community as any)?.coverUrl || post.authorAvatar;
  const isText = count === 0;
  const caption = post.content || '';

  return (
    <div ref={page} className="relative h-full w-full overflow-hidden bg-black" data-testid="viewer-page" data-post-id={post.id} data-active={active ? '1' : '0'} data-kind={isText ? 'text' : count > 1 ? 'carousel' : 'image'}>
      {/* ---------- media ---------- */}
      {isText ? (
        <div className="absolute inset-0 flex items-center justify-center px-7" style={{ background: 'radial-gradient(120% 80% at 85% 110%, rgba(255,122,0,0.95) 0%, rgba(255,122,0,0) 55%), linear-gradient(165deg, #0B1B3F 0%, #16275A 55%, #3a2a4a 100%)' }} data-testid="viewer-text-post">
          <div className="pointer-events-none absolute -left-16 top-24 h-56 w-56 rounded-full bg-white/[0.04]" />
          <div className="pointer-events-none absolute -right-10 top-10 h-28 w-28 rounded-full border-[14px] border-white/[0.05]" />
          <div className="relative max-h-[62%] w-full overflow-hidden text-center">
            <RichText text={caption} className={`font-bold tracking-[-0.01em] text-white ${textSizeFor(caption)}`} />
            {post.offerDetails && (
              <div className="mx-auto mt-5 inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-sm font-semibold text-white backdrop-blur-md">
                <Tag className="h-4 w-4 text-[#FFB875]" />
                {post.offerDetails.discount || `${post.offerDetails.discountPercent || ''}% off`}
                {post.offerDetails.code && <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs tracking-wider">{post.offerDetails.code}</span>}
              </div>
            )}
            {post.eventDetails && (
              <div className="mx-auto mt-5 inline-flex max-w-full flex-col items-center gap-1 rounded-[20px] bg-white/12 px-4 py-2.5 text-sm text-white backdrop-blur-md">
                <span className="flex items-center gap-2 font-semibold">
                  <Calendar className="h-4 w-4 text-[#FFB875]" /> {post.eventDetails.title || 'Community event'}
                </span>
                <span className="text-xs text-white/75">
                  {post.eventDetails.date}
                  {post.eventDetails.time ? ` · ${post.eventDetails.time}` : ''}
                  {post.eventDetails.location ? (
                    <>
                      {' · '}
                      <MapPin className="inline h-3 w-3" /> {post.eventDetails.location}
                    </>
                  ) : null}
                </span>
              </div>
            )}
          </div>
        </div>
      ) : isCarousel ? (
        <div className="absolute inset-0 overflow-hidden" data-testid="viewer-media" data-carousel="coverflow">
          {/* the blurred dark backdrop of the slide in the centre (cross-fades as the snap settles) */}
          {shown.map((im, i) =>
            near && Math.abs(i - live) <= 1 ? (
              <div key={`bg${i}`} className="pointer-events-none absolute inset-0 transition-opacity duration-300" style={{ opacity: i === live ? 1 : 0 }} aria-hidden="true">
                <img src={im.url} alt="" draggable={false} decoding="async" className="absolute inset-0 h-full w-full scale-125 object-cover opacity-90 blur-2xl saturate-150" />
                <div className="absolute inset-0 bg-black/15" />
              </div>
            ) : null
          )}
          <div className="absolute inset-0 bg-black/25" />
          {/* card strip: 84% cards, 12px gap, neighbours peek; transforms set per frame by paint() */}
          <div
            ref={slides}
            className="absolute left-0 flex will-change-transform"
            style={{ top: cardTop, height: cardH, gap: COVERFLOW.gap, paddingLeft: side, paddingRight: side, overscrollBehaviorX: 'contain' }}
            data-testid="viewer-slides"
          >
            {shown.map((im, i) => {
              const load = near && i - Math.min(slideIndex, live) >= -1 && i - Math.max(slideIndex, live) <= 2; // current, previous, next (+1 preloaded)
              return (
                <div
                  key={i}
                  ref={(el) => {
                    cards.current[i] = el;
                  }}
                  className="relative h-full shrink-0 overflow-hidden bg-white/5 shadow-[0_18px_44px_rgba(0,0,0,0.45)]"
                  style={{ width: cardW, borderRadius: COVERFLOW.radius, transformOrigin: 'center center', willChange: 'transform, opacity' }}
                  data-testid="viewer-slide"
                  aria-hidden={i !== live}
                >
                  {load ? (
                    <>
                      <img src={im.thumbUrl || im.url} alt="" aria-hidden="true" draggable={false} decoding="async" className="absolute inset-0 h-full w-full scale-125 object-cover opacity-90 blur-2xl saturate-150" />
                      <img
                        src={im.url}
                        alt={caption.slice(0, 80) || `Photo ${i + 1}`}
                        draggable={false}
                        decoding="async"
                        loading={Math.abs(i - slideIndex) <= 1 ? 'eager' : 'lazy'}
                        className="relative h-full w-full select-none object-contain"
                        data-testid="viewer-img"
                      />
                    </>
                  ) : (
                    <div className="bz-skeleton bz-skeleton-dark absolute inset-0" />
                  )}
                </div>
              );
            })}
          </div>
          {/* ‹ › arrows on the edges of the active card */}
          {live > 0 && <CarouselArrow dir={-1} onGo={() => onSlideIndex(Math.max(0, slideIndex - 1))} style={{ left: side + 10, top: cardTop + cardH / 2 - 20 }} />}
          {live < count - 1 && <CarouselArrow dir={1} onGo={() => onSlideIndex(Math.min(count - 1, slideIndex + 1))} style={{ right: side + 10, top: cardTop + cardH / 2 - 20 }} />}
        </div>
      ) : (
        <div className="absolute inset-0 overflow-hidden" data-testid="viewer-media">
          <div ref={slides} className="flex h-full will-change-transform" style={{ width: count * width }}>
            {shown.map((im, i) => {
              const load = near && Math.abs(i - slideIndex) <= 1;
              return (
                <div key={i} className="relative h-full shrink-0 overflow-hidden" style={{ width }} data-testid="viewer-slide">
                  {load ? (
                    <>
                      <img src={im.url} alt="" aria-hidden="true" draggable={false} className="absolute inset-0 h-full w-full scale-125 object-cover opacity-90 blur-2xl saturate-150" />
                      <div className="absolute inset-0 bg-black/25" />
                      <div className="absolute inset-x-0" style={{ top: singleTop, height: singleH }} data-testid="viewer-media-box">
                        <img
                          src={im.url}
                          alt={caption.slice(0, 80) || `Photo ${i + 1}`}
                          draggable={false}
                          decoding="async"
                          className="relative h-full w-full select-none object-contain"
                          data-testid="viewer-img"
                        />
                      </div>
                    </>
                  ) : (
                    <div className="bz-skeleton bz-skeleton-dark absolute inset-0" />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* double-tap heart burst */}
      {heart && active && (
        <span key={heart.key} className="bz-heart-burst pointer-events-none absolute z-20" style={{ left: heart.x, top: heart.y }} data-testid="viewer-heart-burst">
          <svg width="110" height="110" viewBox="0 0 24 24" className="drop-shadow-[0_8px_24px_rgba(239,68,68,0.55)]">
            <defs>
              <linearGradient id="bzh" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#FF7A7A" />
                <stop offset="1" stopColor="#EF4444" />
              </linearGradient>
            </defs>
            <path fill="url(#bzh)" d="M12 21s-7.5-4.6-10-9.3C.4 8.5 2.3 4.5 6 4.5c2.2 0 3.5 1.2 4.2 2.3h3.6C14.5 5.7 15.8 4.5 18 4.5c3.7 0 5.6 4 4 7.2C19.5 16.4 12 21 12 21z" />
          </svg>
        </span>
      )}

      {/* readability scrims: the caption block on top, the action row at the bottom */}
      <div className="pointer-events-none absolute inset-x-0 top-0 bg-gradient-to-b from-black/75 via-black/45 to-transparent" style={{ height: blocks.top + 40 }} />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/40 to-transparent" style={{ height: blocks.bottom + 40 }} />

      {/* "1/3" counter + dots (dots sit directly below the card; orange pill = active) */}
      {count > 1 && (
        <>
          <span className="absolute z-10 rounded-full bg-black/45 px-2.5 py-1 text-xs font-semibold tabular-nums text-white backdrop-blur-md" style={{ top: cardTop + 10, right: side + 10 }} data-testid="viewer-counter">
            {live + 1}/{count}
          </span>
          <div className="pointer-events-none absolute inset-x-0 z-10 flex items-center justify-center gap-1.5" style={{ top: cardTop + cardH + 12 }} data-testid="viewer-dots">
            {Array.from({ length: count }, (_, i) => (
              <span key={i} className={`rounded-full transition-all duration-300 ${i === live ? 'h-2 w-5 bg-[#FF7A00]' : 'h-1.5 w-1.5 bg-white/45'}`} />
            ))}
          </div>
        </>
      )}

      {/* ---------- top block: community logo, name, OWNER, @user · time, then the caption ---------- */}
      {expanded && <div className="absolute inset-0 z-[9] bg-black/55" onClick={() => setExpanded(false)} data-viewer-ui />}
      <div ref={topBlock} data-viewer-ui className="absolute inset-x-0 z-10 px-4" style={{ top: 'calc(var(--sat) + 58px)' }} data-testid="viewer-top-block">
        <div className="flex items-center gap-2.5">
          <button type="button" onClick={post.communityId ? onCommunity : onProfile} className="shrink-0 rounded-full" aria-label={`Open ${title}`}>
            <PostAuthorAvatar post={post} size={38} ringClassName="ring-2 ring-white/80" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <button type="button" onClick={post.communityId ? onCommunity : onProfile} className="truncate text-[15px] font-bold text-white drop-shadow" data-testid="viewer-community">
                {title}
              </button>
              {role && <span className="shrink-0 rounded-full bg-[#FF7A00] px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide text-white" data-testid="viewer-role">{role}</span>}
            </div>
            <button type="button" onClick={onProfile} className="block max-w-full truncate text-left text-xs text-white/75">
              {post.authorUsername ? `@${post.authorUsername}` : post.authorName}
              {' · '}
              {timeAgo((post as any).createdAt || post.timestamp)}
            </button>
          </div>
        </div>
        {!isText && caption && (
          <div
            data-viewer-noswipe={expanded ? '' : undefined}
            style={expanded ? { touchAction: 'pan-y' } : undefined}
            className={`mt-2 ${expanded ? 'max-h-[46vh] overflow-y-auto overscroll-contain' : ''}`}
          >
            <CaptionBlock
              text={caption}
              tone="dark"
              lines={4}
              testId="viewer-caption"
              onExpandChange={(v) => {
                expandedRef.current = v;
                setExpanded(v);
              }}
              key={active ? 'a' : 'i'}
            />
          </div>
        )}
      </div>

      {/* ---------- bottom block: action row + likes / comments (outside the media area) ---------- */}
      <div ref={bottomBlock} data-viewer-ui className="absolute inset-x-0 z-10 px-2" style={{ bottom: 'calc(var(--sab) + 10px)' }} data-testid="viewer-actions">
        <div className="flex items-center text-white">
          <button type="button" onClick={guard(like.toggle)} aria-label={like.on ? 'Unlike' : 'Like'} aria-pressed={like.on} data-testid="viewer-like" className="flex h-12 items-center gap-1.5 rounded-full px-2.5">
            <HeartIcon liked={like.on} size={27} idleClass="text-white" />
            <span className="text-sm font-semibold" data-testid="viewer-like-count">
              <RollingNumber value={like.count} />
            </span>
          </button>
          <button type="button" onClick={onComments} aria-label="Comments" data-testid="viewer-comments" className="flex h-12 items-center gap-1.5 rounded-full px-2.5">
            <MessageCircle className="h-[26px] w-[26px]" />
            <span className="text-sm font-semibold">{compact(post.commentsCount || 0)}</span>
          </button>
          <button type="button" onClick={onShare} aria-label="Share" data-testid="viewer-share" className="flex h-12 w-12 items-center justify-center rounded-full">
            <Send className="h-6 w-6" />
          </button>
          <span className="flex-1" />
          <button type="button" onClick={guard(save.toggle)} aria-label={save.on ? 'Unsave' : 'Save'} aria-pressed={save.on} data-testid="viewer-save" className="flex h-12 w-12 items-center justify-center rounded-full">
            <Bookmark key={save.on ? 's1' : 's0'} className={`h-6 w-6 ${save.on ? 'animate-[bz-pop_320ms_ease-out] fill-[#FF7A00] text-[#FF7A00]' : ''}`} />
          </button>
        </div>
        <div className="flex items-center gap-2 px-2.5 pb-0.5 text-[13px] text-white/80">
          {like.count > 0 && <span className="font-semibold text-white">{like.count === 1 ? '1 like' : `${compact(like.count)} likes`}</span>}
          {(post.commentsCount || 0) > 0 ? (
            <button type="button" onClick={onComments} className="text-white/75" data-testid="viewer-comments-preview">
              {post.commentsCount === 1 ? 'View 1 comment' : `View all ${post.commentsCount} comments`}
            </button>
          ) : (
            <button type="button" onClick={onComments} className="text-white/60">
              Add a comment…
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
