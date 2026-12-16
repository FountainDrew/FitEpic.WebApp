import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';

import { getWebAppErrorMessage } from '../../core/api/error-code';
import { CreateGoalRequest } from '../../core/api/generated/models/create-goal-request';
import { GoalDetailResponse } from '../../core/api/generated/models/goal-detail-response';
import { GoalMeasure } from '../../core/api/generated/models/goal-measure';
import { GoalPeriod } from '../../core/api/generated/models/goal-period';
import { GoalRule } from '../../core/api/generated/models/goal-rule';
import { WeightUnit } from '../../core/api/generated/models/weight-unit';
import { createPendingAction } from '../../core/async/pending-action';
import { parseIsoDate, toIsoDate } from '../../core/dates/iso-date';
import {
  countsDays,
  formatWeekdayDate,
  periodLabel,
  periodNoun,
  ruleSentence,
} from '../../core/goals/goal-display';
import {
  MAX_GOAL_DESCRIPTION_LENGTH,
  MAX_GOAL_NAME_LENGTH,
  MAX_LOAD_LBS,
  MAX_STREAK_DAYS,
  MAX_TARGET_REPS,
  MAX_WORKOUT_TIME_SECONDS,
  MAX_YEARS_AHEAD,
  MAX_YEARS_BACK,
  MIN_STREAK_DAYS,
  frequencyEndIso,
  maxPeriodCount,
  maxTargetDays,
  periodStartIso,
  periodStartOptions,
  streakEndIso,
} from '../../core/goals/goal-rules';
import { GoalsService, getGoalFieldErrors } from '../../core/goals/goals.service';
import { WeighInsService } from '../../core/weight/weigh-ins.service';
import { formatBodyWeight, unitLabel, weightError } from '../../core/weight/weight-display';
import { StandardExercisesService } from '../../core/workouts/standard-exercises.service';
import { WorkoutsService } from '../../core/workouts/workouts.service';

export interface GoalEditorDialogData {
  /** Today in the athlete's profile timezone, as reported by the goals list. */
  today: string;
}

type TargetMode = 'days' | 'percent';

/** A workout or standard exercise the athlete can pick. */
interface PickOption {
  id: string;
  name: string;
}

/** Most options an autocomplete panel lists at once. */
const MAX_OPTIONS = 50;

/** Fields the dialog has an input for; an API error on any other field is shown as a general message. */
const FIELDS = [
  'name',
  'description',
  'startDate',
  'endDate',
  'targetDays',
  'targetPercent',
  'period',
  'periodCount',
  'targetValue',
  'targetReps',
  'workoutId',
  'standardExerciseId',
];

/**
 * Creates a goal. The first choice is what the goal measures; the fields below
 * follow from it. The dialog calls the API itself so that validation errors
 * can be shown against the fields they belong to, and closes with the created
 * goal.
 */
@Component({
  selector: 'app-goal-editor-dialog',
  imports: [
    FormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatDatepickerModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
  ],
  providers: [provideNativeDateAdapter()],
  templateUrl: './goal-editor-dialog.html',
  styleUrl: './goal-editor-dialog.scss',
})
export class GoalEditorDialog {
  private readonly dialogRef = inject(MatDialogRef<GoalEditorDialog, GoalDetailResponse>);
  private readonly data = inject<GoalEditorDialogData>(MAT_DIALOG_DATA);
  private readonly goals = inject(GoalsService);
  private readonly workoutsService = inject(WorkoutsService);
  private readonly exerciseCatalog = inject(StandardExercisesService);
  private readonly weighIns = inject(WeighInsService);

  private readonly saveAction = createPendingAction<void>();
  protected readonly saving = this.saveAction.pending;

  protected readonly nameMax = MAX_GOAL_NAME_LENGTH;
  protected readonly descriptionMax = MAX_GOAL_DESCRIPTION_LENGTH;
  protected readonly minStreakDays = MIN_STREAK_DAYS;
  protected readonly maxStreakDays = MAX_STREAK_DAYS;
  protected readonly maxLoad = MAX_LOAD_LBS;
  protected readonly maxReps = MAX_TARGET_REPS;
  protected readonly periods: readonly GoalPeriod[] = ['Week', 'Month', 'Year'];

