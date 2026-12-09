/**
 * v3.5.0 Post Editor model, shared by the live preview (DOM) and the export (canvas), so what you see is
 * what gets uploaded. All positions are fractions of the frame, all sizes are fractions of its width.
 */
import { RATIO_SIZE, type PostRatio } from '../media/postRatio';

export type FitMode = 'fit' | 'fill';
export type TextAlign = 'left' | 'center' | 'right';
export type FontKey = 'classic' | 'serif' | 'mono' | 'script';

export interface TextLayer {
  id: string;
  text: string;
  /** centre of the text box, 0..1 of the frame */
  x: number;
  y: number;
  /** font size as a fraction of the frame width */
  size: number;
  /** degrees */
  rotation: number;
  color: string;
  font: FontKey;
  pill: boolean;
  align: TextAlign;
}

export interface EditItem {
  id: string;
  /** working copy (downscaled to ≤ MAX_WORKING_SIDE) as an object URL */
  src: string;
  w: number;
  h: number;
  mode: FitMode;
  /** Fit background: 'blur' or a colour */
  bg: string;
  /** Fill: zoom ≥ 1 and pan (fractions of the frame, 0 = centred) */
  zoom: number;
  panX: number;
  panY: number;
  texts: TextLayer[];
}

export const MAX_WORKING_SIDE = 2400;
export const EXPORT_QUALITY = 0.85;
export const SAFE_INSET = 0.04; // text keeps 4% away from every edge
export const BLUR_FRACTION = 0.045; // blur radius of the Fit background, fraction of the frame width
export const LINE_HEIGHT = 1.25;
export const PILL_PAD_X = 0.42; // em
export const PILL_PAD_Y = 0.16; // em
export const PILL_RADIUS = 0.36; // em

export const SWATCHES = ['#FFFFFF', '#000000', '#FF7A00', '#0B1B3F', '#EF4444', '#FFD400', '#22C55E', '#3B82F6', '#EC4899', '#8B5CF6'];
export const BG_SWATCHES = ['#FFFFFF', '#000000', '#0B1B3F', '#FF7A00', '#F5F1EA', '#1F2937'];

export const FONTS: Record<FontKey, { label: string; family: string; weight: number }> = {
  classic: { label: 'Classic', family: "Inter, 'Roboto', sans-serif", weight: 800 },
  serif: { label: 'Serif', family: "Georgia, 'Noto Serif', 'Times New Roman', serif", weight: 700 },
  mono: { label: 'Typewriter', family: "'Courier New', 'Droid Sans Mono', 'Noto Sans Mono', monospace", weight: 700 },
  script: { label: 'Script', family: "'Dancing Script', 'Brush Script MT', 'Segoe Script', cursive", weight: 700 },
};

export const exportSize = (r: PostRatio) => RATIO_SIZE[r];

let seq = 0;
export const newId = (p = 'l') => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

export function newTextLayer(partial: Partial<TextLayer> = {}): TextLayer {
  return { id: newId('t'), text: '', x: 0.5, y: 0.5, size: 0.075, rotation: 0, color: '#FFFFFF', font: 'classic', pill: false, align: 'center', ...partial };
}

