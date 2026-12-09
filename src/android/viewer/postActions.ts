/**
 * v3.4.0 shared post actions used by the feed cards AND the full-screen viewer, so both stay in sync:
 *  - confirmAndDeletePost(): branded "Delete this post?" dialog -> delete through the existing service ->
 *    "Post deleted" toast; the card animates out of every list at once (optimistic, rolled back on error).
 */
import { useSyncExternalStore } from 'react';
import type { Post } from '../../types/bizmunity';
import { deletePost } from '../../firebase/firestoreService';
import { confirmDialog } from '../ds/ConfirmDialog';
import { toast } from '../ds/Toast';

let removed = new Set<string>();
let listeners: (() => void)[] = [];
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.push(l);
  return () => {
    listeners = listeners.filter((x) => x !== l);
  };
};
export function markPostRemoved(id: string) {
  removed = new Set(removed).add(id);
  emit();
}
export function unmarkPostRemoved(id: string) {
  if (!removed.has(id)) return;
  const next = new Set(removed);
  next.delete(id);
  removed = next;
  emit();
}
/** Ids of posts deleted in this session (hidden right away, before the listener drops them). */
export function useRemovedPostIds(): Set<string> {
  return useSyncExternalStore(subscribe, () => removed);
}

export const DELETE_POST_COPY = {
  title: 'Delete this post?',
  description: "This will permanently remove the post from your community. This can't be undone.",
  confirmLabel: 'Delete',
} as const;

/** Returns true when the post was deleted. */
export async function confirmAndDeletePost(post: Post, deleteFn: typeof deletePost = deletePost): Promise<boolean> {
  const ok = await confirmDialog({ ...DELETE_POST_COPY, variant: 'danger' });
  if (!ok) return false;
  markPostRemoved(post.id);
  try {
    await deleteFn(post.id, post.communityId);
    toast('Post deleted', 'success');
    return true;
  } catch {
    unmarkPostRemoved(post.id);
    toast('Could not delete the post. Try again.', 'error');
    return false;
  }
}
