/**
 * v3.3.0 Firestore photo fallback (used while the project has no Firebase Storage bucket):
 * the post carries a display copy of each photo; the full 1600 px copy is its own document
 * postPhotos/{postId}_{photoId}. Rules let others read it only once the post is published.
 */
import { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import type { PostImage } from '../types/bizmunity';

const cache = new Map<string, Promise<string | null>>();

export function loadInlinePhoto(path: string): Promise<string | null> {
  if (!path.startsWith('postPhotos/')) return Promise.resolve(null);
  if (!cache.has(path)) {
    cache.set(
      path,
      getDoc(doc(db, path))
        .then((s) => (s.exists() && typeof s.data().data === 'string' ? (s.data().data as string) : null))
        .catch(() => {
          cache.delete(path);
          return null;
        })
    );
  }
  return cache.get(path)!;
}

/** Same images, with full-resolution data swapped in for Firestore-stored photos once loaded. */
export function useFullResImages(images: PostImage[]): PostImage[] {
  const [full, setFull] = useState<Record<string, string>>({});
  const key = images.map((i) => i.path || '').join('|');
  useEffect(() => {
    let alive = true;
    images.forEach((im) => {
      if (im.path?.startsWith('postPhotos/'))
        loadInlinePhoto(im.path).then((url) => {
          if (alive && url) setFull((f) => ({ ...f, [im.path!]: url }));
        });
    });
    return () => {
      alive = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return images.map((im) => (im.path && full[im.path] ? { ...im, url: full[im.path] } : im));
}