/** A light text colour gets a dark pill, a dark one a light pill. */
export function pillColorFor(color: string): string {
  const hex = color.replace('#', '');
  const n = parseInt(hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.6 ? 'rgba(0,0,0,0.62)' : 'rgba(255,255,255,0.88)';
}

/** Where the photo is drawn inside a W×H frame. */
export function photoRect(item: Pick<EditItem, 'w' | 'h' | 'mode' | 'zoom' | 'panX' | 'panY'>, W: number, H: number) {
  const iw = item.w || 1;
  const ih = item.h || 1;
  if (item.mode === 'fit') {
    const s = Math.min(W / iw, H / ih);
    const dw = iw * s;
    const dh = ih * s;
    return { x: (W - dw) / 2, y: (H - dh) / 2, w: dw, h: dh };
  }
  const s = Math.max(W / iw, H / ih) * Math.max(1, item.zoom || 1);
  const dw = iw * s;
  const dh = ih * s;
  const { panX, panY } = clampPan(item, W, H);
  return { x: (W - dw) / 2 + panX * W, y: (H - dh) / 2 + panY * H, w: dw, h: dh };
}

/** Fill: never leave an empty edge — the pan is limited to the overflow. */
export function clampPan(item: Pick<EditItem, 'w' | 'h' | 'zoom' | 'panX' | 'panY'>, W: number, H: number) {
  const s = Math.max(W / (item.w || 1), H / (item.h || 1)) * Math.max(1, item.zoom || 1);
  const mx = Math.max(0, ((item.w || 1) * s - W) / 2) / W;
  const my = Math.max(0, ((item.h || 1) * s - H) / 2) / H;
  return { panX: Math.max(-mx, Math.min(mx, item.panX || 0)), panY: Math.max(-my, Math.min(my, item.panY || 0)) };
}

/** Background cover rect for the blurred Fit background (slightly oversized so the blur has no soft edge). */
export function coverRect(iw: number, ih: number, W: number, H: number, over = 1.15) {
  const s = Math.max(W / iw, H / ih) * over;
  return { x: (W - iw * s) / 2, y: (H - ih * s) / 2, w: iw * s, h: ih * s };
}

/**
 * Keep a text box (measured in frame fractions, unrotated) fully inside the safe area.
 * bw / bh: box width / height as fractions of the frame width / height.
 */
export function clampTextCenter(x: number, y: number, bw: number, bh: number) {
  const hx = Math.min(0.5 - SAFE_INSET, bw / 2 + SAFE_INSET);
  const hy = Math.min(0.5 - SAFE_INSET, bh / 2 + SAFE_INSET);
  return { x: Math.max(hx, Math.min(1 - hx, x)), y: Math.max(hy, Math.min(1 - hy, y)) };
}

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export function fontString(layer: TextLayer, px: number) {
  const f = FONTS[layer.font] || FONTS.classic;
  return `${f.weight} ${px}px ${f.family}`;
}

/** Draw one text layer on a W×H canvas exactly as the preview lays it out. */
export function drawText(ctx: Ctx2D, layer: TextLayer, W: number, H: number) {
  const text = (layer.text || '').replace(/\s+$/g, '');
  if (!text) return;
  const px = layer.size * W;
  ctx.save();
  ctx.font = fontString(layer, px);
  ctx.textBaseline = 'middle';
  const lines = text.split('\n');
  const widths = lines.map((l) => ctx.measureText(l || ' ').width);
  const tw = Math.max(...widths, 1);
  const lh = px * LINE_HEIGHT;
  const padX = layer.pill ? px * PILL_PAD_X : 0;
  const padY = layer.pill ? px * PILL_PAD_Y : 0;
  const bw = tw + padX * 2;
  const bh = lh * lines.length + padY * 2;
  ctx.translate(layer.x * W, layer.y * H);
  ctx.rotate((layer.rotation * Math.PI) / 180);
  if (layer.pill) {
    const r = px * PILL_RADIUS;
    ctx.fillStyle = pillColorFor(layer.color);
    ctx.beginPath();
    const x0 = -bw / 2;
    const y0 = -bh / 2;
    if ((ctx as any).roundRect) (ctx as any).roundRect(x0, y0, bw, bh, r);
    else ctx.rect(x0, y0, bw, bh);
    ctx.fill();
  }
  ctx.fillStyle = layer.color;
  lines.forEach((l, i) => {
    const y = -bh / 2 + padY + lh * i + lh / 2;
    let x = 0;
    if (layer.align === 'left') {
      ctx.textAlign = 'left';
      x = -tw / 2;
    } else if (layer.align === 'right') {
      ctx.textAlign = 'right';
      x = tw / 2;
    } else ctx.textAlign = 'center';
    ctx.fillText(l, x, y);
  });
  ctx.restore();
}

/** Render one edited photo (photo + fit/fill + text layers) into a W×H canvas. */
export function renderItem(ctx: Ctx2D, bitmap: CanvasImageSource, item: EditItem, W: number, H: number) {
  ctx.save();
  ctx.fillStyle = item.mode === 'fit' && item.bg !== 'blur' ? item.bg : '#000000';
  ctx.fillRect(0, 0, W, H);
  if (item.mode === 'fit' && item.bg === 'blur') {
    const c = coverRect(item.w, item.h, W, H);
    try {
      ctx.filter = `blur(${Math.round(BLUR_FRACTION * W)}px) saturate(1.4)`;
    } catch {
      /* no canvas filters: plain stretched copy */
    }
    ctx.drawImage(bitmap, c.x, c.y, c.w, c.h);
    ctx.filter = 'none';
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(0, 0, W, H);
  }
  const r = photoRect(item, W, H);
  ctx.imageSmoothingEnabled = true;
  (ctx as any).imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, r.x, r.y, r.w, r.h);
  ctx.restore();
  for (const t of item.texts) drawText(ctx, t, W, H);
}
