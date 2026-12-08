# Programming View — API Requirements

> API contract for the web app's **Programming** page (`/programming`): a horizontally scrolling board with one column per day, a card per scheduled workout, drag-and-drop to move a workout to another day, and an "add workout" action on each day.

**Status:** agreed and implemented 2026-12-07. All questions resolved (§9).
**Requesting surface:** FitEpic.WebApp — `/programming` page.
**Who builds it:** the API and web app changes are planned and built together; see [programming-view-implementation-plan.md](./programming-view-implementation-plan.md).

---

## 1. Summary of changes

The board has two scopes, chosen with a picker in the page header:

- **My schedule** — the signed-in athlete's own scheduled workouts (the same rows the `/schedule` page shows).
- **Gym training groups** — the rows scheduled for one or more training groups in a gym where the caller is Coach, Admin or Owner (the same rows the gym Schedule tab shows).

| # | Change | Section |
|---|---|---|
| 1 | New `canReschedule` flag on scheduled-workout responses | §2 |
| 2 | New `GET /api/webapp/programming/board/v1` — personal range read | §3 |
| 3 | New `PATCH /api/webapp/scheduled-workouts/{id}/date/v1` — move to another day | §4 |
| 4 | New `POST /api/webapp/scheduled-workouts/v1` — schedule an existing workout for yourself | §5 |
| 5 | New `POST /api/webapp/gyms/{gymId}/groups/{groupId}/scheduled-workouts/v1` — schedule an existing workout for a group | §5 |
| 6 | New `FORBIDDEN` value on `WebAppErrorCode` | §4 |

**Not changing:**

- The group-scope read. The existing `GET /api/gyms/{gymId}/groups/{groupId}/scheduled-workouts` is sufficient apart from the new flag (§6).
- Workout creation. The board sends the user to the existing workout editor.
- Ordering within a day. Custom ordering is not required; cards sort pending-first, as on every other surface.
- Anything about `/api/mobile/scheduledworkouts`. Existing web app callers stay on it for now (§8).

No EF model change, so no migration.

---

## 2. `canReschedule` — the API says what can be moved

The API tells the client, per row, whether the caller may move that row to another date. The web app disables dragging when it is `false` and does not work the rule out for itself.

The rule follows the reschedule behaviour that exists today:

| Row | `canReschedule` | Existing behaviour it mirrors |
|---|---|---|
| Personal row, not locked, `Pending` | `true` | The drawer offers Reschedule. |
| Personal row, not locked, `Completed` | `false` | The drawer offers Edit and Unschedule on a completed workout, but not Reschedule. |
| Personal row, locked (programmed by someone else) | `false` | Sync silently keeps the stored date. |
| Group row, caller is Coach / Admin / Owner of the group's gym | `true` | Sync applies the date change; the gym drawer offers Reschedule whether or not athletes have logged results, and their results stay attached. |
| Group row, caller is an athlete member | `false` | Sync ignores the date change. |

One point is stricter than the code today: the sync endpoint itself will accept a date change on a completed personal row; only the web app's drawer withholds it. The new move endpoint (§4) enforces the table above, so the flag and the endpoint always agree.

**Where it appears.**

- `DashboardWorkoutCardResponse.canReschedule` (`bool`), populated on **every** endpoint that returns cards — dashboard, schedule calendar, schedule list and the new board — so the field never carries a misleading default. `isLocked` is unchanged and keeps its current meaning.
- `ScheduledWorkoutResponse.canReschedule` (`bool?`), projected only by the group oversight endpoint, in the same way as `loggedCount` and `groupSize`. That endpoint is Coach-and-above only, so the value is `true` on every row it returns today; it is `null` on the mobile endpoints, which do not project it.

---

## 3. `GET /api/webapp/programming/board/v1` — personal range read

New `WebAppProgrammingController`, route prefix `api/webapp/programming`, tag `WebApp - Programming`, extending `WebAppControllerBase`.

**Purpose.** Return every workout on the caller's personal schedule between two dates, in one round-trip.

**Why the existing schedule endpoints don't fit.** `GET /api/webapp/schedule/calendar/v1` is addressed by `year` + `month` and returns a fixed 42-day grid; `GET /api/webapp/schedule/list/v1` is cursor-paged around today. The board shows an arbitrary sliding window of days and extends it in either direction as the user scrolls.

