import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';

import { getWebAppErrorCode, getWebAppErrorMessage } from '../../core/api/error-code';
import { GoalDetailResponse } from '../../core/api/generated/models/goal-detail-response';
import { createPendingAction } from '../../core/async/pending-action';
import { isoDateRange } from '../../core/dates/iso-date';
import {
  checksIn,
  formatDate,
  formatDateRange,
  formatGoalValue,
  formatWeekdayDate,
  goalMarkers,
  GoalMarkers as GoalMarkerSet,
  goalTone,
  isTargetValueGoal,
  paceDisplay,
  percentLine,
  periodDayMarkers,
  periodLabel,
  periodNoun,
  periodStateLabel,
  progressDetail,
  progressText,
  ruleSentence,
  statusLabel,
} from '../../core/goals/goal-display';
import { GoalsService } from '../../core/goals/goals.service';
import { ProfileService } from '../../core/profile/profile.service';
import { unitLabel } from '../../core/weight/weight-display';
import { MealCheckIn } from '../meals/meal-check-in';
import { WeightTrendChart } from '../weight/weight-trend-chart';
import { ConfirmActionDialog, ConfirmActionDialogData } from '../gyms/confirm-action-dialog';

import { GoalCard } from './goal-card/goal-card';
import { GoalMarkers } from './goal-markers/goal-markers';
import { GoalCheckIn } from './goal-check-in/goal-check-in';
import { GoalEditDialog, GoalEditDialogData } from './goal-edit-dialog';
import { recoverGoalTimezone } from './goal-timezone';

type DayState = 'done' | 'missed' | 'empty' | 'today' | 'future';

interface DayMarker {
  date: string;
  state: DayState;
  title: string;
}

interface PeriodRow {
  startDate: string;
  label: string;
  count: string;
  percent: number;
  /** A dot per target day; null when the period keeps its small bar. */
  days: GoalMarkerSet | null;
  stateLabel: string;
  tone: 'achieved' | 'missed' | 'active' | 'upcoming';
}

/** One labelled figure on a target-value goal: starting point, best or target. */
interface ValueStat {
  label: string;
  value: string;
  note: string | null;
}

interface ResultRow {
  key: string;
  date: string;
  value: string;
  meetsTarget: boolean;
  scheduledWorkoutId: string | null;
}

@Component({
  selector: 'app-goal-detail-page',
  imports: [
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatIconModule,
    GoalCard,
    GoalCheckIn,
    GoalMarkers,
    MealCheckIn,
    WeightTrendChart,
  ],
  templateUrl: './goal-detail-page.html',
  styleUrl: './goal-detail-page.scss',
})
export class GoalDetailPage {
  private readonly goals = inject(GoalsService);
  private readonly profileService = inject(ProfileService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);

  private readonly action = createPendingAction<void>();
  protected readonly busy = this.action.pending;

  protected readonly goal = signal<GoalDetailResponse | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly notFound = signal(false);

  private goalId = '';

  protected readonly tone = computed(() => (this.goal() ? goalTone(this.goal()!) : 'active'));
  protected readonly status = computed(() => (this.goal() ? statusLabel(this.goal()!) : ''));
  protected readonly progress = computed(() => (this.goal() ? progressText(this.goal()!) : ''));
  protected readonly detail = computed(() => (this.goal() ? progressDetail(this.goal()!) : null));
  protected readonly percent = computed(() =>
    Math.max(0, Math.min(100, this.goal()?.progress.percentComplete ?? 0)),
  );
  /** Pills for a frequency goal; null when the goal keeps the bar or is a streak. */
  protected readonly markers = computed(() => {
    const g = this.goal();
    return g && g.rule !== 'Streak' ? goalMarkers(g) : null;
  });
  protected readonly percentLine = computed(() => (this.goal() ? percentLine(this.goal()!) : null));
  /** A body-weight goal with an end date: where it stands against its plan. */
  protected readonly pace = computed(() => (this.goal() ? paceDisplay(this.goal()!) : null));
  protected readonly rule = computed(() => {
    const g = this.goal();
    return g?.hasCustomName ? ruleSentence(g) : null;
  });
  protected readonly dates = computed(() => {
    const g = this.goal();
    return g ? formatDateRange(g.startDate, g.endDate) : '';
  });

