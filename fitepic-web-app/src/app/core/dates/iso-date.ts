/**
 * Helpers for calendar dates held as ISO `YYYY-MM-DD` strings. Everything here
 * works on local calendar fields, never on UTC instants, so a date can't slip
 * a day in timezones ahead of or behind UTC.
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isIsoDate(value: string | null | undefined): value is string {
  return !!value && ISO_DATE.test(value);
}

/** Local-midnight `Date` for an ISO date. Falls back to today for a malformed value. */
export function parseIsoDate(iso: string): Date {
  const m = ISO_DATE.exec(iso);
  if (!m) return new Date();
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function toIsoDate(d: Date): string {
  const yyyy = String(d.getFullYear()).padStart(4, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function todayIso(): string {
  return toIsoDate(new Date());
}

export function addDaysIso(iso: string, days: number): string {
  const d = parseIsoDate(iso);
  return toIsoDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days));
}

/** Monday of the week containing `d`. */
export function startOfWeekIso(d: Date): string {
  const offset = (d.getDay() + 6) % 7;
  return toIsoDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() - offset));
}

/** Whole days from `fromIso` to `toIso`; negative when `toIso` is earlier. */
export function daysBetweenIso(fromIso: string, toIso: string): number {
  const ms = parseIsoDate(toIso).getTime() - parseIsoDate(fromIso).getTime();
  return Math.round(ms / 86_400_000);
}

/** Every date from `fromIso` to `toIso`, inclusive. Empty when `toIso` is earlier. */
export function isoDateRange(fromIso: string, toIso: string): string[] {
  const count = daysBetweenIso(fromIso, toIso) + 1;
  const out: string[] = [];
  for (let i = 0; i < count; i++) out.push(addDaysIso(fromIso, i));
  return out;
}
