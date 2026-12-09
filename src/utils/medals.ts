/** Display-side copy of the medal rules (the server in functions/src/logic.ts is the source of truth). */
import { MedalLevel, Community } from '../types/bizmunity';

export const DEFAULT_SILVER = 10000;
export const DEFAULT_GOLD = 25000;
const RANK: Record<string, number> = { none: 0, bronze: 1, silver: 2, gold: 3 };

export function thresholdsOf(c?: Partial<Community> | { silverThreshold?: number; goldThreshold?: number } | null) {
  const silver = Number.isInteger(c?.silverThreshold) && (c!.silverThreshold as number) > 0 ? (c!.silverThreshold as number) : DEFAULT_SILVER;
  let gold = Number.isInteger(c?.goldThreshold) ? (c!.goldThreshold as number) : DEFAULT_GOLD;
  if (gold <= silver) gold = Math.max(DEFAULT_GOLD, silver + 1);
  return { silver, gold };
}

export function validateThresholds(silver: number, gold: number): string | null {
  if (!Number.isInteger(silver) || silver <= 0) return 'Silver must be a whole number greater than 0';
  if (!Number.isInteger(gold)) return 'Gold must be a whole number';
  if (gold <= silver) return 'Gold must be higher than Silver';
  return null;
}

export function medalForPoints(points: number, silver: number, gold: number): MedalLevel | null {
  if (points >= gold) return 'gold';
  if (points >= silver) return 'silver';
  if (points >= 1) return 'bronze';
  return null;
}

export const medalRank = (m?: MedalLevel | null) => RANK[m || 'none'] || 0;

/** Progress toward the next medal, e.g. { label: '2,500 / 10,000 to Silver', pct: 25 }. */
export function medalProgress(points: number, medal: MedalLevel | null | undefined, silver: number, gold: number) {
  const fmt = (n: number) => n.toLocaleString('en-IN');
  const current = medalRank(medal) >= medalRank(medalForPoints(points, silver, gold)) ? medal || null : medalForPoints(points, silver, gold);
  if (current === 'gold') return { next: null as MedalLevel | null, label: 'Gold reached — top medal 🏆', pct: 100 };
  if (current === 'silver') return { next: 'gold' as MedalLevel, label: `${fmt(points)} / ${fmt(gold)} to Gold`, pct: Math.min(100, Math.round((points / gold) * 100)) };
  return { next: 'silver' as MedalLevel, label: `${fmt(points)} / ${fmt(silver)} to Silver`, pct: Math.min(100, Math.round((points / silver) * 100)) };
}

export const MEDAL_STYLE: Record<MedalLevel, { label: string; emoji: string; chip: string; ring: string }> = {
  bronze: { label: 'Bronze', emoji: '🥉', chip: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300', ring: 'from-amber-700 to-amber-500' },
  silver: { label: 'Silver', emoji: '🥈', chip: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200', ring: 'from-zinc-400 to-zinc-200' },
  gold: { label: 'Gold', emoji: '🥇', chip: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-950/60 dark:text-yellow-300', ring: 'from-yellow-500 to-amber-300' },
};
