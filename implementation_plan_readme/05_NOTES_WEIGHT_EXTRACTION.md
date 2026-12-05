# Weights from Workout Notes — Web App Requirements

**Status:** The API side was implemented on 2026-12-05 and is awaiting live verification and deployment. Field names below match the API code. Regenerate the API client from `swagger.json` once the API team confirms it is published.

**API documents (in the FitEpic.Api repo):**
- `docs/notes-weight-extraction-discussion.md` — the agreed decisions for all three teams.
- `docs/notes-weight-extraction-plan.md` — the API implementation plan.

## 1. What is changing

Some workouts are written in a rounds format with no per-exercise weight:

```
4 Rounds
10 DB Bench Press
15 Sit-Ups
10 BB Hang Power Snatches
10 Goblet Squats
```

Athletes, and coaches logging for them, type the weights used into the completed workout's notes, for example `50 lb db, 95 lb snatch, 40 lb squa`. Until now those weights counted for nothing.

The API now reads the notes of a completed workout, works out the weight lifted per exercise, and creates exercise logs from it. Those logs count in the weekly and monthly "weight lifted" stats. For the example above the API creates:

| Exercise | Logs created | Why |
|---|---|---|
| DB Bench Press | 4 logs, 10 reps at 100 lb | Two 50 lb dumbbells |
| BB Hang Power Snatches | 4 logs, 10 reps at 95 lb | |
| Goblet Squats | 4 logs, 10 reps at 40 lb | One dumbbell |
| Sit-Ups | none | No weight in the notes |

Nobody is asked to confirm. A wrong result is corrected by editing the notes.

The work happens on the server after the save, and usually takes a few seconds. The web app's job is to read three new fields, re-fetch shortly after seeing a workout that is still being processed, and show the result.

## 2. How it behaves

1. A completed workout with notes is saved. On the web this is the coach-on-behalf result write; athletes save from the mobile app.
2. If the notes contain a weight-like number, the workout's `notesWeightExtractionStatus` becomes `Pending`.
3. The API calls the LLM in the background.
4. When it finishes, the API creates the logs, sets the status to `Applied`, stores an explanation, and updates the row's `updatedAt`.
5. The next read returns the new status, explanation and logs together.

Things the API does on its own, which the web app can rely on:

- **Editing the notes** re-runs extraction. The old notes-derived logs stay until the new result replaces them.
- **Removing the weights from the notes, or un-completing the workout,** removes the notes-derived logs in that same save and sets the status to `None`.
- **Entering a weight for an exercise** re-runs extraction, and that exercise's notes-derived logs are removed when the re-run finishes.
- **Saves that change nothing relevant** (notes, score, workout and entered weights all unchanged) do not re-run extraction.
- **AMRAP workouts are excluded.** Their status is always `None`.
- **No backfill.** A workout completed before this ships has status `None` until it is next saved.
- **No stats changes are needed.** `weekly-stats/v1` and `monthly-stats/v1` already sum weight × reps over logs, so they include the new logs once extraction finishes.

## 3. Contract changes

All enum values are strings. All three fields are read-only: the API ignores them in requests, and no request model has them.

### 3.1 New fields

| Field | Type |
|---|---|
| `notesWeightExtractionStatus` | `None` \| `Pending` \| `Applied` \| `NoWeightsFound` \| `Failed`. Never null. |
| `notesWeightExtractionExplanation` | string, nullable. Null unless the status is `Applied`. |
| `source` (on an exercise log) | `Manual` \| `NotesDerived`. Never null. |

### 3.2 Where they appear

