import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, lazy, Suspense } from 'react';
import { Heart, Layers, ChevronLeft, ChevronRight } from 'lucide-react';
import { postBoxOf } from '../media/postRatio';
import { preloadImage } from '../community/communityLogo';
import { lockAxis, rubberBand, settleDirection, velocityOf, type Axis } from '../viewer/gesture';
import { AnimatePresence, m } from 'motion/react';
import { Post, PostImage } from '../../types/bizmunity';

const ImageViewer = lazy(() => import('./ImageViewer'));

const VIDEO_RE = /\.(mp4|webm|mov|m3u8)(\?|$)|youtube\.com|youtu\.be|vimeo\.com/i;

/**
 * Images of a post: v3 `images[]` (1–5), else the older `mediaUrls` / `imageUrl` fields,
 * so posts made before v3 keep displaying exactly as before.
 */
export function postImagesOf(post: Partial<Post> | null | undefined): PostImage[] {
  if (!post) return [];
  if (Array.isArray(post.images) && post.images.length > 0) return post.images.filter((i) => i && i.url).slice(0, 5);
  if (Array.isArray(post.mediaUrls) && post.mediaUrls.length > 0) {
    return post.mediaUrls.filter((u) => typeof u === 'string' && u && !VIDEO_RE.test(u)).slice(0, 5).map((url) => ({ url }));
  }
  if (post.imageUrl) return [{ url: post.imageUrl }];
  return [];
}

/** Small "multiple images" icon for grid thumbnails (only for 2+ images). */
export const MultiImageIcon: React.FC<{ count: number }> = ({ count }) =>
  count >= 2 ? (
    <span data-testid="multi-image-icon" className="absolute top-2 right-2 p-1.5 rounded-full bg-white/80 text-ink backdrop-blur-md" title={`${count} images`}>
      <Layers className="w-3 h-3" />
    </span>
  ) : null;

function useTapHandler(onSingle: () => void, onDouble: () => void) {
  const last = useRef(0);
  const timer = useRef<number | null>(null);
  return useCallback(() => {
    const now = Date.now();
    if (now - last.current < 280) {
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = null;
      last.current = 0;
      onDouble();
    } else {
      last.current = now;
      timer.current = window.setTimeout(() => {
        timer.current = null;
        onSingle();
      }, 290);
    }
  }, [onSingle, onDouble]);
}

/** Big heart that pops in and fades out after a double-tap. */
export const BigHeart: React.FC<{ show: number }> = ({ show }) => (
  <AnimatePresence>
    {show > 0 && (
      <m.div
        key={show}
        className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
        initial={{ scale: 0.3, opacity: 0 }}
        animate={{ scale: [0.3, 1.15, 1], opacity: 1 }}
        exit={{ scale: 1.25, opacity: 0, transition: { duration: 0.25 } }}
        transition={{ duration: 0.38 }}
      >
        <Heart className="h-20 w-20 fill-white text-white drop-shadow-[0_4px_16px_rgba(0,0,0,0.4)]" />
      </m.div>
    )}
  </AnimatePresence>
);

interface Props {
  post: Partial<Post>;
  onDoubleTapLike?: () => void;
  compact?: boolean;
  /** open the full post viewer at this photo instead of the photo-only viewer */
  onOpen?: (index: number) => void;
  /** overlay content drawn on top of the photo */
  overlay?: React.ReactNode;
  className?: string;
  /** v3.5.0: show the orange/grey dots under the media (Home card) */
  dots?: boolean;
  onIndexChange?: (i: number) => void;
}

/** Measured natural ratio of the first photo, for old posts saved without width/height. */
function useMeasuredRatio(url?: string, known?: boolean): number | null {
  const [r, setR] = useState<number | null>(null);
  useEffect(() => {
    if (!url || known) return;
    let alive = true;
    const im = new Image();
    im.onload = () => alive && im.naturalWidth && setR(im.naturalWidth / im.naturalHeight);
    im.src = url;
    return () => {
      alive = false;
    };
  }, [url, known]);
  return r;
}

