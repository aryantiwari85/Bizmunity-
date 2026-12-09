/**
 * Bizmunity v3.3.0 — background upload queue for posts (pure logic, no Firebase / DOM imports).
 *
 * One queue for the whole app, living outside any screen. A post with photos is saved as a
 * job the moment the user taps Publish; the queue then compresses, uploads, verifies and
 * finally publishes it. Everything it needs to resume (the job list and every photo's bytes)
 * is persisted through a QueueStore, so a killed app or a dropped network picks up where it was.
 *
 *  - 2–3 photos upload in parallel (global limit, across posts)
 *  - real per-photo progress, 30 s no-progress watchdog (abort + retry)
 *  - retries with backoff 2 s / 5 s / 15 s; attempts made while offline do not count
 *  - every upload is verified (URL returned + stored size > 0 and equal to what we sent)
 *  - the post is published only when ALL photos are verified, in the original order (cover first)
 *  - otherwise the job ends "failed" (nothing is dropped, nothing half-published) until Retry or Delete
 */

export type PhotoState = 'queued' | 'uploading' | 'done' | 'failed';
export type JobStatus = 'uploading' | 'publishing' | 'published' | 'failed';
export type PhotoMode = 'storage' | 'inline';

export interface UploadedPhoto {
  url: string;
  thumbUrl?: string;
  width: number;
  height: number;
  path?: string;
  thumbPath?: string;
  /** bytes of the full-size file that was stored (checked by verification) */
  size: number;
}

export interface PhotoTask {
  id: string;
  index: number;
  state: PhotoState;
  /** 0–100, real bytes sent (storage mode) or write steps (inline mode) */
  progress: number;
  /** failed tries in this round (offline tries are not counted) */
  attempts: number;
  /** compressed copies are stored (the original is dropped after compression) */
  prepared: boolean;
  width?: number;
  height?: number;
  bytes?: number;
  error?: string;
  result?: UploadedPhoto;
}

export interface PostDraft {
  content: string;
  type: string;
  communityId: string;
  communityName?: string;
  visibility: string;
  extra?: Record<string, any>;
  authorName?: string;
  authorUsername?: string;
  authorAvatar?: string;
  /** v3.5.0 Post Editor: the photos are already exported in this ratio (uploaded as they are) */
  aspectRatio?: '4:5' | '9:16' | '16:9';
  mediaWidth?: number;
  mediaHeight?: number;
  /** v3.5.0: the community logo copied on the post (short http(s) URLs only) */
  communityLogoUrl?: string;
}

export interface UploadJob {
  postId: string;
  uid: string;
  createdAt: string;
  status: JobStatus;
  draft: PostDraft;
  photos: PhotoTask[];
  mode?: PhotoMode;
  /** the author-only pendingPosts/{postId} record exists on the server */
  pendingSaved: boolean;
  error?: string;
  publishedAt?: string;
}

export interface QueueStore {
  loadJobs(): Promise<UploadJob[]>;
  saveJobs(jobs: UploadJob[]): Promise<void>;
  putBlob(key: string, blob: Blob): Promise<void>;
  getBlob(key: string): Promise<Blob | null>;
  deleteBlob(key: string): Promise<void>;
}

export interface PreparedPhoto {
  full: Blob;
  thumb: Blob;
  width: number;
  height: number;
}

export interface UploadBackend {
  /** Which photo store to use for a new job. Throws a PermanentError when photos can't be stored at all. */
  resolveMode(): Promise<PhotoMode>;
  savePending(job: UploadJob): Promise<void>;
  setPendingStatus(job: UploadJob, status: 'uploading' | 'failed', error?: string): Promise<void>;
  uploadPhoto(
    job: UploadJob,
    photo: PhotoTask,
    files: PreparedPhoto,
    mode: PhotoMode,
    onProgress: (fraction: number) => void,
    signal: AbortSignal
  ): Promise<UploadedPhoto>;
  /** true only when the stored file is really there (size > 0 and matches) */
  verifyPhoto(job: UploadJob, photo: PhotoTask, result: UploadedPhoto, mode: PhotoMode, expectedBytes: number): Promise<boolean>;
  isPublished(job: UploadJob): Promise<boolean>;
  publish(job: UploadJob, images: UploadedPhoto[]): Promise<void>;
  /** remove everything this job put on the server (Delete on a failed post) */
  discard(job: UploadJob): Promise<void>;
}

