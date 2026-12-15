import { Component, computed, input, output } from '@angular/core';

import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

import { parseIsoDate } from '../../core/dates/iso-date';

interface DayToggle {
  date: string;
  weekday: string;
  dayOfMonth: number;
  checked: boolean;
  isToday: boolean;
  /** False for a day still to come, or one too far back to change. */
  canChange: boolean;
  label: string;
}

const WEEKDAY_FORMAT = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const FULL_FORMAT = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
});

/**
 * A check-in for today, plus a strip of the days around it. Presentational:
 * the host chooses the days, owns the checked dates and saves each change.
 * Used for meal check-ins and for the check-ins of a custom goal.
 */
@Component({
  selector: 'app-day-check-in',
  imports: [MatButtonModule, MatIconModule],
  templateUrl: './day-check-in.html',
  styleUrl: './day-check-in.scss',
  host: { '[class.embedded]': 'embedded()' },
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
  /** The ISO dates the strip shows, oldest first. */
  readonly days = input.required<string[]>();
  /** The first ISO date that can still be changed. Days from it to today can be tapped. */
  readonly earliest = input.required<string>();
  /** Inside another card: no border of its own, no heading and no footnote. */
  readonly embedded = input(false);
  readonly checked = input.required<ReadonlySet<string>>();
  /** Dates being saved, which cannot be toggled again until they finish. */
  readonly saving = input<ReadonlySet<string>>(new Set());

  /** The ISO date the athlete asked to check in or undo. */
  readonly toggled = output<string>();

  protected readonly todayChecked = computed(() => this.checked().has(this.today()));
  protected readonly todaySaving = computed(() => this.saving().has(this.today()));

  /** No button for today while today is outside the strip: before the goal starts. */
  protected readonly todayShown = computed(() => this.days().includes(this.today()));
  protected readonly columns = computed(
    () => `repeat(${Math.max(1, this.days().length)}, minmax(0, 1fr))`,
  );

  protected readonly toggles = computed<DayToggle[]>(() => {
    const today = this.today();
    const earliest = this.earliest();
    const checked = this.checked();
    return this.days().map((date) => {
      const day = parseIsoDate(date);
      const isChecked = checked.has(date);
      return {
        date,
        weekday: WEEKDAY_FORMAT.format(day),
        dayOfMonth: day.getDate(),
        checked: isChecked,
        isToday: date === today,
        canChange: date >= earliest && date <= today,
        label: `${FULL_FORMAT.format(day)}: ${
          date > today ? 'still to come' : isChecked ? this.checkedText() : this.uncheckedText()
        }`,
      };
    });
  });
}
