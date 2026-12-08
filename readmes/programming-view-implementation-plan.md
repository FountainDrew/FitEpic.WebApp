# Programming View — Implementation Plan (API + Web App)

**Date:** 2026-12-07
**Status:** v3 — Phases 1–6 implemented in both repos on 2026-12-07. Both build; API tests pass. Not yet exercised in a browser: the manual QA matrix in Phase 6 is the remaining item.
**Audience:** whoever builds it. One plan covers both repos, FitEpic.Api and FitEpic.WebApp, because the work is done together.
**Companion doc:** [programming-view-api-requirements.md](./programming-view-api-requirements.md) — the API contract and resolved questions.

---

## 1. Goal

A **Programming** page at `/programming`, reachable from the main navigation:

- A horizontally scrolling board with one column per day.
- Each scheduled workout appears as a card in its day's column.
- Cards can be dragged from one day to another.
- Each day has an "add workout" action that follows the standard flow: create a new workout in the editor, or pick one from the library.

## 2. Decisions

- **Scope:** one board with a scope picker — "My schedule" plus the training groups of any gym where the user is Coach, Admin or Owner. Personal ships first; gym groups are a later phase on the same board.
- **What can be dragged is decided by the API.** Each row carries `canReschedule`; the web app disables dragging when it is `false`. The rule mirrors today's reschedule behaviour (contract §2): pending personal workouts and group rows you coach can move; completed personal workouts, workouts someone else programmed for you, and group rows you only belong to cannot.
- **Order within a day is not saved.** Cards sort pending-first, as elsewhere.
- **API and web app are built in tandem**, slice by slice. The board never calls `/api/mobile/...`.

## 3. What is reused

**Web app**

| Need | Existing piece |
|---|---|
| Create a workout for a date | Workout editor, `/workouts/new?scheduleDate=…&returnUrl=…` (plus `gymId`, `scheduleGroupId` for groups) — [workout-editor-page.ts](../fitepic-web-app/src/app/features/workouts/workout-editor-page.ts) |
| Create / pick choice | [dashboard-schedule-dialog.ts](../fitepic-web-app/src/app/features/dashboard/dashboard-schedule-dialog.ts) and `WorkoutLibraryDrawer` / `GymWorkoutLibraryDrawer` |
| Personal card and drawer | `WorkoutCard`, `WorkoutDrawer`, `WorkoutDrawerService` |
| Group card and drawer | `GymScheduleCard`, `GymScheduleDrawer`, `GymScheduleDrawerService` |
| Drag and drop | `@angular/cdk/drag-drop` (already used in the editor) |
| Edge loading | The `IntersectionObserver` sentinel pattern in [schedule-page.ts](../fitepic-web-app/src/app/features/schedule/schedule-page.ts) |
| Loading state | `.skeleton` from `styles.scss` |

**API**

| Need | Existing piece |
|---|---|
| Personal range query | `IWebAppScheduleRepository.GetScheduleRangeAsync` (used by the calendar endpoint) |
| Card building | `DashboardCardBuilder`, `WebAppCardResponseMapper` |
| Timezone and "today" | `WebAppTimezoneResolver` |
| Group read with counters | `ScheduledWorkoutService` group oversight read (`GetByGroupAsync` + `LoggedCount` / `GroupSize` projection) |
| Coach check | `CallerIsCoachOrAboveAsync` in `ScheduledWorkoutService` |
| Error envelope | `WebAppApiException`, `WebAppExceptionFilter`, `WebAppControllerBase` |

## 4. New files

**FitEpic.Api**

```
FitEpic.Api/Controllers/WebApp/WebAppProgrammingController.cs        board read
FitEpic.Api/Controllers/WebApp/WebAppScheduledWorkoutsController.cs  move + two schedule routes
FitEpic.Api/Models/WebApp/Request/   RescheduleScheduledWorkoutRequest, ScheduleWorkoutRequest
FitEpic.Api/Models/WebApp/Response/  ProgrammingBoardResponse, RescheduleScheduledWorkoutResponse
FitEpic.Services/WebApp/WebAppProgrammingService.cs                  board read, move, schedule
FitEpic.Services/WebApp/RescheduleRules.cs                           the canReschedule rule, one place
FitEpic.Services/Abstractions/Services/WebApp/IWebAppProgrammingService.cs
FitEpic.Api.ServiceModels/WebApp/ProgrammingBoardResult.cs
FitEpic.Api.Tests/WebApp/RescheduleRulesTests.cs, WebAppProgrammingServiceTests.cs
```

**FitEpic.WebApp**

```
src/app/features/programming/
  programming-page.ts / .html / .scss       route component: header, scope picker, board
  programming.service.ts                    wraps board read, move and schedule endpoints
  day-column/day-column.ts / .html / .scss  one day: header, add button, drop list, cards
  date-utils.ts                             ISO date add / range / label helpers
```

