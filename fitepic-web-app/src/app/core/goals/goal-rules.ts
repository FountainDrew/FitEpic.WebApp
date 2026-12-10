import { GoalPeriod } from '../api/generated/models/goal-period';
import { addDaysIso, parseIsoDate, toIsoDate } from '../dates/iso-date';

/**
 * Calendar rules for goals, mirroring the API's `GoalDateRules` so the editor
 * can offer only valid choices and preview a goal before it is saved. The API
 * remains the authority: it validates every request and reports progress.
 */

export const MIN_STREAK_DAYS = 2;
export const MAX_STREAK_DAYS = 365;
export const MAX_GOAL_NAME_LENGTH = 100;
export const MAX_GOAL_DESCRIPTION_LENGTH = 500;

/** Longest target a workout-time goal may have, in seconds (24 hours). */
export const MAX_WORKOUT_TIME_SECONDS = 24 * 60 * 60;
/** Heaviest target an exercise-load goal may have, in pounds. */
export const MAX_LOAD_LBS = 2000;
export const MAX_TARGET_REPS = 100;
/** How far back, and how far ahead, a goal may start, in years. */
export const MAX_YEARS_BACK = 5;
export const MAX_YEARS_AHEAD = 1;

/** Most days a count target may ask for in one period. */
export function maxTargetDays(period: GoalPeriod): number {
  switch (period) {
    case 'Week':
      return 7;
    case 'Month':
      return 28;
    default:
      return 365;
  }
}

/** Most periods a frequency goal may run for. */
export function maxPeriodCount(period: GoalPeriod): number {
  switch (period) {
    case 'Week':
      return 104;
    case 'Month':
      return 24;
    default:
      return 5;
  }
}

/** First day of the period containing `iso`. Weeks start on Monday. */
export function periodStartIso(iso: string, period: GoalPeriod): string {
  const d = parseIsoDate(iso);
  switch (period) {
    case 'Week': {
      const offset = (d.getDay() + 6) % 7;
      return toIsoDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() - offset));
    }
    case 'Month':
      return toIsoDate(new Date(d.getFullYear(), d.getMonth(), 1));
    default:
      return toIsoDate(new Date(d.getFullYear(), 0, 1));
  }
}

/** First day of the period `index` periods after the one starting at `firstStartIso`. */
export function periodStartAtIso(firstStartIso: string, period: GoalPeriod, index: number): string {
  const d = parseIsoDate(firstStartIso);
  switch (period) {
    case 'Week':
      return toIsoDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7 * index));
    case 'Month':
      return toIsoDate(new Date(d.getFullYear(), d.getMonth() + index, 1));
    default:
      return toIsoDate(new Date(d.getFullYear() + index, 0, 1));
  }
}

/** Last day a streak goal covers. */
export function streakEndIso(startIso: string, targetDays: number): string {
  return addDaysIso(startIso, targetDays - 1);
}

/** Last day a frequency goal covers. */
export function frequencyEndIso(startIso: string, period: GoalPeriod, periodCount: number): string {
  return addDaysIso(periodStartAtIso(startIso, period, periodCount), -1);
}

export interface PeriodStartOption {
  /** ISO date of the first day of the period. */
  value: string;
  /** Offset from the period containing today: 0 is the current one, -1 the one before. */
  offset: number;
}

/**
 * The start dates the editor offers for a frequency goal: the current period,
 * some earlier ones for backdating, and some later ones, newest first.
 */
export function periodStartOptions(todayIso: string, period: GoalPeriod): PeriodStartOption[] {
  const back = period === 'Week' ? 12 : period === 'Month' ? 12 : 5;
  const ahead = period === 'Week' ? 4 : period === 'Month' ? 3 : 1;
  const current = periodStartIso(todayIso, period);

  const options: PeriodStartOption[] = [];
  for (let offset = ahead; offset >= -back; offset--) {
    options.push({ value: periodStartAtIso(current, period, offset), offset });
  }
  return options;
}
