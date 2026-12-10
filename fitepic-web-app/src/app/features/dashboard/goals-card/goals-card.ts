import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';

import { getWebAppErrorCode, getWebAppErrorMessage } from '../../../core/api/error-code';
import { GoalResponse } from '../../../core/api/generated/models/goal-response';
import { GoalsService } from '../../../core/goals/goals.service';
import { GoalCard } from '../../goals/goal-card/goal-card';
import { MealCheckIn } from '../../meals/meal-check-in';

/** How many goals the dashboard shows before pointing to the goals page. */
const MAX_GOALS = 3;

/**
 * The dashboard's view of the athlete's active goals: up to three goal cards,
 * or a prompt to set one.
 */
@Component({
  selector: 'app-goals-card',
  imports: [RouterLink, MatButtonModule, MatIconModule, GoalCard, MealCheckIn],
  templateUrl: './goals-card.html',
  styleUrl: './goals-card.scss',
})
export class GoalsCard implements OnInit {
  private readonly goals = inject(GoalsService);
  private readonly snackBar = inject(MatSnackBar);

  private readonly active = signal<GoalResponse[] | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  /** Set when the profile has no timezone; the dashboard's other sections send the athlete to fix it. */
  protected readonly hidden = signal(false);
  /** Today in the athlete's profile timezone, as the goals list reported it. */
  private readonly today = signal<string | null>(null);
  /** Goals whose check-in for today is being saved. */
  protected readonly savingIds = signal<ReadonlySet<string>>(new Set());

  protected readonly shown = computed(() => (this.active() ?? []).slice(0, MAX_GOALS));
  /** The check-in control is offered while any active goal counts meal check-ins. */
  protected readonly hasMealGoal = computed(() =>
    (this.active() ?? []).some((g) => g.measure === 'MealLoggingDay'),
  );
  protected readonly moreCount = computed(() =>
    Math.max(0, (this.active()?.length ?? 0) - MAX_GOALS),
  );

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  /**
   * Re-reads the goals. Once goals are on screen they stay there while the
   * request runs, so a refresh after logging a workout does not flash a
   * skeleton.
   */
  async reload(): Promise<void> {
    await this.load();
  }

  protected async retry(): Promise<void> {
    await this.load();
  }

  /** Checks a custom goal in for today, or undoes that, then re-reads the goals. */
  protected async toggleCheckIn(goal: GoalResponse): Promise<void> {
    const today = this.today();
    if (!today || this.savingIds().has(goal.id)) return;
    this.setSaving(goal.id, true);
    try {
      const updated = goal.checkedInToday
        ? await this.goals.undoCheckIn(goal.id, today)
        : await this.goals.checkIn(goal.id, today);
      if (updated.status === 'Achieved') {
        this.snackBar.open(`Goal achieved: ${updated.name}`, 'Dismiss', { duration: 4000 });
      }
    } catch (err) {
      this.snackBar.open(
        getWebAppErrorCode(err) === 'GOAL_ENDED'
          ? 'This goal has already ended.'
          : (getWebAppErrorMessage(err) ?? 'Could not save the check-in. Try again.'),
        'Dismiss',
        { duration: 4000 },
      );
    } finally {
      await this.load();
      this.setSaving(goal.id, false);
    }
  }

  private setSaving(id: string, value: boolean): void {
    const next = new Set(this.savingIds());
    if (value) next.add(id);
    else next.delete(id);
    this.savingIds.set(next);
  }

  private async load(): Promise<void> {
    if (this.active() === null) this.loading.set(true);
    this.error.set(null);
    try {
      const list = await this.goals.list('Active');
      this.today.set(list.today);
      this.active.set(list.goals);
      this.hidden.set(false);
    } catch (err) {
      if (getWebAppErrorCode(err) === 'PROFILE_TIMEZONE_REQUIRED') {
        this.hidden.set(true);
      } else if (this.active() === null) {
        this.error.set('Could not load your goals.');
      }
      // Otherwise keep the goals already on screen; the next load corrects them.
    } finally {
      this.loading.set(false);
    }
  }
}
