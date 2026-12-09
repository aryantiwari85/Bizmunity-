/**
 * v3.5.0 post ratios. A post is shown in exactly one of three boxes: 4:5, 9:16 or 16:9.
 * New posts are exported by the Post Editor in that ratio (post.aspectRatio). Older posts have no
 * aspectRatio: their ratio is read from the first photo's width/height (or the loaded image), and a
 * photo that is not one of the three is shown whole ("contain") inside the closest box, over a blurred copy.
 */
export type PostRatio = '4:5' | '9:16' | '16:9';
export const POST_RATIOS: PostRatio[] = ['4:5', '9:16', '16:9'];
export const RATIO_SIZE: Record<PostRatio, { w: number; h: number }> = {
  '4:5': { w: 1080, h: 1350 },
  '9:16': { w: 1080, h: 1920 },
  '16:9': { w: 1920, h: 1080 },
};
export const ratioValue = (r: PostRatio) => RATIO_SIZE[r].w / RATIO_SIZE[r].h;
export const isPostRatio = (v: any): v is PostRatio => v === '4:5' || v === '9:16' || v === '16:9';

/** The closest of the three boxes for a width/height ratio (compared in log space, so 1:1 → 4:5). */
export function closestRatio(r: number): PostRatio {
  if (!isFinite(r) || r <= 0) return '4:5';
  let best: PostRatio = '4:5';
  let bestD = Infinity;
  for (const k of POST_RATIOS) {
    const d = Math.abs(Math.log(r) - Math.log(ratioValue(k)));
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  }
  return best;
}

/** true when an image of ratio r fills box k with no visible bars (within 2%). */
export const fillsExactly = (r: number, k: PostRatio) => Math.abs(r / ratioValue(k) - 1) < 0.02;

export interface PostBox {
  ratio: PostRatio;
  /** width / height of the box */
  value: number;
  /** the post was exported by the editor in this ratio (no bars, no crop) */
  saved: boolean;
}

/** Box for a post: its saved aspectRatio, else detected from the first photo (width/height known or measured). */
export function postBoxOf(post: { aspectRatio?: any; width?: any; height?: any; images?: { width?: number; height?: number }[] } | null | undefined, measured?: number | null): PostBox {
  if (post && isPostRatio(post.aspectRatio)) return { ratio: post.aspectRatio, value: ratioValue(post.aspectRatio), saved: true };
  const first = post?.images?.[0];
  const r = measured || (first?.width && first?.height ? first.width / first.height : null);
  const k = r ? closestRatio(r) : '4:5';
  return { ratio: k, value: ratioValue(k), saved: false };
}
