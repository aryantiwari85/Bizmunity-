/** v3.4.0 pure date helpers for the branded DateField (same value formats as the native inputs; unit tested). */
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const pad = (n: number) => String(n).padStart(2, '0');
export const daysIn = (y: number, mo: number) => new Date(y, mo, 0).getDate();

export interface DateParts {
  y: number;
  mo: number;
  d: number;
  h: number;
  mi: number;
}
/** Parse "YYYY-MM-DD" or "YYYY-MM-DDTHH:mm" (the native input formats). */
export function parseDateValue(v: string | undefined, fallback: Date): DateParts {
  const mt = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(v || '');
  if (mt) return { y: +mt[1], mo: +mt[2], d: +mt[3], h: mt[4] ? +mt[4] : 10, mi: mt[5] ? +mt[5] : 0 };
  return { y: fallback.getFullYear(), mo: fallback.getMonth() + 1, d: fallback.getDate(), h: fallback.getHours(), mi: 0 };
}
export function formatDateValue(p: DateParts, mode: 'date' | 'datetime'): string {
  const d = Math.min(p.d, daysIn(p.y, p.mo));
  const base = `${p.y}-${pad(p.mo)}-${pad(d)}`;
  return mode === 'datetime' ? `${base}T${pad(p.h)}:${pad(p.mi)}` : base;
}
/** Human label shown in the field, e.g. "12 Apr 1998" or "31 Oct 2026, 6:30 PM". */
export function displayDateValue(v: string, mode: 'date' | 'datetime'): string {
  if (!v) return '';
  const p = parseDateValue(v, new Date());
  const date = `${p.d} ${MONTHS[p.mo - 1]} ${p.y}`;
  if (mode === 'date') return date;
  const h12 = p.h % 12 || 12;
  return `${date}, ${h12}:${pad(p.mi)} ${p.h < 12 ? 'AM' : 'PM'}`;
}