/** One photo inside its ratio box: the whole photo ("contain"), over a blurred copy when it doesn't fill the box. */
export const RatioSlide: React.FC<{ image: PostImage; boxValue: number; exact: boolean; eager?: boolean; useThumb?: boolean; alt?: string; testId?: string }> = ({ image, boxValue, exact, eager, useThumb, alt = '', testId = 'post-slide-img' }) => {
  const src = useThumb && image.thumbUrl ? image.thumbUrl : image.url;
  const own = image.width && image.height ? image.width / image.height : null;
  const fills = exact || (own != null && Math.abs(own / boxValue - 1) < 0.02);
  return (
    <div className="relative h-full w-full shrink-0 overflow-hidden bg-surface-2">
      {!fills && (
        <>
          <img src={image.thumbUrl || src} alt="" aria-hidden="true" draggable={false} decoding="async" className="absolute inset-0 h-full w-full scale-125 object-cover blur-2xl saturate-150" />
          <div className="absolute inset-0 bg-black/10" />
        </>
      )}
      <img src={src} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" draggable={false} className="relative h-full w-full select-none object-contain" data-testid={testId} />
    </div>
  );
};

/**
 * v3.5.0 post media (Home card): the post's saved ratio box (4:5 / 9:16 / 16:9; old posts: closest box,
 * nothing cropped), a horizontally swipeable carousel with a live "2/3" counter, orange/grey dots and
 * ‹ › arrows. Horizontal drags belong to the carousel (axis lock after 8px); vertical drags scroll the feed.
 * Tap = open the full post, double-tap = like with a big heart. Neighbouring photos are preloaded.
 */