| Endpoint | Status and explanation | Log `source` |
|---|---|---|
| `GET /api/webapp/dashboards/workouts/v1` | On each workout card | On each entry in `exercises[].logs` |
| `GET /api/webapp/schedule/list/v1` | On each workout card | On each entry in `exercises[].logs` |
| `GET /api/gyms/{gymId}/groups/{groupId}/scheduled-workouts/{scheduledWorkoutId}/results` | On each athlete's `result` | On each entry in `result.exerciseLogs` |
| `POST /api/gyms/{gymId}/groups/{groupId}/scheduled-workouts/{scheduledWorkoutId}/results` | On the response | On each entry in `exerciseLogs` |
| `GET /api/gyms/{gymId}/athletes/{athleteId}/scheduled-workouts` | On each scheduled workout (the target athlete's own result) | On each entry in `exerciseLogs` |
| `GET /api/gyms/{gymId}/groups/{groupId}/scheduled-workouts` | Present, always `None` and null: this view shows the template, not any athlete's result | Not applicable |

Any other endpoint that returns the workout card shape carries the same fields.

On a workout card, the status and explanation describe the signed-in athlete's own completion of that workout. Cards only carry logs when the workout is completed, as today.

### 3.3 Status values

| Status | Meaning | What the user sees |
|---|---|---|
| `None` | Nothing to process: no notes, no weight-like number, not completed, or an AMRAP | Nothing |
| `Pending` | Extraction is queued or running | "Calculating weight from notes…" |
| `Applied` | Notes-derived logs were created | "Weight counted from notes", plus an icon that opens the explanation |
| `NoWeightsFound` | The LLM ran but matched no weight to an exercise | Nothing |
| `Failed` | The LLM call failed after three attempts | Nothing |

### 3.4 Examples

Coach-on-behalf write response, immediately after the save:

```json
{
  "id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  "status": "Completed",
  "notes": "50 lb db, 95 lb snatch, 40 lb squa",
  "notesWeightExtractionStatus": "Pending",
  "notesWeightExtractionExplanation": null,
  "exerciseLogs": []
}
```

The same athlete's `result` from the results `GET` a few seconds later:

```json
{
  "id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  "status": "Completed",
  "notes": "50 lb db, 95 lb snatch, 40 lb squa",
  "notesWeightExtractionStatus": "Applied",
  "notesWeightExtractionExplanation": "You used 50 lb dumbbells for the bench press, counted as 100 lb per rep because it takes two. The hang power snatches were counted at 95 lb and the goblet squats at 40 lb, each for 4 rounds of 10.",
  "exerciseLogs": [
    {
      "id": "9b2e7c1a-0d4f-4a57-8f0e-2f6f3c1d5a10",
      "workoutExerciseId": "a87ff679-a2f3-4e61-8eb5-59fd2b8b45e5",
      "exerciseName": "DB Bench Press",
      "actualReps": "10",
      "actualWeightLbs": 100.0,
      "roundNumber": 1,
      "setNumber": null,
      "orderIndex": 0,
      "source": "NotesDerived",
      "isDeleted": false
    }
  ]
}
```

A log on a dashboard or schedule card:

```json
{ "setNumber": null, "roundNumber": 1, "summary": "10 @ 100 lbs", "notes": null, "source": "NotesDerived" }
```

### 3.5 Shape of a notes-derived log

A notes-derived log uses the existing log shape. Nothing new is needed to render it apart from `source`.

- `actualWeightLbs` is the total weight per rep, already doubled when the exercise uses two implements.
- `actualReps` is a whole number as a string, for example `"10"`.
- One log per round, with `roundNumber` 1, 2, 3 and so on. Straight-sets workouts use `setNumber` instead and leave `roundNumber` null.
- `workoutExerciseId` is always set, so the log groups under its exercise like any other.

### 3.6 Rules the API enforces

- **Notes-derived logs are owned by the server.** Any change a request sends to one is ignored, including `isDeleted: true`.
- **Omitting them is safe.** The on-behalf write soft-deletes entered logs that the payload leaves out. Notes-derived logs are exempt, so the payload may include them or leave them out with the same result.
- **Logs created from a payload are always `Manual`.**
- **Removed logs can appear in the write response.** The on-behalf `POST` response includes soft-deleted logs with `isDeleted: true`, as it does today. Filter them out before rendering. The results `GET` and the workout cards return live logs only.

## 4. Requirements

### Data

- [ ] **W1.** Regenerate the API client from the updated `swagger.json` to pick up the three new fields.
- [ ] **W2.** Never send the three fields in a request.
- [ ] **W3.** Treat an unrecognised status value as `None`, so a status added later does not break the page.

### Where extraction starts on the web

- [ ] **W4.** The web app's only save that can start extraction is the coach-on-behalf result write (`POST /api/gyms/{gymId}/groups/{groupId}/scheduled-workouts/{scheduledWorkoutId}/results`). Read `notesWeightExtractionStatus` from its response.

### Refresh

- [ ] **W5.** When that response reports `Pending`, re-fetch the affected result 6 seconds later, then 12 seconds after that, then 24 seconds after that. Stop as soon as the status is no longer `Pending`.
- [ ] **W6.** After the third attempt, stop. The next normal load of the page shows the result.
- [ ] **W7.** A workout saved from mobile may still be `Pending` when a web page loads. If any loaded completed workout or result is `Pending`, apply the same 6, 12 and 24 second re-fetch. This covers the dashboard, the schedule and the coach results drawer.
- [ ] **W8.** When a re-fetch shows a status change to `Applied` for the signed-in athlete's own workout, also refresh the "weight lifted" figures on screen (`weekly-stats/v1` and `monthly-stats/v1`), because the totals have changed.
- [ ] **W9.** Cancel pending re-fetch timers when the user leaves the page or closes the drawer.

### Display

- [ ] **W10.** While the status is `Pending`, show "Calculating weight from notes…" on the completed workout or result.
- [ ] **W11.** When the status is `Applied`, show "Weight counted from notes" and an icon. Clicking the icon shows `notesWeightExtractionExplanation`. Show the icon only when the explanation is present.
- [ ] **W12.** Show nothing for `None`, `NoWeightsFound` and `Failed`.
- [ ] **W13.** Wherever exercise logs are listed (dashboard cards, schedule view, coach results drawer), show logs with `source: NotesDerived` as distinct from entered logs, for example with a "from notes" label.

### Editing

- [ ] **W14.** Notes-derived logs are read-only in the coach results drawer. Do not offer edit or delete on them.
- [ ] **W15.** When a coach saves a result, the payload may include or omit notes-derived logs; the API keeps them either way. To change them, the coach edits the notes or enters a weight for that exercise.
- [ ] **W16.** When a coach enters a weight for an exercise that has notes-derived logs, the API removes that exercise's notes-derived logs a few seconds after the save. The save response reports `Pending`, so the re-fetch in W5 picks up the removal. Until then both sets are returned; hide that exercise's notes-derived logs in the drawer so the weight is not shown twice.

## 5. Test scenarios

Use a group-scheduled rounds workout with no per-exercise weights, such as the example in section 1.

- [ ] As a coach, log a completed result for an athlete with notes `50 lb db, 95 lb snatch, 40 lb squa`. The response reports `Pending`, the "Calculating…" text shows, and within the re-fetch window the result becomes `Applied` with 12 notes-derived logs and an explanation.
- [ ] Edit the notes to change a weight and save. The status returns to `Pending`, then `Applied`; the old logs are replaced, with no duplicates.
- [ ] Clear the notes and save. The status becomes `None` in the save response, and the notes-derived logs come back with `isDeleted: true`.
- [ ] Set the result back to not completed. The status becomes `None` and the notes-derived logs come back with `isDeleted: true`.
- [ ] Save a result with notes that hold only a time, such as `finished in 12:30`. The status stays `None` and nothing is shown.
- [ ] Enter a weight for one exercise of an `Applied` result. That exercise's notes-derived logs are removed; the others remain.
- [ ] Save an `Applied` result again without touching the notes. The status stays `Applied` and no re-fetch starts.
- [ ] As the athlete, open the dashboard and the schedule after extraction has finished. The card shows "Weight counted from notes", the logs are labelled as from notes, and the weekly and monthly "weight lifted" figures include them.
- [ ] Complete a workout with weights in the notes from the mobile app, then load the dashboard straight away. The card shows "Calculating…", then updates without a manual reload, and the stats refresh.
- [ ] Open the per-group schedule view for a workout whose athletes have `Applied` results. The template row shows nothing for extraction.

## 6. Not in this version

- AMRAP workouts.
- A confirmation step before weights are applied.
- Push notifications when extraction finishes.
- Multiplying entered weights for two-implement exercises. The total weight lifted is entered directly.
- A backfill of workouts completed before this ships.
