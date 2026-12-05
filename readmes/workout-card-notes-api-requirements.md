# Workout Notes on the Workout Card — API Requirements

> Hand-off document for the API team. The web app's athlete workout drawer cannot show the notes an athlete typed on a completed workout, because the workout card does not carry them. This document asks for one new read-only field on the card, and one ordering fix to the card's logs.

**Status:** implemented in the API on 2026-12-05 (both the `notes` field and the log-order fix), with unit tests passing. Not yet deployed or checked live; the unticked items in §6 need a live check.
**Requesting surface:** FitEpic.WebApp — the workout drawer opened from the dashboard and the personal schedule page.
**Blocking?** No. The drawer works without it; the notes section appears once the field lands (see §5).

---

## 1. Why the existing contract doesn't suffice

The workout card (`DashboardWorkoutCardResponse`) is what the web app renders on the dashboard and the schedule page, and what its drawer shows in full. It carries the description, score, duration, exercise logs, and — since the notes-weight-extraction work — `notesWeightExtractionStatus` and `notesWeightExtractionExplanation`. It does **not** carry the workout-level notes themselves.

That gap is now visible to athletes. The drawer shows logs marked as AI-derived and an explanation of what was counted, but not the text they were derived from. The documented way to correct a wrong extraction is "edit the notes", and the athlete cannot see the notes without opening the edit form.

The data already exists on the row and is already returned elsewhere:

| Surface | Returns workout-level notes? |
|---|---|
| `GET /api/gyms/{gymId}/groups/{groupId}/scheduled-workouts/{id}/results` (`result.notes`) | Yes |
| `GET /api/mobile/scheduledworkouts` (`ScheduledWorkoutResponse.notes`) | Yes |
| `GET /api/webapp/dashboards/workouts/v1` (card) | **No** |
| `GET /api/webapp/schedule/list/v1` (card) | **No** |
| `GET /api/webapp/schedule/calendar/v1` (card) | **No** |

The web app must not call `/api/mobile/...` to fill this in, and a second request per opened drawer would be wasteful when the card query already reads the row.

---

## 2. Change requested: `notes` on the workout card

Add one field to `DashboardWorkoutCardResponse`. Because every WebApp controller maps cards through [`WebAppCardResponseMapper`](../../FitEpic.Api/FitEpic.Api/WebApp/WebAppCardResponseMapper.cs), this covers all three endpoints above at once.

| Field | Type | Rules |
|---|---|---|
| `notes` | string, nullable | The signed-in athlete's workout-level notes for this scheduled workout. Read-only. |

### 2.1 Whose notes

The same source the card's `notesWeightExtractionStatus` and `notesWeightExtractionExplanation` already use, so the three fields always describe the same row:

- **Personal scheduled workout:** the notes on the scheduled-workout row.
- **Group-scheduled workout:** the notes on the **signed-in athlete's own** per-athlete result row. Never the template row's notes and never another athlete's.

Please note [`readmes/bug-athlete-pivoted-schedule-data-leak.md`](bug-athlete-pivoted-schedule-data-leak.md): a group row's base record can hold log fields left behind by a coach's personal sync. `notes` must not fall back to the base row for a group workout.

### 2.2 When it is null

- The workout is not `Completed`.
- The athlete entered no notes, or only whitespace.
- A group workout the signed-in athlete has no result row for.

Return the text as stored otherwise — no trimming of interior whitespace or line breaks; the web app renders it with line breaks preserved.

### 2.3 Example

```json
{
  "id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  "name": "Workout - 11/24/26",
  "status": "Completed",
  "notes": "30 lb db curls, 135 belt squat, 75 push press, 50 lb rows",
  "notesWeightExtractionStatus": "Applied",
  "notesWeightExtractionExplanation": "The curls were counted at 30 lb, the lever belt squats at 135 lb, ..."
}
```

### 2.4 Not requested

- No change to any request model. The web app never sends `notes` on a card; notes are written through the existing save paths.
- No change to per-log `notes` on `DashboardWorkoutLogResponse` (the per-set note). That field is unrelated and stays as is.
- No new endpoint.

