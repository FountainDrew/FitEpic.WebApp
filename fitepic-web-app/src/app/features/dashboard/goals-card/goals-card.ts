import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

import { getWebAppErrorCode } from '../../../core/api/error-code';
import { GoalResponse } from '../../../core/api/generated/models/goal-response';
import { GoalsService } from '../../../core/goals/goals.service';
import { GoalCard } from '../../goals/goal-card/goal-card';

/** How many goals the dashboard shows before pointing to the goals page. */
const MAX_GOALS = 3;

/**
 * The dashboard's view of the athlete's active goals: up to three goal cards,
 * or a prompt to set one.
 */
@Component({
  selector: 'app-goals-card',
  imports: [RouterLink, MatButtonModule, MatIconModule, GoalCard],
  templateUrl: './goals-card.html',
  styleUrl: './goals-card.scss',
})
export class GoalsCard implements OnInit {
  private readonly goals = inject(GoalsService);

  private readonly active = signal<GoalResponse[] | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  /** Set when the profile has no timezone; the dashboard's other sections send the athlete to fix it. */
  protected readonly hidden = signal(false);

  protected readonly shown = computed(() => (this.active() ?? []).slice(0, MAX_GOALS));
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

  private async load(): Promise<void> {
    if (this.active() === null) this.loading.set(true);
    this.error.set(null);
    try {
      this.active.set((await this.goals.list('Active')).goals);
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
