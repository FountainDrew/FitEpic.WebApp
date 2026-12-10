import { Component, computed, input, output } from '@angular/core';

import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

import { isoDateRange, parseIsoDate } from '../../core/dates/iso-date';

interface DayToggle {
  date: string;
  weekday: string;
  dayOfMonth: number;
  checked: boolean;
  isToday: boolean;
  label: string;
}

const WEEKDAY_FORMAT = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const FULL_FORMAT = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
});

/**
 * A check-in for today, plus the days before it that can still be changed.
 * Presentational: the host owns the checked dates and saves each change. Used
 * for meal check-ins and for the check-ins of a custom goal.
 */
@Component({
  selector: 'app-day-check-in',
  imports: [MatButtonModule, MatIconModule],
  templateUrl: './day-check-in.html',
  styleUrl: './day-check-in.scss',
})
export class DayCheckIn {
  readonly heading = input.required<string>();
  /** Shown under the heading while today is not checked in. */
  readonly prompt = input.required<string>();
  /** The label of the button that checks today in. */
  readonly todayAction = input('Check in today');
  /** How a checked day is described to a screen reader, for example "meals logged". */
  readonly checkedText = input('checked in');
  readonly uncheckedText = input('not checked in');

  /** Today as an ISO date, in the athlete's profile timezone. */
  readonly today = input.required<string>();
  /** The first ISO date that can still be changed. */
  readonly earliest = input.required<string>();
  readonly checked = input.required<ReadonlySet<string>>();
  /** Dates being saved, which cannot be toggled again until they finish. */
  readonly saving = input<ReadonlySet<string>>(new Set());

  /** The ISO date the athlete asked to check in or undo. */
  readonly toggled = output<string>();

  protected readonly todayChecked = computed(() => this.checked().has(this.today()));
  protected readonly todaySaving = computed(() => this.saving().has(this.today()));

  /** Oldest first, ending with today. */
  protected readonly days = computed<DayToggle[]>(() => {
    const today = this.today();
    const checked = this.checked();
    return isoDateRange(this.earliest(), today).map((date) => {
      const day = parseIsoDate(date);
      const isChecked = checked.has(date);
      return {
        date,
        weekday: WEEKDAY_FORMAT.format(day),
        dayOfMonth: day.getDate(),
        checked: isChecked,
        isToday: date === today,
        label: `${FULL_FORMAT.format(day)}: ${isChecked ? this.checkedText() : this.uncheckedText()}`,
      };
    });
  });
}
