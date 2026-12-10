import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

import { ApiConfiguration } from '../api/generated/api-configuration';
import { apiWebappGoalsV1Get } from '../api/generated/fn/web-app-goals/api-webapp-goals-v-1-get';
import { apiWebappGoalsV1Post } from '../api/generated/fn/web-app-goals/api-webapp-goals-v-1-post';
import { apiWebappGoalsIdV1Get } from '../api/generated/fn/web-app-goals/api-webapp-goals-id-v-1-get';
import { apiWebappGoalsIdV1Patch } from '../api/generated/fn/web-app-goals/api-webapp-goals-id-v-1-patch';
import { apiWebappGoalsIdV1Delete } from '../api/generated/fn/web-app-goals/api-webapp-goals-id-v-1-delete';
import { apiWebappGoalsIdCheckInsDateV1Delete } from '../api/generated/fn/web-app-goals/api-webapp-goals-id-check-ins-date-v-1-delete';
import { apiWebappGoalsIdCheckInsDateV1Put } from '../api/generated/fn/web-app-goals/api-webapp-goals-id-check-ins-date-v-1-put';
import { apiWebappGoalsIdEndV1Post } from '../api/generated/fn/web-app-goals/api-webapp-goals-id-end-v-1-post';
import { apiWebappGoalsIdRestartV1Post } from '../api/generated/fn/web-app-goals/api-webapp-goals-id-restart-v-1-post';
import { CreateGoalRequest } from '../api/generated/models/create-goal-request';
import { GoalDetailResponse } from '../api/generated/models/goal-detail-response';
import { GoalListFilter } from '../api/generated/models/goal-list-filter';
import { GoalListResponse } from '../api/generated/models/goal-list-response';
import { UpdateGoalRequest } from '../api/generated/models/update-goal-request';

/**
 * The calling athlete's goals. Progress is calculated by the API on every
 * read, so nothing here is cached: a goal read after logging a workout
 * already reflects it.
 */
@Injectable({ providedIn: 'root' })
export class GoalsService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(ApiConfiguration);

  /** `workoutId` narrows the list to goals measured on that workout. */
  async list(status: GoalListFilter = 'All', workoutId?: string): Promise<GoalListResponse> {
    const res = await firstValueFrom(
      apiWebappGoalsV1Get(this.http, this.config.rootUrl, { status, workoutId }),
    );
    return res.body;
  }

  async get(id: string): Promise<GoalDetailResponse> {
    const res = await firstValueFrom(apiWebappGoalsIdV1Get(this.http, this.config.rootUrl, { id }));
    return res.body;
  }

  async create(body: CreateGoalRequest): Promise<GoalDetailResponse> {
    const res = await firstValueFrom(
      apiWebappGoalsV1Post(this.http, this.config.rootUrl, { body }),
    );
    return res.body;
  }

  /** Changes the name, the description, the number of periods or the end date. Omitted fields are left alone. */
  async update(id: string, body: UpdateGoalRequest): Promise<GoalDetailResponse> {
    const res = await firstValueFrom(
      apiWebappGoalsIdV1Patch(this.http, this.config.rootUrl, { id, body }),
    );
    return res.body;
  }

  /** Ends the goal: Missed when it could no longer be met, Abandoned when it still could. */
  async end(id: string): Promise<GoalDetailResponse> {
    const res = await firstValueFrom(
      apiWebappGoalsIdEndV1Post(this.http, this.config.rootUrl, { id }),
    );
    return res.body;
  }

  /** Ends the goal and returns the new attempt that replaces it. */
  async restart(id: string): Promise<GoalDetailResponse> {
    const res = await firstValueFrom(
      apiWebappGoalsIdRestartV1Post(this.http, this.config.rootUrl, { id }),
    );
    return res.body;
  }

  /** Checks a custom goal in for an ISO date and returns the goal as it then stands. */
  async checkIn(id: string, date: string): Promise<GoalDetailResponse> {
    const res = await firstValueFrom(
      apiWebappGoalsIdCheckInsDateV1Put(this.http, this.config.rootUrl, { id, date }),
    );
    return res.body;
  }

  /** Undoes a custom goal's check-in for an ISO date and returns the goal as it then stands. */
  async undoCheckIn(id: string, date: string): Promise<GoalDetailResponse> {
    const res = await firstValueFrom(
      apiWebappGoalsIdCheckInsDateV1Delete(this.http, this.config.rootUrl, { id, date }),
    );
    return res.body;
  }

  async delete(id: string): Promise<void> {
    await firstValueFrom(apiWebappGoalsIdV1Delete(this.http, this.config.rootUrl, { id }));
  }
}

/**
 * Field-level messages from a `VALIDATION_FAILED` response, keyed by the
 * request field name (`startDate`, `targetDays`, ...). Empty for any other
 * error.
 */
export function getGoalFieldErrors(err: unknown): Record<string, string> {
  if (!(err instanceof HttpErrorResponse)) return {};
  const details = (err.error as { error?: { details?: unknown } } | null)?.error?.details;
  if (!details || typeof details !== 'object' || Array.isArray(details)) return {};

  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(details as Record<string, unknown>)) {
    // Service validation sends one string per field; model-state validation sends an array.
    const message = Array.isArray(value) ? value[0] : value;
    // Model-state keys are PascalCase property names; ours are camelCase.
    if (typeof message === 'string') out[key.charAt(0).toLowerCase() + key.slice(1)] = message;
  }
  return out;
}
