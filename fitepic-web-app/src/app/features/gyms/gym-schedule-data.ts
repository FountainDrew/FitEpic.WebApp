import { ScheduledWorkoutResponse } from '../../core/api/generated/models/scheduled-workout-response';
import { TrainingGroupResponse } from '../../core/api/generated/models/training-group-response';
import { WorkoutResponse } from '../../core/api/generated/models/workout-response';
import { GymsService } from '../../core/gyms/gyms.service';

import { GymScheduleCardRow } from './gym-schedule-card/gym-schedule-card';

/**
 * Everything about a gym that a schedule view needs besides the scheduled rows
 * themselves: its live training groups, its workout library (to resolve each
 * row's workout) and the names behind "Programmed by". Shared by the gym
 * Schedule tab and the Programming board so both build identical cards.
 */
export interface GymScheduleContext {
  gymId: string;
  /** Live (non-deleted) training groups. */
  groups: TrainingGroupResponse[];
  /** Whole gym library keyed by workout id, archived workouts included so old rows still resolve. */
  workoutsById: Map<string, WorkoutResponse>;
  /** Athlete id → display name, from the member roster plus the gym owner. */
  displayNameByAthleteId: Map<string, string>;
  groupNameById: Map<string, string>;
}

/** One round of parallel requests for a gym's groups, workout library, roster and owner. */
export async function loadGymScheduleContext(
  gymsService: GymsService,
  gymId: string,
): Promise<GymScheduleContext> {
  const [groups, workouts, members, gym] = await Promise.all([
    gymsService.listGroups(gymId),
    gymsService.listGymWorkouts(gymId, { includeArchived: true }),
    gymsService.listMembers(gymId),
    gymsService.getGym(gymId),
  ]);

  const liveGroups = groups.filter((g) => !g.isDeleted);

  // Members carry their own display names. The owner has no membership row,
  // so they are added from the gym itself. Athlete-tier callers get the owner
  // fields redacted to null, but schedule views are Coach-and-above anyway.
  const names = new Map<string, string>();
  for (const m of members) {
    if (m.athleteId && m.athleteDisplayName) names.set(m.athleteId, m.athleteDisplayName);
  }
  if (gym?.ownerAthleteId && gym.ownerDisplayName) {
    names.set(gym.ownerAthleteId, gym.ownerDisplayName);
  }

  const groupNames = new Map<string, string>();
  for (const g of liveGroups) {
    if (g.id && g.name) groupNames.set(g.id, g.name);
  }

  return {
    gymId,
    groups: liveGroups,
    workoutsById: new Map(workouts.filter((w) => w.id).map((w) => [w.id!, w])),
    displayNameByAthleteId: names,
    groupNameById: groupNames,
  };
}

/** Projects scheduled rows into the shape `GymScheduleCard` renders. Deleted rows are dropped. */
export function buildGymScheduleRows(
  scheduled: readonly ScheduledWorkoutResponse[],
  ctx: Pick<GymScheduleContext, 'workoutsById' | 'displayNameByAthleteId' | 'groupNameById'>,
): GymScheduleCardRow[] {
  return scheduled
    .filter((s) => !s.isDeleted)
    .map((s) => {
      const workout = ctx.workoutsById.get(s.workoutId ?? '') ?? null;
      const programmedById = s.programmedByAthleteId;
      // The per-group oversight endpoint projects `loggedCount` + `groupSize`
      // on every row. Both are nullable so an endpoint that doesn't project
      // them simply hides the chip.
      const completion =
        s.loggedCount != null && s.groupSize != null
          ? { logged: s.loggedCount, total: s.groupSize }
          : null;
      return {
        scheduled: s,
        workout,
        workoutName: workout?.name ?? 'Untitled workout',
        trainingGroupName: s.trainingGroupId
          ? (ctx.groupNameById.get(s.trainingGroupId) ?? null)
          : null,
        programmedByName: programmedById
          ? (ctx.displayNameByAthleteId.get(programmedById) ?? null)
          : null,
        completion,
      };
    });
}
