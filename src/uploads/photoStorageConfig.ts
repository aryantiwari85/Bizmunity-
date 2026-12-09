/**
 * Where post photos are stored — switchable without touching the queue:
 *
 *   'auto'    (default) use Firebase Storage when the project has a Storage bucket, otherwise the
 *             Firestore fallback. As soon as Storage is switched on in the Firebase console the
 *             app starts using it — no new APK needed.
 *   'storage' Firebase Storage only. If the project has no bucket, posts fail with a clear
 *             "Photo storage isn't set up yet" message (no silent 0%).
 *   'inline'  Firestore fallback only: each compressed photo is its own document
 *             (postPhotos/{postId}_{photoId}, under Firestore's 1 MB limit) and the post keeps a
 *             display copy sized so the whole post stays under 1 MB.
 *
 * Set at build time with VITE_POST_PHOTO_MODE=auto|storage|inline.
 * (localStorage "bz.postPhotoMode" overrides it on one device — used by the tests.)
 */
export type PostPhotoModeSetting = 'auto' | 'storage' | 'inline';

const valid = (v: any): v is PostPhotoModeSetting => v === 'auto' || v === 'storage' || v === 'inline';

export function postPhotoModeSetting(): PostPhotoModeSetting {
  try {
    const o = typeof localStorage !== 'undefined' ? localStorage.getItem('bz.postPhotoMode') : null;
    if (valid(o)) return o;
  } catch {
    /* no localStorage */
  }
  const env = (import.meta as any).env?.VITE_POST_PHOTO_MODE;
  return valid(env) ? env : 'auto';
}

/** Firestore keeps every document under 1 MiB; these leave room for the other post fields. */
export const INLINE_POST_IMAGES_BUDGET_CHARS = 820_000; // all display copies + thumbs in one post
export const INLINE_DISPLAY_MAX_CHARS = 380_000; // one display copy (rules allow 400 000)
export const INLINE_FULL_MAX_CHARS = 990_000; // one full photo document (postPhotos)