  protected readonly isActive = computed(() => this.goal()?.status === 'Active');
  /** Active, but the rule can no longer be satisfied: the athlete has to choose what happens next. */
  protected readonly isBlocked = computed(() => this.isActive() && !this.goal()!.canStillBeMet);
  protected readonly isStreak = computed(() => this.goal()?.rule === 'Streak');
  /** A goal that counts meal check-in days instead of workout days. */
  protected readonly isMeals = computed(() => this.goal()?.measure === 'MealLoggingDay');
  /** A goal the athlete named and checks in on themselves. */
  protected readonly isCustom = computed(() => this.goal()?.measure === 'Custom');
  /** Whether the goal's days are check-ins, not logged workouts. */
  protected readonly checksIn = computed(() => checksIn(this.goal()?.measure));
  protected readonly doneLegend = computed(() => {
    if (this.isMeals()) return 'Meals logged';
    return this.isCustom() ? 'Checked in' : 'Worked out';
  });
  /** A workout-time or exercise-load goal: met by one result, with no days or periods to show. */
  protected readonly isTargetValue = computed(() => {
    const g = this.goal();
    return !!g && isTargetValueGoal(g);
  });

  /** Starting point, best result and target of a target-value goal. */
  protected readonly valueStats = computed<ValueStat[]>(() => {
    const g = this.goal();
    if (!g || !isTargetValueGoal(g)) return [];
    const p = g.progress;
    const show = (value: number | null | undefined): string =>
      value != null ? formatGoalValue(g.measure, value, g.unit) : '–';
    if (g.measure === 'BodyWeight') {
      const pace = this.pace();
      return [
        {
          label: 'Starting weight',
          value: show(p.baselineValue),
          note: p.baselineValue != null ? null : 'No weigh-in yet',
        },
        {
          label: 'Current weight',
          value: show(p.bestValue),
          note: p.bestOn ? formatDate(p.bestOn) : 'No weigh-in yet',
        },
        {
          label: 'Target',
          value: show(g.targetValue),
          note: g.direction === 'AtLeast' ? 'or more' : 'or less',
        },
        ...(pace
          ? [{ label: 'Weekly pace', value: pace.weeklyChange, note: pace.weeklyNote }]
          : []),
      ];
    }
    const reps = g.targetReps ? (g.targetReps === 1 ? 'for 1 rep' : `for ${g.targetReps} reps`) : null;
    return [
      {
        label: 'Starting point',
        value: show(p.baselineValue),
        note: p.baselineValue != null ? 'Best before the start date' : 'No earlier result',
      },
      {
        label: 'Best so far',
        value: show(p.bestValue),
        note: p.bestOn ? formatDate(p.bestOn) : 'No result yet',
      },
      {
        label: 'Target',
        value: show(g.targetValue),
        note: g.measure === 'WorkoutTime' ? 'or less' : reps,
      },
    ];
  });

  /** The results counted towards a target-value goal, newest first. */
  protected readonly resultRows = computed<ResultRow[]>(() => {
    const g = this.goal();
    if (!g || !isTargetValueGoal(g)) return [];
    return [...(g.results ?? [])]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((r, index) => ({
        key: `${r.scheduledWorkoutId ?? r.date}-${index}`,
        date: formatWeekdayDate(r.date),
        value:
          g.measure === 'ExerciseLoad' && r.reps != null
            ? `${formatGoalValue(g.measure, r.value)} × ${r.reps}`
            : formatGoalValue(g.measure, r.value, g.unit),
        meetsTarget: r.meetsTarget,
        scheduledWorkoutId: r.scheduledWorkoutId ?? null,
      }));
  });

  protected readonly isBodyWeight = computed(() => this.goal()?.measure === 'BodyWeight');

  /** A body-weight goal's weigh-ins since its start date, for the trend chart. */
  protected readonly weightPoints = computed(() => {
    const g = this.goal();
    if (!g || g.measure !== 'BodyWeight') return [];
    return (g.results ?? []).map((r) => ({ date: r.date, value: r.value }));
  });
  /** The straight line from the starting weight to the target, while the goal has a pace. */
  protected readonly weightPlan = computed(() => {
    const g = this.goal();
    if (!g?.progress.pace || !g.endDate || g.targetValue == null || g.progress.baselineValue == null) {
      return null;
    }
    return {
      startDate: g.startDate,
      startValue: g.progress.baselineValue,
      endDate: g.endDate,
      endValue: g.targetValue,
    };
  });
  protected readonly weightUnitText = computed(() => unitLabel(this.goal()?.unit));

  protected readonly resultsHint = computed(() => {
    const g = this.goal();
    if (!g) return '';
    if (g.measure === 'BodyWeight') return 'Log a weigh-in and it will show here.';
    return g.measure === 'WorkoutTime'
      ? `Log a time for ${g.workoutName?.trim() || 'the workout'} and it will show here.`
      : `Log a set of ${g.exerciseName?.trim() || 'the exercise'} with weight and reps and it will show here.`;
  });

