import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, ChevronLeft, ChevronRight, X, Plus } from 'lucide-react';
import { m } from 'motion/react';
import { validateImageFile, MAX_POST_PHOTO_BYTES } from '../../utils/imageCompressor';

export const MAX_POST_IMAGES = 5;

/** v3.3.0: a picked photo is only a local file + preview. Uploading happens after Publish, in the background queue. */
export interface PickedImage {
  id: string;
  file: File;
  preview: string;
}

let seq = 0;
const nextId = () => `img${Date.now().toString(36)}${(seq++).toString(36)}`;

/**
 * Pick up to 5 images: local thumbnails with an x/5 counter, reorder (first = cover) and remove.
 * Nothing uploads here (v3.3.0): Publish hands the photos to the background upload queue.
 */
export const MultiImagePicker: React.FC<{
  items: PickedImage[];
  onChange: (updater: (prev: PickedImage[]) => PickedImage[]) => void;
  onError: (msg: string) => void;
  disabled?: boolean;
  /** true once the photos were handed to the upload queue (their previews are still in use) */
  keepPreviews?: React.MutableRefObject<boolean>;
}> = ({ items, onChange, onError, disabled, keepPreviews }) => {
  const latest = useRef(items);
  latest.current = items;
  useEffect(
    () => () => {
      if (!keepPreviews?.current) latest.current.forEach((i) => URL.revokeObjectURL(i.preview));
    },
    [] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const onFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    const room = MAX_POST_IMAGES - items.length;
    if (room <= 0) {
      onError(`You can add up to ${MAX_POST_IMAGES} images.`);
      return;
    }
    const accepted: PickedImage[] = [];
    const problems: string[] = [];
    for (const f of files) {
      const err = validateImageFile(f, MAX_POST_PHOTO_BYTES);
      if (err) problems.push(`${f.name}: ${err}`);
      else if (accepted.length < room) accepted.push({ id: nextId(), file: f, preview: URL.createObjectURL(f) });
    }
    if (files.length - problems.length > room) problems.push(`Only ${MAX_POST_IMAGES} images per post — ${files.length - problems.length - room} not added.`);
    if (problems.length) onError(problems.join(' '));
    if (accepted.length === 0) return;
    onChange((prev) => [...prev, ...accepted]);
  };

  const remove = (id: string) => {
    onChange((prev) => {
      const it = prev.find((p) => p.id === id);
      if (it) URL.revokeObjectURL(it.preview);
      return prev.filter((p) => p.id !== id);
    });
  };

  const move = (idx: number, dir: -1 | 1) =>
    onChange((prev) => {
      const next = [...prev];
      const j = idx + dir;
      if (j < 0 || j >= next.length) return prev;
      [next[idx], next[j]] = [next[j], next[idx]];
      return next;
    });

  // Drag to reorder (mouse or finger): press a thumbnail, move it left/right, release.
  const row = useRef<HTMLDivElement>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const dragStart = useRef<{ x: number; idx: number; moved: boolean } | null>(null);
  const onTilePointerDown = (e: React.PointerEvent, idx: number, id: string) => {
    if ((e.target as HTMLElement).closest('button')) return;
    dragStart.current = { x: e.clientX, idx, moved: false };
    setDragId(id);
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onTilePointerMove = (e: React.PointerEvent) => {
    if (!dragId || !dragStart.current || !row.current) return;
    const tiles = Array.from(row.current.querySelectorAll<HTMLElement>('[data-tile]'));
    const from = items.findIndex((i) => i.id === dragId);
    let to = from;
    tiles.forEach((t, i) => {
      const r = t.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right) to = i;
    });
    if (Math.abs(e.clientX - dragStart.current.x) > 6) dragStart.current.moved = true;
    if (to !== from && to >= 0) {
      onChange((prev) => {
        const next = [...prev];
        const [it] = next.splice(from, 1);
        next.splice(to, 0, it);
        return next;
      });
    }
  };
  const onTilePointerUp = () => {
    setDragId(null);
    dragStart.current = null;
  };

  const full = items.length >= MAX_POST_IMAGES;

  return (
    <div className="space-y-3" data-testid="multi-image-picker">
      {items.length > 0 && (
        <div ref={row} className="no-scrollbar -mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1" style={{ scrollbarWidth: 'none' }}>
          {items.map((it, i) => (
            <m.div
              key={it.id}
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: dragId === it.id ? 1.05 : 1 }}
              transition={{ type: 'spring', stiffness: 500, damping: 30 }}
              data-tile
              data-testid="picked-image"
              onPointerDown={(e) => onTilePointerDown(e, i, it.id)}
              onPointerMove={onTilePointerMove}
              onPointerUp={onTilePointerUp}
              onPointerCancel={onTilePointerUp}
              style={{ touchAction: 'none' }}
              className={`relative h-24 w-24 shrink-0 cursor-grab overflow-hidden rounded-[20px] bg-surface no-press ${dragId === it.id ? 'z-10 ring-2 ring-accent' : ''}`}
            >
              <img src={it.preview} alt={`Image ${i + 1}`} draggable={false} className="pointer-events-none h-full w-full object-cover" />
              {i === 0 && <span className="absolute bottom-1.5 left-1.5 rounded-full bg-navy px-1.5 py-px text-[9px] font-semibold uppercase tracking-wide text-white">Cover</span>}
              <button
                type="button"
                onClick={() => remove(it.id)}
                aria-label="Remove image"
                data-testid="remove-image"
                className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-ink"
              >
                <X className="h-3.5 w-3.5" strokeWidth={2.6} />
              </button>
              {items.length > 1 && (
                <div className="absolute bottom-1 right-1 flex gap-0.5">
                  <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move left" className="flex h-6 w-6 items-center justify-center rounded-full bg-white/90 text-ink disabled:opacity-30">
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" disabled={i === items.length - 1} onClick={() => move(i, 1)} aria-label="Move right" className="flex h-6 w-6 items-center justify-center rounded-full bg-white/90 text-ink disabled:opacity-30">
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </m.div>
          ))}
          {items.length < MAX_POST_IMAGES && !disabled && (
            <label data-testid="add-more-tile" className="press flex h-24 w-24 shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-[20px] border-[1.5px] border-dashed border-[#d9dbe1] bg-surface text-xs font-semibold text-muted">
              <Plus className="h-5 w-5 text-accent" />
              Add
              <input type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={onFiles} className="hidden" />
            </label>
          )}
        </div>
      )}
      {items.length > 0 && (
        <p className="text-xs text-muted" data-testid="upload-summary">
          {items.length} photo{items.length > 1 ? 's' : ''}
          {items.length > 1 ? ' · drag to reorder · first is the cover' : ' · this is the cover'} · they upload after you publish
        </p>
      )}
      <label
        className={`press flex min-h-[52px] cursor-pointer items-center gap-3 rounded-input bg-surface px-4 text-sm font-semibold text-ink ${
          disabled ? 'pointer-events-none opacity-50' : full ? 'opacity-60' : ''
        }`}
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-accent">
          <ImagePlus className="h-5 w-5" />
        </span>
        <span className="flex-1">Add Image</span>
        <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-muted" data-testid="image-count">
          ({items.length}/{MAX_POST_IMAGES})
        </span>
        <input
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          onChange={onFiles}
          onClick={(e) => {
            if (items.length >= MAX_POST_IMAGES) {
              e.preventDefault();
              onError(`You can add up to ${MAX_POST_IMAGES} images.`);
            }
          }}
          className="hidden"
          data-testid="image-input"
        />
      </label>
    </div>
  );
};
