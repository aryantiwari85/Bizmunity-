/** Unit tests for the v3.3.0 post upload queue (no Firebase): run with `npm test`. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UploadQueue, PermanentError, type QueueStore, type UploadJob, type UploadBackend, type UploadedPhoto } from './uploadQueueCore';

class MemStore implements QueueStore {
  jobs: UploadJob[] = [];
  blobs = new Map<string, Blob>();
  async loadJobs() {
    return JSON.parse(JSON.stringify(this.jobs));
  }
  async saveJobs(j: UploadJob[]) {
    this.jobs = JSON.parse(JSON.stringify(j));
  }
  async putBlob(k: string, b: Blob) {
    this.blobs.set(k, b);
  }
  async getBlob(k: string) {
    return this.blobs.get(k) || null;
  }
  async deleteBlob(k: string) {
    this.blobs.delete(k);
  }
}

type Behaviour = (photoIndex: number, attempt: number, onProgress: (f: number) => void, signal: AbortSignal) => Promise<void>;

function fakeBackend(behaviour: Behaviour, opts: { verify?: (i: number, attempt: number) => boolean; mode?: () => Promise<'storage' | 'inline'> } = {}) {
  const calls = { savePending: 0, publish: [] as UploadedPhoto[][], attempts: new Map<number, number>(), verify: 0, discard: 0, statuses: [] as string[], active: 0, peak: 0 };
  const published = new Set<string>();
  const be: UploadBackend = {
    resolveMode: opts.mode || (async () => 'storage'),
    async savePending() {
      calls.savePending++;
    },
    async setPendingStatus(_j, s) {
      calls.statuses.push(s);
    },
    async uploadPhoto(_job, photo, files, _mode, onProgress, signal) {
      const a = (calls.attempts.get(photo.index) || 0) + 1;
      calls.attempts.set(photo.index, a);
      calls.active++;
      calls.peak = Math.max(calls.peak, calls.active);
      try {
        await behaviour(photo.index, a, onProgress, signal);
      } finally {
        calls.active--;
      }
      return { url: `https://cdn/x/${photo.index}.jpg`, width: files.width, height: files.height, path: `p/${photo.index}`, thumbPath: `t/${photo.index}`, size: files.full.size };
    },
    async verifyPhoto(_j, photo, result, _m, expected) {
      calls.verify++;
      const ok = opts.verify ? opts.verify(photo.index, calls.attempts.get(photo.index) || 0) : true;
      return ok && result.size === expected && expected > 0;
    },
    async isPublished(j) {
      return published.has(j.postId);
    },
    async publish(j, images) {
      calls.publish.push(images);
      published.add(j.postId);
    },
    async discard() {
      calls.discard++;
    },
  };
  return { be, calls };
}

const prepare = async (b: Blob) => ({ full: new Blob([await b.arrayBuffer()], { type: 'image/jpeg' }), thumb: new Blob(['t'], { type: 'image/jpeg' }), width: 1600, height: 1200 });
const files = (n: number) => Array.from({ length: n }, (_, i) => new Blob([new Uint8Array(1000 + i * 10)], { type: 'image/jpeg' }));
const draft = { content: 'hello', type: 'text', communityId: 'c1', communityName: 'C', visibility: 'public' };
const fast = { retryDelaysMs: [20, 50, 150], noProgressTimeoutMs: 300, publishedLingerMs: 10, opTimeoutMs: 2000, log: () => {} };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const steps: Behaviour = async (_i, _a, onProgress) => {
  for (const f of [0.25, 0.5, 0.75, 1]) {
    await sleep(5);
    onProgress(f);
  }
};

function makeQueue(be: UploadBackend, store = new MemStore(), extra: any = {}) {
  const sleeps: number[] = [];
  let online = true;
  const q = new UploadQueue({
    store,
    backend: be,
    prepare,
    isOnline: () => online,
    ...fast,
    sleep: async (ms) => {
      sleeps.push(ms);
      await sleep(ms);
    },
    ...extra,
  });
  return { q, store, sleeps, setOnline: (v: boolean) => ((online = v), q.setOnline(v)) };
}

test('publishes only when every photo is verified, keeps the original order (cover first), max 3 in parallel', async () => {
  // photo 0 is the slowest: it finishes last, but must stay first
  const { be, calls } = fakeBackend(async (i, _a, onProgress) => {
    await sleep(i === 0 ? 80 : 10 + i * 5);
    onProgress(1);
  });
  const { q, store } = makeQueue(be);
  await q.start('u1');
  const events: string[] = [];
  q.onEvent((e) => e.type !== 'changed' && events.push(e.type));
  await q.enqueue({ uid: 'u1', postId: 'p1', draft, files: files(5) });
  await q.idle();
  assert.equal(calls.publish.length, 1);
  assert.deepEqual(calls.publish[0].map((im) => im.url), [0, 1, 2, 3, 4].map((i) => `https://cdn/x/${i}.jpg`));
  assert.equal(calls.verify, 5);
  assert.ok(calls.peak <= 3 && calls.peak >= 2, `peak parallel ${calls.peak}`);
  assert.equal(calls.savePending, 1);
  assert.deepEqual(events, ['published']);
  await sleep(40); // linger, then the job and its local copies are gone
  assert.equal(q.getJobs().length, 0);
  assert.equal(store.blobs.size, 0);
});

test('retries with backoff 2 s / 5 s / 15 s (scaled) and succeeds on a later try', async () => {
  const { be, calls } = fakeBackend(async (i, a, p) => {
    if (i === 1 && a <= 2) throw new Error('network hiccup');
    await steps(i, a, p, new AbortController().signal);
  });
  const { q, sleeps } = makeQueue(be);
  await q.start('u1');
  await q.enqueue({ uid: 'u1', postId: 'p2', draft, files: files(2) });
  await q.idle();
  assert.equal(calls.attempts.get(1), 3);
  assert.deepEqual(sleeps, [20, 50]);
  assert.equal(calls.publish.length, 1);
});

test('after all retries a photo fails: post stays "failed", never published with a missing photo; Retry completes it', async () => {
  let broken = true;
  const { be, calls } = fakeBackend(async (i, a, p) => {
    if (i === 2 && broken) throw new Error('server error 503');
    await steps(i, a, p, new AbortController().signal);
  });
  const { q, sleeps } = makeQueue(be);
  await q.start('u1');
  const errors: string[] = [];
  q.onEvent((e) => e.type === 'failed' && errors.push(e.error));
  await q.enqueue({ uid: 'u1', postId: 'p3', draft, files: files(3) });
  await q.idle();
  const j = q.find('p3')!;
  assert.equal(j.status, 'failed');
  assert.equal(calls.attempts.get(2), 4); // first try + 3 retries
  assert.deepEqual(sleeps, [20, 50, 150]);
  assert.equal(calls.publish.length, 0);
  assert.deepEqual(j.photos.map((p) => p.state), ['done', 'done', 'failed']);
  assert.equal(errors.length, 1);
  assert.deepEqual(calls.statuses, ['failed']);
  broken = false;
  await q.retry('p3');
  await q.idle();
  assert.equal(q.find('p3')?.status ?? 'published', 'published');
  assert.equal(calls.publish.length, 1);
  assert.equal(calls.publish[0].length, 3);
  assert.equal(calls.attempts.get(0), 1); // done photos are not uploaded again
});

test('30 s no-progress watchdog (scaled): a stalled upload is aborted and retried', async () => {
  let aborted = 0;
  const { be, calls } = fakeBackend(async (i, a, p, signal) => {
    if (a === 1) {
      p(0.1);
      await new Promise((_, rej) => signal.addEventListener('abort', () => (aborted++, rej(new Error('aborted')))));
    }
    await steps(i, a, p, signal);
  });
  const { q } = makeQueue(be);
  await q.start('u1');
  const t0 = Date.now();
  await q.enqueue({ uid: 'u1', postId: 'p4', draft, files: files(1) });
  await q.idle();
  assert.equal(aborted, 1);
  assert.equal(calls.attempts.get(0), 2);
  assert.ok(Date.now() - t0 >= 300);
  assert.equal(calls.publish.length, 1);
});

test('an upload that does not verify (size check) is not marked done', async () => {
  const { be, calls } = fakeBackend(steps, { verify: (_i, attempt) => attempt >= 2 });
  const { q } = makeQueue(be);
  await q.start('u1');
  await q.enqueue({ uid: 'u1', postId: 'p5', draft, files: files(1) });
  await q.idle();
  assert.equal(calls.attempts.get(0), 2);
  assert.equal(calls.verify, 2);
  assert.equal(calls.publish.length, 1);
});

test('persistence: an app killed mid-upload resumes from the saved queue on the next start', async () => {
  const store = new MemStore();
  // first "app run": uploads hang forever (the app gets killed)
  const hang = fakeBackend(async (_i, _a, p, signal) => {
    p(0.3);
    await new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('killed'))));
  });
  const run1 = makeQueue(hang.be, store, { noProgressTimeoutMs: 60_000 });
  await run1.q.start('u1');
  await run1.q.enqueue({ uid: 'u1', postId: 'p6', draft, files: files(3) });
  await sleep(60);
  const saved = await store.loadJobs();
  assert.equal(saved.length, 1);
  assert.equal(saved[0].pendingSaved, true);
  assert.ok(saved[0].photos.some((ph: { state: string }) => ph.state === 'uploading'));
  assert.equal(store.blobs.size, 6); // compressed full + thumb for 3 photos, originals dropped
  // second "app run" with the same store
  const ok = fakeBackend(steps);
  const run2 = makeQueue(ok.be, store);
  await run2.q.start('u1');
  await run2.q.idle();
  assert.equal(ok.calls.savePending, 0); // the server record already existed
  assert.equal(ok.calls.publish.length, 1);
  assert.deepEqual(ok.calls.publish[0].map((im) => im.path), ['p/0', 'p/1', 'p/2']);
});

test('offline: no attempts are spent while offline; it resumes when the network returns', async () => {
  const { be, calls } = fakeBackend(steps);
  const { q, setOnline, sleeps } = makeQueue(be);
  await q.start('u1');
  setOnline(false);
  await q.enqueue({ uid: 'u1', postId: 'p7', draft, files: files(2) });
  await sleep(80);
  assert.equal(calls.savePending, 0);
  assert.equal(calls.attempts.size, 0);
  assert.equal(q.find('p7')!.status, 'uploading');
  setOnline(true);
  await q.idle();
  assert.equal(calls.publish.length, 1);
  assert.deepEqual(sleeps, []);
});

test('offline in the middle of an upload: the failed try is free and the upload restarts when online', async () => {
  let online = true;
  let first = true;
  const { be, calls } = fakeBackend(async (i, a, p) => {
    if (i === 0 && first) {
      first = false;
      p(0.4);
      online = false; // the network drops mid-upload
      throw new Error('net::ERR_INTERNET_DISCONNECTED');
    }
    await steps(i, a, p, new AbortController().signal);
  });
  const store = new MemStore();
  const q = new UploadQueue({ store, backend: be, prepare, isOnline: () => online, ...fast });
  await q.start('u1');
  await q.enqueue({ uid: 'u1', postId: 'p8', draft, files: files(2) });
  await sleep(80);
  assert.equal(q.find('p8')!.photos[0].attempts, 0);
  online = true;
  q.setOnline(true);
  await q.idle();
  assert.equal(calls.publish.length, 1);
});

test('"photo storage isn\'t set up" is a clear permanent failure, not an endless 0%', async () => {
  const { be, calls } = fakeBackend(steps, {
    mode: async () => {
      throw new PermanentError("Photo storage isn't set up yet", 'storage/not-configured');
    },
  });
  const { q, sleeps } = makeQueue(be);
  await q.start('u1');
  await q.enqueue({ uid: 'u1', postId: 'p9', draft, files: files(2) });
  await q.idle();
  const j = q.find('p9')!;
  assert.equal(j.status, 'failed');
  assert.match(j.error!, /isn't set up/);
  assert.deepEqual(sleeps, []);
  assert.equal(calls.attempts.size, 0);
});

test('Delete removes the server copy and every local photo; a double tap does not create two posts', async () => {
  const { be, calls } = fakeBackend(async () => {
    throw new PermanentError('nope');
  });
  const { q, store } = makeQueue(be);
  await q.start('u1');
  const a = await q.enqueue({ uid: 'u1', postId: 'p10', draft, files: files(2) });
  const b = await q.enqueue({ uid: 'u1', postId: 'p10', draft, files: files(2) });
  assert.equal(a, b);
  assert.equal(q.getJobs().length, 1);
  await q.idle();
  assert.equal(q.find('p10')!.status, 'failed');
  await q.remove('p10');
  assert.equal(calls.discard, 1);
  assert.equal(q.getJobs().length, 0);
  assert.equal(store.blobs.size, 0);
});

test('text-only post publishes at once with no pending record', async () => {
  const { be, calls } = fakeBackend(steps);
  const { q } = makeQueue(be);
  await q.start('u1');
  await q.enqueue({ uid: 'u1', postId: 'p11', draft, files: [] });
  await q.idle();
  assert.equal(calls.savePending, 0);
  assert.equal(calls.publish.length, 1);
  assert.equal(calls.publish[0].length, 0);
});
