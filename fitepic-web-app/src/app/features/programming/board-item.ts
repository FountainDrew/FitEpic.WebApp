import { DashboardWorkoutCardResponse } from '../../core/api/generated/models/dashboard-workout-card-response';
import { GymScheduleCardRow } from '../gyms/gym-schedule-card/gym-schedule-card';

/**
 * One workout on the programming board, whichever scope it came from. The
 * board only needs to know where it sits and whether it can move; exactly one
 * of `card` (personal schedule) or `row` (gym training group) carries what the
 * matching card component renders.
 */
export interface BoardItem {
  /** Scheduled-workout id. */
  id: string;
  /** ISO `YYYY-MM-DD` the workout is scheduled for. */
  date: string;
  /** From the API's `canReschedule`: whether the caller may drag it to another day. */
  canMove: boolean;
  /** Why it can't be moved, for the lock tooltip. Null when it can. */
  lockReason: string | null;
  card?: DashboardWorkoutCardResponse;
  row?: GymScheduleCardRow;
}

export function boardItemFromCard(card: DashboardWorkoutCardResponse): BoardItem {
  const canMove = card.canReschedule === true;
  return {
    id: card.id ?? '',
    date: card.scheduledDate ?? '',
    canMove,
    lockReason: canMove ? null : personalLockReason(card),
    card,
  };
}

export function boardItemFromRow(row: GymScheduleCardRow): BoardItem {
  const canMove = row.scheduled.canReschedule === true;
  return {
    id: row.scheduled.id ?? '',
    date: row.scheduled.scheduledDate ?? '',
    canMove,
    lockReason: canMove ? null : 'You don’t have permission to move this workout.',
    row,
  };
}

function personalLockReason(card: DashboardWorkoutCardResponse): string {
  if (card.trainingGroupName) return 'Scheduled by your gym — it can’t be moved here.';
  if (card.status === 'Completed') return 'Completed workouts can’t be moved.';
  return 'Scheduled for you by a coach — it can’t be moved.';
}

/**
 * Order within a day isn't stored: pending before completed, then by name —
 * the order the API returns personal cards in.
 */
export function compareBoardItems(a: BoardItem, b: BoardItem): number {
  const byStatus = completedRank(a) - completedRank(b);
  if (byStatus !== 0) return byStatus;
  return itemName(a).localeCompare(itemName(b), undefined, { sensitivity: 'base' });
}

function completedRank(item: BoardItem): number {
  return item.card?.status === 'Completed' ? 1 : 0;
}

function itemName(item: BoardItem): string {
  return item.card?.name ?? item.row?.workoutName ?? '';
}
