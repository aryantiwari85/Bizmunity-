/**
 * Pure business rules shared by the Cloud Functions (and mirrored in the app's
 * src/utils/medals.ts for display). No Firebase imports, so they're unit-tested directly.
 */
export type MedalLevel = 'bronze' | 'silver' | 'gold';
export type StreakType = 'daily' | 'weekly' | 'per-visit';

export const DEFAULT_SILVER = 10000;
export const DEFAULT_GOLD = 25000;
export const DEFAULT_ENGAGEMENT = { post: 20, comment: 5, join: 15 };

const RANK: Record<string, number> = { none: 0, bronze: 1, silver: 2, gold: 3 };

export function thresholdsOf(c: { silverThreshold?: number; goldThreshold?: number } | undefined) {
  const silver = Number.isInteger(c?.silverThreshold) && (c!.silverThreshold as number) > 0 ? (c!.silverThreshold as number) : DEFAULT_SILVER;
  let gold = Number.isInteger(c?.goldThreshold) ? (c!.goldThreshold as number) : DEFAULT_GOLD;
  if (gold <= silver) gold = Math.max(DEFAULT_GOLD, silver + 1); // defensive: rules already enforce gold > silver
  return { silver, gold };
}

export function validateThresholds(silver: unknown, gold: unknown): string | null {
  if (!Number.isInteger(silver) || (silver as number) <= 0) return 'Silver must be a whole number greater than 0';
  if (!Number.isInteger(gold)) return 'Gold must be a whole number';
  if ((gold as number) <= (silver as number)) return 'Gold must be higher than Silver';
  return null;
}

/** Medal for a points balance under the current thresholds (no history considered). */
export function medalForPoints(points: number, silver: number, gold: number): MedalLevel | null {
  if (points >= gold) return 'gold';
  if (points >= silver) return 'silver';
  if (points >= 1) return 'bronze';
  return null;
}

export function medalRank(m: MedalLevel | null | undefined): number {
  return RANK[m || 'none'] || 0;
}

/**
 * Medals are permanent: the result is the higher of the medal already earned and the
 * medal the new balance qualifies for. Spending points or raising thresholds never demotes.
 */
export function nextMedal(current: MedalLevel | null | undefined, points: number, silver: number, gold: number): MedalLevel | null {
  const earned = medalForPoints(points, silver, gold);
  return medalRank(earned) > medalRank(current) ? earned : current || null;
}

function dayDiff(a: string, b: string): number {
  return Math.round((new Date(b + 'T00:00:00Z').getTime() - new Date(a + 'T00:00:00Z').getTime()) / 86400000);
}

/** ISO week key, e.g. "2026-W43". */
export function isoWeekKey(dateStr: string): string {
  const d = new Date(dateStr + 'T00:00:00Z');
  const day = (d.getUTCDay() + 6) % 7; // Mon=0
  d.setUTCDate(d.getUTCDate() - day + 3); // Thursday of this week
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((d.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function weekIndex(dateStr: string): number {
  const d = new Date(dateStr + 'T00:00:00Z');
  const day = (d.getUTCDay() + 6) % 7;
  return Math.floor((d.getTime() / 86400000 - day + 3) / 7); // weeks since epoch, Monday-based
}

export interface StreakResult {
  newStreak: number;
  alreadyCountedToday: boolean;
  streakAdvanced: boolean;
  streakReset: boolean;
}

/**
 * Streak after a scan on `today` (YYYY-MM-DD).
 *  - daily     : +1 if the last scan was yesterday, reset to 1 after a missed day (the original app logic,
 *                incl. optional streak protection which keeps the streak instead of resetting).
 *  - weekly    : +1 on the first scan of a new consecutive week; same week keeps it; a missed week resets.
 *  - per-visit : every visit (max one per day) adds 1 and it never resets.
 */
export function computeStreak(type: StreakType | undefined, lastDate: string | undefined, current: number, today: string, protection = false): StreakResult {
  const cur = Math.max(0, current || 0);
  if (!lastDate) return { newStreak: 1, alreadyCountedToday: false, streakAdvanced: true, streakReset: false };
  const last = lastDate.split('T')[0];
  if (last === today) return { newStreak: Math.max(1, cur), alreadyCountedToday: true, streakAdvanced: false, streakReset: false };
  const t = type || 'daily';
  if (t === 'per-visit') return { newStreak: cur + 1, alreadyCountedToday: false, streakAdvanced: true, streakReset: false };
  if (t === 'weekly') {
    const diff = weekIndex(today) - weekIndex(last);
    if (diff === 0) return { newStreak: Math.max(1, cur), alreadyCountedToday: false, streakAdvanced: false, streakReset: false };
    if (diff === 1) return { newStreak: Math.max(1, cur) + 1, alreadyCountedToday: false, streakAdvanced: true, streakReset: false };
    if (protection) return { newStreak: Math.max(1, cur), alreadyCountedToday: false, streakAdvanced: false, streakReset: false };
    return { newStreak: 1, alreadyCountedToday: false, streakAdvanced: true, streakReset: true };
  }
  const diff = dayDiff(last, today);
  if (diff === 1) return { newStreak: Math.max(1, cur) + 1, alreadyCountedToday: false, streakAdvanced: true, streakReset: false };
  if (diff > 1) {
    if (protection) return { newStreak: Math.max(1, cur), alreadyCountedToday: false, streakAdvanced: false, streakReset: false };
    return { newStreak: 1, alreadyCountedToday: false, streakAdvanced: true, streakReset: true };
  }
  return { newStreak: 1, alreadyCountedToday: false, streakAdvanced: true, streakReset: false };
}

/** Points for one scan: base points + the streak-milestone bonus when the streak lands on a milestone day. */
export function scanPoints(base: number, milestones: { day: number; reward?: string; bonusPoints?: number }[] | undefined, streak: StreakResult) {
  const pts = Number.isFinite(base) && base > 0 ? Math.floor(base) : 10;
  let bonus = 0;
  let milestoneReward: string | undefined;
  if (streak.streakAdvanced && Array.isArray(milestones)) {
    const m = milestones.find((x) => x && x.day === streak.newStreak);
    if (m) {
      milestoneReward = m.reward;
      if (m.bonusPoints && m.bonusPoints > 0) bonus = Math.floor(m.bonusPoints);
    }
  }
  return { base: pts, bonus, total: pts + bonus, milestoneReward };
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
/** 8-character invite code from a cryptographic source: 32^8 ≈ 1.1 trillion combinations. */
export function makeInviteCode(randomBytes: (n: number) => Buffer, length = 8): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

export function normalizeCode(code: unknown): string {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
}

export const MOD_REASONS = [
  'Not following community rules',
  'Spam',
  'Abusive language / harassment',
  'Fake or misleading content',
  'Inappropriate content',
  'Other',
];
export const SUSPEND_DAYS = [1, 7, 30];

export type ModAction = 'kick' | 'suspend' | 'ban' | 'unsuspend';
export type Role = 'owner' | 'manager' | 'member';

/** Who may do what. Owner: everything. Manager: kick/suspend/unsuspend members (not owner/managers), never ban. */
export function canModerate(actor: Role | undefined, target: Role | undefined, action: ModAction): boolean {
  if (!actor || actor === 'member') return false;
  if (target === 'owner') return false;
  if (actor === 'owner') return true;
  if (action === 'ban') return false;
  return target !== 'manager';
}
