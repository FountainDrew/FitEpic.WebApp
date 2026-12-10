import { GoalMeasure } from '../api/generated/models/goal-measure';
import { GoalPeriod } from '../api/generated/models/goal-period';
import { GoalPeriodResponse } from '../api/generated/models/goal-period-response';
import { GoalPeriodState } from '../api/generated/models/goal-period-state';
import { GoalResponse } from '../api/generated/models/goal-response';
import { WeightUnit } from '../api/generated/models/weight-unit';
import { parseIsoDate } from '../dates/iso-date';
import { formatBodyWeight } from '../weight/weight-display';

/**
 * Plain-language text for goals. Kept free of Angular so the same wording is
 * used by the goals page, the goal detail page and the dashboard card, and so
 * it can be unit tested directly.
 */

/** Drives the colour of a goal's status chip and progress bar. */
export type GoalTone = 'upcoming' | 'active' | 'blocked' | 'achieved' | 'missed' | 'ended';

/** The fields of a goal's rule, as held by a saved goal or an unsaved draft. */
export interface GoalRuleFields {
  /** Defaults to workout days when omitted. */
  measure?: GoalMeasure;
  rule: GoalResponse['rule'];
  targetDays?: number | null;
  targetPercent?: number | null;
  period?: GoalPeriod | null;
  periodCount?: number | null;
  /** Seconds for a workout time, pounds for an exercise load, `unit` for a body weight. */
  targetValue?: number | null;
  /** Body weight only: the unit the target is in. */
  unit?: WeightUnit | null;
  targetReps?: number | null;
  workoutName?: string | null;
  exerciseName?: string | null;
}