  private readonly today = this.data.today;
  protected readonly todayDate = parseIsoDate(this.today);

  protected readonly minStart = new Date(
    this.todayDate.getFullYear() - MAX_YEARS_BACK,
    this.todayDate.getMonth(),
    this.todayDate.getDate(),
  );
  protected readonly maxStart = new Date(
    this.todayDate.getFullYear() + MAX_YEARS_AHEAD,
    this.todayDate.getMonth(),
    this.todayDate.getDate(),
  );

  /** What the goal measures: the first choice in the dialog. */
  protected readonly measure = signal<GoalMeasure>('WorkoutDay');
  protected readonly name = signal('');
  protected readonly description = signal('');

  // ---- Workout days, meal logging and custom check-ins ----

  /** Whether the goal counts days, and so takes the streak and frequency fields. */
  protected readonly dayGoal = computed(() => countsDays(this.measure()));
  /** A goal the athlete names and checks in on themselves. */
  protected readonly isCustom = computed(() => this.measure() === 'Custom');
  /** What the athlete does on a day that counts, to start the rule's explanation. */
  protected readonly dayPhrase = computed(() => {
    switch (this.measure()) {
      case 'MealLoggingDay':
        return 'Check in your meals';
      case 'Custom':
        return 'Check in';
      default:
        return 'Work out';
    }
  });
  /** Which block of fields to show: day goals share one. */
  protected readonly panel = computed<GoalMeasure>(() =>
    this.dayGoal() ? 'WorkoutDay' : this.measure(),
  );

  /** Streak or frequency. Only meaningful while the goal counts days. */
  protected readonly dayRule = signal<GoalRule>('Streak');

  // Number inputs emit a number, or null when empty or not a number.
  protected readonly streakDays = signal<number | null>(30);
  protected readonly streakStart = signal<Date | null>(this.todayDate);

  protected readonly period = signal<GoalPeriod>('Week');
  protected readonly targetMode = signal<TargetMode>('days');
  protected readonly frequencyDays = signal<number | null>(4);
  protected readonly targetPercent = signal<number | null>(70);
  protected readonly periodCount = signal<number | null>(8);
  protected readonly periodStart = signal(periodStartIso(this.today, 'Week'));

  // ---- Workout time and exercise load ----

  protected readonly targetStart = signal<Date | null>(this.todayDate);
  /** Null for a goal with no deadline. */
  protected readonly targetEnd = signal<Date | null>(null);

  protected readonly workouts = signal<PickOption[]>([]);
  protected readonly workoutsLoading = signal(false);
  protected readonly workoutsError = signal(false);
  protected readonly workoutQuery = signal('');
  protected readonly selectedWorkout = signal<PickOption | null>(null);
  protected readonly timeMinutes = signal<number | null>(10);
  protected readonly timeSeconds = signal<number | null>(0);

  protected readonly exercisesLoading = signal(false);
  protected readonly exerciseQuery = signal('');
  protected readonly selectedExercise = signal<PickOption | null>(null);
  protected readonly loadLbs = signal<number | null>(null);
  protected readonly loadReps = signal<number | null>(1);

  // ---- Body weight ----

  /** False until the athlete's weigh-ins have been read. */
  private readonly weightLoaded = signal(false);
  protected readonly weightLoading = signal(false);
  protected readonly weightLoadError = signal(false);
  protected readonly weightUnit = signal<WeightUnit>('Pounds');
  /** The athlete's most recent weigh-in, or null when they have none. */
  protected readonly latestWeight = signal<number | null>(null);
  /** Asked for only when the athlete has no weigh-in: a body-weight goal needs a starting point. */
  protected readonly todayWeight = signal<number | null>(null);
  protected readonly targetWeight = signal<number | null>(null);

