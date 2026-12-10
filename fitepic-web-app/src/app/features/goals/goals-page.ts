import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';

import { GoalDetailResponse } from '../../core/api/generated/models/goal-detail-response';
import { GoalListResponse } from '../../core/api/generated/models/goal-list-response';
import { todayIso } from '../../core/dates/iso-date';
import { GoalsService } from '../../core/goals/goals.service';
import { ProfileService } from '../../core/profile/profile.service';

import { GoalCard } from './goal-card/goal-card';
import { GoalEditorDialog, GoalEditorDialogData } from './goal-editor-dialog';
import { recoverGoalTimezone } from './goal-timezone';

@Component({
  selector: 'app-goals-page',
  imports: [MatButtonModule, MatCardModule, MatIconModule, GoalCard],
  templateUrl: './goals-page.html',
  styleUrl: './goals-page.scss',
})
export class GoalsPage implements OnInit {
  private readonly goals = inject(GoalsService);
  private readonly profileService = inject(ProfileService);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);

  protected readonly data = signal<GoalListResponse | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly activeGoals = computed(
    () => this.data()?.goals.filter((g) => g.status === 'Active') ?? [],
  );
  protected readonly endedGoals = computed(
    () => this.data()?.goals.filter((g) => g.status !== 'Active') ?? [],
  );
  protected readonly hasGoals = computed(() => (this.data()?.goals.length ?? 0) > 0);

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  protected async retry(): Promise<void> {
    await this.load();
  }

  protected async openCreate(): Promise<void> {
    const created = await firstValueFrom(
      this.dialog
        .open<GoalEditorDialog, GoalEditorDialogData, GoalDetailResponse>(GoalEditorDialog, {
          data: { today: this.data()?.today ?? todayIso() },
          width: '560px',
          maxWidth: 'calc(100vw - 32px)',
          autoFocus: 'first-tabbable',
        })
        .afterClosed(),
    );
    if (!created) return;
    this.snackBar.open('Goal created.', 'Dismiss', { duration: 2500 });
    await this.load(true);
  }

  /** `quiet` keeps the current list on screen instead of swapping in the skeleton. */
  private async load(quiet = false): Promise<void> {
    if (!quiet) this.loading.set(true);
    this.error.set(null);
    try {
      this.data.set(await this.goals.list('All'));
    } catch (err) {
      const outcome = await recoverGoalTimezone(err, this.profileService, this.router, '/goals');
      if (outcome === 'retry') {
        await this.load(quiet);
        return;
      }
      if (outcome === 'other') this.error.set('Could not load your goals. Try again.');
    } finally {
      this.loading.set(false);
    }
  }
}
