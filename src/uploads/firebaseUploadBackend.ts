/**
 * Firebase side of the post upload queue: the author-only pending record, photo uploads
 * (Firebase Storage with real progress, or the Firestore fallback), verification and the
 * final publish (create the post + remove the pending record in ONE batch).
 */
import { ref, uploadBytesResumable, getDownloadURL, getMetadata, deleteObject, UploadTask } from 'firebase/storage';
import { doc, setDoc, updateDoc, deleteDoc, getDocFromServer, writeBatch } from 'firebase/firestore';
import { auth, db, storage, USING_EMULATORS } from '../firebase/config';
import { buildPostData } from '../firebase/firestoreService';
import { compressImageToBlob, blobToDataUrlSafe } from '../utils/imageCompressor';
import type { PostImage } from '../types/bizmunity';
import {
  PermanentError,
  type PhotoMode,
  type PhotoTask,
  type PreparedPhoto,
  type UploadBackend,
  type UploadJob,
  type UploadedPhoto,
} from './uploadQueueCore';
import { postPhotoModeSetting, INLINE_DISPLAY_MAX_CHARS, INLINE_FULL_MAX_CHARS, INLINE_POST_IMAGES_BUDGET_CHARS } from './photoStorageConfig';

// The Storage SDK silently retries a failed request for up to 10 minutes while the task stays
// at 0% — that hidden retry is exactly what made every thumbnail sit at "0%". Our queue owns
// retries (30 s watchdog, 2/5/15 s backoff), so the SDK's own retry window is kept short.
storage.maxUploadRetryTime = 20_000;
storage.maxOperationRetryTime = 20_000;

const NO_STORAGE_MSG = "Photo storage isn't set up yet on the server (Firebase Storage is not enabled). Your post is saved on this phone — tap Retry once it's switched on.";
const NOT_ALLOWED_MSG = "You can't post in this community right now (you may be suspended, or not a member of this private community).";
// The first server write of a photo post. Refused when the v3.3.0 Firestore rules aren't published yet.
const PENDING_REFUSED_MSG = "The server refused this photo post. Either the app's v3.3.0 security rules aren't published yet, or you can't post in this community right now.";

type BucketState = 'exists' | 'missing' | 'unknown';
let bucketCache: { state: BucketState; at: number } | null = null;

/**
 * Does the project have its Storage bucket? A plain GET (no custom headers, so no CORS preflight)
 * on the bucket's object list: a missing bucket answers 404; an existing one answers 200/401/403.
 */
export async function probeStorageBucket(): Promise<BucketState> {
  if (bucketCache && bucketCache.state !== 'unknown' && Date.now() - bucketCache.at < 10 * 60_000) return bucketCache.state;
  const bucket = storage.app.options.storageBucket || '';
  if (!bucket) return 'missing';
  const host = USING_EMULATORS ? `http://${(import.meta as any).env?.VITE_EMULATOR_HOST || '127.0.0.1'}:9199` : 'https://firebasestorage.googleapis.com';
  const url = `${host}/v0/b/${encodeURIComponent(bucket)}/o?prefix=${encodeURIComponent('__bz_probe__/')}&maxResults=1`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10_000);
  let state: BucketState = 'unknown';
  try {
    const r = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
    state = r.status === 404 ? 'missing' : 'exists';
  } catch {
    state = 'unknown';
  } finally {
    clearTimeout(t);
  }
  bucketCache = { state, at: Date.now() };
  return state;
}

function mapFirestoreError(e: any): Error {
  if (e?.code === 'permission-denied') return new PermanentError(NOT_ALLOWED_MSG, 'permission-denied');
  return e instanceof Error ? e : new Error(String(e));
}

const storagePaths = (job: UploadJob, p: PhotoTask) => ({
  path: `posts/${job.uid}/${job.postId}/${p.id}.jpg`,
  thumbPath: `posts/${job.uid}/${job.postId}/${p.id}_thumb.jpg`,
});
const photoDocId = (job: UploadJob, p: PhotoTask) => `${job.postId}_${p.id}`;