  protected readonly weightUnitText = computed(() => unitLabel(this.weightUnit()));
  protected readonly needsWeighIn = computed(
    () => this.weightLoaded() && this.latestWeight() === null,
  );
  /** Where the athlete is starting from: their latest weigh-in, or the weight typed for today. */
  private readonly startingWeight = computed(() => this.latestWeight() ?? this.todayWeight());
  protected readonly latestWeightText = computed(() => {
    const latest = this.latestWeight();
    return latest === null ? null : formatBodyWeight(latest, this.weightUnit());
  });

  private readonly serverErrors = signal<Record<string, string>>({});
  protected readonly generalError = signal<string | null>(null);

  protected readonly rule = computed<GoalRule>(() =>
    this.dayGoal() ? this.dayRule() : 'TargetValue',
  );

  protected readonly periodWord = computed(() => periodNoun(this.period()));
  protected readonly periodsWord = computed(() => periodNoun(this.period(), 2));
  protected readonly maxDays = computed(() => maxTargetDays(this.period()));
  protected readonly maxPeriods = computed(() => maxPeriodCount(this.period()));

  /** Valid first days for the chosen period, newest first, labelled for the select. */
  protected readonly startOptions = computed(() => {
    const period = this.period();
    return periodStartOptions(this.today, period).map((o) => {
      const label = periodLabel(period, o.value, frequencyEndIso(o.value, period, 1));
      const suffix =
        o.offset === 0
          ? ` (this ${periodNoun(period)})`
          : o.offset === 1
            ? ` (next ${periodNoun(period)})`
            : '';
      return { value: o.value, label: `${label}${suffix}` };
    });
  });

  protected readonly workoutOptions = computed(() =>
    filterOptions(this.workouts(), this.workoutQuery()),
  );

  protected readonly exerciseOptions = computed(() => {
    const all: PickOption[] = [];
    for (const e of this.exerciseCatalog.exercises()) {
      if (e.id && e.name) all.push({ id: e.id, name: e.name });
    }
    return filterOptions(all, this.exerciseQuery());
  });

  /** The target time in whole seconds, or null while the two inputs do not make one. */
  private readonly timeTargetSeconds = computed<number | null>(() => {
    const minutes = this.timeMinutes() ?? 0;
    const seconds = this.timeSeconds() ?? 0;
    if (!isWholeBetween(minutes, 0, MAX_WORKOUT_TIME_SECONDS / 60)) return null;
    if (!isWholeBetween(seconds, 0, 59)) return null;
    const total = minutes * 60 + seconds;
    return total >= 1 && total <= MAX_WORKOUT_TIME_SECONDS ? total : null;
  });

  /** Problems the athlete can fix before saving, keyed by request field name. */
  private readonly clientErrors = computed<Record<string, string>>(() => {
    const errors: Record<string, string> = {};
    if (this.name().trim().length > MAX_GOAL_NAME_LENGTH) {
      errors['name'] = `Use ${MAX_GOAL_NAME_LENGTH} characters or fewer.`;
    } else if (this.isCustom() && !this.name().trim()) {
      errors['name'] = 'Give the goal a name.';
    }

    switch (this.rule()) {
      case 'Streak':
        this.checkStreak(errors);
        break;
      case 'Frequency':
        this.checkFrequency(errors);
        break;
      default:
        this.checkTargetValue(errors);
    }
    return errors;
  });

  protected readonly errors = computed<Record<string, string>>(() => ({
    ...this.serverErrors(),
    ...this.clientErrors(),
  }));

  /** The name message to show. A custom goal's empty name is prompted for by the hint instead. */
  protected readonly nameError = computed(() =>
    this.isCustom() && !this.name().trim() ? null : (this.errors()['name'] ?? null),
  );

  protected readonly canSave = computed(
    () => Object.keys(this.clientErrors()).length === 0 && !this.saving(),
  );