export interface QueueDeps {
  store: QueueStore;
  backend: UploadBackend;
  /** compress to max 1600 px (~0.8) plus a small thumbnail */
  prepare: (original: Blob, opts?: { editorExport?: boolean }) => Promise<PreparedPhoto>;
  isOnline: () => boolean;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  log?: (...args: any[]) => void;
  concurrency?: number;
  noProgressTimeoutMs?: number;
  retryDelaysMs?: number[];
  /** how long a published job stays visible ("Posted") before it leaves the list */
  publishedLingerMs?: number;
  /** a Firestore write/read with no answer for this long counts as a failed try */
  opTimeoutMs?: number;
}

export type QueueEvent =
  | { type: 'published'; job: UploadJob }
  | { type: 'failed'; job: UploadJob; error: string }
  | { type: 'changed' };

/** An error that retrying cannot fix (rules refused, storage not set up, unreadable photo). */
export class PermanentError extends Error {
  permanent = true;
  constructor(message: string, public code?: string) {
    super(message);
  }
}
export class TimeoutError extends Error {
  constructor(message = 'No progress for too long') {
    super(message);
  }
}
export const isPermanent = (e: any) => !!e?.permanent;

export const blobKey = (postId: string, photoId: string, kind: 'orig' | 'full' | 'thumb') => `${postId}/${photoId}/${kind}`;

export const DEFAULT_RETRY_DELAYS = [2000, 5000, 15000];

export function withTimeout<T>(p: Promise<T>, ms: number, label = 'operation'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new TimeoutError(`${label} timed out after ${Math.round(ms / 1000)} s`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      }
    );
  });
}

class Semaphore {
  private active = 0;
  private waiters: (() => void)[] = [];
  constructor(private max: number) {}
  async acquire() {
    if (this.active < this.max) {
      this.active++;
      return;
    }
    await new Promise<void>((r) => this.waiters.push(r));
    this.active++;
  }
  release() {
    this.active--;
    const next = this.waiters.shift();
    if (next) next();
  }
  get inUse() {
    return this.active;
  }
}

export class UploadQueue {
  private jobs: UploadJob[] = [];
  private loaded = false;
  private uid: string | null = null;
  private runners = new Map<string, Promise<void>>();
  private controllers = new Map<string, AbortController>(); // per photo id
  private cancelled = new Set<string>(); // post ids being deleted
  private listeners = new Set<(jobs: UploadJob[]) => void>();
  private eventListeners = new Set<(e: QueueEvent) => void>();
  private onlineWaiters: (() => void)[] = [];
  private sem: Semaphore;
  private saveChain: Promise<void> = Promise.resolve();
  private emitTimer: any = null;
  readonly opts: Required<Omit<QueueDeps, 'store' | 'backend' | 'prepare' | 'isOnline' | 'log'>>;
  /** peak number of photos uploading at the same time (tests) */
  peakParallel = 0;

  constructor(private deps: QueueDeps) {
    this.opts = {
      now: deps.now || (() => Date.now()),
      sleep: deps.sleep || ((ms) => new Promise((r) => setTimeout(r, ms))),
      concurrency: Math.max(1, Math.min(3, deps.concurrency ?? 3)),
      noProgressTimeoutMs: deps.noProgressTimeoutMs ?? 30000,
      retryDelaysMs: deps.retryDelaysMs ?? DEFAULT_RETRY_DELAYS,
      publishedLingerMs: deps.publishedLingerMs ?? 2500,
      opTimeoutMs: deps.opTimeoutMs ?? 25000,
    };
    this.sem = new Semaphore(this.opts.concurrency);
  }

