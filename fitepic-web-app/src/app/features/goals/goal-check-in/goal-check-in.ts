import { Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';

import { MatSnackBar } from '@angular/material/snack-bar';

import { getWebAppErrorCode, getWebAppErrorMessage } from '../../../core/api/error-code';
import { GoalDetailResponse } from '../../../core/api/generated/models/goal-detail-response';
import { checkInStripDays } from '../../../core/goals/goal-display';
import { GoalsService } from '../../../core/goals/goals.service';
import { DayCheckIn } from '../../../shared/day-check-in/day-check-in';

/**
 * The check-in control of a custom goal: today, with the strip of days around
 * it. Saves each change itself and emits the goal as the API
 * returns it, which may by then be achieved.
 */
@Component({
  selector: 'app-goal-check-in',
  imports: [DayCheckIn],
  template: `
    @if (goal().earliestCheckInDate; as earliest) {
      <app-day-check-in
        heading="Check in"
        prompt="Check in on the days you do it."
        [today]="goal().progress.asOf"
        [days]="days()"
        [earliest]="earliest"
        [checked]="checked()"
        [saving]="saving()"
        (toggled)="toggle($event)"
      />
    }
  `,
  styles: [
    `
      :host {
        display: block;
      }
    `,
  ],
})
export class GoalCheckIn {
  private readonly goals = inject(GoalsService);
  private readonly snackBar = inject(MatSnackBar);

  /** An active custom goal. Nothing is shown once it has no date left to check in for. */
  readonly goal = input.required<GoalDetailResponse>();

  protected readonly days = computed(() => {
    const goal = this.goal();
    return checkInStripDays(goal.startDate, goal.endDate, goal.progress.asOf);
  });

  /** The goal after a check-in was made or undone. */
  readonly updated = output<GoalDetailResponse>();
  /** The API reported that the goal has ended since it was loaded; the host should re-read it. */
  readonly ended = output<void>();

  /** Follows the goal's check-in days, with changes shown before the API confirms them. */
  protected readonly checked = linkedSignal<ReadonlySet<string>>(
    () => new Set(this.goal().activeDates),
  );
  protected readonly saving = signal<ReadonlySet<string>>(new Set());

  protected async toggle(date: string): Promise<void> {
    if (this.saving().has(date)) return;
    const goalId = this.goal().id;
    const wasChecked = this.checked().has(date);

    this.setChecked(date, !wasChecked);
    this.setSaving(date, true);
    try {
      const goal = wasChecked
        ? await this.goals.undoCheckIn(goalId, date)
        : await this.goals.checkIn(goalId, date);
      this.updated.emit(goal);
    } catch (err) {
      this.setChecked(date, wasChecked);
      if (getWebAppErrorCode(err) === 'GOAL_ENDED') {
        this.snackBar.open('This goal has already ended.', 'Dismiss', { duration: 4000 });
        this.ended.emit();
      } else {
        this.snackBar.open(
          getWebAppErrorMessage(err) ?? 'Could not save the check-in. Try again.',
          'Dismiss',
          { duration: 4000 },
        );
      }
    } finally {
      this.setSaving(date, false);
    }
  }

  private setChecked(date: string, value: boolean): void {
    const next = new Set(this.checked());
    if (value) next.add(date);
    else next.delete(date);
    this.checked.set(next);
  }

  private setSaving(date: string, value: boolean): void {
    const next = new Set(this.saving());
    if (value) next.add(date);
    else next.delete(date);
    this.saving.set(next);
  }
}
