import { GoalMeasure } from '../api/generated/models/goal-measure';
import { GoalPeriod } from '../api/generated/models/goal-period';
import { GoalPeriodResponse } from '../api/generated/models/goal-period-response';
import { GoalPeriodState } from '../api/generated/models/goal-period-state';
import { GoalResponse } from '../api/generated/models/goal-response';
import { WeightUnit } from '../api/generated/models/weight-unit';
import { addDaysIso, isoDateRange, parseIsoDate } from '../dates/iso-date';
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

/** A goal with more days or periods than this keeps the progress bar. */
export const MAX_GOAL_MARKERS = 60;

/** A period row with a larger target than this keeps its small bar. */
export const MAX_PERIOD_DAY_MARKERS = 31;

export type GoalMarkerState = 'done' | 'missed' | 'current' | 'upcoming';

export interface GoalMarker {
  state: GoalMarkerState;
  /** How much of the marker is filled, 0 to 100. A dot is either 0 or 100. */
  fill: number;
}

/** Progress drawn as separate markers: a dot per day, or a pill per period. */
export interface GoalMarkers {
  shape: 'dot' | 'pill';
  markers: GoalMarker[];
}

/**
 * The markers that replace the progress bar: one dot per day of a streak goal,
 * one pill per period of a frequency goal, each pill filled by the share of
 * its target that is done. Null when the goal keeps the bar: a target-value
 * goal, or one with more than {@link MAX_GOAL_MARKERS} days or periods.
 */
export function goalMarkers(goal: GoalResponse): GoalMarkers | null {
  if (goal.rule === 'Streak') {
    const target = goal.targetDays ?? 0;
    if (target < 1 || target > MAX_GOAL_MARKERS) return null;
    const p = goal.progress;
    const done = Math.min(p.streakDays ?? 0, target);
    // The first day not yet counted is ringed while it is still today.
    const nextIsToday =
      goal.status === 'Active' && !p.brokenOn && addDaysIso(goal.startDate, done) === p.asOf;
    const markers: GoalMarker[] = [];
    for (let i = 0; i < target; i++) {
      if (i < done) markers.push({ state: 'done', fill: 100 });
      else if (i === done && p.brokenOn) markers.push({ state: 'missed', fill: 100 });
      else if (i === done && nextIsToday) markers.push({ state: 'current', fill: 0 });
      else markers.push({ state: 'upcoming', fill: 0 });
    }
    return { shape: 'dot', markers };
  }

  if (goal.rule === 'Frequency') {
    const periods = goal.periods ?? [];
    if (periods.length === 0 || periods.length > MAX_GOAL_MARKERS) return null;
    return {
      shape: 'pill',
      markers: periods.map((period) => ({
        state:
          period.state === 'Met'
            ? 'done'
            : period.state === 'Missed'
              ? 'missed'
              : period.state === 'InProgress'
                ? 'current'
                : 'upcoming',
        fill: period.state === 'Met' ? 100 : periodPercent(period),
      })),
    };
  }

  return null;
}

/** How much of a period's target is done, 0 to 100. */
export function periodPercent(period: GoalPeriodResponse): number {
  if (period.targetDays <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((period.activeDays / period.targetDays) * 100)));
}

/**
 * One dot per target day of a single period, filled for the days done. Null
 * when the target is over {@link MAX_PERIOD_DAY_MARKERS} days.
 */
export function periodDayMarkers(period: GoalPeriodResponse): GoalMarkers | null {
  if (period.targetDays < 1 || period.targetDays > MAX_PERIOD_DAY_MARKERS) return null;
  const markers: GoalMarker[] = [];
  for (let i = 0; i < period.targetDays; i++) {
    markers.push(
      i < period.activeDays
        ? { state: period.state === 'Missed' ? 'missed' : 'done', fill: 100 }
        : { state: 'upcoming', fill: 0 },
    );
  }
  return { shape: 'dot', markers };
}

/**
 * "You're 70% of the way there", for an active goal that can still be met and
 * is between 1 and 99 percent. Null for every other goal.
 */
export function percentLine(goal: GoalResponse): string | null {
  if (goalTone(goal) !== 'active') return null;
  const percent = Math.floor(goal.progress.percentComplete);
  return percent >= 1 && percent <= 99 ? `You're ${percent}% of the way there` : null;
}

/** How a body-weight goal with an end date stands against its plan, ready to show. */
export interface GoalPaceDisplay {
  tone: 'ahead' | 'on' | 'behind';
  /** "Ahead of pace", "On pace" or "Behind pace". */
  label: string;
  /** What the athlete needs to do each week, in a sentence. */
  line: string;
  /** Where the plan puts the athlete today on the progress bar, 0 to 100. */
  tickPercent: number;
  /** The plan's weekly change with its unit: "1.2 lb". */
  weeklyChange: string;
  /** "to lose each week" or "to gain each week". */
  weeklyNote: string;
}

/**
 * Pace wording for a body-weight goal with an end date. Null for every goal
 * the API reports no pace for.
 */
export function paceDisplay(goal: GoalResponse): GoalPaceDisplay | null {
  const pace = goal.progress.pace;
  if (!pace || goal.targetValue == null || !goal.endDate) return null;

  const gaining = goal.direction === 'AtLeast';
  const verb = gaining ? 'Gain' : 'Lose';
  const target = formatBodyWeight(goal.targetValue, goal.unit);
  const by = formatDate(goal.endDate);
  const required = formatBodyWeight(pace.requiredWeeklyChange, goal.unit);
  const remaining = formatBodyWeight(pace.remainingWeeklyChange, goal.unit);

  let line: string;
  if (pace.daysLeft < 7) {
    const left =
      pace.daysLeft === 0 ? 'today' : pace.daysLeft === 1 ? 'in 1 day' : `in ${pace.daysLeft} days`;
    line = `${remaining} to go to reach ${target} ${left}`;
  } else if (pace.state === 'Behind') {
    line = `${verb} ${remaining} a week from here to reach ${target} by ${by}`;
  } else {
    line = `${verb} ${required} a week to reach ${target} by ${by}`;
  }

  return {
    tone: pace.state === 'Ahead' ? 'ahead' : pace.state === 'Behind' ? 'behind' : 'on',
    label:
      pace.state === 'Ahead' ? 'Ahead of pace' : pace.state === 'Behind' ? 'Behind pace' : 'On pace',
    line,
    tickPercent: Math.max(0, Math.min(100, pace.expectedPercent)),
    weeklyChange: required,
    weeklyNote: gaining ? 'to gain each week' : 'to lose each week',
  };
}

/** How many days a check-in strip shows. */
export const CHECK_IN_STRIP_DAYS = 7;

/**
 * The days a goal's check-in strip shows, oldest first. It starts on the
 * goal's first day while that day is within 3 days of today; after that today
 * is the middle day. It never runs past the goal's last day, so a goal shorter
 * than 7 days shows only its own days.
 */
export function checkInStripDays(
  startDate: string,
  endDate: string | null | undefined,
  today: string,
): string[] {
  const span = CHECK_IN_STRIP_DAYS - 1;
  const centred = addDaysIso(today, -Math.floor(CHECK_IN_STRIP_DAYS / 2));
  let first = centred > startDate ? centred : startDate;
  let last = addDaysIso(first, span);
  if (endDate && last > endDate) {
    last = endDate;
    const back = addDaysIso(last, -span);
    first = back > startDate ? back : startDate;
  }
  return first <= last ? isoDateRange(first, last) : [];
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
