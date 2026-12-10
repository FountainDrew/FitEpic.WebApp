import { Component, OnInit, inject, output, signal } from '@angular/core';

import { MatButtonModule } from '@angular/material/button';
import { MatSnackBar } from '@angular/material/snack-bar';

import { getWebAppErrorMessage } from '../../core/api/error-code';
import { MealCheckInsService } from '../../core/meals/meal-check-ins.service';
import { DayCheckIn } from '../../shared/day-check-in/day-check-in';

/**
 * The athlete's meal check-in for today, plus the days before it that can
 * still be changed. Used on a meal goal's page and on the dashboard. Emits
 * `changed` after every check-in or undo so the host can re-read its goals.
 */
@Component({
  selector: 'app-meal-check-in',
  imports: [MatButtonModule, DayCheckIn],
  templateUrl: './meal-check-in.html',
  styleUrl: './meal-check-in.scss',
})
export class MealCheckIn implements OnInit {
  private readonly checkIns = inject(MealCheckInsService);
  private readonly snackBar = inject(MatSnackBar);

  /** Fired after a check-in is made or undone. */
  readonly changed = output<void>();

  protected readonly loading = signal(true);
  protected readonly error = signal(false);
  /** Dates being saved, so a day cannot be toggled twice at once. */
  protected readonly saving = signal<ReadonlySet<string>>(new Set());

  protected readonly today = signal<string | null>(null);
  protected readonly earliest = signal<string | null>(null);
  protected readonly checked = signal<ReadonlySet<string>>(new Set());

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  protected async retry(): Promise<void> {
    await this.load();
  }

  protected async toggle(date: string): Promise<void> {
    if (this.saving().has(date)) return;
    const wasChecked = this.checked().has(date);

    // Show the change at once; put it back if the API refuses it.
    this.setChecked(date, !wasChecked);
    this.setSaving(date, true);
    try {
      if (wasChecked) await this.checkIns.undo(date);
      else await this.checkIns.checkIn(date);
      this.changed.emit();
    } catch (err) {
      this.setChecked(date, wasChecked);
      this.snackBar.open(
        getWebAppErrorMessage(err) ?? 'Could not save the check-in. Try again.',
        'Dismiss',
        { duration: 4000 },
      );
    } finally {
      this.setSaving(date, false);
    }
  }

  private setChecked(date: string, value: boolean): void {
    const next = new Set(this.checked());
    if (value) next.add(date);
    else next.delete(date);
    this.checked.set(next);
  }

  private setSaving(date: string, value: boolean): void {
    const next = new Set(this.saving());
    if (value) next.add(date);
    else next.delete(date);
    this.saving.set(next);
  }

  private async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(false);
    try {
      const list = await this.checkIns.list();
      this.today.set(list.today);
      this.earliest.set(list.earliestEditableDate);
      this.checked.set(new Set(list.dates));
    } catch {
      this.error.set(true);
    } finally {
      this.loading.set(false);
    }
  }
}