  private log(...a: any[]) {
    (this.deps.log || console.info)('[upload-queue]', ...a);
  }

  // ---------- state & subscriptions ----------
  getJobs(): UploadJob[] {
    return this.jobs.filter((j) => !this.uid || j.uid === this.uid);
  }
  subscribe(fn: (jobs: UploadJob[]) => void): () => void {
    this.listeners.add(fn);
    fn(this.getJobs());
    return () => this.listeners.delete(fn);
  }
  onEvent(fn: (e: QueueEvent) => void): () => void {
    this.eventListeners.add(fn);
    return () => this.eventListeners.delete(fn);
  }
  private emit(now = false) {
    const fire = () => {
      this.emitTimer = null;
      const snap = this.getJobs().map((j) => ({ ...j, photos: j.photos.map((p) => ({ ...p })) }));
      this.listeners.forEach((l) => l(snap));
      this.eventListeners.forEach((l) => l({ type: 'changed' }));
    };
    if (now) {
      if (this.emitTimer) clearTimeout(this.emitTimer);
      fire();
    } else if (!this.emitTimer) {
      this.emitTimer = setTimeout(fire, 80);
    }
  }
  private event(e: QueueEvent) {
    this.eventListeners.forEach((l) => l(e));
  }
  private persist(): Promise<void> {
    const snapshot = this.jobs.map((j) => ({ ...j, photos: j.photos.map((p) => ({ ...p })) }));
    this.saveChain = this.saveChain
      .then(() => this.deps.store.saveJobs(snapshot))
      .catch((e) => this.log('could not save the queue', e));
    return this.saveChain;
  }
  private touch(persist = true) {
    this.emit(true);
    return persist ? this.persist() : Promise.resolve();
  }
  find(postId: string) {
    return this.jobs.find((j) => j.postId === postId);
  }

  // ---------- lifecycle ----------
  /** Load the persisted queue for this user and resume anything unfinished (app start / sign-in). */
  async start(uid: string | null) {
    this.uid = uid;
    if (!this.loaded) {
      try {
        this.jobs = await this.deps.store.loadJobs();
      } catch (e) {
        this.log('could not read the saved queue', e);
        this.jobs = [];
      }
      this.loaded = true;
      // photos that were mid-upload when the app died start again from "queued"
      for (const j of this.jobs) {
        for (const p of j.photos) if (p.state === 'uploading') (p.state = 'queued'), (p.progress = 0);
        if (j.status === 'published') this.scheduleRemoval(j);
      }
      await this.persist();
    }
    this.emit(true);
    this.kick();
  }

  setOnline(online: boolean) {
    if (online) {
      const w = this.onlineWaiters;
      this.onlineWaiters = [];
      w.forEach((r) => r());
      this.kick();
    }
  }
  private waitOnline(): Promise<void> {
    if (this.deps.isOnline()) return Promise.resolve();
    return new Promise((r) => this.onlineWaiters.push(r));
  }

  /** Make sure every unfinished job of the signed-in user has a runner. */
  kick() {
    if (!this.loaded || !this.uid) return;
    for (const j of this.jobs) {
      if (j.uid !== this.uid) continue;
      if ((j.status === 'uploading' || j.status === 'publishing') && !this.runners.has(j.postId)) {
        const r = this.runJob(j)
          .catch((e) => this.log('job runner crashed', j.postId, e))
          .finally(() => this.runners.delete(j.postId));
        this.runners.set(j.postId, r);
      }
    }
  }

  /** Wait until all runners are idle (tests). */
  async idle() {
    while (this.runners.size) await Promise.all([...this.runners.values()]);
    await this.saveChain;
  }