`startOfWeekIso` / `addDaysIso` in [schedule-tab.ts](../fitepic-web-app/src/app/features/gyms/tabs/schedule-tab.ts) move into `date-utils.ts` and the tab imports them.

## 5. Phases

Each phase ends with both repos building and the API tests passing. API work in a phase comes first, then `npm run gen:api` (committed on its own), then the web work.

### Phase 1 — `canReschedule` flag and the web shell

**API**
- [x] `RescheduleRules.CanReschedule(...)` implementing the table in contract §2, with unit tests for all five rows.
- [x] `DashboardScheduledWorkoutRaw`: add the row's `TrainingGroupId` and the group's `GymId`; project them in `WebAppDashboardRepository` and the schedule repository queries.
- [x] `DashboardWorkoutCard` / `DashboardWorkoutCardResponse`: add `CanReschedule`. Populate it in the dashboard, calendar and list services: load the caller's Coach-and-above gym ids once per request, then apply the rule per row.
- [x] `ScheduledWorkout` / `ScheduledWorkoutResponse`: add nullable `CanReschedule`, set to `true` by the group oversight read only.
- [x] `WebAppErrorCode`: add `FORBIDDEN`.
- [x] Swagger comments on the new fields. Extend `DashboardCardBuilderTests` and `WebAppScheduleServiceTests`.

**Web**
- [x] Regenerate the client.
- [x] Add the `/programming` route in [app.routes.ts](../fitepic-web-app/src/app/app.routes.ts).
- [x] Add `{ label: 'Programming', icon: 'view_week', route: '/programming' }` after Schedule in [nav-items.ts](../fitepic-web-app/src/app/layout/admin-shell/nav-items.ts).
- [x] Empty `ProgrammingPage` with the page header.

### Phase 2 — Personal board, read-only

**API**
- [x] `IWebAppProgrammingService.GetBoardAsync(athleteId, from, to)`: validate the range (required, `to >= from`, at most 62 days), resolve timezone and today, call `GetScheduleRangeAsync`, order and build cards as the calendar does.
- [x] `WebAppProgrammingController` with `GET board/v1`; register the service in `Program.cs`.
- [x] Tests: range validation, ordering, `today`, empty range.

**Web**
- [x] Regenerate the client; `ProgrammingService.loadBoard(from, to)`.
- [x] Horizontal scroll container; fixed-width day columns; sticky column header with weekday and date; today highlighted.
- [x] Initial window: 7 days back, 21 forward, scrolled so today is at the left edge. "Today" button in the header.
- [x] Load 14 more days when either edge sentinel comes into view. When prepending, add the new columns' width to `scrollLeft` so the view does not jump.
- [x] Render `WorkoutCard` per workout; click opens `WorkoutDrawer`; reload the affected range on `actionCompleted`.
- [x] Skeleton columns while loading; error state with retry; timezone-required handling as on the Schedule page.
- [x] Notes-extraction poller, as on the Schedule page.

### Phase 3 — Drag between days

**API**
- [x] `IWebAppProgrammingService.RescheduleAsync(id, date, athleteId)`:
  - load the row; missing, deleted or not visible to the caller → `NOT_FOUND`;
  - apply `RescheduleRules`; not allowed → `FORBIDDEN` (403);
  - same date → return without writing;
  - otherwise set `ScheduledDate` and `UpdatedAt` on the tracked row and save, following the repo's in-place update pattern.
- [x] `WebAppScheduledWorkoutsController` with `PATCH {id}/date/v1`.
- [x] Tests: each row of the rule table, not found, no-op, and that no other field changes.

**Web**
- [x] Regenerate the client; `ProgrammingService.move(id, date)`.
- [x] `cdkDropListGroup` on the board; each column body is a `cdkDropList`; the scroll container is `cdkScrollable` so the board auto-scrolls during a drag.
- [x] `cdkDragDisabled` when `canReschedule` is false, with a lock icon and tooltip.
- [x] On drop in a different column: move the card in local state, call `move`, and on failure move it back and show a snackbar.
- [x] Drop within the same column is a no-op.
- [x] Keyboard path: the drawer's existing Reschedule action.

### Phase 4 — Add a workout to a day

**API**
- [x] `IWebAppProgrammingService.ScheduleForSelfAsync(workoutId, date, athleteId)`: validate the workout is live and visible to the caller; insert the row with the same field values a personal sync insert produces; return the built card.
- [x] `POST /api/webapp/scheduled-workouts/v1` returning `201` with `DashboardWorkoutCardResponse`.
- [x] Tests: happy path, unknown or archived workout, another athlete's workout.

