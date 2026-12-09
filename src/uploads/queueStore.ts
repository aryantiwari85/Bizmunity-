/**
 * Where the upload queue keeps its state so it survives an app kill:
 *  - Android app (Capacitor): the job list in Preferences, each photo as a file in the app's
 *    private data folder (Filesystem, Directory.Data). Any native call that fails falls back
 *    to IndexedDB for that item, so a plugin problem can never lose a photo.
 *  - Web / tests: IndexedDB (jobs + photo blobs).
 */
import { Capacitor } from '@capacitor/core';
import type { QueueStore, UploadJob } from './uploadQueueCore';

const DB_NAME = 'bz-upload-queue';
const JOBS_KEY = 'bz.uploadQueue.jobs.v1';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let dbPromise: Promise<IDBDatabase> | null = null;
const getDb = () => (dbPromise ||= openDb());

function idb<T>(store: 'kv' | 'blobs', mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | void): Promise<T> {
  return getDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        tx.oncomplete = () => resolve(req ? (req.result as T) : (undefined as T));
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      })
  );
}

export class IndexedDbQueueStore implements QueueStore {
  async loadJobs(): Promise<UploadJob[]> {
    const v = await idb<UploadJob[] | undefined>('kv', 'readonly', (s) => s.get(JOBS_KEY));
    return Array.isArray(v) ? v : [];
  }
  async saveJobs(jobs: UploadJob[]) {
    await idb('kv', 'readwrite', (s) => s.put(jobs, JOBS_KEY));
  }
  async putBlob(key: string, blob: Blob) {
    // stored as an ArrayBuffer + type: works on every WebView, even ones that can't store Blobs
    const buf = await blob.arrayBuffer();
    await idb('blobs', 'readwrite', (s) => s.put({ type: blob.type || 'image/jpeg', buf }, key));
  }
  async getBlob(key: string): Promise<Blob | null> {
    const v = await idb<{ type: string; buf: ArrayBuffer } | undefined>('blobs', 'readonly', (s) => s.get(key));
    return v ? new Blob([v.buf], { type: v.type }) : null;
  }
  async deleteBlob(key: string) {
    await idb('blobs', 'readwrite', (s) => s.delete(key));
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
function base64ToBlob(b64: string, type: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}
const fileName = (key: string) => `upload-queue/${key.replace(/[^a-zA-Z0-9_-]/g, '_')}.bin`;

export class NativeQueueStore implements QueueStore {
  private fallback = new IndexedDbQueueStore();
  private async plugins() {
    const [{ Preferences }, { Filesystem, Directory }] = await Promise.all([import('@capacitor/preferences'), import('@capacitor/filesystem')]);
    return { Preferences, Filesystem, Directory };
  }
  async loadJobs(): Promise<UploadJob[]> {
    try {
      const { Preferences } = await this.plugins();
      const { value } = await Preferences.get({ key: JOBS_KEY });
      if (value) return JSON.parse(value);
    } catch (e) {
      console.warn('[upload-queue] Preferences read failed, using IndexedDB', e);
    }
    return this.fallback.loadJobs();
  }
  async saveJobs(jobs: UploadJob[]) {
    try {
      const { Preferences } = await this.plugins();
      await Preferences.set({ key: JOBS_KEY, value: JSON.stringify(jobs) });
      return;
    } catch (e) {
      console.warn('[upload-queue] Preferences write failed, using IndexedDB', e);
    }
    await this.fallback.saveJobs(jobs);
  }
  async putBlob(key: string, blob: Blob) {
    try {
      const { Filesystem, Directory } = await this.plugins();
      const data = await blobToBase64(blob);
      await Filesystem.writeFile({ path: fileName(key), data, directory: Directory.Data, recursive: true });
      return;
    } catch (e) {
      console.warn('[upload-queue] file write failed, using IndexedDB', e);
    }
    await this.fallback.putBlob(key, blob);
  }
  async getBlob(key: string): Promise<Blob | null> {
    try {
      const { Filesystem, Directory } = await this.plugins();
      const r = await Filesystem.readFile({ path: fileName(key), directory: Directory.Data });
      if (typeof r.data === 'string' && r.data.length) return base64ToBlob(r.data, 'image/jpeg');
      if (r.data instanceof Blob) return r.data;
    } catch {
      /* not there as a file: maybe it went to IndexedDB */
    }
    return this.fallback.getBlob(key).catch(() => null);
  }
  async deleteBlob(key: string) {
    try {
      const { Filesystem, Directory } = await this.plugins();
      await Filesystem.deleteFile({ path: fileName(key), directory: Directory.Data });
    } catch {
      /* already gone */
    }
    await this.fallback.deleteBlob(key).catch(() => {});
  }
}

export function createQueueStore(): QueueStore {
  return Capacitor.isNativePlatform() ? new NativeQueueStore() : new IndexedDbQueueStore();
}