  /** The request the form currently describes, or null while it is incomplete. */
  private readonly request = computed<CreateGoalRequest | null>(() => {
    if (Object.keys(this.clientErrors()).length > 0) return null;
    const name = this.name().trim() || null;
    const description = this.description().trim() || null;
    const measure = this.measure();

    if (!countsDays(measure)) {
      const end = this.targetEnd();
      const common = {
        measure,
        rule: 'TargetValue' as const,
        name,
        description,
        startDate: toIsoDate(this.targetStart()!),
        endDate: end ? toIsoDate(end) : null,
      };
      if (measure === 'BodyWeight') {
        return { ...common, targetValue: this.targetWeight(), targetUnit: this.weightUnit() };
      }
      return measure === 'WorkoutTime'
        ? {
            ...common,
            workoutId: this.selectedWorkout()!.id,
            targetValue: this.timeTargetSeconds(),
          }
        : {
            ...common,
            standardExerciseId: this.selectedExercise()!.id,
            targetValue: this.loadLbs(),
            targetReps: this.loadReps(),
          };
    }

    if (this.dayRule() === 'Streak') {
      return {
        measure,
        rule: 'Streak',
        name,
        description,
        startDate: toIsoDate(this.streakStart()!),
        targetDays: this.streakDays(),
      };
    }
    const byDays = this.targetMode() === 'days';
    return {
      measure,
      rule: 'Frequency',
      name,
      description,
      startDate: this.periodStart(),
      period: this.period(),
      periodCount: this.periodCount(),
      targetDays: byDays ? this.frequencyDays() : null,
      targetPercent: byDays ? null : this.targetPercent(),
    };
  });

  /** A description of the goal as it would be saved, including its first and last day. */
  protected readonly summary = computed(() => {
    const req = this.request();
    if (!req) return null;
    const sentence = ruleSentence({
      ...req,
      unit: req.targetUnit,
      workoutName: this.selectedWorkout()?.name,
      exerciseName: this.selectedExercise()?.name,
    });
    if (!sentence) return null;

    const start = formatWeekdayDate(req.startDate);
    if (req.rule === 'TargetValue') {
      return {
        sentence,
        dates: req.endDate
          ? `From ${start}, by ${formatWeekdayDate(req.endDate)}.`
          : `From ${start}, with no end date.`,
        note:
          req.measure === 'BodyWeight'
            ? this.bodyWeightNote()
            : req.startDate < this.today
              ? 'Results you have already logged since the start date count.'
              : 'Results from before the start date are shown as your starting point.',
      };
    }

    const end =
      req.rule === 'Streak'
        ? streakEndIso(req.startDate, req.targetDays!)
        : frequencyEndIso(req.startDate, req.period!, req.periodCount!);
    return {
      sentence,
      dates: `From ${start} to ${formatWeekdayDate(end)}.`,
      note: this.dayGoalNote(req),
    };
  });

  /** The name field's placeholder: an example for a custom goal, otherwise the name it gets when left empty. */
  protected readonly namePlaceholder = computed(() =>
    this.isCustom() ? 'For example: Stretch before bed' : (this.summary()?.sentence ?? ''),
  );

  /** Shows a picked option's name in its autocomplete input. */
  protected readonly optionName = (value: PickOption | string | null): string =>
    typeof value === 'string' ? value : (value?.name ?? '');

  protected setMeasure(measure: GoalMeasure): void {
    this.measure.set(measure);
    this.clearServerErrors();
    if (measure === 'WorkoutTime') void this.loadWorkouts();
    if (measure === 'ExerciseLoad') void this.loadExercises();
    if (measure === 'BodyWeight') void this.loadWeighIns();
  }

  protected setDayRule(rule: GoalRule): void {
    this.dayRule.set(rule);
    this.clearServerErrors();
  }

  protected setPeriod(period: GoalPeriod): void {
    this.period.set(period);
    // A start date is only valid for the period it was chosen for.
    this.periodStart.set(periodStartIso(this.today, period));
    this.clearServerErrors();
  }

  /** The autocomplete emits the typed text while typing, and the option once one is picked. */
  protected onWorkoutInput(value: PickOption | string | null): void {
    if (typeof value === 'string' || value === null) {
      this.workoutQuery.set(value ?? '');
      this.selectedWorkout.set(null);
    } else {
      this.workoutQuery.set('');
      this.selectedWorkout.set(value);
    }
    this.clearServerErrors();
  }

