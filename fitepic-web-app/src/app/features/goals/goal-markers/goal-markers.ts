import { Component, input } from '@angular/core';

import { GoalMarkers as GoalMarkerSet } from '../../../core/goals/goal-display';

/**
 * A goal's progress as separate markers that wrap onto further lines: a dot
 * per day, or a pill per period filled by how much of that period is done.
 * Announced as one image with `label` as its text.
 */
@Component({
  selector: 'app-goal-markers',
  templateUrl: './goal-markers.html',
  styleUrl: './goal-markers.scss',
})
export class GoalMarkers {
  readonly markers = input.required<GoalMarkerSet>();
  readonly label = input.required<string>();
}