  // ---------- public actions ----------
  /**
   * Publish tap: persist the job (and every photo's bytes) locally, then return right away.
   * Upload, verification and the final publish happen in the background.
   */
  async enqueue(input: { uid: string; postId: string; draft: PostDraft; files: Blob[] }): Promise<UploadJob> {
    if (this.find(input.postId)) return this.find(input.postId)!; // double tap guard
    const photos: PhotoTask[] = input.files.map((f, index) => ({
      id: `ph${index}_${Math.random().toString(36).slice(2, 8)}`,
      index,
      state: 'queued',
      progress: 0,
      attempts: 0,
      prepared: false,
      bytes: f.size,
    }));
    for (let i = 0; i < photos.length; i++) await this.deps.store.putBlob(blobKey(input.postId, photos[i].id, 'orig'), input.files[i]);
    const job: UploadJob = {
      postId: input.postId,
      uid: input.uid,
      createdAt: new Date(this.opts.now()).toISOString(),
      status: photos.length ? 'uploading' : 'publishing',
      draft: input.draft,
      photos,
      pendingSaved: false,
    };
    this.jobs = [job, ...this.jobs];
    await this.touch();
    this.kick();
    return job;
  }

  /** "Retry" on a failed post: failed photos get a fresh set of attempts. */
  async retry(postId: string) {
    const j = this.find(postId);
    if (!j || j.status !== 'failed') return;
    j.status = j.photos.every((p) => p.state === 'done') ? 'publishing' : 'uploading';
    j.error = undefined;
    for (const p of j.photos) if (p.state !== 'done') Object.assign(p, { state: 'queued', attempts: 0, progress: 0, error: undefined });
    await this.touch();
    if (j.pendingSaved) this.deps.backend.setPendingStatus(j, 'uploading').catch(() => {});
    this.kick();
  }

  /** "Delete" on a failed (or stuck) post: stop it and remove everything it stored. */
  async remove(postId: string) {
    const j = this.find(postId);
    if (!j) return;
    this.cancelled.add(postId);
    for (const p of j.photos) this.controllers.get(p.id)?.abort();
    await this.runners.get(postId)?.catch(() => {});
    try {
      await this.deps.backend.discard(j);
    } catch (e) {
      this.log('could not clean up the server copy', e);
    }
    await this.dropJob(j);
    this.cancelled.delete(postId);
  }

  private async dropJob(j: UploadJob) {
    for (const p of j.photos) for (const k of ['orig', 'full', 'thumb'] as const) await this.deps.store.deleteBlob(blobKey(j.postId, p.id, k)).catch(() => {});
    this.jobs = this.jobs.filter((x) => x !== j);
    await this.touch();
  }

  private scheduleRemoval(j: UploadJob) {
    setTimeout(() => {
      if (this.jobs.includes(j) && j.status === 'published') void this.dropJob(j);
    }, this.opts.publishedLingerMs);
  }

