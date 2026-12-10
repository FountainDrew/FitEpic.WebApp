import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

import { ApiConfiguration } from '../api/generated/api-configuration';
import { apiWebappWeighInsDateV1Delete } from '../api/generated/fn/web-app-weigh-ins/api-webapp-weigh-ins-date-v-1-delete';
import { apiWebappWeighInsDateV1Put } from '../api/generated/fn/web-app-weigh-ins/api-webapp-weigh-ins-date-v-1-put';
import { apiWebappWeighInsV1Get } from '../api/generated/fn/web-app-weigh-ins/api-webapp-weigh-ins-v-1-get';
import { WeighInListResponse } from '../api/generated/models/weigh-in-list-response';
import { WeighInResponse } from '../api/generated/models/weigh-in-response';
import { WeightUnit } from '../api/generated/models/weight-unit';

/**
 * The calling athlete's weigh-ins: one body weight per day. Weights come back
 * in the unit chosen on the athlete's profile. Nothing is cached, because a
 * weigh-in changes the progress of any body-weight goal.
 */
@Injectable({ providedIn: 'root' })
export class WeighInsService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(ApiConfiguration);

  /** Weigh-ins newest first. Both ISO dates are optional and inclusive. */
  async list(from?: string, to?: string): Promise<WeighInListResponse> {
    const res = await firstValueFrom(
      apiWebappWeighInsV1Get(this.http, this.config.rootUrl, { from, to }),
    );
    return res.body;
  }

  /** Records the weight for a date, replacing any weigh-in already on it. */
  async save(date: string, weight: number, unit: WeightUnit): Promise<WeighInResponse> {
    const res = await firstValueFrom(
      apiWebappWeighInsDateV1Put(this.http, this.config.rootUrl, { date, body: { weight, unit } }),
    );
    return res.body;
  }

  async remove(date: string): Promise<void> {
    await firstValueFrom(apiWebappWeighInsDateV1Delete(this.http, this.config.rootUrl, { date }));
  }
}
