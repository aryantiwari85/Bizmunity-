/**
 * v3.5.0: export every edited photo of a post. A worker with OffscreenCanvas when the WebView has one
 * (off the main thread), else the same drawing on a normal canvas. Files are named bz-edit-<ratio>-<n>.jpg
 * so the upload queue uploads them exactly as they are.
 */
import { renderItem, EXPORT_QUALITY, exportSize, type EditItem } from './editorModel';
import { EDITOR_EXPORT_PREFIX } from '../../utils/imageCompressor';
import type { PostRatio } from '../media/postRatio';

export interface ExportedPhoto {
  file: File;
  preview: string;
  width: number;
  height: number;
}

async function bitmapOf(src: string): Promise<ImageBitmap | HTMLImageElement> {
  const blob = await (await fetch(src)).blob();
  if (typeof createImageBitmap === 'function') return createImageBitmap(blob);
  const img = new Image();
  img.src = URL.createObjectURL(blob);
  await img.decode();
  return img;
}

let worker: Worker | null = null;
let workerBroken = false;
let reqId = 0;
function getWorker(): Worker | null {
  if (workerBroken || typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return null;
  if (!worker) {
    try {
      worker = new Worker(new URL('./exportWorker.ts', import.meta.url), { type: 'module' });
    } catch {
      workerBroken = true;
      return null;
    }
  }
  return worker;
}

function renderInWorker(w: Worker, item: EditItem, bitmap: ImageBitmap, W: number, H: number): Promise<Blob> {
  const id = ++reqId;
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      w.removeEventListener('message', on);
      reject(new Error('export timed out'));
    }, 30_000);
    const on = (e: MessageEvent) => {
      if (e.data?.id !== id) return;
      clearTimeout(t);
      w.removeEventListener('message', on);
      if (e.data.blob) resolve(e.data.blob);
      else reject(new Error(e.data.error || 'export failed'));
    };
    w.addEventListener('message', on);
    w.postMessage({ id, item, bitmap, W, H }, [bitmap]);
  });
}

async function renderOnMain(item: EditItem, src: CanvasImageSource, W: number, H: number): Promise<Blob> {
  await (document as any).fonts?.ready;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  renderItem(ctx, src, item, W, H);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not encode the photo'))), 'image/jpeg', EXPORT_QUALITY));
}

export async function exportPost(items: EditItem[], ratio: PostRatio, onProgress?: (done: number, total: number) => void): Promise<ExportedPhoto[]> {
  const { w: W, h: H } = exportSize(ratio);
  const out: ExportedPhoto[] = [];
  onProgress?.(0, items.length);
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const src = await bitmapOf(item.src);
    let blob: Blob | null = null;
    const w = src instanceof ImageBitmap ? getWorker() : null;
    if (w) {
      try {
        blob = await renderInWorker(w, item, src as ImageBitmap, W, H);
      } catch (e) {
        console.warn('[post-editor] worker export failed, drawing on the main thread', e);
        workerBroken = true;
        worker?.terminate();
        worker = null;
      }
    }
    if (!blob) {
      const again = src instanceof ImageBitmap && (src as any).width === 0 ? await bitmapOf(item.src) : src;
      blob = await renderOnMain(item, again.width ? again : await bitmapOf(item.src), W, H);
    }
    const file = new File([blob], `${EDITOR_EXPORT_PREFIX}${ratio.replace(':', 'x')}-${i + 1}.jpg`, { type: 'image/jpeg' });
    out.push({ file, preview: URL.createObjectURL(file), width: W, height: H });
    onProgress?.(i + 1, items.length);
  }
  return out;
}

/** Decode a picked photo and downscale it (≤ maxSide) so editing stays fast on mid-range phones. */
export async function workingCopy(file: File, maxSide: number): Promise<{ src: string; w: number; h: number }> {
  let bmp: ImageBitmap | null = null;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as any);
  } catch {
    bmp = null;
  }
  if (!bmp) {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    await img.decode();
    const s = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    if (s === 1) return { src: url, w: img.naturalWidth, h: img.naturalHeight };
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * s);
    c.height = Math.round(img.naturalHeight * s);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    const b: Blob = await new Promise((r) => c.toBlob((x) => r(x!), 'image/jpeg', 0.92));
    return { src: URL.createObjectURL(b), w: c.width, h: c.height };
  }
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  if (s === 1) {
    const r = { src: URL.createObjectURL(file), w: bmp.width, h: bmp.height };
    bmp.close();
    return r;
  }
  const w = Math.round(bmp.width * s);
  const h = Math.round(bmp.height * s);
  let blob: Blob;
  if (typeof OffscreenCanvas !== 'undefined') {
    const oc = new OffscreenCanvas(w, h);
    (oc.getContext('2d') as OffscreenCanvasRenderingContext2D).drawImage(bmp, 0, 0, w, h);
    blob = await oc.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
  } else {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
    blob = await new Promise((r) => c.toBlob((x) => r(x!), 'image/jpeg', 0.92));
  }
  bmp.close();
  return { src: URL.createObjectURL(blob), w, h };
}
