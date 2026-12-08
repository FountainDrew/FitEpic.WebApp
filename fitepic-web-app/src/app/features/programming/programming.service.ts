import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

import { ApiConfiguration } from '../../core/api/generated/api-configuration';
import { apiWebappProgrammingBoardV1Get } from '../../core/api/generated/fn/web-app-programming/api-webapp-programming-board-v-1-get';
import { apiWebappGymsGymIdGroupsGroupIdScheduledWorkoutsV1Post } from '../../core/api/generated/fn/web-app-scheduled-workouts/api-webapp-gyms-gym-id-groups-group-id-scheduled-workouts-v-1-post';
import { apiWebappScheduledWorkoutsIdDateV1Patch } from '../../core/api/generated/fn/web-app-scheduled-workouts/api-webapp-scheduled-workouts-id-date-v-1-patch';
import { apiWebappScheduledWorkoutsV1Post } from '../../core/api/generated/fn/web-app-scheduled-workouts/api-webapp-scheduled-workouts-v-1-post';
import { DashboardWorkoutCardResponse } from '../../core/api/generated/models/dashboard-workout-card-response';
import { ScheduledWorkoutResponse } from '../../core/api/generated/models/scheduled-workout-response';
import { WorkoutsService } from '../../core/workouts/workouts.service';

import { addDaysIso, daysBetweenIso } from '../../core/dates/iso-date';

/** The board endpoint caps a request at 62 days; stay comfortably under it. */
const MAX_DAYS_PER_REQUEST = 56;

export interface ProgrammingBoard {
  /** Today in the athlete's profile timezone, `YYYY-MM-DD`. */
  today: string | null;
  workouts: DashboardWorkoutCardResponse[];
}

@Injectable({ providedIn: 'root' })
export class ProgrammingService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(ApiConfiguration);
  private readonly workoutsService = inject(WorkoutsService);

  /**
   * Loads the caller's personal schedule for `[from, to]` (inclusive ISO
   * dates). A range longer than the endpoint allows is split into consecutive
   * requests and merged, so callers can reload everything they have on screen
   * in one call.
   */
  async loadBoard(from: string, to: string): Promise<ProgrammingBoard> {
    const chunks: Array<{ from: string; to: string }> = [];
    let start = from;
    while (daysBetweenIso(start, to) >= 0) {
      const lastOfChunk = addDaysIso(start, MAX_DAYS_PER_REQUEST - 1);
      const end = daysBetweenIso(lastOfChunk, to) >= 0 ? lastOfChunk : to;
      chunks.push({ from: start, to: end });
      start = addDaysIso(end, 1);
    }

    const responses = await Promise.all(
      chunks.map((c) =>
        firstValueFrom(apiWebappProgrammingBoardV1Get(this.http, this.config.rootUrl, c)),
      ),
    );

    return {
      today: responses[0]?.body.today ?? null,
      workouts: responses.flatMap((r) => r.body.workouts ?? []),
    };
  }

  /**
   * Moves a scheduled workout to `scheduledDate` (ISO) and changes nothing
   * else. Rejects with `FORBIDDEN` when the row's `canReschedule` is false and
   * `NOT_FOUND` when it is gone or not visible to the caller.
   */
  async move(scheduledWorkoutId: string, scheduledDate: string): Promise<void> {
    await firstValueFrom(
      apiWebappScheduledWorkoutsIdDateV1Patch(this.http, this.config.rootUrl, {
        id: scheduledWorkoutId,
        body: { scheduledDate },
      }),
    );
  }

  /**
   * Puts an existing workout on the caller's own schedule for `scheduledDate`
   * (ISO) and resolves to the new card, ready to drop into the board.
   */
  async schedule(workoutId: string, scheduledDate: string): Promise<DashboardWorkoutCardResponse> {
    const res = await firstValueFrom(
      apiWebappScheduledWorkoutsV1Post(this.http, this.config.rootUrl, {
        body: { workoutId, scheduledDate },
      }),
    );
    return res.body;
  }

  /**
   * Loads what is scheduled for each of a gym's training groups in
   * `[from, to]` (inclusive ISO dates) through the Coach-and-above oversight
   * endpoint, one request per group, merged into one list.
   */
  async loadGroupBoard(
    gymId: string,
    groupIds: readonly string[],
    from: string,
    to: string,
  ): Promise<ScheduledWorkoutResponse[]> {
    const perGroup = await Promise.all(
      groupIds.map((groupId) =>
        this.workoutsService.listGroupScheduledWorkouts(gymId, groupId, from, to),
      ),
    );
    return perGroup.flat();
  }

  /**
   * Schedules an existing workout for one training group on `scheduledDate`
   * (ISO) and resolves to the new row in the oversight endpoint's shape.
   */
  async scheduleForGroup(
    gymId: string,
    groupId: string,
    workoutId: string,
    scheduledDate: string,
  ): Promise<ScheduledWorkoutResponse> {
    const res = await firstValueFrom(
      apiWebappGymsGymIdGroupsGroupIdScheduledWorkoutsV1Post(this.http, this.config.rootUrl, {
        gymId,
        groupId,
        body: { workoutId, scheduledDate },
      }),
    );
    return res.body;
  }
}
