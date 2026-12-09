/**
 * v3.4.0 post lists for the full-screen viewer. The viewer walks the SAME list the person came from:
 * the home feed with its active filter chip, that community's posts, or that profile's posts.
 * Pure functions (unit tested in viewerLists.test.ts).
 */
import type { Post } from '../../types/bizmunity';

export type ViewerContext = 'feed' | 'community' | 'profile';
export type FeedFilter = 'all' | 'trending' | 'announcements' | 'offers' | 'events';

/** The home feed list for a filter chip (the feed screen uses this too, so both orders always match). */
export function filterFeedPosts(posts: Post[], filter: string, hidden?: Set<string>): Post[] {
  const list = hidden && hidden.size ? posts.filter((p) => !hidden.has(p.id)) : posts;
  if (filter === 'announcements') return list.filter((p) => p.type === 'announcement');
  if (filter === 'offers') return list.filter((p) => p.type === 'offer');
  if (filter === 'events') return list.filter((p) => p.type === 'event');
  if (filter === 'trending') {
    return [...list].sort((a, b) => (b.likesCount || 0) + (b.commentsCount || 0) - ((a.likesCount || 0) + (a.commentsCount || 0)));
  }
  return list;
}

const timeOf = (p: Post) => new Date((p as any).createdAt || p.timestamp || 0).getTime() || 0;

/** A community's posts, newest first (public ones from the live feed merged with the ones handed over). */
export function communityPostList(all: Post[], communityId: string, extra: Post[] = []): Post[] {
  const map = new Map<string, Post>();
  all.filter((p) => p.communityId === communityId).forEach((p) => map.set(p.id, p));
  extra.forEach((p) => {
    if (!map.has(p.id)) map.set(p.id, p);
  });
  return [...map.values()].sort((a, b) => timeOf(b) - timeOf(a));
}

/**
 * Keep the viewer's order stable while the live list changes underneath it: posts already in the
 * viewer keep their place (a re-sorted "Trending" never shuffles what the person is swiping through),
 * deleted posts drop out, and newly loaded posts (pagination) are appended at the end.
 */
export function mergeStableIds(current: string[], live: string[], removed?: Set<string>): string[] {
  if (!current.length) return live.filter((id) => !removed?.has(id));
  const liveIdx = new Map(live.map((id, i) => [id, i] as const));
  const kept = current.filter((id) => liveIdx.has(id) && !removed?.has(id));
  const curSet = new Set(current);
  const lastKeptIdx = kept.reduce((mx, id) => Math.max(mx, liveIdx.get(id)!), -1);
  // only posts that come AFTER what the person already has are appended (pagination); a brand-new post
  // published at the top while the viewer is open is not pushed in above them
  const appended = live.filter((id, i) => !curSet.has(id) && !removed?.has(id) && i > lastKeptIdx);
  return [...kept, ...appended];
}

/** When posts near the end of the list are reached, ask for more (prefetch when 3 remain). */
export function shouldPrefetch(index: number, total: number, hasMore: boolean, loading: boolean, threshold = 3): boolean {
  return hasMore && !loading && total - 1 - index < threshold;
}

/** Hash route for the viewer: #/post-viewer/:postId?context=feed|community|profile[&filter=…|&id=…] */
export function buildViewerHash(postId: string, context: ViewerContext, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams({ context, ...extra });
  return `#/post-viewer/${encodeURIComponent(postId)}?${q.toString()}`;
}
export function parseViewerHash(hash: string): { postId: string; context: ViewerContext; params: Record<string, string> } | null {
  const mt = /^#\/post-viewer\/([^?/#]+)(?:\?(.*))?$/.exec(hash || '');
  if (!mt) return null;
  const params = Object.fromEntries(new URLSearchParams(mt[2] || '').entries());
  const ctx = (['feed', 'community', 'profile'] as const).includes(params.context as ViewerContext) ? (params.context as ViewerContext) : 'feed';
  return { postId: decodeURIComponent(mt[1]), context: ctx, params };
}