  /** Why the goal can no longer be met, in one sentence. */
  protected readonly blockedReason = computed(() => {
    const g = this.goal();
    if (!g) return '';
    if (g.rule === 'Streak') {
      return g.progress.brokenOn
        ? `The streak was broken on ${formatWeekdayDate(g.progress.brokenOn)}, so this attempt can no longer reach ${g.targetDays} days in a row.`
        : 'The streak was broken, so this attempt can no longer be completed.';
    }
    const missed = g.progress.periodsMissed ?? 0;
    const noun = periodNoun(g.period ?? 'Week', missed);
    return `${missed} ${noun} missed the target, so the goal can no longer be met in full. It keeps counting the ${periodNoun(g.period ?? 'Week', 2)} that remain.`;
  });

  /** One marker per day of a streak goal, from its first day to its last. */
  protected readonly days = computed<DayMarker[]>(() => {
    const g = this.goal();
    if (!g || g.rule !== 'Streak' || !g.endDate) return [];
    const active = new Set(g.activeDates);
    const asOf = g.progress.asOf;
    // An ended goal stopped counting on the day it ended.
    const lastCounted = g.endedOn && g.endedOn < asOf ? g.endedOn : asOf;

    return isoDateRange(g.startDate, g.endDate).map((date) => {
      let state: DayState;
      if (active.has(date)) state = 'done';
      else if (date === g.progress.brokenOn) state = 'missed';
      else if (date > lastCounted) state = 'future';
      else if (date === asOf && g.status === 'Active') state = 'today';
      else state = 'empty';
      const text = dayStateText(g.measure)[state];
      return { date, state, title: `${formatWeekdayDate(date)}: ${text}` };
    });
  });

  protected readonly daysDone = computed(() => this.days().filter((d) => d.state === 'done').length);

  /** One row per period of a frequency goal. */
  protected readonly periodRows = computed<PeriodRow[]>(() => {
    const g = this.goal();
    if (!g || g.rule !== 'Frequency' || !g.period) return [];
    const period = g.period;
    return g.periods.map((p) => ({
      startDate: p.startDate,
      label: periodLabel(period, p.startDate, p.endDate),
      count: `${p.activeDays} of ${p.targetDays} ${p.targetDays === 1 ? 'day' : 'days'}`,
      percent: p.targetDays > 0 ? Math.min(100, (p.activeDays / p.targetDays) * 100) : 0,
      days: periodDayMarkers(p),
      stateLabel: periodStateLabel(p.state),
      tone:
        p.state === 'Met'
          ? 'achieved'
          : p.state === 'Missed'
            ? 'missed'
            : p.state === 'InProgress'
              ? 'active'
              : 'upcoming',
    }));
  });

