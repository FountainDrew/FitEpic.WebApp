import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';

import { getWebAppErrorCode, getWebAppErrorMessage } from '../../core/api/error-code';
import { WeighInResponse } from '../../core/api/generated/models/weigh-in-response';
import { WeightUnit } from '../../core/api/generated/models/weight-unit';
import { createPendingAction } from '../../core/async/pending-action';
import { isIsoDate, todayIso } from '../../core/dates/iso-date';
import { formatWeekdayDate } from '../../core/goals/goal-display';
import { getGoalFieldErrors } from '../../core/goals/goals.service';
import { ProfileService } from '../../core/profile/profile.service';
import { WeighInsService } from '../../core/weight/weigh-ins.service';
import { formatBodyWeight, unitLabel, weightError } from '../../core/weight/weight-display';
import { ConfirmActionDialog, ConfirmActionDialogData } from '../gyms/confirm-action-dialog';

import { WeightTrendChart } from './weight-trend-chart';

interface EntryRow {
  date: string;
  dateLabel: string;
  weight: number;
  weightLabel: string;
  /** Change since the weigh-in before this one, signed; null for the earliest. */
  change: string | null;
}

/**
 * The athlete's weigh-ins: record a weight for a day, see the trend, and
 * change or remove earlier entries. One weigh-in per day, so saving a weight
 * for a day that has one replaces it.
 */
@Component({
  selector: 'app-weight-page',
  imports: [
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    WeightTrendChart,
  ],
  templateUrl: './weight-page.html',
  styleUrl: './weight-page.scss',
})
export class WeightPage implements OnInit {
  private readonly weighIns = inject(WeighInsService);
  private readonly profileService = inject(ProfileService);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);

  private readonly saveAction = createPendingAction<void>();
  protected readonly saving = this.saveAction.pending;
  private readonly removeAction = createPendingAction<void>();
  protected readonly removing = this.removeAction.pending;

  protected readonly today = todayIso();

  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly unit = signal<WeightUnit>('Pounds');
  protected readonly entries = signal<WeighInResponse[]>([]);

  protected readonly date = signal(this.today);
  // Number inputs emit a number, or null when empty or not a number.
  protected readonly weight = signal<number | null>(null);
  /** Set once the athlete has tried to save, so an untouched form shows no error. */
  private readonly submitted = signal(false);
  private readonly serverErrors = signal<Record<string, string>>({});

  protected readonly unitText = computed(() => unitLabel(this.unit()));

  /** The weigh-in already recorded for the chosen date, which saving would replace. */
  protected readonly existing = computed(
    () => this.entries().find((e) => e.date === this.date()) ?? null,
  );
  protected readonly existingText = computed(() => {
    const entry = this.existing();
    return entry ? formatBodyWeight(entry.weight, this.unit()) : null;
  });

  private readonly dateError = computed(() => {
    const date = this.date();
    if (!isIsoDate(date)) return 'Choose a date.';
    return date > this.today ? 'Choose today or an earlier date.' : null;
  });

  protected readonly errors = computed<Record<string, string>>(() => {
    const errors = { ...this.serverErrors() };
    const dateError = this.dateError();
    if (dateError) errors['date'] = dateError;
    const weightProblem = weightError(this.weight(), this.unit());
    if (weightProblem && (this.submitted() || this.weight() !== null)) {
      errors['weight'] = weightProblem;
    }
    return errors;
  });

  protected readonly canSave = computed(
    () =>
      !this.saving() &&
      this.dateError() === null &&
      weightError(this.weight(), this.unit()) === null,
  );

  protected readonly chartPoints = computed(() =>
    this.entries().map((e) => ({ date: e.date, value: e.weight })),
  );

  /** Newest first, each with its change from the weigh-in before it. */
  protected readonly rows = computed<EntryRow[]>(() => {
    const entries = this.entries();
    const unit = this.unit();
    return entries.map((entry, index) => {
      const previous = entries[index + 1];
      const diff = previous ? Math.round((entry.weight - previous.weight) * 10) / 10 : null;
      return {
        date: entry.date,
        dateLabel: formatWeekdayDate(entry.date),
        weight: entry.weight,
        weightLabel: formatBodyWeight(entry.weight, unit),
        change:
          diff === null
            ? null
            : diff === 0
              ? 'No change'
              : `${diff > 0 ? '+' : '−'}${formatBodyWeight(Math.abs(diff), unit)}`,
      };
    });
  });

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  protected async retry(): Promise<void> {
    await this.load();
  }

  protected onInput(): void {
    if (Object.keys(this.serverErrors()).length > 0) this.serverErrors.set({});
  }

  /** Puts an earlier entry back in the form so its weight can be changed. */
  protected edit(row: EntryRow): void {
    this.date.set(row.date);
    this.weight.set(row.weight);
    this.submitted.set(false);
    this.onInput();
  }

  protected async save(): Promise<void> {
    this.submitted.set(true);
    if (!this.canSave()) return;
    const date = this.date();
    const weight = this.weight()!;
    await this.saveAction.run(async () => {
      try {
        await this.weighIns.save(date, weight, this.unit());
        this.snackBar.open('Weight saved.', 'Dismiss', { duration: 2500 });
        this.date.set(this.today);
        this.weight.set(null);
        this.submitted.set(false);
        await this.load(true);
      } catch (err) {
        if (getWebAppErrorCode(err) === 'PROFILE_TIMEZONE_REQUIRED') {
          // The API needs the athlete's timezone to know what "today" is.
          await this.profileService.ensureTimezone().catch(() => undefined);
          this.snackBar.open('Could not save the weight. Try again.', 'Dismiss', {
            duration: 4000,
          });
          return;
        }
        const fieldErrors = getGoalFieldErrors(err);
        if (fieldErrors['date'] || fieldErrors['weight']) {
          this.serverErrors.set(fieldErrors);
        } else {
          this.snackBar.open(
            getWebAppErrorMessage(err) ?? 'Could not save the weight. Try again.',
            'Dismiss',
            { duration: 4000 },
          );
        }
      }
    });
  }

  protected async remove(row: EntryRow): Promise<void> {
    const confirmed = await firstValueFrom(
      this.dialog
        .open<ConfirmActionDialog, ConfirmActionDialogData, boolean>(ConfirmActionDialog, {
          data: {
            title: 'Remove this weigh-in?',
            message: `${row.weightLabel} on ${row.dateLabel} will be removed. A goal it has already met stays met.`,
            confirmLabel: 'Remove',
            warn: true,
          },
          width: '440px',
          maxWidth: 'calc(100vw - 32px)',
        })
        .afterClosed(),
    );
    if (!confirmed) return;
    await this.removeAction.run(async () => {
      try {
        await this.weighIns.remove(row.date);
        this.snackBar.open('Weigh-in removed.', 'Dismiss', { duration: 2500 });
      } catch (err) {
        // Already gone is the outcome the athlete asked for.
        if (getWebAppErrorCode(err) !== 'NOT_FOUND') {
          this.snackBar.open('Could not remove the weigh-in. Try again.', 'Dismiss', {
            duration: 4000,
          });
          return;
        }
      }
      await this.load(true);
    });
  }

  /** `quiet` keeps the current entries on screen instead of swapping in the skeleton. */
  private async load(quiet = false): Promise<void> {
    if (!quiet) this.loading.set(true);
    this.error.set(null);
    try {
      const list = await this.weighIns.list();
      this.unit.set(list.unit);
      this.entries.set(list.weighIns);
    } catch {
      if (!quiet) this.error.set('Could not load your weigh-ins. Try again.');
    } finally {
      this.loading.set(false);
    }
  }
}