---

## 3. Fix requested: card log order

Logs inside a card exercise can arrive out of round order. On a four-round workout whose logs were derived from the notes, the web app received `Round 2, Round 3, Round 4, Round 1` for one exercise and `Round 2, Round 4, Round 1, Round 3` for another.

**Cause.** [`DashboardCardBuilder`](../../FitEpic.Api/FitEpic.Services/WebApp/DashboardCardBuilder.cs) orders each exercise's logs by `OrderIndex`, then `SetNumber`:

```csharp
.OrderBy(l => l.OrderIndex)
.ThenBy(l => l.SetNumber ?? int.MaxValue)
```

Notes-derived logs for one exercise appear to share an `OrderIndex` and have a null `SetNumber` (they use `RoundNumber`), so nothing breaks the tie and the order is whatever the database returned.

**Requested.** Add `RoundNumber` as a tie-break in both places the builder orders logs (the per-exercise list and the ad-hoc group):

```csharp
.OrderBy(l => l.OrderIndex)
.ThenBy(l => l.RoundNumber ?? int.MaxValue)
.ThenBy(l => l.SetNumber ?? int.MaxValue)
```

If notes-derived logs are *meant* to carry a distinct `OrderIndex` per round, fixing that in the log builder instead is equally fine — the requirement is only that a card's logs come back in round, then set order.

The web app now sorts by round then set itself as a stop-gap, so this is not urgent, but the mobile clients and any future consumer read the same order.

---

## 4. Suggested layering

All files are in the FitEpic.Api repo. The extraction fields were threaded through this same path, so each step has a neighbouring line to copy.

1. `DashboardScheduledWorkoutRaw` in [`IWebAppDashboardRepository.cs`](../../FitEpic.Api/FitEpic.Services/Abstractions/Repositories/WebApp/IWebAppDashboardRepository.cs) — add `string? Notes`.
2. `WebAppDashboardRepository` — project `Notes` from the same row it already reads `NotesWeightExtractionStatus` from (personal row, or the caller's result row for a group workout).
3. `DashboardWorkoutCard` (service model) — add `string? Notes`.
4. [`DashboardCardBuilder`](../../FitEpic.Api/FitEpic.Services/WebApp/DashboardCardBuilder.cs) — set `Notes`, null unless the status is `Completed` and the text is non-blank. Apply the §3 ordering change here too.
5. `DashboardWorkoutCardResponse` — add `Notes` with an XML doc comment so it reaches `swagger.json`.
6. [`WebAppCardResponseMapper`](../../FitEpic.Api/FitEpic.Api/WebApp/WebAppCardResponseMapper.cs) — map it.

---

## 5. Web app side (our change, for your awareness)

- Already shipped: the coach results drawer shows each athlete's `result.notes`, which that endpoint has always returned.
- When this lands: regenerate the client from `swagger.json` and add a "Notes" section to the athlete workout drawer, shown when `notes` is non-null. No other change.
- When §3 lands: nothing. The client-side sort stays as a harmless safeguard.

---

## 6. Acceptance checklist

- [ ] `notes` appears on every card from `dashboards/workouts/v1`, `schedule/list/v1` and `schedule/calendar/v1`, and in `swagger.json` as a nullable string.
- [ ] A completed personal workout with notes returns the notes text unchanged, line breaks included.
- [ ] A completed group workout returns the signed-in athlete's own notes; a second athlete in the same group sees their own notes, or null, never the first athlete's.
- [ ] A group workout whose base row holds stale notes from a coach's personal sync returns null for an athlete with no result row.
- [x] A pending workout returns `notes: null`, including one that was completed with notes and then set back to not completed.
- [x] Blank or whitespace-only notes return null.
- [ ] `notes` and `notesWeightExtractionStatus` on the same card always come from the same row.
- [x] A rounds workout with notes-derived logs returns each exercise's logs as Round 1, 2, 3, 4.
- [x] A straight-sets workout still returns Set 1, 2, 3 in order.