  // ---------- the worker ----------
  private async runJob(j: UploadJob) {
    const be = this.deps.backend;
    // 1) the author-only server record (status "uploading") — others can never read it
    if (j.photos.length && !j.pendingSaved) {
      const ok = await this.retrying(j, 'save the post', () => withTimeout(be.savePending(j), this.opts.opTimeoutMs, 'Saving the post'));
      if (!ok) return;
      j.pendingSaved = true;
      await this.touch();
    }
    // 2) where photos go (Firebase Storage, or the Firestore fallback)
    if (j.photos.length && !j.mode) {
      const ok = await this.retrying(j, 'check photo storage', async () => {
        j.mode = await withTimeout(be.resolveMode(), this.opts.opTimeoutMs, 'Checking photo storage');
      });
      if (!ok) return;
      this.log('photo mode for', j.postId, '=', j.mode);
      await this.touch();
    }
    // 3) photos, 2–3 at a time (global limit), each with its own retries
    if (j.status === 'uploading') {
      await Promise.all(j.photos.filter((p) => p.state !== 'done').map((p) => this.runPhoto(j, p)));
      if (this.cancelled.has(j.postId)) return;
      const failed = j.photos.filter((p) => p.state !== 'done');
      if (failed.length) {
        const msg = failed[0].error || 'Upload failed';
        return this.failJob(j, msg);
      }
      j.status = 'publishing';
      await this.touch();
    }
    // 4) publish: images in the original order (cover first), status "published"
    if (j.status === 'publishing') {
      const images = [...j.photos].sort((a, b) => a.index - b.index).map((p) => p.result!);
      if (images.some((im) => !im || !im.url)) return this.failJob(j, 'A photo is missing — tap Retry.');
      const ok = await this.retrying(j, 'publish', async () => {
        if (await withTimeout(be.isPublished(j), this.opts.opTimeoutMs, 'Checking the post')) return;
        await withTimeout(be.publish(j, images), this.opts.opTimeoutMs, 'Publishing');
      });
      if (!ok) return;
      j.status = 'published';
      j.publishedAt = new Date(this.opts.now()).toISOString();
      await this.touch();
      this.event({ type: 'published', job: j });
      // local copies are no longer needed; the card shows "Posted" briefly, then leaves
      for (const p of j.photos) for (const k of ['orig', 'full', 'thumb'] as const) await this.deps.store.deleteBlob(blobKey(j.postId, p.id, k)).catch(() => {});
      this.scheduleRemoval(j);
    }
  }

  private async failJob(j: UploadJob, msg: string) {
    j.status = 'failed';
    j.error = msg;
    await this.touch();
    if (j.pendingSaved) this.deps.backend.setPendingStatus(j, 'failed', msg.slice(0, 300)).catch(() => {});
    this.event({ type: 'failed', job: j, error: msg });
  }

  /** Run a job-level step with the same retry policy as photos. Returns false when the job failed. */
  private async retrying(j: UploadJob, what: string, fn: () => Promise<void>): Promise<boolean> {
    let attempts = 0;
    for (;;) {
      if (this.cancelled.has(j.postId)) return false;
      await this.waitOnline();
      try {
        await fn();
        return true;
      } catch (e: any) {
        this.log(`could not ${what}`, e?.code || '', e?.message || e);
        if (isPermanent(e)) {
          await this.failJob(j, e.message);
          return false;
        }
        if (!this.deps.isOnline()) continue; // offline: wait, don't spend an attempt
        attempts++;
        if (attempts > this.opts.retryDelaysMs.length) {
          await this.failJob(j, friendly(e));
          return false;
        }
        await this.opts.sleep(this.opts.retryDelaysMs[attempts - 1]);
      }
    }
  }

  private async getPrepared(j: UploadJob, p: PhotoTask): Promise<PreparedPhoto> {
    const st = this.deps.store;
    if (p.prepared) {
      const [full, thumb] = await Promise.all([st.getBlob(blobKey(j.postId, p.id, 'full')), st.getBlob(blobKey(j.postId, p.id, 'thumb'))]);
      if (full && thumb) return { full, thumb, width: p.width || 0, height: p.height || 0 };
      p.prepared = false; // local copy lost: fall back to the original if we still have it
    }
    const orig = await st.getBlob(blobKey(j.postId, p.id, 'orig'));
    if (!orig) throw new PermanentError("This photo's local copy is gone — delete the post and add the photo again.", 'local/missing');
    let prepared: PreparedPhoto;
    try {
      prepared = await this.deps.prepare(orig, { editorExport: !!j.draft.aspectRatio });
    } catch (e) {
      throw new PermanentError("This photo couldn't be read. Remove it and try another one.", 'local/unreadable');
    }
    await st.putBlob(blobKey(j.postId, p.id, 'full'), prepared.full);
    await st.putBlob(blobKey(j.postId, p.id, 'thumb'), prepared.thumb);
    await st.deleteBlob(blobKey(j.postId, p.id, 'orig')).catch(() => {});
    Object.assign(p, { prepared: true, width: prepared.width, height: prepared.height, bytes: prepared.full.size });
    await this.touch();
    return prepared;
  }