/** Seconds as "m:ss", or "h:mm:ss" from an hour up. */
export function formatTime(totalSeconds: number): string {
  const seconds = Math.round(totalSeconds);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = String(seconds % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** A weight with at most two decimals and no trailing zeros: "300", "102.5". */
export function formatWeight(weight: number): string {
  return String(Math.round(weight * 100) / 100);
}

/**
 * A goal value with its unit, for the goal's measure: "10:00", "300 lb", or a
 * body weight in the athlete's `unit`.
 */
export function formatGoalValue(
  measure: GoalMeasure,
  value: number,
  unit?: WeightUnit | null,
): string {
  if (measure === 'WorkoutTime') return formatTime(value);
  if (measure === 'BodyWeight') return formatBodyWeight(value, unit);
  return `${formatWeight(value)} lb`;
}

export function isTargetValueGoal(goal: { rule: GoalResponse['rule'] }): boolean {
  return goal.rule === 'TargetValue';
}

/** Whether the goal counts days: workout days, meal check-in days or its own check-in days. */
export function countsDays(measure: GoalMeasure | null | undefined): boolean {
  return !measure || measure === 'WorkoutDay' || checksIn(measure);
}

/** Whether the goal's days come from the athlete checking in, not from logged workouts. */
export function checksIn(measure: GoalMeasure | null | undefined): boolean {
  return measure === 'MealLoggingDay' || measure === 'Custom';
}

/** How a day-counting goal's sentence starts: "Work out", "Log meals" or "Check in". */
function dayVerb(measure: GoalMeasure | null | undefined): string {
  if (measure === 'MealLoggingDay') return 'Log meals';
  return measure === 'Custom' ? 'Check in' : 'Work out';
}

export function periodNoun(period: GoalPeriod, count = 1): string {
  const noun = period === 'Week' ? 'week' : period === 'Month' ? 'month' : 'year';
  return count === 1 ? noun : `${noun}s`;
}

function dayNoun(count: number): string {
  return count === 1 ? 'day' : 'days';
}

/**
 * The goal's rule as a sentence, for example "Work out 6 days a week for 8
 * weeks". Matches the name the API generates for a goal with no custom name.
 * Returns null while a draft is missing the fields the sentence needs.
 */
export function ruleSentence(goal: GoalRuleFields): string | null {
  if (goal.measure === 'WorkoutTime') {
    if (!goal.targetValue) return null;
    const workout = goal.workoutName?.trim() || 'the workout';
    return `Finish ${workout} in ${formatTime(goal.targetValue)} or less`;
  }

  if (goal.measure === 'BodyWeight') {
    return goal.targetValue ? `Reach ${formatBodyWeight(goal.targetValue, goal.unit)}` : null;
  }

  if (goal.measure === 'ExerciseLoad') {
    if (!goal.targetValue || !goal.targetReps) return null;
    const exercise = goal.exerciseName?.trim() || 'the exercise';
    const reps = goal.targetReps === 1 ? '1 rep' : `${goal.targetReps} reps`;
    return `Lift ${formatWeight(goal.targetValue)} lb for ${reps} on ${exercise}`;
  }

  const verb = dayVerb(goal.measure);
  if (goal.rule === 'Streak') {
    return goal.targetDays ? `${verb} ${goal.targetDays} days in a row` : null;
  }

  if (!goal.period || !goal.periodCount) return null;
  const length = `${goal.periodCount} ${periodNoun(goal.period, goal.periodCount)}`;

  if (goal.targetPercent) {
    return goal.periodCount === 1
      ? `${verb} on ${goal.targetPercent}% of days for ${length}`
      : `${verb} on ${goal.targetPercent}% of days each ${periodNoun(goal.period)} for ${length}`;
  }

  if (!goal.targetDays) return null;
  return `${verb} ${goal.targetDays} ${dayNoun(goal.targetDays)} a ${periodNoun(goal.period)} for ${length}`;
}

/** Whether the goal's first day is still ahead of the day its progress was calculated for. */
export function isUpcoming(goal: GoalResponse): boolean {
  return goal.status === 'Active' && goal.startDate > goal.progress.asOf;
}

export function goalTone(goal: GoalResponse): GoalTone {
  switch (goal.status) {
    case 'Achieved':
      return 'achieved';
    case 'Missed':
      return 'missed';
    case 'Abandoned':
      return 'ended';
    default:
      if (!goal.canStillBeMet) return 'blocked';
      return isUpcoming(goal) ? 'upcoming' : 'active';
  }
}

export function statusLabel(goal: GoalResponse): string {
  switch (goalTone(goal)) {
    case 'achieved':
      return 'Achieved';
    case 'missed':
      return 'Missed';
    case 'ended':
      return 'Ended early';
    case 'blocked':
      return 'Can no longer be met';
    case 'upcoming':
      return 'Not started';
    default:
      return 'In progress';
  }
}

/** Headline progress, for example "12 of 20 days" or "3 of 8 weeks met". */
export function progressText(goal: GoalResponse): string {
  const p = goal.progress;
  if (isTargetValueGoal(goal)) {
    if (goal.measure === 'BodyWeight') {
      return p.bestValue != null
        ? `Now ${formatBodyWeight(p.bestValue, goal.unit)}`
        : 'No weigh-in yet';
    }
    return p.bestValue != null
      ? `Best ${formatGoalValue(goal.measure, p.bestValue)}`
      : 'No result yet';
  }
  if (goal.rule === 'Streak') {
    return `${p.streakDays ?? 0} of ${goal.targetDays ?? 0} days`;
  }
  const total = p.periodsTotal ?? 0;
  const noun = periodNoun(goal.period ?? 'Week', total);
  return `${p.periodsMet ?? 0} of ${total} ${noun} met`;
}

/**
 * A second line under the headline: what the athlete needs to know next. Null
 * when there is nothing useful to add.
 */
export function progressDetail(goal: GoalResponse): string | null {
  const p = goal.progress;

  if (goal.status === 'Achieved' && goal.achievedOn) {
    return `Achieved on ${formatDate(goal.achievedOn)}`;
  }
  if (goal.status !== 'Active') {
    return goal.endedOn ? `Ended on ${formatDate(goal.endedOn)}` : null;
  }
  if (isUpcoming(goal)) {
    return `Starts ${formatDate(goal.startDate)}`;
  }

  if (isTargetValueGoal(goal)) {
    const parts: string[] = [];
    if (goal.targetValue != null) {
      parts.push(`Target ${formatGoalValue(goal.measure, goal.targetValue, goal.unit)}`);
    }
    if (p.baselineValue != null) {
      parts.push(`started from ${formatGoalValue(goal.measure, p.baselineValue, goal.unit)}`);
    }
    if (goal.endDate) parts.push(`by ${formatDate(goal.endDate)}`);
    return parts.length > 0 ? parts.join(' · ') : null;
  }

  if (goal.rule === 'Streak') {
    if (p.brokenOn) {
      const missing = checksIn(goal.measure) ? 'check-in' : 'workout';
      return `No ${missing} on ${formatDate(p.brokenOn)}`;
    }
    const left = (goal.targetDays ?? 0) - (p.streakDays ?? 0);
    return left > 0 ? `${left} ${dayNoun(left)} to go` : null;
  }

  const missed = p.periodsMissed ?? 0;
  const current = p.currentPeriod;
  const thisPeriod = current ? currentPeriodText(goal.period ?? 'Week', current) : null;
  if (missed > 0) {
    const missedText = `${missed} ${periodNoun(goal.period ?? 'Week', missed)} missed`;
    return thisPeriod ? `${missedText} · ${thisPeriod}` : missedText;
  }
  return thisPeriod;
}

function currentPeriodText(period: GoalPeriod, current: GoalPeriodResponse): string {
  return `This ${periodNoun(period)}: ${current.activeDays} of ${current.targetDays} ${dayNoun(current.targetDays)}`;
}

export function periodStateLabel(state: GoalPeriodState): string {
  switch (state) {
    case 'Met':
      return 'Met';
    case 'Missed':
      return 'Missed';
    case 'InProgress':
      return 'In progress';
    default:
      return 'Upcoming';
  }
}

const DATE_FORMAT = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

const SHORT_DATE_FORMAT = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

const WEEKDAY_DATE_FORMAT = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

const MONTH_FORMAT = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });

/** "Dec 7, 2026" in the browser's locale. */
export function formatDate(iso: string): string {
  return DATE_FORMAT.format(parseIsoDate(iso));
}

/** "Mon, Dec 7, 2026" in the browser's locale. */
export function formatWeekdayDate(iso: string): string {
  return WEEKDAY_DATE_FORMAT.format(parseIsoDate(iso));
}

/** "Dec 7, 2026 – Jan 31, 2027", or "From Dec 7, 2026 · no end date" for an open-ended goal. */
export function formatDateRange(startIso: string, endIso: string | null | undefined): string {
  return endIso
    ? `${formatDate(startIso)} – ${formatDate(endIso)}`
    : `From ${formatDate(startIso)} · no end date`;
}

/** A period's label: "Dec 7 – Dec 13" for a week, "December 2026" for a month, "2026" for a year. */
export function periodLabel(period: GoalPeriod, startIso: string, endIso: string): string {
  const start = parseIsoDate(startIso);
  switch (period) {
    case 'Week':
      return `${SHORT_DATE_FORMAT.format(start)} – ${SHORT_DATE_FORMAT.format(parseIsoDate(endIso))}`;
    case 'Month':
      return MONTH_FORMAT.format(start);
    default:
      return String(start.getFullYear());
  }
}