  protected onExerciseInput(value: PickOption | string | null): void {
    if (typeof value === 'string' || value === null) {
      this.exerciseQuery.set(value ?? '');
      this.selectedExercise.set(null);
    } else {
      this.exerciseQuery.set('');
      this.selectedExercise.set(value);
    }
    this.clearServerErrors();
  }

  protected clearTargetEnd(): void {
    this.targetEnd.set(null);
    this.clearServerErrors();
  }

  /** Server messages describe the request that was sent; drop them once the form changes. */
  protected clearServerErrors(): void {
    if (Object.keys(this.serverErrors()).length > 0) this.serverErrors.set({});
    this.generalError.set(null);
  }

  protected onCancel(): void {
    this.dialogRef.close();
  }

  protected async onSave(): Promise<void> {
    const body = this.request();
    if (!body) return;
    await this.saveAction.run(async () => {
      this.clearServerErrors();
      try {
        if (body.measure === 'BodyWeight' && this.needsWeighIn()) {
          // The goal is measured from a weigh-in, so today's weight is recorded first.
          const saved = await this.weighIns.save(this.today, this.todayWeight()!, this.weightUnit());
          this.latestWeight.set(saved.weight);
        }
        this.dialogRef.close(await this.goals.create(body));
      } catch (err) {
        const fieldErrors = getGoalFieldErrors(err);
        const shown = Object.keys(fieldErrors).filter((key) => FIELDS.includes(key));
        if (shown.length > 0) {
          this.serverErrors.set(fieldErrors);
        } else {
          this.generalError.set(
            Object.values(fieldErrors)[0] ??
              getWebAppErrorMessage(err) ??
              'Could not create the goal. Try again.',
          );
        }
      }
    });
  }

  /** What a day-counting goal counts from, when that needs saying. */
  private dayGoalNote(req: CreateGoalRequest): string | null {
    if (req.measure === 'Custom') {
      return req.startDate! < this.today
        ? 'You check in on this goal yourself, for today and the 7 days before it, back to the start date.'
        : 'You check in on this goal yourself, on the goal page or the dashboard.';
    }
    if (req.startDate! >= this.today) return null;
    return req.measure === 'MealLoggingDay'
      ? 'Meal check-ins you have already made since the start date count. You can check in for today and the 7 days before it.'
      : 'Workouts you have already logged since the start date count.';
  }

  private checkStreak(errors: Record<string, string>): void {
    if (!isWholeBetween(this.streakDays(), MIN_STREAK_DAYS, MAX_STREAK_DAYS)) {
      errors['targetDays'] = `Enter a whole number from ${MIN_STREAK_DAYS} to ${MAX_STREAK_DAYS}.`;
    }
    this.checkStart(this.streakStart(), errors);
  }

  private checkFrequency(errors: Record<string, string>): void {
    if (this.targetMode() === 'days') {
      if (!isWholeBetween(this.frequencyDays(), 1, this.maxDays())) {
        errors['targetDays'] = `Enter a whole number from 1 to ${this.maxDays()}.`;
      }
    } else if (!isWholeBetween(this.targetPercent(), 1, 100)) {
      errors['targetPercent'] = 'Enter a whole number from 1 to 100.';
    }
    if (!isWholeBetween(this.periodCount(), 1, this.maxPeriods())) {
      errors['periodCount'] = `Enter a whole number from 1 to ${this.maxPeriods()}.`;
    }
  }

  /** Says which way the goal runs, so a target on the wrong side of today's weight is noticed. */
  private bodyWeightNote(): string | null {
    const from = this.startingWeight();
    const target = this.targetWeight();
    if (from === null || target === null) return null;
    const start = formatBodyWeight(from, this.weightUnit());
    return target < from
      ? `You are at ${start} now, so this is a goal to get down to the target. It is met by the first weigh-in at or below it.`
      : `You are at ${start} now, so this is a goal to get up to the target. It is met by the first weigh-in at or above it.`;
  }