  private async runPhoto(j: UploadJob, p: PhotoTask) {
    const be = this.deps.backend;
    for (;;) {
      if (this.cancelled.has(j.postId)) return;
      await this.waitOnline();
      await this.sem.acquire();
      const ctrl = new AbortController();
      this.controllers.set(p.id, ctrl);
      let watchdog: any = null;
      try {
        if (this.cancelled.has(j.postId)) return;
        this.peakParallel = Math.max(this.peakParallel, this.sem.inUse);
        const files = await this.getPrepared(j, p);
        p.state = 'uploading';
        p.progress = 0;
        p.error = undefined;
        await this.touch();
        let last = this.opts.now();
        let timedOut = false;
        watchdog = setInterval(() => {
          if (this.opts.now() - last > this.opts.noProgressTimeoutMs) {
            timedOut = true;
            ctrl.abort();
          }
        }, Math.min(1000, Math.max(50, this.opts.noProgressTimeoutMs / 4)));
        const onProgress = (f: number) => {
          const pct = Math.max(0, Math.min(99, Math.round(f * 100)));
          if (pct > p.progress) {
            p.progress = pct;
            last = this.opts.now();
            this.emit();
          }
        };
        const upload = be.uploadPhoto(j, p, files, j.mode || 'storage', onProgress, ctrl.signal);
        const aborted = new Promise<never>((_, rej) =>
          ctrl.signal.addEventListener('abort', () => rej(timedOut ? new TimeoutError(`No upload progress for ${Math.round(this.opts.noProgressTimeoutMs / 1000)} s`) : new Error('cancelled')))
        );
        upload.catch(() => {}); // the race below owns the error
        const result = await Promise.race([upload, aborted]);
        clearInterval(watchdog);
        watchdog = null;
        const verified = await withTimeout(be.verifyPhoto(j, p, result, j.mode || 'storage', files.full.size), this.opts.opTimeoutMs, 'Verifying');
        if (!verified) throw new Error('The uploaded photo could not be verified (size check failed).');
        Object.assign(p, { state: 'done', progress: 100, result, error: undefined });
        await this.touch();
        return;
      } catch (e: any) {
        if (watchdog) clearInterval(watchdog);
        if (this.cancelled.has(j.postId)) return;
        this.log('photo', p.index + 1, 'failed:', e?.code || '', e?.message || e);
        if (isPermanent(e)) {
          Object.assign(p, { state: 'failed', error: e.message });
          await this.touch();
          return;
        }
        p.state = 'queued';
        p.progress = 0;
        if (!this.deps.isOnline()) {
          p.error = 'Waiting for connection…';
          await this.touch();
          continue; // offline tries are free; resume when the network is back
        }
        p.attempts++;
        if (p.attempts > this.opts.retryDelaysMs.length) {
          Object.assign(p, { state: 'failed', error: friendly(e) });
          await this.touch();
          return;
        }
        p.error = `Retrying (${p.attempts}/${this.opts.retryDelaysMs.length})…`;
        await this.touch();
        // backoff happens outside the parallel slot
        this.sem.release();
        this.controllers.delete(p.id);
        await this.opts.sleep(this.opts.retryDelaysMs[p.attempts - 1]);
        continue;
      } finally {
        if (this.controllers.get(p.id) === ctrl) {
          this.controllers.delete(p.id);
          this.sem.release();
        }
      }
    }
  }
}

function friendly(e: any): string {
  const m = String(e?.message || e || '');
  if (/storage\/unauthorized|permission|insufficient/i.test(m + (e?.code || ''))) return "Upload not allowed (you may not be able to post in this community).";
  if (e instanceof TimeoutError || /timed out|No upload progress/i.test(m)) return 'Upload timed out on a slow connection.';
  return m.slice(0, 200) || 'Upload failed';
}
