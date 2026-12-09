/**
 * v3.5.0 Fix 1: the community document's logoUrl is the single source of truth for a post's avatar.
 * One shared, ref-counted live subscription per community (so a new logo shows on old posts at once),
 * an in-memory + localStorage cache so avatars paint instantly on the next launch, and a decoded-image
 * cache so the same logo never flickers between the Home card and the full-screen viewer.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { doc, onSnapshot, type Unsubscribe } from 'firebase/firestore';
import { db } from '../../firebase/config';

export interface CommunityBrief {
  /** '' = the community really has no logo */
  logoUrl: string;
  name: string;
  ownerId: string;
  handle?: string;
}
type Entry = { state: 'loading' | 'ready' | 'error'; data: CommunityBrief | null };

const LS_KEY = 'bz.commLogo.v1';
const MAX_LS_URL = 250_000; // inline (data URL) logos larger than this are not persisted
const cache = new Map<string, Entry>();
const listeners = new Map<string, Set<() => void>>();
const subs = new Map<string, { unsub: Unsubscribe; refs: number; timer?: number }>();
const decoded = new Set<string>();

function loadPersisted() {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(LS_KEY) : null;
    if (!raw) return;
    const o = JSON.parse(raw) as Record<string, CommunityBrief>;
    Object.entries(o).forEach(([id, data]) => cache.set(id, { state: 'ready', data }));
  } catch {
    /* ignore */
  }
}
loadPersisted();
let persistTimer: any = null;
function persist() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      const o: Record<string, CommunityBrief> = {};
      let n = 0;
      cache.forEach((e, id) => {
        if (e.state === 'ready' && e.data && n < 120) {
          o[id] = { ...e.data, logoUrl: e.data.logoUrl.length <= MAX_LS_URL ? e.data.logoUrl : '' };
          if (e.data.logoUrl.length > MAX_LS_URL) delete (o as any)[id]; // re-fetch big inline logos
          n++;
        }
      });
      localStorage.setItem(LS_KEY, JSON.stringify(o));
    } catch {
      /* quota: ignore */
    }
  }, 800);
}

function emit(id: string) {
  listeners.get(id)?.forEach((f) => f());
}

/** Decode a logo once so <img> paints from memory (no white flash). */
export function preloadImage(url?: string | null) {
  if (!url || decoded.has(url) || typeof Image === 'undefined') return;
  decoded.add(url);
  const im = new Image();
  im.decoding = 'async';
  im.src = url;
  im.decode?.().catch(() => undefined);
}

function retain(id: string) {
  const s = subs.get(id);
  if (s) {
    s.refs++;
    if (s.timer) {
      clearTimeout(s.timer);
      s.timer = undefined;
    }
    return;
  }
  if (!cache.has(id)) cache.set(id, { state: 'loading', data: null });
  let unsub: Unsubscribe = () => undefined;
  try {
    unsub = onSnapshot(
      doc(db, 'communities', id),
      (snap) => {
        const d: any = snap.exists() ? snap.data() : null;
        const data: CommunityBrief | null = d ? { logoUrl: typeof d.logoUrl === 'string' ? d.logoUrl : '', name: d.name || '', ownerId: d.ownerId || '', handle: d.handle } : null;
        cache.set(id, { state: 'ready', data });
        if (data?.logoUrl) preloadImage(data.logoUrl);
        persist();
        emit(id);
      },
      () => {
        const prev = cache.get(id);
        cache.set(id, { state: prev?.state === 'ready' ? 'ready' : 'error', data: prev?.data || null });
        emit(id);
      }
    );
  } catch {
    cache.set(id, { state: 'error', data: null });
  }
  subs.set(id, { unsub, refs: 1 });
}
function release(id: string) {
  const s = subs.get(id);
  if (!s) return;
  s.refs--;
  if (s.refs <= 0 && !s.timer) {
    // keep it warm for a minute (scrolling back and forth, opening the viewer)
    s.timer = window.setTimeout(() => {
      const cur = subs.get(id);
      if (cur && cur.refs <= 0) {
        cur.unsub();
        subs.delete(id);
      }
    }, 60_000);
  }
}

/** Seed the cache from a full community object the screen already has (communities list, viewer). */
export function primeCommunity(c: { id: string; logoUrl?: string; name?: string; ownerId?: string; handle?: string } | null | undefined) {
  if (!c?.id) return;
  const prev = cache.get(c.id);
  if (prev?.state === 'ready') return;
  cache.set(c.id, { state: 'ready', data: { logoUrl: c.logoUrl || '', name: c.name || '', ownerId: c.ownerId || '', handle: c.handle } });
  if (c.logoUrl) preloadImage(c.logoUrl);
  emit(c.id);
}

export function useCommunityBrief(communityId?: string | null): Entry {
  const id = communityId || '';
  const subscribe = (cb: () => void) => {
    if (!id) return () => undefined;
    let set = listeners.get(id);
    if (!set) listeners.set(id, (set = new Set()));
    set.add(cb);
    return () => set!.delete(cb);
  };
  const snap = useSyncExternalStore(subscribe, () => (id ? cache.get(id) : undefined), () => undefined);
  useEffect(() => {
    if (!id) return;
    retain(id);
    return () => release(id);
  }, [id]);
  return snap || { state: id ? 'loading' : 'ready', data: null };
}

/**
 * The avatar of a post: the community logo (live), else the logo copied on the post when the community
 * cannot be read, else '' = placeholder. `loading` = show a shimmer, never a wrong picture.
 */
export function usePostLogo(post: { communityId?: string; communityLogoUrl?: string } | null | undefined): { url: string; loading: boolean; brief: CommunityBrief | null } {
  const e = useCommunityBrief(post?.communityId);
  const hint = typeof post?.communityLogoUrl === 'string' ? post.communityLogoUrl : '';
  if (!post?.communityId) return { url: '', loading: false, brief: null };
  if (e.state === 'ready' && e.data) return { url: e.data.logoUrl, loading: false, brief: e.data };
  if (e.state === 'ready' && !e.data) return { url: hint, loading: false, brief: null }; // community deleted
  if (e.state === 'error') return { url: hint, loading: false, brief: null };
  return { url: hint, loading: !hint, brief: null };
}

export function useImageReady(url: string): boolean {
  const [ok, setOk] = useState(() => !url || decoded.has(url));
  useEffect(() => {
    if (!url) return setOk(true);
    if (decoded.has(url)) return setOk(true);
    preloadImage(url);
    setOk(true);
  }, [url]);
  return ok;
}
