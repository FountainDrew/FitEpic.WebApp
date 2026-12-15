import { Component, computed, effect, inject, input, output, signal } from '@angular/core';

import { MatButtonModule } from '@angular/material/button';
import { MatSnackBar } from '@angular/material/snack-bar';

import { getWebAppErrorMessage } from '../../core/api/error-code';
import { GoalResponse } from '../../core/api/generated/models/goal-response';
import { checkInStripDays } from '../../core/goals/goal-display';
import { MealCheckInsService } from '../../core/meals/meal-check-ins.service';
import { DayCheckIn } from '../../shared/day-check-in/day-check-in';

/**
 * The athlete's meal check-in for today, with the strip of days for one meal
 * goal. Used on a meal goal's page and inside its card on the dashboard. Emits
 * `changed` after every check-in or undo so the host can re-read its goals.
 * Meal check-ins belong to the athlete, so two meal goals show the same ones.
 */
@Component({
  selector: 'app-meal-check-in',
  imports: [MatButtonModule, DayCheckIn],
  templateUrl: './meal-check-in.html',
  styleUrl: './meal-check-in.scss',
})
export class MealCheckIn {
  private readonly checkIns = inject(MealCheckInsService);
  private readonly snackBar = inject(MatSnackBar);

  /** The meal goal whose dates decide which days the strip shows. */
  readonly goal = input.required<GoalResponse>();
  /** Inside the goal's card: no border or heading of its own. */
  readonly embedded = input(false);

  /** Fired after a check-in is made or undone. */
  readonly changed = output<void>();

  protected readonly loading = signal(true);
  protected readonly error = signal(false);
  /** Dates being saved, so a day cannot be toggled twice at once. */
  protected readonly saving = signal<ReadonlySet<string>>(new Set());

  protected readonly today = signal<string | null>(null);
  protected readonly earliest = signal<string | null>(null);
  protected readonly checked = signal<ReadonlySet<string>>(new Set());

  protected readonly days = computed(() => {
    const today = this.today();
    const goal = this.goal();
    return today ? checkInStripDays(goal.startDate, goal.endDate, today) : [];
  });

  private loaded = false;

  constructor() {
    // The host re-reads its goals after any check-in, including one made on another meal
    // goal's card, so follow the goal to pick up check-ins made elsewhere.
    effect(() => {
      this.goal();
      void this.load(this.loaded);
      this.loaded = true;
    });
  }

  protected async retry(): Promise<void> {
    await this.load();
  }

  protected async toggle(date: string): Promise<void> {
    if (this.saving().has(date)) return;
    const wasChecked = this.checked().has(date);

    // Show the change at once; put it back if the API refuses it.
    this.setChecked(date, !wasChecked);
    this.setSaving(date, true);
    try {
      if (wasChecked) await this.checkIns.undo(date);
      else await this.checkIns.checkIn(date);
      this.changed.emit();
    } catch (err) {
      this.setChecked(date, wasChecked);
      this.snackBar.open(
        getWebAppErrorMessage(err) ?? 'Could not save the check-in. Try again.',
        'Dismiss',
        { duration: 4000 },
      );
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

  /** `quiet` keeps the strip on screen instead of swapping in the skeleton. */
  private async load(quiet = false): Promise<void> {
    if (!quiet) this.loading.set(true);
    this.error.set(false);
    try {
      const list = await this.checkIns.list();
      this.today.set(list.today);
      this.earliest.set(list.earliestEditableDate);
      this.checked.set(new Set(list.dates));
    } catch {
      if (!quiet) this.error.set(true);
    } finally {
      this.loading.set(false);
    }
  }
}
