import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

import { ApiConfiguration } from '../api/generated/api-configuration';
import { apiWebappMealCheckInsDateV1Delete } from '../api/generated/fn/web-app-meal-check-ins/api-webapp-meal-check-ins-date-v-1-delete';
import { apiWebappMealCheckInsDateV1Put } from '../api/generated/fn/web-app-meal-check-ins/api-webapp-meal-check-ins-date-v-1-put';
import { apiWebappMealCheckInsV1Get } from '../api/generated/fn/web-app-meal-check-ins/api-webapp-meal-check-ins-v-1-get';
import { MealCheckInListResponse } from '../api/generated/models/meal-check-in-list-response';

/**
 * The calling athlete's meal check-ins: the days they recorded that they
 * logged their meals. Nothing is cached, because a check-in changes the
 * progress of any meal goal.
 */
@Injectable({ providedIn: 'root' })
export class MealCheckInsService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(ApiConfiguration);

  /**
   * Check-in dates in a range of ISO dates. With no range, the dates that can
   * still be changed: today and the 7 days before it.
   */
  async list(from?: string, to?: string): Promise<MealCheckInListResponse> {
    const res = await firstValueFrom(
      apiWebappMealCheckInsV1Get(this.http, this.config.rootUrl, { from, to }),
    );
    return res.body;
  }

  /** Checks in for a date. Repeating it changes nothing. */
  async checkIn(date: string): Promise<void> {
    await firstValueFrom(
      apiWebappMealCheckInsDateV1Put(this.http, this.config.rootUrl, { date }),
    );
  }

  /** Undoes the check-in for a date. Harmless when there is none. */
  async undo(date: string): Promise<void> {
    await firstValueFrom(
      apiWebappMealCheckInsDateV1Delete(this.http, this.config.rootUrl, { date }),
    );
  }
}