  private checkBodyWeight(errors: Record<string, string>): void {
    const unit = this.weightUnit();
    if (!this.weightLoaded()) {
      errors['weighIn'] = this.weightLoadError()
        ? 'Could not load your weigh-ins. Reopen to try again.'
        : 'Loading your weigh-ins…';
    } else if (this.needsWeighIn()) {
      const problem = weightError(this.todayWeight(), unit);
      if (problem) errors['weighIn'] = problem;
    }

    const problem = weightError(this.targetWeight(), unit);
    if (problem) {
      errors['targetValue'] = problem;
    } else if (this.targetWeight() === this.startingWeight()) {
      errors['targetValue'] = 'Choose a target that is different from your current weight.';
    }
  }

  private checkTargetValue(errors: Record<string, string>): void {
    if (this.measure() === 'BodyWeight') {
      this.checkBodyWeight(errors);
    } else if (this.measure() === 'WorkoutTime') {
      if (!this.selectedWorkout()) errors['workoutId'] = 'Choose a workout from the list.';
      if (this.timeTargetSeconds() === null) {
        errors['targetValue'] = 'Enter a time from 0:01 to 24 hours, with seconds from 0 to 59.';
      }
    } else {
      if (!this.selectedExercise()) {
        errors['standardExerciseId'] = 'Choose an exercise from the list.';
      }
      const lbs = this.loadLbs();
      if (typeof lbs !== 'number' || !(lbs > 0) || lbs > MAX_LOAD_LBS) {
        errors['targetValue'] = `Enter a weight up to ${MAX_LOAD_LBS} lb.`;
      }
      if (!isWholeBetween(this.loadReps(), 1, MAX_TARGET_REPS)) {
        errors['targetReps'] = `Enter a whole number from 1 to ${MAX_TARGET_REPS}.`;
      }
    }

    const start = this.targetStart();
    this.checkStart(start, errors);
    const end = this.targetEnd();
    if (end && (end < this.todayDate || (start && end < start))) {
      errors['endDate'] = 'Choose a date that is not before today or the start date.';
    }
  }

  private checkStart(start: Date | null, errors: Record<string, string>): void {
    if (!start) {
      errors['startDate'] = 'Choose a start date.';
    } else if (start < this.minStart || start > this.maxStart) {
      errors['startDate'] = 'Choose a date within the last 5 years or the next year.';
    }
  }

  private async loadWorkouts(): Promise<void> {
    if (this.workouts().length > 0 || this.workoutsLoading()) return;
    this.workoutsLoading.set(true);
    this.workoutsError.set(false);
    try {
      const library = await this.workoutsService.listWorkoutLibrary();
      const options: PickOption[] = [];
      for (const w of library) {
        if (w.id) options.push({ id: w.id, name: w.name?.trim() || 'Untitled workout' });
      }
      this.workouts.set(options.sort((a, b) => a.name.localeCompare(b.name)));
    } catch {
      this.workoutsError.set(true);
    } finally {
      this.workoutsLoading.set(false);
    }
  }

  private async loadWeighIns(): Promise<void> {
    if (this.weightLoaded() || this.weightLoading()) return;
    this.weightLoading.set(true);
    this.weightLoadError.set(false);
    try {
      const list = await this.weighIns.list();
      this.weightUnit.set(list.unit);
      // Newest first.
      this.latestWeight.set(list.weighIns[0]?.weight ?? null);
      this.weightLoaded.set(true);
    } catch {
      this.weightLoadError.set(true);
    } finally {
      this.weightLoading.set(false);
    }
  }

  private async loadExercises(): Promise<void> {
    if (this.exerciseCatalog.exercises().length > 0 || this.exercisesLoading()) return;
    this.exercisesLoading.set(true);
    try {
      await this.exerciseCatalog.ensureLoaded();
    } catch {
      // The field shows "no matches"; reopening the dialog retries.
    } finally {
      this.exercisesLoading.set(false);
    }
  }
}

function filterOptions(options: PickOption[], query: string): PickOption[] {
  const q = query.trim().toLowerCase();
  const matches = q ? options.filter((o) => o.name.toLowerCase().includes(q)) : options;
  return matches.slice(0, MAX_OPTIONS);
}

function isWholeBetween(value: number | null, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}
