import { Router } from '@angular/router';

import { getWebAppErrorCode } from '../../core/api/error-code';
import { ProfileService } from '../../core/profile/profile.service';

/**
 * Goals are evaluated against "today" in the athlete's profile timezone, so
 * the API refuses goal requests until one is set. When `err` is that refusal,
 * tries to set the timezone from the browser. Resolves to `retry` when that
 * worked and the caller should repeat the request, `redirected` when the
 * athlete has been sent to settings to choose one, and `other` when the error
 * was something else and is the caller's to report.
 */
export async function recoverGoalTimezone(
  err: unknown,
  profileService: ProfileService,
  router: Router,
  returnUrl: string,
): Promise<'retry' | 'redirected' | 'other'> {
  if (getWebAppErrorCode(err) !== 'PROFILE_TIMEZONE_REQUIRED') return 'other';
  try {
    const profile = await profileService.ensureTimezone();
    if (profile.timezone) return 'retry';
  } catch {
    // fall through to routing
  }
  await router.navigate(['/settings'], {
    queryParams: { reason: 'timezone-required', returnUrl },
  });
  return 'redirected';
}
