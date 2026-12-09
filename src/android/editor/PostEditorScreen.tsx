/**
 * v3.5.0 Fix 3: Post Editor. Opens right after photos are picked in New Post (before caption/publish).
 * Ratio for the whole post (4:5 default, 9:16, 16:9) · per photo Fit (whole photo over a blurred copy or a
 * colour) or Fill (pinch to zoom, drag to choose the crop) · text layers (drag, pinch to resize, two-finger
 * rotate, colours, fonts, pill, alignment, delete; kept inside the safe area) · thumbnail strip (switch,
 * long-press drag to reorder, remove, add). Next = every photo flattened at the ratio's export size as a ~85% JPEG.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { ChevronLeft, Type, Trash2, X, Plus, AlignLeft, AlignCenter, AlignRight, Loader2, Maximize, Minimize, Check, ImagePlus } from 'lucide-react';
import { POST_RATIOS, ratioValue, type PostRatio } from '../media/postRatio';
import {
  BG_SWATCHES,
  BLUR_FRACTION,
  FONTS,
  LINE_HEIGHT,
  MAX_WORKING_SIDE,
  PILL_PAD_X,
  PILL_PAD_Y,
  PILL_RADIUS,
  SWATCHES,
  clampPan,
  clampTextCenter,
  coverRect,
  newId,
  newTextLayer,
  photoRect,
  pillColorFor,
  type EditItem,
  type FontKey,
  type TextLayer,
} from './editorModel';
import { exportPost, workingCopy, type ExportedPhoto } from './exportPost';
import { validateImageFile, MAX_POST_PHOTO_BYTES } from '../../utils/imageCompressor';
import { toast } from '../ds/Toast';
import { useBackHandler } from '../ds/backStack';

export const MAX_EDITOR_PHOTOS = 5;

export interface EditorState {
  ratio: PostRatio;
  items: EditItem[];
}

export async function editorStateFromFiles(files: File[], prev?: EditorState | null): Promise<EditorState> {
  const items: EditItem[] = [];
  for (const f of files) {
    const wc = await workingCopy(f, MAX_WORKING_SIDE);
    items.push({ id: newId('p'), src: wc.src, w: wc.w, h: wc.h, mode: 'fit', bg: 'blur', zoom: 1, panX: 0, panY: 0, texts: [] });
  }
  return { ratio: prev?.ratio || '4:5', items: [...(prev?.items || []), ...items].slice(0, MAX_EDITOR_PHOTOS) };
}

const RatioIcon: React.FC<{ r: PostRatio; on: boolean }> = ({ r, on }) => {
  const v = ratioValue(r);
  const h = 16;
  const w = Math.max(9, Math.min(26, h * v));
  return <span className={`inline-block rounded-[3px] border-2 ${on ? 'border-white' : 'border-ink/70'}`} style={{ width: w, height: v >= 1 ? h * 0.62 : h }} />;
};

export const PostEditorScreen: React.FC<{
  initial: EditorState;
  onCancel: () => void;
  onDone: (state: EditorState, photos: ExportedPhoto[]) => void;
}> = ({ initial, onCancel, onDone }) => {
  const [ratio, setRatio] = useState<PostRatio>(initial.ratio);
  const [items, setItems] = useState<EditItem[]>(initial.items);
  const [cur, setCur] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [exporting, setExporting] = useState<{ done: number; total: number } | null>(null);
  const [adding, setAdding] = useState(false);
  useBackHandler(true, () => {
    if (editing) return setEditing(null);
    if (!exporting) onCancel();
  });

  const item = items[Math.min(cur, items.length - 1)];
  const rv = ratioValue(ratio);
  const update = (id: string, fn: (it: EditItem) => EditItem) => setItems((xs) => xs.map((x) => (x.id === id ? fn(x) : x)));
  const updateLayer = (lid: string, patch: Partial<TextLayer>) => item && update(item.id, (it) => ({ ...it, texts: it.texts.map((t) => (t.id === lid ? { ...t, ...patch } : t)) }));

  // ---- frame size: the largest box of the ratio that fits the preview area ----
  const area = useRef<HTMLDivElement>(null);
  const [areaSize, setAreaSize] = useState({ w: 360, h: 420 });
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    const set = () => setAreaSize({ w: el.clientWidth, h: el.clientHeight });
    set();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(set) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  const fw = Math.max(80, Math.min(areaSize.w - 24, (areaSize.h - 16) * rv));
  const fh = fw / rv;

  // ---- gestures on the frame: 1 finger = move (text / Fill photo), 2 fingers = pinch + rotate ----
  const frame = useRef<HTMLDivElement>(null);
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const gest = useRef<{ target: string; start: Map<number, { x: number; y: number }>; base: any; moved: boolean; t0: number; wasSelected: boolean } | null>(null);
  const layerEls = useRef(new Map<string, HTMLDivElement>());

  const snapshotBase = (target: string) => {
    if (!item) return null;
    if (target === 'image') return { zoom: item.zoom, panX: item.panX, panY: item.panY };
    const l = item.texts.find((t) => t.id === target);
    return l ? { x: l.x, y: l.y, size: l.size, rotation: l.rotation } : null;
  };
  const restart = () => {
    const g = gest.current;
    if (!g) return;
    g.start = new Map(pts.current);
    g.base = snapshotBase(g.target);
  };
  const onDown = (e: React.PointerEvent) => {
    if (!item || exporting) return;
    const el = (e.target as HTMLElement).closest('[data-layer-id]') as HTMLElement | null;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      frame.current?.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (!gest.current) {
      const target = el?.dataset.layerId || 'image';
      gest.current = { target, start: new Map(pts.current), base: snapshotBase(target), moved: false, t0: performance.now(), wasSelected: selected === target };
      if (target !== 'image') setSelected(target);
    } else restart();
  };
  const onMove = (e: React.PointerEvent) => {
    const g = gest.current;
    if (!g || !pts.current.has(e.pointerId) || !item) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const ids = [...pts.current.keys()];
    const a0 = g.start.get(ids[0]);
    const a1 = pts.current.get(ids[0]);
    if (!a0 || !a1 || !g.base) return;
    if (ids.length === 1) {
      const dx = (a1.x - a0.x) / fw;
      const dy = (a1.y - a0.y) / fh;
      if (Math.hypot(a1.x - a0.x, a1.y - a0.y) > 5) g.moved = true;
      if (!g.moved) return;
      if (g.target === 'image') {
        if (item.mode !== 'fill') return;
        const p = clampPan({ ...item, panX: g.base.panX + dx, panY: g.base.panY + dy }, fw, fh);
        update(item.id, (it) => ({ ...it, ...p }));
      } else {
        const c = clampLayer(g.target, g.base.x + dx, g.base.y + dy);
        updateLayer(g.target, c);
      }
      return;
    }
    const b0 = g.start.get(ids[1]);
    const b1 = pts.current.get(ids[1]);
    if (!b0 || !b1) return;
    g.moved = true;
    const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y) || 1;
    const d1 = Math.hypot(b1.x - a1.x, b1.y - a1.y) || 1;
    const k = d1 / d0;
    if (g.target === 'image') {
      if (item.mode !== 'fill') return;
      const zoom = Math.max(1, Math.min(5, g.base.zoom * k));
      const p = clampPan({ ...item, zoom, panX: g.base.panX, panY: g.base.panY }, fw, fh);
      update(item.id, (it) => ({ ...it, zoom, ...p }));
    } else {
      const ang0 = Math.atan2(b0.y - a0.y, b0.x - a0.x);
      const ang1 = Math.atan2(b1.y - a1.y, b1.x - a1.x);
      const rotation = Math.round((g.base.rotation + ((ang1 - ang0) * 180) / Math.PI) * 10) / 10;
      const size = Math.max(0.025, Math.min(0.3, g.base.size * k));
      updateLayer(g.target, { size, rotation });
    }
  };
  const onUp = (e: React.PointerEvent) => {
    const g = gest.current;
    pts.current.delete(e.pointerId);
    if (!g) return;
    if (pts.current.size > 0) {
      restart();
      return;
    }
    gest.current = null;
    if (!g.moved && performance.now() - g.t0 < 450) {
      if (g.target === 'image') setSelected(null);
      else if (g.wasSelected) setEditing(g.target);
    }
  };

  /** Keep a text layer's (rotated) box inside the safe area of the frame. */
  const clampLayer = (lid: string, x: number, y: number) => {
    const el = layerEls.current.get(lid);
    const l = item?.texts.find((t) => t.id === lid);
    if (!el || !l) return { x, y };
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const th = (l.rotation * Math.PI) / 180;
    const rw = Math.abs(w * Math.cos(th)) + Math.abs(h * Math.sin(th));
    const rh = Math.abs(w * Math.sin(th)) + Math.abs(h * Math.cos(th));
    return clampTextCenter(x, y, rw / fw, rh / fh);
  };
  // after any size / rotation / text / ratio change, pull layers back inside the safe area
  useLayoutEffect(() => {
    if (!item) return;
    for (const l of item.texts) {
      const c = clampLayer(l.id, l.x, l.y);
      if (Math.abs(c.x - l.x) > 0.001 || Math.abs(c.y - l.y) > 0.001) updateLayer(l.id, c);
    }
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- photos: add / remove / reorder ----
  const fileInput = useRef<HTMLInputElement>(null);
  const addFiles = async (files: File[]) => {
    const room = MAX_EDITOR_PHOTOS - items.length;
    const ok = files.filter((f) => !validateImageFile(f, MAX_POST_PHOTO_BYTES)).slice(0, Math.max(0, room));
    if (files.length > ok.length) toast(room <= 0 ? `Up to ${MAX_EDITOR_PHOTOS} photos per post` : 'Some photos were not added (JPG, PNG or WebP, max 5 per post).', 'info');
    if (!ok.length) return;
    setAdding(true);
    try {
      const st = await editorStateFromFiles(ok, null);
      setItems((xs) => [...xs, ...st.items].slice(0, MAX_EDITOR_PHOTOS));
    } catch {
      toast("That photo couldn't be opened", 'error');
    } finally {
      setAdding(false);
    }
  };
  const remove = (id: string) => {
    const idx = items.findIndex((x) => x.id === id);
    const next = items.filter((x) => x.id !== id);
    setItems(next);
    setSelected(null);
    if (next.length === 0) {
      onCancel();
      return;
    }
    setCur((c) => Math.max(0, Math.min(next.length - 1, idx < c ? c - 1 : c)));
  };
  const strip = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; timer: number | null; active: boolean; x0: number; y0: number } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const onThumbDown = (e: React.PointerEvent, id: string) => {
    if ((e.target as HTMLElement).closest('button[data-remove]')) return;
    const st = { id, timer: null as number | null, active: false, x0: e.clientX, y0: e.clientY };
    st.timer = window.setTimeout(() => {
      st.active = true;
      setDragId(id);
      try {
        navigator.vibrate?.(12);
      } catch {
        /* ignore */
      }
    }, 330);
    drag.current = st;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onThumbMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (!d.active) {
      if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 10 && d.timer) {
        clearTimeout(d.timer);
        d.timer = null;
      }
      return;
    }
    const tiles = Array.from(strip.current?.querySelectorAll<HTMLElement>('[data-thumb]') || []);
    let to = -1;
    tiles.forEach((t, i) => {
      const r = t.getBoundingClientRect();
      if (e.clientX >= r.left - 4 && e.clientX <= r.right + 4) to = i;
    });
    const from = items.findIndex((x) => x.id === d.id);
    if (to >= 0 && to !== from) {
      const curId = items[cur]?.id;
      const next = [...items];
      const [it] = next.splice(from, 1);
      next.splice(to, 0, it);
      setItems(next);
      setCur(Math.max(0, next.findIndex((x) => x.id === curId)));
    }
  };
  const onThumbUp = (id: string) => {
    const d = drag.current;
    drag.current = null;
    if (d?.timer) clearTimeout(d.timer);
    setDragId(null);
    if (d && !d.active) {
      const idx = items.findIndex((x) => x.id === id);
      if (idx >= 0) {
        setCur(idx);
        setSelected(null);
      }
    }
  };

  // ---- text ----
  const addText = () => {
    if (!item) return;
    const l = newTextLayer({ y: 0.5 });
    update(item.id, (it) => ({ ...it, texts: [...it.texts, l] }));
    setSelected(l.id);
    setEditing(l.id);
  };
  const deleteLayer = (lid: string) => {
    if (!item) return;
    update(item.id, (it) => ({ ...it, texts: it.texts.filter((t) => t.id !== lid) }));
    setSelected(null);
    setEditing(null);
  };
  const editingLayer = item?.texts.find((t) => t.id === editing) || null;
  const closeEditor = () => {
    if (editingLayer && !editingLayer.text.trim()) deleteLayer(editingLayer.id);
    setEditing(null);
  };

  // ---- Next: flatten + export ----
  const next = async () => {
    if (!items.length || exporting) return;
    setSelected(null);
    setEditing(null);
    setExporting({ done: 0, total: items.length });
    try {
      const photos = await exportPost(items, ratio, (done, total) => setExporting({ done, total }));
      onDone({ ratio, items }, photos);
    } catch (e: any) {
      console.error('[post-editor] export failed', e);
      toast("Couldn't prepare the photos. Try again.", 'error');
    } finally {
      setExporting(null);
    }
  };

  if (!item) return null;
  const pr = photoRect(item, fw, fh);
  const cr = coverRect(item.w, item.h, fw, fh);

  return (
    <div className="absolute inset-0 z-[140] flex flex-col bg-white text-ink" data-testid="post-editor" data-ratio={ratio}>
      {/* 1. header: Back · Edit · Next */}
      <div className="flex items-center gap-2 border-b border-divider px-2 pb-2" style={{ paddingTop: 'calc(var(--sat) + 8px)' }}>
        <button type="button" onClick={onCancel} aria-label="Back" className="flex h-11 w-11 items-center justify-center rounded-full text-ink" data-testid="editor-back">
          <ChevronLeft className="h-6 w-6" />
        </button>
        <h1 className="flex-1 text-center text-[17px] font-bold">Edit</h1>
        <button
          type="button"
          onClick={next}
          disabled={!!exporting}
          className="flex h-10 items-center rounded-full bg-accent px-5 text-sm font-bold text-white shadow-[0_6px_16px_rgba(255,122,0,0.3)] disabled:opacity-60"
          data-testid="editor-next"
        >
          Next
        </button>
      </div>

      {/* 2. ratio for the whole post */}
      <div className="flex items-center justify-center gap-2 px-4 py-2.5" role="radiogroup" aria-label="Post ratio">
        {POST_RATIOS.map((r) => (
          <button
            key={r}
            type="button"
            role="radio"
            aria-checked={ratio === r}
            onClick={() => setRatio(r)}
            data-testid={`ratio-${r.replace(':', 'x')}`}
            className={`flex h-9 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors ${ratio === r ? 'bg-accent text-white' : 'bg-surface text-ink'}`}
          >
            <RatioIcon r={r} on={ratio === r} />
            {r}
          </button>
        ))}
      </div>

      {/* 3. live preview frame in the exact ratio */}
      <div ref={area} className="relative flex min-h-0 flex-1 items-center justify-center bg-surface-2">
        <div
          ref={frame}
          className="relative overflow-hidden rounded-[6px] bg-black shadow-[0_10px_30px_rgba(11,27,63,0.18)]"
          style={{ width: fw, height: fh, touchAction: 'none' }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          data-testid="editor-frame"
        >
          {item.mode === 'fit' &&
            (item.bg === 'blur' ? (
              <img
                src={item.src}
                alt=""
                aria-hidden="true"
                draggable={false}
                className="pointer-events-none absolute max-w-none select-none"
                style={{ left: cr.x, top: cr.y, width: cr.w, height: cr.h, filter: `blur(${BLUR_FRACTION * fw}px) saturate(1.4) brightness(0.88)` }}
              />
            ) : (
              <div className="absolute inset-0" style={{ background: item.bg }} />
            ))}
          <img
            src={item.src}
            alt={`Photo ${cur + 1}`}
            draggable={false}
            className="pointer-events-none absolute max-w-none select-none"
            style={{ left: pr.x, top: pr.y, width: pr.w, height: pr.h }}
            data-testid="editor-photo"
          />
          {item.texts.map((l) => (
            <div
              key={l.id}
              data-layer-id={l.id}
              ref={(el) => {
                if (el) layerEls.current.set(l.id, el);
                else layerEls.current.delete(l.id);
              }}
              className={`absolute cursor-move select-none whitespace-pre ${selected === l.id ? 'outline outline-2 outline-dashed outline-offset-4 outline-white/90' : ''}`}
              style={{
                left: `${l.x * 100}%`,
                top: `${l.y * 100}%`,
                transform: `translate(-50%, -50%) rotate(${l.rotation}deg)`,
                fontSize: l.size * fw,
                lineHeight: LINE_HEIGHT,
                fontFamily: FONTS[l.font].family,
                fontWeight: FONTS[l.font].weight,
                color: l.color,
                textAlign: l.align,
                padding: l.pill ? `${PILL_PAD_Y}em ${PILL_PAD_X}em` : 0,
                borderRadius: l.pill ? `${PILL_RADIUS}em` : 0,
                background: l.pill ? pillColorFor(l.color) : 'transparent',
                textShadow: l.pill ? 'none' : '0 1px 2px rgba(0,0,0,0.25)',
              }}
              data-testid="editor-text-layer"
            >
              {l.text || ' '}
            </div>
          ))}
          {/* safe-area guide while a text is selected */}
          {selected && <div className="pointer-events-none absolute border border-dashed border-white/40" style={{ inset: `${4}%` }} />}
          {selected && item.texts.some((t) => t.id === selected) && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => deleteLayer(selected)}
              className="absolute right-2 top-2 z-10 flex h-9 items-center gap-1 rounded-full bg-black/60 px-3 text-xs font-semibold text-white"
              data-testid="editor-delete-text"
            >
              <Trash2 className="h-4 w-4" /> Delete
            </button>
          )}
        </div>
        {adding && (
          <div className="absolute inset-0 flex items-center justify-center bg-white/50">
            <Loader2 className="h-7 w-7 animate-spin text-accent" />
          </div>
        )}
      </div>

      {/* 4. tools: Fit / Fill · background · Add text */}
      <div className="space-y-2.5 px-4 pt-3">
        <div className="flex items-center gap-2">
          <div className="flex rounded-full bg-surface p-1" role="radiogroup" aria-label="Fit mode">
            {(['fit', 'fill'] as const).map((md) => (
              <button
                key={md}
                type="button"
                role="radio"
                aria-checked={item.mode === md}
                onClick={() => update(item.id, (it) => ({ ...it, mode: md, zoom: 1, panX: 0, panY: 0 }))}
                className={`flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold ${item.mode === md ? 'bg-accent text-white' : 'text-ink'}`}
                data-testid={`mode-${md}`}
              >
                {md === 'fit' ? <Minimize className="h-3.5 w-3.5" /> : <Maximize className="h-3.5 w-3.5" />}
                {md === 'fit' ? 'Fit' : 'Fill'}
              </button>
            ))}
          </div>
          <span className="flex-1" />
          <button type="button" onClick={addText} className="flex h-10 items-center gap-1.5 rounded-full bg-navy px-4 text-[13px] font-semibold text-white" data-testid="editor-add-text">
            <Type className="h-4 w-4" /> Add text
          </button>
        </div>
        {item.mode === 'fit' ? (
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5" aria-label="Background">
            <span className="shrink-0 text-xs font-medium text-muted">Background</span>
            <button type="button" onClick={() => update(item.id, (it) => ({ ...it, bg: 'blur' }))} className={`h-8 shrink-0 rounded-full px-3 text-xs font-semibold ${item.bg === 'blur' ? 'bg-accent text-white' : 'bg-surface text-ink'}`} data-testid="bg-blur">
              Blur
            </button>
            {BG_SWATCHES.map((c) => (
              <button key={c} type="button" aria-label={`Background ${c}`} onClick={() => update(item.id, (it) => ({ ...it, bg: c }))} className={`h-8 w-8 shrink-0 rounded-full border ${item.bg === c ? 'ring-2 ring-accent ring-offset-2' : 'border-divider'}`} style={{ background: c }} data-testid={`bg-${c.slice(1)}`} />
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <span className="shrink-0 text-xs font-medium text-muted">Zoom</span>
            <input
              type="range"
              min={1}
              max={4}
              step={0.01}
              value={item.zoom}
              onChange={(e) => {
                const zoom = Number(e.target.value);
                const p = clampPan({ ...item, zoom }, fw, fh);
                update(item.id, (it) => ({ ...it, zoom, ...p }));
              }}
              className="flex-1 accent-[#FF7A00]"
              aria-label="Zoom"
              data-testid="fill-zoom"
            />
            <span className="shrink-0 text-[11px] text-subtle">Pinch · drag</span>
          </div>
        )}
      </div>

      {/* 5. thumbnail strip: order, switch, long-press drag to reorder, remove, add */}
      <div ref={strip} className="flex items-center gap-2 overflow-x-auto px-4 pt-3" style={{ paddingBottom: 'calc(var(--sab) + 12px)' }} data-testid="editor-strip">
        {items.map((it, i) => (
          <div
            key={it.id}
            data-thumb
            onPointerDown={(e) => onThumbDown(e, it.id)}
            onPointerMove={onThumbMove}
            onPointerUp={() => onThumbUp(it.id)}
            onPointerCancel={() => onThumbUp(it.id)}
            className={`relative h-14 w-14 shrink-0 select-none overflow-hidden rounded-xl transition-transform ${i === cur ? 'ring-[2.5px] ring-accent' : 'ring-1 ring-divider'} ${dragId === it.id ? 'z-10 scale-110 shadow-lg' : ''}`}
            style={{ touchAction: 'none' }}
            data-testid="editor-thumb"
          >
            <img src={it.src} alt={`Photo ${i + 1}`} draggable={false} className="pointer-events-none h-full w-full object-cover" />
            <span className="absolute bottom-0.5 left-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-black/60 px-1 text-[10px] font-bold text-white">{i + 1}</span>
            <button
              type="button"
              data-remove
              aria-label={`Remove photo ${i + 1}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                remove(it.id);
              }}
              className="absolute right-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-white"
              data-testid="editor-thumb-remove"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ))}
        {items.length < MAX_EDITOR_PHOTOS && (
          <button type="button" onClick={() => fileInput.current?.click()} className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-dashed border-accent/60 bg-accent-soft text-accent" aria-label="Add photos" data-testid="editor-add-photo">
            <Plus className="h-5 w-5" />
          </button>
        )}
        <span className="shrink-0 pl-1 text-[11px] text-subtle">{items.length}/{MAX_EDITOR_PHOTOS} · hold to reorder</span>
        <input
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          className="hidden"
          onChange={(e) => {
            const fs = Array.from(e.target.files || []);
            e.target.value = '';
            void addFiles(fs);
          }}
        />
      </div>

      {/* text editing sheet */}
      <AnimatePresence>
        {editingLayer && (
          <TextToolSheet
            layer={editingLayer}
            onChange={(p) => updateLayer(editingLayer.id, p)}
            onDone={closeEditor}
            onDelete={() => deleteLayer(editingLayer.id)}
          />
        )}
      </AnimatePresence>

      {/* export progress */}
      {exporting && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-[#0B1B3F]/70 text-white" data-testid="editor-exporting" role="status">
          <Loader2 className="h-8 w-8 animate-spin" />
          <p className="text-sm font-semibold">
            Preparing photo {Math.min(exporting.total, exporting.done + 1)} of {exporting.total}…
          </p>
          <div className="h-1.5 w-48 overflow-hidden rounded-full bg-white/25">
            <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${(exporting.done / Math.max(1, exporting.total)) * 100}%` }} />
          </div>
        </div>
      )}
    </div>
  );
};

const TextToolSheet: React.FC<{ layer: TextLayer; onChange: (p: Partial<TextLayer>) => void; onDone: () => void; onDelete: () => void }> = ({ layer, onChange, onDone, onDelete }) => {
  const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const t = setTimeout(() => ta.current?.focus(), 60);
    return () => clearTimeout(t);
  }, []);
  const AlignIcon = layer.align === 'left' ? AlignLeft : layer.align === 'right' ? AlignRight : AlignCenter;
  return (
    <m.div className="absolute inset-0 z-40 flex flex-col text-white backdrop-blur-sm" style={{ backgroundColor: 'rgba(11, 27, 63, 0.92)' }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} data-testid="text-tool">
      <div className="flex items-center gap-2 px-3 pb-2" style={{ paddingTop: 'calc(var(--sat) + 10px)' }}>
        <button type="button" onClick={onDelete} className="flex h-10 items-center gap-1.5 rounded-full bg-white/10 px-3.5 text-[13px] font-semibold" data-testid="text-delete">
          <Trash2 className="h-4 w-4" /> Delete
        </button>
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => onChange({ align: layer.align === 'left' ? 'center' : layer.align === 'center' ? 'right' : 'left' })}
          aria-label={`Align ${layer.align}`}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10"
          data-testid="text-align"
        >
          <AlignIcon className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={() => onChange({ pill: !layer.pill })}
          aria-pressed={layer.pill}
          className={`flex h-10 items-center rounded-full px-3.5 text-[13px] font-bold ${layer.pill ? 'bg-white text-[#0B1B3F]' : 'bg-white/10'}`}
          data-testid="text-pill"
        >
          A
          <span className="ml-1 text-[11px] font-semibold">Pill</span>
        </button>
        <button type="button" onClick={onDone} className="flex h-10 items-center gap-1 rounded-full bg-accent px-4 text-sm font-bold" data-testid="text-done">
          <Check className="h-4 w-4" /> Done
        </button>
      </div>
      <div className="flex flex-1 items-center justify-center px-6">
        <textarea
          ref={ta}
          value={layer.text}
          onChange={(e) => onChange({ text: e.target.value.slice(0, 300) })}
          placeholder="Type something…"
          rows={3}
          aria-label="Text"
          className="w-full resize-none bg-transparent text-center text-[28px] leading-tight placeholder:text-white/40 focus:outline-none"
          style={{ color: layer.color, fontFamily: FONTS[layer.font].family, fontWeight: FONTS[layer.font].weight, textAlign: layer.align }}
          data-testid="text-input"
        />
      </div>
      <div className="space-y-3 px-4" style={{ paddingBottom: 'calc(var(--sab) + 14px)' }}>
        <div className="no-scrollbar flex gap-2 overflow-x-auto">
          {(Object.keys(FONTS) as FontKey[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => onChange({ font: k })}
              className={`h-9 shrink-0 rounded-full px-4 text-sm ${layer.font === k ? 'bg-white text-[#0B1B3F]' : 'bg-white/10 text-white'}`}
              style={{ fontFamily: FONTS[k].family, fontWeight: FONTS[k].weight }}
              data-testid={`font-${k}`}
            >
              {FONTS[k].label}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between gap-1.5">
          {SWATCHES.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Colour ${c}`}
              onClick={() => onChange({ color: c })}
              className={`h-7 w-7 shrink-0 rounded-full border-2 ${layer.color === c ? 'scale-110 border-white' : 'border-white/30'}`}
              style={{ background: c }}
              data-testid={`color-${c.slice(1)}`}
            />
          ))}
        </div>
        <label className="flex items-center gap-3 text-xs font-medium text-white/80">
          Size
          <input type="range" min={0.03} max={0.2} step={0.002} value={layer.size} onChange={(e) => onChange({ size: Number(e.target.value) })} className="flex-1 accent-[#FF7A00]" data-testid="text-size" />
        </label>
        <label className="flex items-center gap-3 text-xs font-medium text-white/80">
          Rotate
          <input type="range" min={-180} max={180} step={1} value={layer.rotation} onChange={(e) => onChange({ rotation: Number(e.target.value) })} className="flex-1 accent-[#FF7A00]" data-testid="text-rotate" />
        </label>
        <p className="text-center text-[11px] text-white/55">Drag the text on the photo to move it · pinch to resize · two fingers to rotate</p>
      </div>
    </m.div>
  );
};

export default PostEditorScreen;
