import { Component, computed, inject, input } from '@angular/core';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';

import { DashboardWorkoutCardResponse } from '../../../core/api/generated/models/dashboard-workout-card-response';
import { formatDurationFromIso } from '../../../core/workouts/format-duration';
import { formatScoreDisplay } from '../../../core/workouts/score-display';
import { NotesAiBadge } from '../../shared/notes-ai-badge/notes-ai-badge';
import { WorkoutDrawerService } from '../workout-drawer/workout-drawer.service';

type BodyMode = 'raw' | 'exercises' | 'placeholder';

@Component({
  selector: 'app-workout-card',
  imports: [MatCardModule, MatIconModule, MatTooltipModule, NotesAiBadge],
  templateUrl: './workout-card.html',
  styleUrl: './workout-card.scss',
})
export class WorkoutCard {
  private readonly drawer = inject(WorkoutDrawerService);

  readonly card = input.required<DashboardWorkoutCardResponse>();

  /**
   * Name of the training group the row belongs to. Rendered as a chip in the
   * card header so the athlete can tell which group each workout is for when
   * they belong to more than one. Null for personal-scheduled rows (no group).
   */
  protected readonly trainingGroupName = computed<string | null>(
    () => this.card().trainingGroupName ?? null,
  );

  protected readonly metaLine = computed(() => {
    const c = this.card();
    const segments: string[] = [];
    if (c.workoutType) segments.push(c.workoutType);
    const dur = formatDurationFromIso(c.duration);
    if (dur) segments.push(dur);
    const count = c.exerciseCount ?? 0;
    if (count > 0) segments.push(count === 1 ? '1 exercise' : `${count} exercises`);
    return segments.join(' · ');
  });

  /**
   * Formatted score string for the card footer. Derived from raw `scoreType`
   * + `scoreResult` via the shared formatter so card + drawer + mobile read
   * identically. The endpoint's `score.displayValue` is intentionally ignored.
   */
  protected readonly scoreDisplay = computed<string | null>(() => {
    const c = this.card();
    return formatScoreDisplay({
      status: c.status,
      scoreType: c.score?.scoreType,
      scoreResult: c.score?.scoreResult,
    });
  });

  protected readonly bodyMode = computed<BodyMode>(() => {
    const c = this.card();
    if (c.rawText?.trim()) return 'raw';
    if ((c.exercises?.length ?? 0) > 0) return 'exercises';
    return 'placeholder';
  });

  protected open(): void {
    this.drawer.open(this.card());
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.open();
    }
  }
}