**Query parameters.**

| Name | Type | Required | Notes |
|---|---|---|---|
| `from` | `YYYY-MM-DD` | yes | Inclusive, in the athlete's local timezone. |
| `to` | `YYYY-MM-DD` | yes | Inclusive. Must be `>= from`. |

The span is capped at **62 days**; a longer span, a missing date or `to < from` returns `VALIDATION_FAILED`. The web app requests 28 days initially and 14 at a time after that.

**Row selection.** Identical to the calendar endpoint's `workouts` array for the same dates, using the same repository query (`IWebAppScheduleRepository.GetScheduleRangeAsync`): the caller's own rows plus rows for groups they belong to, `Pending` and `Completed` only, no soft-deleted rows. Same ordering: date, then pending before completed, then name.

**Response.** `200 OK`:

```jsonc
{
  "from": "2026-12-01",
  "to": "2026-12-28",
  "today": "2026-12-07",          // athlete-local, as on the calendar response
  "workouts": [ /* DashboardWorkoutCardResponse[], each with canReschedule */ ]
}
```

An empty range returns `200` with `"workouts": []`.

**Errors** (standard `WebAppErrorEnvelope`): `UNAUTHENTICATED`, `VALIDATION_FAILED`, `PROFILE_NOT_FOUND`, `PROFILE_TIMEZONE_REQUIRED`.

---

## 4. `PATCH /api/webapp/scheduled-workouts/{id}/date/v1` — move to another day

New `WebAppScheduledWorkoutsController`, route prefix `api/webapp/scheduled-workouts`, tag `WebApp - Scheduled Workouts`.

**Purpose.** Change a scheduled workout's date and nothing else. This is what a drag-and-drop between two day columns calls.

**Why not the sync endpoint.** Today the web app reschedules by fetching the full row from `/api/mobile/scheduledworkouts`, then posting it back to the sync endpoint with a new date. That is two requests, depends on the mobile surface, and is last-write-wins on the whole row: the client has to echo `scoreType` and `status` back or they are wiped. A drag should not be able to clobber fields it never touched.

**Request body.**

```jsonc
{ "scheduledDate": "2026-12-09" }
```

**Behaviour.**

- Sets `ScheduledDate` and stamps `UpdatedAt` with server time. Nothing else changes; results, logs, score, notes and status are untouched. Mobile clients pick the change up on their next delta pull through `UpdatedAt`.
- Applies to personal rows and group rows. For a group row the date changes for the whole group, as it does when a coach reschedules today.
- A move to the date the row already has returns `200` and writes nothing.
- There is no last-write-wins check: the request carries no client timestamp and the server's write is always the newest.

**Authorization.** Exactly the `canReschedule` rule in §2. The endpoint refuses any row for which the flag would be `false`.

**Response.** `200 OK` with `{ "id": "...", "scheduledDate": "2026-12-09" }`.

**Errors.**

| Status | `error.code` | When |
|---|---|---|
| 401 | `UNAUTHENTICATED` | |
| 400 | `VALIDATION_FAILED` | Missing or malformed date. |
| 404 | `NOT_FOUND` | No such row, soft-deleted, or not visible to the caller. A personal row is visible to its athlete; a group row to the gym's staff and the group's members. |
| 403 | `FORBIDDEN` *(new)* | The caller can see the row but `canReschedule` is `false`. |

The web app prevents the `FORBIDDEN` case in the UI using the flag. The code exists as a server-side guard for stale pages (for example, the workout was completed on a phone after the board loaded). `FORBIDDEN` is a new, additive `WebAppErrorCode` value.

---

## 5. Scheduling an existing workout

These put a workout that already exists (picked from the personal or gym library) onto a date. They are the "Pick from library" half of the board's add action. The "Create a workout" half goes through the workout editor.

There are two routes because the two scopes return different card shapes.

### 5.1 `POST /api/webapp/scheduled-workouts/v1` — for yourself

**Request body.**

```jsonc
{
  "workoutId": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  "scheduledDate": "2026-12-09"
}
```

**Behaviour.** Creates one row exactly as a personal insert through sync does today: `AthleteId` = caller, `Status = Pending`, `ProgrammedByAthleteId = null`, `IsLocked = false`. `ScoreType` is copied from the workout. The server generates the id.