export const PostMedia: React.FC<Props> = ({ post, onDoubleTapLike, compact, onOpen, overlay, className = '', dots = false, onIndexChange }) => {
  const images = postImagesOf(post);
  const [viewerAt, setViewerAt] = useState<number | null>(null);
  const [heart, setHeart] = useState(0);
  const [index, setIndex] = useState(0);
  const indexRef = useRef(0);
  indexRef.current = index;
  const box = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const first = images[0];
  const known = !!(post as any).aspectRatio || !!(first?.width && first?.height);
  const measured = useMeasuredRatio(first?.url, known);
  const pbox = postBoxOf(post as any, measured);
  const n = images.length;

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const set = () => setW(el.clientWidth);
    set();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(set) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);

  const like = useCallback(() => {
    setHeart((h) => h + 1);
    window.setTimeout(() => setHeart(0), 700);
    onDoubleTapLike?.();
  }, [onDoubleTapLike]);
  const open = useCallback(() => (onOpen ? onOpen(indexRef.current) : setViewerAt(indexRef.current)), [onOpen]);
  const tap = useTapHandler(open, like);

  const place = (i: number, animate: boolean, offset = 0) => {
    const el = track.current;
    if (!el) return;
    el.style.transition = animate ? 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
    el.style.transform = `translate3d(${-i * (w || el.clientWidth / Math.max(1, n)) + offset}px, 0, 0)`;
  };
  const goTo = (i: number) => {
    const next = Math.max(0, Math.min(n - 1, i));
    setIndex(next);
    onIndexChange?.(next);
  };
  useLayoutEffect(() => place(index, true), [index, w]); // eslint-disable-line react-hooks/exhaustive-deps
  // preload the next (and previous) photo so a swipe never shows a white flash
  useEffect(() => {
    [index + 1, index - 1].forEach((k) => {
      if (k >= 0 && k < n) preloadImage(images[k].url);
    });
  }, [index, n]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- horizontal swipe with axis lock (vertical stays with the feed's scroll) ----
  const g = useRef<{ id: number; x0: number; y0: number; axis: Axis; samples: { t: number; v: number }[]; moved: boolean } | null>(null);
  const swallowClick = useRef(0);
  const onPointerDown = (e: React.PointerEvent) => {
    if (n < 2 || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if ((e.target as HTMLElement).closest('button')) return;
    g.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, axis: null, samples: [{ t: performance.now(), v: 0 }], moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x0;
    const dy = e.clientY - s.y0;
    if (!s.axis) {
      const a = lockAxis(dx, dy);
      if (!a) return;
      s.axis = a;
      if (a === 'y') {
        g.current = null; // the feed scrolls
        return;
      }
      try {
        box.current?.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    }
    s.moved = true;
    s.samples.push({ t: performance.now(), v: dx });
    const i = indexRef.current;
    const atEdge = (dx > 0 && i === 0) || (dx < 0 && i >= n - 1);
    place(i, false, rubberBand(dx, atEdge, w || 300));
  };
  const onPointerEnd = (e: React.PointerEvent, cancelled = false) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    g.current = null;
    if (s.axis !== 'x') return;
    swallowClick.current = performance.now() + 120;
    const dx = e.clientX - s.x0;
    const i = indexRef.current;
    const dir = cancelled ? 0 : settleDirection(dx, velocityOf(s.samples), w || 300, i > 0, i < n - 1);
    if (dir) goTo(i + dir);
    else place(i, true);
  };

  if (n === 0) return null;
  const arrows = n > 1 && !compact;

  return (
    <>
      <div
        ref={box}
        data-testid={n === 1 ? 'post-single-image' : 'post-carousel'}
        data-ratio={pbox.ratio}
        data-index={index}
        onClick={(e) => {
          if (performance.now() < swallowClick.current) {
            e.stopPropagation();
            return;
          }
          tap();
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => onPointerEnd(e)}
        onPointerCancel={(e) => onPointerEnd(e, true)}
        className={`relative w-full cursor-pointer select-none overflow-hidden ${compact ? 'rounded-2xl' : 'rounded-card'} bg-surface-2 no-press ${className}`}
        style={{ aspectRatio: compact ? '1' : String(pbox.value), touchAction: n > 1 ? 'pan-y' : undefined }}
      >
        <div ref={track} className="flex h-full will-change-transform" style={{ width: `${n * 100}%` }} data-testid="post-track">
          {images.map((im, i) => (
            <div key={i} className="h-full" style={{ width: `${100 / n}%` }} aria-hidden={i !== index}>
              <RatioSlide image={im} boxValue={compact ? 1 : pbox.value} exact={!compact && pbox.saved} eager={Math.abs(i - index) <= 1} useThumb={compact} />
            </div>
          ))}
        </div>
        {n > 1 && (
          <span data-testid="carousel-counter" className="absolute right-3 top-3 z-10 rounded-full bg-[#0b1b3f]/55 px-2.5 py-1 text-xs font-semibold tabular-nums text-white backdrop-blur-sm">
            {index + 1}/{n}
          </span>
        )}
        {arrows && index > 0 && (
          <button type="button" aria-label="Previous photo" data-testid="carousel-prev" onClick={(e) => { e.stopPropagation(); goTo(index - 1); }} className="absolute left-2 top-1/2 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-[#0B1B3F] shadow-[0_4px_12px_rgba(0,0,0,0.25)] active:scale-95">
            <ChevronLeft className="h-4 w-4" strokeWidth={2.6} />
          </button>
        )}
        {arrows && index < n - 1 && (
          <button type="button" aria-label="Next photo" data-testid="carousel-next" onClick={(e) => { e.stopPropagation(); goTo(index + 1); }} className="absolute right-2 top-1/2 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-[#0B1B3F] shadow-[0_4px_12px_rgba(0,0,0,0.25)] active:scale-95">
            <ChevronRight className="h-4 w-4" strokeWidth={2.6} />
          </button>
        )}
        {overlay}
        <BigHeart show={heart} />
      </div>
      {dots && n > 1 && (
        <div className="flex items-center justify-center gap-1.5 pt-2.5" data-testid="carousel-dots" aria-hidden="true">
          {images.map((_, i) => (
            <span key={i} data-active={i === index ? '1' : '0'} className={`rounded-full transition-all duration-300 ${i === index ? 'h-1.5 w-4 bg-[#FF7A00]' : 'h-1.5 w-1.5 bg-[#C9CED8]'}`} />
          ))}
        </div>
      )}
      {viewerAt !== null && (
        <Suspense fallback={null}>
          <ImageViewer images={images} startIndex={viewerAt} onClose={() => setViewerAt(null)} />
        </Suspense>
      )}
    </>
  );
};

/**
 * v3.5.0 grid tile (Explore, profile): a 4:5 tile showing the post's first photo whole. A 4:5 post fills it;
 * 9:16 / 16:9 / old odd-ratio photos are shown with "contain" over a blurred copy, so nothing is cut.
 */
export const GridTile: React.FC<{ post: Partial<Post>; alt?: string }> = ({ post, alt = '' }) => {
  const imgs = postImagesOf(post);
  if (!imgs.length) return null;
  const pbox = postBoxOf(post as any);
  const exact = pbox.saved && pbox.ratio === '4:5';
  return <RatioSlide image={imgs[0]} boxValue={0.8} exact={exact} eager={false} useThumb alt={alt} testId="grid-tile-img" />;
};
