import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { MatButtonModule } from '@angular/material/button';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatIconModule } from '@angular/material/icon';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

import { getWebAppErrorMessage } from '../../core/api/error-code';
import { GoalDetailResponse } from '../../core/api/generated/models/goal-detail-response';
import { UpdateGoalRequest } from '../../core/api/generated/models/update-goal-request';
import { createPendingAction } from '../../core/async/pending-action';
import { parseIsoDate, toIsoDate } from '../../core/dates/iso-date';
import {
  formatWeekdayDate,
  isTargetValueGoal,
  periodNoun,
  ruleSentence,
} from '../../core/goals/goal-display';
import {
  MAX_GOAL_DESCRIPTION_LENGTH,
  MAX_GOAL_NAME_LENGTH,
  frequencyEndIso,
  maxPeriodCount,
} from '../../core/goals/goal-rules';
import { GoalsService, getGoalFieldErrors } from '../../core/goals/goals.service';

export interface GoalEditDialogData {
  goal: GoalDetailResponse;
}

/**
 * Changes what can change on a running goal: its name and description, how many periods a
 * frequency goal runs for, and the end date of a workout-time or exercise-load
 * goal. Calls the API itself and closes with the updated goal.
 */
@Component({
  selector: 'app-goal-edit-dialog',
  imports: [
    FormsModule,
    MatButtonModule,
    MatDatepickerModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
  ],
  providers: [provideNativeDateAdapter()],
  template: `
    <h2 mat-dialog-title>Edit goal</h2>
    <mat-dialog-content class="dialog-body">
      <mat-form-field appearance="outline" class="full-field">
        <mat-label>Name</mat-label>
        <input
          matInput
          name="name"
          [placeholder]="ruleText"
          [maxlength]="nameMax"
          [ngModel]="name()"
          (ngModelChange)="name.set($event); clearErrors()"
        />
        @if (errors()['name']; as e) {
          <mat-hint class="field-error">{{ e }}</mat-hint>
        } @else if (!isCustom) {
          <mat-hint>Leave empty to name the goal after its rule.</mat-hint>
        }
      </mat-form-field>

      <mat-form-field appearance="outline" class="full-field">
        <mat-label>Description (optional)</mat-label>
        <textarea
          matInput
          name="description"
          rows="2"
          [maxlength]="descriptionMax"
          [ngModel]="description()"
          (ngModelChange)="description.set($event); clearErrors()"
        ></textarea>
        @if (errors()['description']; as e) {
          <mat-hint class="field-error">{{ e }}</mat-hint>
        }
      </mat-form-field>

      @if (isFrequency) {
        <mat-form-field appearance="outline" class="full-field">
          <mat-label>Number of {{ periodsWord }}</mat-label>
          <input
            matInput
            type="number"
            inputmode="numeric"
            name="periodCount"
            min="1"
            [max]="maxPeriods"
            [ngModel]="periodCount()"
            (ngModelChange)="periodCount.set($event); clearErrors()"
          />
          @if (errors()['periodCount']; as e) {
            <mat-hint class="field-error">{{ e }}</mat-hint>
          } @else if (newEnd(); as end) {
            <mat-hint>Last day: {{ end }}</mat-hint>
          }
        </mat-form-field>
      }

      @if (hasEndDate) {
        <mat-form-field appearance="outline" class="full-field">
          <mat-label>End date (optional)</mat-label>
          <input
            matInput
            name="endDate"
            readonly
            [matDatepicker]="endPicker"
            [min]="minEnd"
            [ngModel]="endDate()"
            (ngModelChange)="endDate.set($event); clearErrors()"
          />
          @if (endDate()) {
            <button
              mat-icon-button
              matIconSuffix
              type="button"
              aria-label="Remove the end date"
              (click)="endDate.set(null); clearErrors()"
            >
              <mat-icon>close</mat-icon>
            </button>
          }
          <mat-datepicker-toggle matIconSuffix [for]="endPicker"></mat-datepicker-toggle>
          <mat-datepicker #endPicker></mat-datepicker>
          @if (errors()['endDate']; as e) {
            <mat-hint class="field-error">{{ e }}</mat-hint>
          } @else {
            <mat-hint>Leave empty for no deadline.</mat-hint>
          }
        </mat-form-field>
      }

      @if (generalError(); as e) {
        <p class="general-error" role="alert">{{ e }}</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" (click)="dialogRef.close()">Cancel</button>
      <button
        mat-flat-button
        color="primary"
        type="button"
        [disabled]="!canSave()"
        (click)="onSave()"
      >
        Save
      </button>
    </mat-dialog-actions>
  `,
  styles: [
    `
      .dialog-body {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .full-field {
        width: 100%;
        margin-top: 4px;
      }
      .field-error,
      .general-error {
        color: var(--fe-danger);
      }
      .general-error {
        margin: 0;
        font-size: 14px;
      }
    `,
  ],
})
export class GoalEditDialog {
  protected readonly dialogRef = inject(MatDialogRef<GoalEditDialog, GoalDetailResponse>);
  private readonly goal = inject<GoalEditDialogData>(MAT_DIALOG_DATA).goal;
  private readonly goals = inject(GoalsService);