  constructor() {
    // "Start again" and the previous-attempts links move between goals without
    // leaving this page, so follow the route parameter instead of reading it once.
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      this.goalId = params.get('id') ?? '';
      void this.load();
    });
  }

  protected async retry(): Promise<void> {
    await this.load();
  }

  /** Something the goal counts changed: re-read it without swapping in the skeleton. */
  protected async refresh(): Promise<void> {
    await this.load(true);
  }

  /** A custom goal's check-in was saved; the API sent back the goal as it now stands. */
  protected onCheckInSaved(goal: GoalDetailResponse): void {
    if (goal.id !== this.goalId) return;
    this.goal.set(goal);
    if (goal.status === 'Achieved') {
      this.snackBar.open('Goal achieved!', 'Dismiss', { duration: 4000 });
    }
  }

  protected formatDate(iso: string): string {
    return formatDate(iso);
  }

  protected async edit(): Promise<void> {
    const goal = this.goal();
    if (!goal) return;
    const updated = await firstValueFrom(
      this.dialog
        .open<GoalEditDialog, GoalEditDialogData, GoalDetailResponse>(GoalEditDialog, {
          data: { goal },
          width: '480px',
          maxWidth: 'calc(100vw - 32px)',
          autoFocus: 'first-tabbable',
        })
        .afterClosed(),
    );
    if (!updated) return;
    this.goal.set(updated);
    this.snackBar.open('Goal updated.', 'Dismiss', { duration: 2500 });
  }

  protected async startAgain(): Promise<void> {
    const goal = this.goal();
    if (!goal) return;
    const confirmed = await this.confirm({
      title: 'Start again?',
      message:
        goal.rule === 'Streak'
          ? 'This attempt ends as missed and stays in your history. A new attempt at the same goal starts today.'
          : `This attempt ends as missed and stays in your history. A new attempt at the same goal starts with the current ${periodNoun(goal.period ?? 'Week')}.`,
      confirmLabel: 'Start again',
    });
    if (!confirmed) return;
    await this.run('Could not start the goal again.', async () => {
      const next = await this.goals.restart(goal.id);
      this.snackBar.open('New attempt started.', 'Dismiss', { duration: 2500 });
      await this.router.navigate(['/goals', next.id]);
    });
  }

  protected async endGoal(): Promise<void> {
    const goal = this.goal();
    if (!goal) return;
    const confirmed = await this.confirm({
      title: 'End this goal?',
      message: goal.canStillBeMet
        ? 'The goal stops counting today and is recorded as ended early. It stays in your history.'
        : 'The goal stops counting today and is recorded as missed. It stays in your history.',
      confirmLabel: 'End goal',
      warn: true,
    });
    if (!confirmed) return;
    await this.run('Could not end the goal.', async () => {
      this.goal.set(await this.goals.end(goal.id));
      this.snackBar.open('Goal ended.', 'Dismiss', { duration: 2500 });
    });
  }

  protected async deleteGoal(): Promise<void> {
    const goal = this.goal();
    if (!goal) return;
    const confirmed = await this.confirm({
      title: 'Delete this goal?',
      message: `"${goal.name}" and its progress will be removed from your goals and your history. This cannot be undone.`,
      confirmLabel: 'Delete',
      warn: true,
    });
    if (!confirmed) return;
    await this.run('Could not delete the goal.', async () => {
      await this.goals.delete(goal.id);
      this.snackBar.open('Goal deleted.', 'Dismiss', { duration: 2500 });
      await this.router.navigate(['/goals']);
    });
  }

  private confirm(data: ConfirmActionDialogData): Promise<boolean | undefined> {
    return firstValueFrom(
      this.dialog
        .open<ConfirmActionDialog, ConfirmActionDialogData, boolean>(ConfirmActionDialog, {
          data,
          width: '440px',
          maxWidth: 'calc(100vw - 32px)',
        })
        .afterClosed(),
    );
  }

  private async run(fallback: string, work: () => Promise<void>): Promise<void> {
    await this.action.run(async () => {
      try {
        await work();
      } catch (err) {
        if (getWebAppErrorCode(err) === 'GOAL_ENDED') {
          // The goal was settled since this page loaded (achieved, or ended elsewhere).
          this.snackBar.open('This goal has already ended.', 'Dismiss', { duration: 4000 });
          await this.load(true);
          return;
        }
        this.snackBar.open(getWebAppErrorMessage(err) ?? fallback, 'Dismiss', { duration: 4000 });
      }
    });
  }

  /** `quiet` keeps the current goal on screen instead of swapping in the skeleton. */
  private async load(quiet = false): Promise<void> {
    const id = this.goalId;
    if (!quiet) this.loading.set(true);
    this.error.set(null);
    this.notFound.set(false);
    try {
      const goal = await this.goals.get(id);
      // The route may have moved to another goal while this request was in flight.
      if (id === this.goalId) this.goal.set(goal);
    } catch (err) {
      if (id !== this.goalId) return;
      const outcome = await recoverGoalTimezone(
        err,
        this.profileService,
        this.router,
        `/goals/${id}`,
      );
      if (outcome === 'retry') {
        await this.load(quiet);
        return;
      }
      if (outcome === 'redirected') return;
      this.goal.set(null);
      if (getWebAppErrorCode(err) === 'NOT_FOUND') this.notFound.set(true);
      else this.error.set('Could not load this goal. Try again.');
    } finally {
      if (id === this.goalId) this.loading.set(false);
    }
  }
}

const CHECK_IN_DAY_STATE_TEXT: Record<DayState, string> = {
  done: 'checked in',
  missed: 'no check-in, streak broken',
  empty: 'no check-in',
  today: 'no check-in yet',
  future: 'still to come',
};

const MEAL_DAY_STATE_TEXT: Record<DayState, string> = {
  ...CHECK_IN_DAY_STATE_TEXT,
  done: 'meals logged',
};

function dayStateText(measure: GoalDetailResponse['measure']): Record<DayState, string> {
  if (measure === 'MealLoggingDay') return MEAL_DAY_STATE_TEXT;
  return measure === 'Custom' ? CHECK_IN_DAY_STATE_TEXT : DAY_STATE_TEXT;
}

const DAY_STATE_TEXT: Record<DayState, string> = {
  done: 'worked out',
  missed: 'no workout, streak broken',
  empty: 'no workout',
  today: 'no workout yet',
  future: 'still to come',
};
