import { DestroyRef, inject } from '@angular/core';

import { NotesWeightExtractionStatus } from '../api/generated/models/notes-weight-extraction-status';

/**
 * Client-side support for "weights from workout notes": the API reads the
 * notes of a completed workout in the background and creates exercise logs
 * (`source: NotesDerived`) from any weights it finds. The web app only reads
 * the outcome — see `implementation_plan_readme/05_NOTES_WEIGHT_EXTRACTION.md`.
 */

const KNOWN_STATUSES: ReadonlySet<string> = new Set<NotesWeightExtractionStatus>([
  'None',
  'Pending',
  'Applied',
  'NoWeightsFound',
  'Failed',
]);

/**
 * Narrows a wire value to a known status. Anything unrecognised — including a
 * status the API adds later — reads as `None`, so the UI shows nothing rather
 * than breaking.
 */
export function notesExtractionStatus(value: unknown): NotesWeightExtractionStatus {
  return typeof value === 'string' && KNOWN_STATUSES.has(value)
    ? (value as NotesWeightExtractionStatus)
    : 'None';
}

export function isNotesExtractionPending(item: {
  notesWeightExtractionStatus?: unknown;
}): boolean {
  return notesExtractionStatus(item.notesWeightExtractionStatus) === 'Pending';
}

/** True for a log the server created from the workout notes (read-only). */
export function isNotesDerivedLog(log: { source?: unknown }): boolean {
  return log.source === 'NotesDerived';
}

/** Delays before each re-fetch: 6s, then 12s after that, then 24s after that. */
const REFETCH_DELAYS_MS = [6_000, 12_000, 24_000];

export interface NotesExtractionPoller {
  /**
   * Call after every normal (non-poll) load with whether anything loaded is
   * still `Pending`. Starts the 6/12/24-second re-fetch sequence when it is
   * and none is running; cancels a running one when it is not.
   */
  sync(anyPending: boolean): void;
  /** Stops any scheduled re-fetch, e.g. when a drawer closes. */
  cancel(): void;
}

/**
 * Re-fetches while an extraction is `Pending`. `refetch` must reload the data
 * quietly (no loading skeleton) and resolve to whether anything is still
 * `Pending`. It runs at most three times per sequence; after that the next
 * normal load picks up the result.
 *
 * Must be created in an injection context (e.g. a field initializer): timers
 * are cancelled automatically when the owning component is destroyed.
 */
export function createNotesExtractionPoller(
  refetch: () => Promise<boolean>,
): NotesExtractionPoller {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;
  let active = false;
  // Bumped on cancel so a re-fetch already in flight cannot reschedule.
  let generation = 0;

  const schedule = (): void => {
    const gen = generation;
    timer = setTimeout(async () => {
      timer = null;
      let stillPending: boolean;
      try {
        stillPending = await refetch();
      } catch {
        // A failed re-fetch tells us nothing; use up the attempt and carry on.
        stillPending = true;
      }
      if (gen !== generation) return;
      attempt += 1;
      if (stillPending && attempt < REFETCH_DELAYS_MS.length) schedule();
      else active = false;
    }, REFETCH_DELAYS_MS[attempt]);
  };

  const cancel = (): void => {
    generation += 1;
    active = false;
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  inject(DestroyRef).onDestroy(cancel);

  return {
    sync(anyPending: boolean): void {
      if (!anyPending) {
        cancel();
        return;
      }
      if (active) return;
      active = true;
      attempt = 0;
      schedule();
    },
    cancel,
  };
}