**Authorization.** The workout must exist, not be deleted or archived, and be one the caller may schedule: a workout they authored, or one in the library of a gym they are Coach, Admin or Owner of. Anything else is `NOT_FOUND`, so the endpoint can't be used to probe for other athletes' workout ids.

**Response.** `201 Created` with the new row as a full `DashboardWorkoutCardResponse`, so the board inserts the card without re-fetching.

**Errors.** `UNAUTHENTICATED`, `VALIDATION_FAILED`, `NOT_FOUND` (workout).

### 5.2 `POST /api/webapp/gyms/{gymId}/groups/{groupId}/scheduled-workouts/v1` — for a training group

Added to the same controller under an absolute route.

**Request body.** Same as §5.1.

**Behaviour.** Creates one group row exactly as a coach's insert through sync does today: `TrainingGroupId` = `groupId`, `Status = Pending`, `ProgrammedByAthleteId` = caller, `IsLocked = true`.

**Authorization.** The group must exist, be live and belong to `gymId` (otherwise `NOT_FOUND`, as on the oversight read). The caller must be Coach, Admin or Owner of the gym (otherwise `FORBIDDEN`). The workout must pass the §5.1 rule and, if it belongs to a gym library, it must be this gym's (otherwise `NOT_FOUND`).

**Response.** `201 Created` with the new row as a `ScheduledWorkoutResponse`, including `loggedCount` (0), `groupSize` and `canReschedule` (`true`), matching what the oversight read returns.

**Errors.** `UNAUTHENTICATED`, `VALIDATION_FAILED`, `NOT_FOUND` (group or workout), `FORBIDDEN`.

---

## 6. Group scope read — existing endpoint

For the gym-group scope the board calls the existing `GET /api/gyms/{gymId}/groups/{groupId}/scheduled-workouts?from&to&pageSize=500`, once per selected group, as the gym Schedule tab does. The only change is the added `canReschedule` field (§2).

Verified in the API source (`TrainingGroupsController`, `ScheduledWorkoutService`):

- `from` and `to` are optional, inclusive `DateOnly` bounds with no restriction on the span. Any range works.
- `pageSize` defaults to 100 and is capped at 500. The web app passes 500 and does not page; this is the agreed starting point.

---

## 7. Web app side

- New `ProgrammingService` wraps the endpoints above.
- A card is draggable only when `canReschedule` is `true`. The web app does not look at `isLocked` or `status` to decide.
- Drag-and-drop moves the card immediately, calls §4, and moves it back with a message on any error.
- "Create a workout" navigates to the existing editor with `scheduleDate` (and `gymId` / `scheduleGroupId` in the group scope). The editor's post-save scheduling still uses the sync endpoint; see §8.

---

## 8. Follow-up, not part of this work

Once §4 and §5 exist, the web app's remaining scheduled-workout writes can move off `/api/mobile/scheduledworkouts/sync`: the Reschedule actions in both drawers, the Schedule page's "Pick from library", and the editor's post-save auto-schedule. Unschedule would need a `DELETE /api/webapp/scheduled-workouts/{id}/v1`.

---

## 9. Questions and resolutions

All resolved on 2026-12-07.

- **Q1 — Range cap on the board read.** 62 days is fine. (§3)
- **Q2 — `FORBIDDEN` or `NOT_FOUND`.** The API returns whether a workout can be moved by the caller and the UI prevents the move: the `canReschedule` flag (§2). `FORBIDDEN` is still added, but only as the server-side guard behind the flag (§4).
- **Q3 — Moving completed workouts.** Follow the existing reschedule functionality. From the code: a completed personal workout is not offered Reschedule, so it is not movable; a group row is movable by a coach regardless of logged results. (§2)
- **Q4 — Response shape when scheduling.** The API returns the full card. Because the two scopes use different card shapes, this is two routes. (§5)
- **Q5 — Group endpoint date range.** Any `from` / `to` range is accepted; verified in the source. (§6)
- **Q6 — Group endpoint page size.** 500 is the starting point. (§6)
- **Q7 — Build ahead of the API.** Not needed. API and web app are built in tandem, slice by slice, so the board never calls the mobile endpoints.
- **Q8 — Completed workouts draggable.** Same answer as Q3: driven by `canReschedule`.
- **Q9 — Order within a day.** Custom ordering is not required.