/** Re-encode until the data URL fits (largest size/quality first). */
async function fitDataUrl(source: Blob, maxChars: number, sides: number[], qualities = [0.8, 0.72, 0.64, 0.56]) {
  let last: { dataUrl: string; width: number; height: number; size: number } | null = null;
  for (const side of sides) {
    for (const q of qualities) {
      const c = await compressImageToBlob(source, side, q);
      const dataUrl = await blobToDataUrlSafe(c.blob);
      last = { dataUrl, width: c.width, height: c.height, size: c.blob.size };
      if (dataUrl.length <= maxChars) return last;
    }
  }
  if (last && last.dataUrl.length <= maxChars) return last;
  throw new PermanentError('This photo is too detailed to store without Firebase Storage. Try a different photo.', 'inline/too-big');
}

export const firebaseUploadBackend: UploadBackend = {
  async resolveMode(): Promise<PhotoMode> {
    const setting = postPhotoModeSetting();
    if (setting === 'inline') return 'inline';
    const state = await probeStorageBucket();
    if (state === 'unknown') throw new Error('Could not reach photo storage');
    if (state === 'exists') return 'storage';
    if (setting === 'storage') throw new PermanentError(NO_STORAGE_MSG, 'storage/not-configured');
    console.warn('[upload-queue] Firebase Storage has no bucket on this project — using the Firestore photo fallback.');
    return 'inline';
  },

  async savePending(job) {
    const now = new Date().toISOString();
    try {
      await setDoc(doc(db, 'pendingPosts', job.postId), {
        id: job.postId,
        authorId: job.uid,
        communityId: job.draft.communityId,
        status: 'uploading',
        photoCount: job.photos.length,
        content: (job.draft.content || '').slice(0, 5000),
        type: job.draft.type,
        createdAt: job.createdAt,
        updatedAt: now,
      });
    } catch (e: any) {
      if (e?.code === 'permission-denied') throw new PermanentError(PENDING_REFUSED_MSG, 'permission-denied');
      throw mapFirestoreError(e);
    }
  },

  async setPendingStatus(job, status, error) {
    const data: Record<string, any> = { status, updatedAt: new Date().toISOString() };
    data.error = error || '';
    await updateDoc(doc(db, 'pendingPosts', job.postId), data);
  },

  async uploadPhoto(job, photo, files: PreparedPhoto, mode, onProgress, signal): Promise<UploadedPhoto> {
    if (!auth.currentUser || auth.currentUser.uid !== job.uid) throw new Error('Waiting for sign-in');
    if (mode === 'storage') {
      const { path, thumbPath } = storagePaths(job, photo);
      const total = files.full.size + files.thumb.size;
      const sent = [0, 0];
      const tasks: UploadTask[] = [];
      const put = (p: string, blob: Blob, i: number) =>
        new Promise<string>((resolve, reject) => {
          const t = uploadBytesResumable(ref(storage, p), blob, { contentType: 'image/jpeg', cacheControl: 'public,max-age=31536000' });
          tasks.push(t);
          t.on(
            'state_changed',
            (s) => {
              sent[i] = s.bytesTransferred;
              onProgress((sent[0] + sent[1]) / total);
            },
            (err: any) => {
              // never swallowed: logged here, surfaced by the queue on the post
              console.warn('[upload-queue] storage upload error', err?.code, err?.message);
              if (err?.code === 'storage/unauthorized') reject(new PermanentError("Upload not allowed by the storage rules.", err.code));
              else if (err?.code === 'storage/quota-exceeded') reject(new PermanentError('Photo storage is full (quota exceeded).', err.code));
              else if (err?.code === 'storage/canceled') reject(new Error('cancelled'));
              else reject(err);
            },
            () => getDownloadURL(t.snapshot.ref).then(resolve, reject)
          );
        });
      const onAbort = () => tasks.forEach((t) => t.cancel());
      signal.addEventListener('abort', onAbort);
      try {
        const [url, thumbUrl] = await Promise.all([put(path, files.full, 0), put(thumbPath, files.thumb, 1)]);
        return { url, thumbUrl, width: files.width, height: files.height, path, thumbPath, size: files.full.size };
      } finally {
        signal.removeEventListener('abort', onAbort);
      }
    }

    // ---- Firestore fallback (no Storage bucket) ----
    const n = Math.max(1, job.photos.length);
    const displayBudget = Math.min(INLINE_DISPLAY_MAX_CHARS, Math.floor((INLINE_POST_IMAGES_BUDGET_CHARS - n * 30_000) / n));
    let fullDataUrl = await blobToDataUrlSafe(files.full);
    let fullSize = files.full.size;
    if (fullDataUrl.length > INLINE_FULL_MAX_CHARS) {
      const f = await fitDataUrl(files.full, INLINE_FULL_MAX_CHARS, [1600, 1400, 1200]);
      fullDataUrl = f.dataUrl;
      fullSize = f.size;
    }
    onProgress(0.15);
    const display = await fitDataUrl(files.full, displayBudget, [1600, 1280, 1080, 960, 800, 640]);
    onProgress(0.3);
    const thumb = await fitDataUrl(files.thumb, 30_000, [360, 300, 240], [0.7, 0.6, 0.5]);
    onProgress(0.4);
    if (signal.aborted) throw new Error('cancelled');
    const id = photoDocId(job, photo);
    try {
      await setDoc(doc(db, 'postPhotos', id), {
        authorId: job.uid,
        postId: job.postId,
        index: photo.index,
        data: fullDataUrl,
        size: fullSize,
        width: files.width,
        height: files.height,
        createdAt: new Date().toISOString(),
      });
    } catch (e) {
      throw mapFirestoreError(e);
    }
    onProgress(0.95);
    return { url: display.dataUrl, thumbUrl: thumb.dataUrl, width: display.width, height: display.height, path: `postPhotos/${id}`, size: fullSize };
  },

  async verifyPhoto(job, photo, result, mode, expectedBytes) {
    if (!result.url) return false;
    if (mode === 'storage') {
      if (!/^https?:\/\//.test(result.url) || !result.path || !result.thumbPath) return false;
      const [m, mt] = await Promise.all([getMetadata(ref(storage, result.path)), getMetadata(ref(storage, result.thumbPath))]);
      return m.size > 0 && m.size === expectedBytes && mt.size > 0;
    }
    const snap = await getDocFromServer(doc(db, 'postPhotos', photoDocId(job, photo)));
    if (!snap.exists()) return false;
    const d = snap.data();
    return typeof d.data === 'string' && d.data.length > 100 && d.size > 0 && d.size === result.size && result.url.startsWith('data:image/');
  },

  async isPublished(job) {
    try {
      return (await getDocFromServer(doc(db, 'posts', job.postId))).exists();
    } catch (e: any) {
      if (e?.code === 'permission-denied') return false; // rules can't read a post that doesn't exist yet
      throw e;
    }
  },

  async publish(job, images) {
    const u = auth.currentUser;
    if (!u || u.uid !== job.uid) throw new Error('Waiting for sign-in');
    const clean: PostImage[] = images.map((im) => {
      const o: PostImage = { url: im.url, width: im.width, height: im.height };
      if (im.thumbUrl) o.thumbUrl = im.thumbUrl;
      if (im.path) o.path = im.path;
      if (im.thumbPath) o.thumbPath = im.thumbPath;
      return o;
    });
    const d = job.draft;
    const data = buildPostData(u, job.postId, d.content, d.type as any, clean, d.communityId, d.communityName, d.extra, {
      visibility: d.visibility as any,
      authorName: d.authorName,
      authorUsername: d.authorUsername,
      authorAvatar: d.authorAvatar,
      createdAt: job.createdAt,
      aspectRatio: d.aspectRatio,
      mediaWidth: d.mediaWidth,
      mediaHeight: d.mediaHeight,
      communityLogoUrl: d.communityLogoUrl,
    });
    const batch = writeBatch(db);
    batch.set(doc(db, 'posts', job.postId), data);
    if (job.photos.length) batch.delete(doc(db, 'pendingPosts', job.postId));
    try {
      await batch.commit();
    } catch (e) {
      throw mapFirestoreError(e);
    }
  },

  async discard(job) {
    const tasks: Promise<any>[] = [];
    for (const p of job.photos) {
      if (job.mode === 'storage') {
        const { path, thumbPath } = storagePaths(job, p);
        tasks.push(deleteObject(ref(storage, path)).catch(() => {}), deleteObject(ref(storage, thumbPath)).catch(() => {}));
      } else if (job.mode === 'inline') {
        tasks.push(deleteDoc(doc(db, 'postPhotos', photoDocId(job, p))).catch(() => {}));
      }
    }
    if (job.pendingSaved) tasks.push(deleteDoc(doc(db, 'pendingPosts', job.postId)).catch(() => {}));
    await Promise.all(tasks);
  },
};