**Web**
- [x] Regenerate the client; `ProgrammingService.schedule(workoutId, date)`.
- [x] "+" button in each column header and in the empty-column state, opening a menu: Create a workout / Pick from library.
- [x] Create → `/workouts/new?scheduleDate={date}&returnUrl=/programming?date={date}`.
- [x] Pick → `WorkoutLibraryDrawer` → `schedule` → insert the returned card.
- [x] Keep `date` (and later `scope`) in the page's query params and scroll to it on load, so returning from the editor lands on the same day.

### Phase 5 — Gym group scope

**API**
- [x] `IWebAppProgrammingService.ScheduleForGroupAsync(gymId, groupId, workoutId, date, athleteId)`: group must be live and in the gym (`NOT_FOUND`); caller Coach-and-above (`FORBIDDEN`); insert with the same field values a coach's sync insert produces; return the row with `LoggedCount`, `GroupSize`, `CanReschedule`.
- [x] `POST /api/webapp/gyms/{gymId}/groups/{groupId}/scheduled-workouts/v1` returning `201` with `ScheduledWorkoutResponse`.
- [x] Tests: happy path, athlete caller, group in another gym.
- [x] No change to the group read beyond the Phase 1 flag.

**Web**
- [x] Regenerate the client.
- [x] Scope picker in the header: "My schedule", then a gym select and training-group multi-select. Gyms are listed only when the role is Coach, Admin or Owner; the picker is hidden when there are none.
- [x] Load via the existing per-group endpoint with `pageSize=500`, one request per selected group.
- [x] Move the row-building logic (`visibleRows`, name lookups) out of [schedule-tab.ts](../fitepic-web-app/src/app/features/gyms/tabs/schedule-tab.ts) into a shared helper used by both the tab and the board.
- [x] Render `GymScheduleCard`; click opens `GymScheduleDrawer`.
- [x] Drag-move through the same `move` call.
- [x] Add: Create passes `gymId` and `scheduleGroupId`; Pick uses `GymWorkoutLibraryDrawer` and the group schedule route. With several groups selected, ask which group(s) first, as the gym tab does.

### Phase 6 — Polish and QA
- [x] Column width on narrow viewports; empty states; focus order and aria labels on columns and cards.
- [ ] Manual QA matrix (not yet run — needs a browser session against a running API):
  - [ ] Drag a pending personal card to another day; reload and confirm it stayed.
  - [ ] Completed card, coach-programmed card and a group card (as an athlete) cannot be dragged.
  - [ ] Complete a workout elsewhere, then drag its stale card → card returns, message shown.
  - [ ] Move fails (offline) → card returns, message shown.
  - [ ] Add via Create → save → back on the same day with the new card.
  - [ ] Add via Pick → card appears without a full reload.
  - [ ] Scroll far past and far future; no jump when earlier days load.
  - [ ] Switch scope to a gym group; drag, add via Create, add via Pick.
  - [ ] User with no coach role sees no scope picker.
  - [ ] A moved or added workout shows up on the phone after its next sync.

## 6. Out of scope

- Reordering cards within a day.
- Copying a workout or a whole week to other days.
- Dragging a workout from the library directly onto a day.
- Unscheduling from the board (stays in the drawers).
- Moving the web app's existing reschedule, unschedule and auto-schedule calls off the mobile sync endpoint (contract §8).

## 7. Change log

- **2026-12-07 — v1.** Web-only plan with an API hand-off.
- **2026-12-07 — v2.** Questions resolved; API work folded into the same plan and built in tandem. Draggability moved to an API-supplied `canReschedule` flag.
- **2026-12-07 — v3.** Phases 1–6 implemented. Differences from the plan as written:
  - The API service is split in two: `WebAppProgrammingService` (board read) and `WebAppScheduledWorkoutService` (move and both schedule routes), each behind its own narrow repository interface so they can be unit-tested with small fakes. `IWebAppScheduledWorkoutRepository` / `WebAppScheduledWorkoutRepository` are new.
  - `canReschedule` is computed from three facts the dashboard repository now projects per row (`IsGroupRow`, `CallerIsGroupGymStaff`, `IsDeleted`), not from a gym-id list loaded in the services. No service constructor changed.
  - Date helpers live in `src/app/core/dates/iso-date.ts` (not `features/programming/date-utils.ts`) because the gym Schedule tab uses them too. They format local calendar fields; the tab's old helpers went through `toISOString()` and could land on the wrong day in timezones ahead of UTC.
  - The shared gym row-building is `src/app/features/gyms/gym-schedule-data.ts`; the board's scope-neutral item is `features/programming/board-item.ts`.
  - With one training group selected, a day's add button offers Create / Pick directly; with several (or none) it opens the gym's existing start dialog to ask which groups.
  - The add button is in each column header only; there is no second button in the empty-column state.
  - Regenerating the client from the API's current branch also pulled in that branch's unrelated `parse-image` endpoints and `ParseWorkoutResponse` changes.
  - Known gap: the gym drawer's Edit and Log actions still return to the gym Schedule tab, not to the board.
