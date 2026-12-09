/// <reference lib="webworker" />
/**
 * v3.5.0 Post Editor export, off the main thread: draws each edited photo on an OffscreenCanvas at the
 * ratio's export size and encodes a ~85% JPEG.
 */
import interUrl from '../../theme/fonts/inter-latin-wght-normal.woff2?url';
import { renderItem, EXPORT_QUALITY, type EditItem } from './editorModel';

let fontsReady: Promise<void> | null = null;
function loadFonts() {
  if (!fontsReady) {
    fontsReady = (async () => {
      try {
        const f = new FontFace('Inter', `url(${interUrl})`, { weight: '100 900' });
        await f.load();
        (self as any).fonts?.add(f);
      } catch {
        /* falls back to the system sans-serif */
      }
    })();
  }
  return fontsReady;
}

self.onmessage = async (e: MessageEvent) => {
  const { id, item, bitmap, W, H } = e.data as { id: number; item: EditItem; bitmap: ImageBitmap; W: number; H: number };
  try {
    await loadFonts();
    const canvas = new OffscreenCanvas(W, H);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    renderItem(ctx, bitmap, item, W, H);
    bitmap.close?.();
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: EXPORT_QUALITY });
    (self as any).postMessage({ id, blob });
  } catch (err: any) {
    (self as any).postMessage({ id, error: String(err?.message || err) });
  }
};