  private readonly saveAction = createPendingAction<void>();

  protected readonly nameMax = MAX_GOAL_NAME_LENGTH;
  protected readonly descriptionMax = MAX_GOAL_DESCRIPTION_LENGTH;
  /** A custom goal has no rule to be named after, so its name cannot be emptied. */
  protected readonly isCustom = this.goal.measure === 'Custom';
  protected readonly isFrequency = this.goal.rule === 'Frequency';
  protected readonly hasEndDate = isTargetValueGoal(this.goal);
  protected readonly ruleText = ruleSentence(this.goal) ?? '';
  protected readonly periodsWord = periodNoun(this.goal.period ?? 'Week', 2);
  protected readonly maxPeriods = maxPeriodCount(this.goal.period ?? 'Week');

  /** Empty when the goal is using its generated name, so saving does not turn it into a custom one. */
  private readonly originalName = this.goal.hasCustomName ? this.goal.name : '';
  protected readonly name = signal(this.originalName);
  private readonly originalDescription = this.goal.description ?? '';
  protected readonly description = signal(this.originalDescription);
  private readonly nameValid = computed(() => !this.isCustom || this.name().trim().length > 0);
  // Number inputs emit a number, or null when empty or not a number.
  protected readonly periodCount = signal<number | null>(this.goal.periodCount ?? null);

  /** The earliest end date the API accepts: today, or the start date when that is later. */
  protected readonly minEnd = parseIsoDate(
    this.goal.startDate > this.goal.progress.asOf ? this.goal.startDate : this.goal.progress.asOf,
  );
  private readonly originalEnd = this.goal.endDate ?? null;
  /** Null for a goal with no deadline. */
  protected readonly endDate = signal<Date | null>(
    this.originalEnd ? parseIsoDate(this.originalEnd) : null,
  );
  private readonly endIso = computed(() => {
    const end = this.endDate();
    return end ? toIsoDate(end) : null;
  });
  /** An unchanged end date is always valid, even one that has since fallen in the past. */
  private readonly endDateValid = computed(() => {
    const end = this.endDate();
    return !end || this.endIso() === this.originalEnd || end >= this.minEnd;
  });

  private readonly serverErrors = signal<Record<string, string>>({});
  protected readonly generalError = signal<string | null>(null);

  private readonly periodCountValid = computed(() => {
    if (!this.isFrequency) return true;
    const value = this.periodCount();
    return (
      typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= this.maxPeriods
    );
  });

  protected readonly errors = computed<Record<string, string>>(() => {
    const errors = { ...this.serverErrors() };
    if (!this.nameValid()) errors['name'] = 'Give the goal a name.';
    if (!this.periodCountValid()) {
      errors['periodCount'] = `Enter a whole number from 1 to ${this.maxPeriods}.`;
    }
    if (!this.endDateValid()) {
      errors['endDate'] = 'Choose a date that is not before today or the start date.';
    }
    return errors;
  });

  /** Only the fields that differ from the saved goal; the API leaves omitted fields alone. */
  private readonly changes = computed<UpdateGoalRequest>(() => {
    const body: UpdateGoalRequest = {};
    const name = this.name().trim();
    if (name !== this.originalName) body.name = name;
    const description = this.description().trim();
    if (description !== this.originalDescription) body.description = description;
    if (this.isFrequency && this.periodCount() !== this.goal.periodCount) {
      body.periodCount = this.periodCount();
    }
    if (this.hasEndDate && this.endIso() !== this.originalEnd) body.endDate = this.endIso();
    return body;
  });

  protected readonly canSave = computed(
    () =>
      this.nameValid() &&
      this.periodCountValid() &&
      this.endDateValid() &&
      Object.keys(this.changes()).length > 0 &&
      !this.saveAction.pending(),
  );

  protected readonly newEnd = computed(() => {
    if (!this.periodCountValid() || !this.goal.period) return null;
    return formatWeekdayDate(
      frequencyEndIso(this.goal.startDate, this.goal.period, this.periodCount()!),
    );
  });

  protected clearErrors(): void {
    if (Object.keys(this.serverErrors()).length > 0) this.serverErrors.set({});
    this.generalError.set(null);
  }

  protected async onSave(): Promise<void> {
    if (!this.canSave()) return;
    const body = this.changes();
    await this.saveAction.run(async () => {
      this.clearErrors();
      try {
        this.dialogRef.close(await this.goals.update(this.goal.id, body));
      } catch (err) {
        const fieldErrors = getGoalFieldErrors(err);
        if (
          fieldErrors['name'] ||
          fieldErrors['description'] ||
          fieldErrors['periodCount'] ||
          fieldErrors['endDate']
        ) {
          this.serverErrors.set(fieldErrors);
        } else {
          this.generalError.set(
            getWebAppErrorMessage(err) ?? 'Could not save the goal. Try again.',
          );
        }
      }
    });
  }
}
