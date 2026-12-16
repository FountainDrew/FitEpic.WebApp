import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { GoalResponse } from '../../../core/api/generated/models/goal-response';
import {
  goalMarkers,
  goalTone,
  paceDisplay,
  percentLine,
  progressDetail,
  progressText,
  ruleSentence,
  statusLabel,
} from '../../../core/goals/goal-display';
import { GoalMarkers } from '../goal-markers/goal-markers';

/**
 * One goal as a card that links to its detail page. Used by the goals page,
 * the dashboard and the "previous attempts" list.
 */
@Component({
  selector: 'app-goal-card',
  imports: [RouterLink, GoalMarkers],
  templateUrl: './goal-card.html',
  styleUrl: './goal-card.scss',
})
export class GoalCard {
  readonly goal = input.required<GoalResponse>();

  protected readonly tone = computed(() => goalTone(this.goal()));
  protected readonly status = computed(() => statusLabel(this.goal()));
  protected readonly progress = computed(() => progressText(this.goal()));
  protected readonly detail = computed(() => progressDetail(this.goal()));
  protected readonly percent = computed(() =>
    Math.max(0, Math.min(100, this.goal().progress.percentComplete)),
  );

  /** Dots or pills that replace the bar; null when the goal keeps the bar. */
  protected readonly markers = computed(() => goalMarkers(this.goal()));
  protected readonly percentLine = computed(() => percentLine(this.goal()));
  /** A body-weight goal with an end date: where it stands against its plan. */
  protected readonly pace = computed(() => paceDisplay(this.goal()));

  /** The rule in plain language, shown only when the athlete gave the goal its own name. */
  protected readonly rule = computed(() =>
    this.goal().hasCustomName ? ruleSentence(this.goal()) : null,
  );
}
