import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterFeedPosts, mergeStableIds, shouldPrefetch, buildViewerHash, parseViewerHash, communityPostList } from './viewerLists';

const P = (id: string, extra: any = {}) => ({ id, type: 'image', likesCount: 0, commentsCount: 0, createdAt: '2026-10-01T00:00:00Z', ...extra }) as any;

test('feed filter chips give the same list the feed shows', () => {
  const posts = [P('a', { type: 'announcement' }), P('b', { type: 'offer', likesCount: 9 }), P('c', { type: 'event', commentsCount: 3 }), P('d')];
  assert.deepEqual(filterFeedPosts(posts, 'all').map((p) => p.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(filterFeedPosts(posts, 'announcements').map((p) => p.id), ['a']);
  assert.deepEqual(filterFeedPosts(posts, 'offers').map((p) => p.id), ['b']);
  assert.deepEqual(filterFeedPosts(posts, 'events').map((p) => p.id), ['c']);
  assert.deepEqual(filterFeedPosts(posts, 'trending').map((p) => p.id), ['b', 'c', 'a', 'd']);
  assert.deepEqual(filterFeedPosts(posts, 'all', new Set(['b'])).map((p) => p.id), ['a', 'c', 'd']);
});

test('viewer order stays stable: keeps places, drops deleted, appends the next page', () => {
  assert.deepEqual(mergeStableIds([], ['a', 'b', 'c']), ['a', 'b', 'c']);
  // re-sorted live list (trending) does not shuffle what the person is swiping
  assert.deepEqual(mergeStableIds(['a', 'b', 'c'], ['c', 'a', 'b']), ['a', 'b', 'c']);
  // deleted post drops out
  assert.deepEqual(mergeStableIds(['a', 'b', 'c'], ['a', 'c']), ['a', 'c']);
  assert.deepEqual(mergeStableIds(['a', 'b', 'c'], ['a', 'b', 'c'], new Set(['b'])), ['a', 'c']);
  // pagination appends at the end
  assert.deepEqual(mergeStableIds(['a', 'b'], ['a', 'b', 'c', 'd']), ['a', 'b', 'c', 'd']);
  // a brand-new post published at the top is not pushed in above the person
  assert.deepEqual(mergeStableIds(['a', 'b'], ['new', 'a', 'b', 'c']), ['a', 'b', 'c']);
});

test('prefetch when 3 posts remain', () => {
  assert.equal(shouldPrefetch(5, 10, true, false), false);
  assert.equal(shouldPrefetch(7, 10, true, false), true);
  assert.equal(shouldPrefetch(9, 10, true, false), true);
  assert.equal(shouldPrefetch(9, 10, false, false), false);
  assert.equal(shouldPrefetch(9, 10, true, true), false);
});

test('route: #/post-viewer/:postId?context=feed|community|profile', () => {
  const h = buildViewerHash('abc123', 'community', { id: 'c1' });
  assert.equal(h, '#/post-viewer/abc123?context=community&id=c1');
  assert.deepEqual(parseViewerHash(h), { postId: 'abc123', context: 'community', params: { context: 'community', id: 'c1' } });
  assert.equal(parseViewerHash('#/post-viewer/x')!.context, 'feed');
  assert.equal(parseViewerHash('#/post-viewer/x?context=weird')!.context, 'feed');
  assert.equal(parseViewerHash('#/somewhere'), null);
  assert.equal(parseViewerHash(''), null);
});

test('community list merges public + handed-over posts, newest first', () => {
  const all = [P('a', { communityId: 'c', createdAt: '2026-10-02T00:00:00Z' }), P('b', { communityId: 'x' })];
  const extra = [P('p', { communityId: 'c', createdAt: '2026-10-03T00:00:00Z' }), P('a', { communityId: 'c' })];
  assert.deepEqual(communityPostList(all, 'c', extra).map((p) => p.id), ['p', 'a']);
});
