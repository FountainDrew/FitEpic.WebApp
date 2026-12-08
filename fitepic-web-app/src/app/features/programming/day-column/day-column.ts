import { Component, computed, input, output } from '@angular/core';
import { CdkDrag, CdkDragDrop, CdkDragPlaceholder, CdkDropList } from '@angular/cdk/drag-drop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';

import { WorkoutCard } from '../../dashboard/workout-card/workout-card';
import { GymScheduleCard } from '../../gyms/gym-schedule-card/gym-schedule-card';
import { BoardItem } from '../board-item';
import { parseIsoDate } from '../../../core/dates/iso-date';

/** A workout dropped onto a day it wasn't already on. */
export interface DayColumnDrop {
  item: BoardItem;
  /** ISO `YYYY-MM-DD` of the column it was dropped on. */
  date: string;
}

/**
 * How the user wants to add a workout to a day. `ask` is emitted instead of a
 * choice when the column has no menu (see `DayColumn.addMenu`).
 */
export type DayColumnAddMode = 'create' | 'pick' | 'ask';

/**
 * One day of the programming board: a header and that day's workout cards.
 * The card list is a drop target; cards the API marks `canReschedule` can be
 * dragged to another day's column.
 */
@Component({
  selector: 'app-day-column',
  imports: [
    CdkDrag,
    CdkDragPlaceholder,
    CdkDropList,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatTooltipModule,
    GymScheduleCard,
    WorkoutCard,
  ],
  templateUrl: './day-column.html',
  styleUrl: './day-column.scss',
  host: {
    '[class.is-today]': 'isToday()',
    '[class.is-past]': 'isPast()',
    role: 'group',
    '[attr.aria-label]': 'ariaLabel()',
  },
})
export class DayColumn {
  /** ISO `YYYY-MM-DD`. */
  readonly date = input.required<string>();
  readonly items = input.required<BoardItem[]>();
  /** Today as the server sees it, ISO `YYYY-MM-DD`. */
  readonly today = input<string | null>(null);

  /**
   * Whether the add button offers "Create / Pick from library" itself. When
   * false it emits `ask` and the page collects the choice in a dialog (used
   * when the page first has to ask which training groups).
   */
  readonly addMenu = input(true);
  /** Label for the "pick an existing workout" menu entry. */
  readonly pickLabel = input('Pick from your library');

  /** Emits when a workout from another day is dropped on this one. */
  readonly cardDropped = output<DayColumnDrop>();

  /** Emits when the user chooses how to add a workout to this day. */
  readonly addRequested = output<DayColumnAddMode>();

  protected readonly addLabel = computed(() => {
    const long = this.parsed().toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    });
    return `Add a workout to ${long}`;
  });

  /** A short press-and-hold on touch so swiping a column still scrolls it. */
  protected readonly dragStartDelay = { touch: 250, mouse: 0 };

  protected onDrop(event: CdkDragDrop<string, string, BoardItem>): void {
    if (event.previousContainer === event.container) return;
    this.cardDropped.emit({ item: event.item.data, date: this.date() });
  }

  protected readonly isToday = computed(() => this.date() === this.today());
  protected readonly isPast = computed(() => {
    const today = this.today();
    return !!today && this.date() < today;
  });

  private readonly parsed = computed(() => parseIsoDate(this.date()));

  protected readonly weekday = computed(() =>
    this.parsed().toLocaleDateString(undefined, { weekday: 'short' }),
  );
  protected readonly dayLabel = computed(() =>
    this.parsed().toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
  );

  protected readonly ariaLabel = computed(() => {
    const long = this.parsed().toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    });
    const count = this.items().length;
    const workouts = count === 1 ? '1 workout' : `${count} workouts`;
    return `${long}${this.isToday() ? ', today' : ''}, ${workouts}`;
  });
}
