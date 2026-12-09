/**
 * The app's single post upload queue (v3.3.0). Lives outside every screen: Create Post hands
 * a job over and closes; the queue keeps going, survives an app kill (persisted store) and
 * resumes on app start, on sign-in, when the network comes back and when the app returns
 * to the foreground.
 */
import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { UploadQueue, blobKey, type UploadJob, type PostDraft } from './uploadQueueCore';
import { createQueueStore } from './queueStore';
import { firebaseUploadBackend } from './firebaseUploadBackend';
import { prepareForUpload } from '../utils/imageCompressor';

let nativeConnected = true;
const isOnline = () => (typeof navigator === 'undefined' || navigator.onLine !== false) && nativeConnected;

const store = createQueueStore();
export const postUploadQueue = new UploadQueue({
  store,
  backend: firebaseUploadBackend,
  prepare: prepareForUpload,
  isOnline,
  concurrency: 3,
  noProgressTimeoutMs: 30_000,
  retryDelaysMs: [2000, 5000, 15000],
});

let wired = false;
function wireConnectivity() {
  if (wired || typeof window === 'undefined') return;
  wired = true;
  window.addEventListener('online', () => postUploadQueue.setOnline(isOnline()));
  window.addEventListener('offline', () => postUploadQueue.setOnline(false));
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && postUploadQueue.kick());
  if (Capacitor.isNativePlatform()) {
    import('@capacitor/network')
      .then(async ({ Network }) => {
        try {
          nativeConnected = (await Network.getStatus()).connected;
        } catch {
          /* keep the browser's view */
        }
        Network.addListener('networkStatusChange', (s) => {
          nativeConnected = s.connected;
          postUploadQueue.setOnline(isOnline());
        });
      })
      .catch((e) => console.warn('[upload-queue] network plugin unavailable', e));
    import('@capacitor/app')
      .then(({ App }) => App.addListener('appStateChange', (s) => s.isActive && postUploadQueue.kick()))
      .catch(() => {});
  }
}

/** Call whenever the signed-in user changes (app start included): loads and resumes the queue. */
export function startPostUploads(uid: string | null) {
  wireConnectivity();
  void postUploadQueue.start(uid);
}

// ---- local previews (object URLs), so the feed shows the photos instantly ----
const previews = new Map<string, string>(); // `${postId}/${photoId}` -> object URL

export async function enqueuePost(input: { uid: string; postId: string; draft: PostDraft; files: File[]; previewUrls?: string[] }) {
  const job = await postUploadQueue.enqueue({ uid: input.uid, postId: input.postId, draft: input.draft, files: input.files });
  job.photos.forEach((p, i) => {
    const key = `${job.postId}/${p.id}`;
    if (!previews.has(key)) previews.set(key, URL.createObjectURL(input.files[i]));
  });
  return job;
}

async function previewFor(postId: string, photoId: string): Promise<string | null> {
  const key = `${postId}/${photoId}`;
  if (previews.has(key)) return previews.get(key)!;
  for (const kind of ['thumb', 'full', 'orig'] as const) {
    try {
      const b = await store.getBlob(blobKey(postId, photoId, kind));
      if (b) {
        const url = URL.createObjectURL(b);
        previews.set(key, url);
        return url;
      }
    } catch {
      /* try the next copy */
    }
  }
  return null;
}

/** The signed-in user's posts that are still uploading / failed / just published. */
export function usePostUploads(): UploadJob[] {
  const [jobs, setJobs] = useState<UploadJob[]>(() => postUploadQueue.getJobs());
  useEffect(() => postUploadQueue.subscribe(setJobs), []);
  return jobs;
}

/** Local preview URLs for each photo of a job (in order), loaded from the persisted copies after a restart. */
export function useJobPreviews(job: UploadJob): (string | null)[] {
  const ids = job.photos.map((p) => p.id).join(',');
  const [urls, setUrls] = useState<(string | null)[]>(() => job.photos.map((p) => previews.get(`${job.postId}/${p.id}`) || null));
  useEffect(() => {
    let alive = true;
    Promise.all(job.photos.map((p) => previewFor(job.postId, p.id))).then((u) => alive && setUrls(u));
    return () => {
      alive = false;
    };
  }, [job.postId, ids]); // eslint-disable-line react-hooks/exhaustive-deps
  return urls;
}

// handy when debugging on a device (chrome://inspect): window.__bzUploads.getJobs()
if (typeof window !== 'undefined') (window as any).__bzUploads = postUploadQueue;
