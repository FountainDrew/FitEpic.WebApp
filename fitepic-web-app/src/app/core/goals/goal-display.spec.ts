import { GoalResponse } from '../api/generated/models/goal-response';
import {
  checkInStripDays,
  checksIn,
  countsDays,
  formatDateRange,
  formatTime,
  goalMarkers,
  goalTone,
  paceDisplay,
  percentLine,
  periodDayMarkers,
  progressDetail,
  progressText,
  ruleSentence,
  statusLabel,
} from './goal-display';
import {
  frequencyEndIso,
  periodStartIso,
  periodStartOptions,
  streakEndIso,
} from './goal-rules';

function streak(overrides: Partial<GoalResponse> = {}): GoalResponse {
  return {
    id: 'g1',
    name: 'Work out 20 days in a row',
    hasCustomName: false,
    measure: 'WorkoutDay',
    rule: 'Streak',
    startDate: '2026-12-01',
    endDate: '2026-12-20',
    targetDays: 20,
    status: 'Active',
    canStillBeMet: true,
    progress: { asOf: '2026-12-09', percentComplete: 40, streakDays: 8 },
    periods: [],
    ...overrides,
  };
}

function weekly(overrides: Partial<GoalResponse> = {}): GoalResponse {
  return {
    id: 'g2',
    name: 'Work out 6 days a week for 8 weeks',
    hasCustomName: false,
    measure: 'WorkoutDay',
    rule: 'Frequency',
    period: 'Week',
    periodCount: 8,
    targetDays: 6,
    startDate: '2026-12-07',
    endDate: '2027-01-31',
    status: 'Active',
    canStillBeMet: true,
    progress: {
      asOf: '2026-12-09',
      percentComplete: 6,
      periodsMet: 0,
      periodsMissed: 0,
      periodsTotal: 8,
      currentPeriod: {
        startDate: '2026-12-07',
        endDate: '2026-12-13',
        activeDays: 3,
        targetDays: 6,
        state: 'InProgress',
      },
    },
    periods: [],
    ...overrides,
  };
}

describe('goal-display', () => {
  describe('ruleSentence', () => {
    it('matches the names the API generates', () => {
      expect(ruleSentence({ rule: 'Streak', targetDays: 20 })).toBe('Work out 20 days in a row');
      expect(
        ruleSentence({ rule: 'Frequency', period: 'Week', periodCount: 8, targetDays: 6 }),
      ).toBe('Work out 6 days a week for 8 weeks');
      expect(
        ruleSentence({ rule: 'Frequency', period: 'Week', periodCount: 1, targetDays: 1 }),
      ).toBe('Work out 1 day a week for 1 week');
      expect(
        ruleSentence({ rule: 'Frequency', period: 'Year', periodCount: 1, targetPercent: 70 }),
      ).toBe('Work out on 70% of days for 1 year');
      expect(
        ruleSentence({ rule: 'Frequency', period: 'Month', periodCount: 3, targetPercent: 80 }),
      ).toBe('Work out on 80% of days each month for 3 months');
    });

    it('is null while a draft is incomplete', () => {
      expect(ruleSentence({ rule: 'Streak', targetDays: null })).toBeNull();
      expect(ruleSentence({ rule: 'Frequency', period: 'Week', periodCount: 8 })).toBeNull();
      expect(ruleSentence({ rule: 'Frequency', period: 'Week', targetDays: 6 })).toBeNull();
    });
  });

  describe('meal logging', () => {
    it('uses its own wording', () => {
      expect(ruleSentence({ measure: 'MealLoggingDay', rule: 'Streak', targetDays: 20 })).toBe(
        'Log meals 20 days in a row',
      );
      expect(
        ruleSentence({
          measure: 'MealLoggingDay',
          rule: 'Frequency',
          period: 'Week',
          targetDays: 5,
          periodCount: 8,
        }),
      ).toBe('Log meals 5 days a week for 8 weeks');

      const broken = streak({
        measure: 'MealLoggingDay',
        canStillBeMet: false,
        progress: { asOf: '2026-12-09', percentComplete: 10, streakDays: 2, brokenOn: '2026-12-08' },
      });
      expect(progressDetail(broken)).toContain('No check-in on');
    });
  });

  describe('custom goals', () => {
    it('count days and read as check-ins', () => {
      expect(countsDays('Custom')).toBe(true);
      expect(checksIn('Custom')).toBe(true);
      expect(checksIn('WorkoutDay')).toBe(false);
      expect(ruleSentence({ measure: 'Custom', rule: 'Streak', targetDays: 20 })).toBe(
        'Check in 20 days in a row',
      );
      expect(
        ruleSentence({
          measure: 'Custom',
          rule: 'Frequency',
          period: 'Week',
          targetDays: 3,
          periodCount: 8,
        }),
      ).toBe('Check in 3 days a week for 8 weeks');

      const broken = streak({
        measure: 'Custom',
        canStillBeMet: false,
        progress: { asOf: '2026-12-09', percentComplete: 10, streakDays: 2, brokenOn: '2026-12-08' },
      });
      expect(progressDetail(broken)).toContain('No check-in on');
    });
  });

  describe('status', () => {
    it('describes a running goal', () => {
      expect(goalTone(streak())).toBe('active');
      expect(statusLabel(streak())).toBe('In progress');
    });

    it('describes a goal that has not started', () => {
      const goal = streak({ startDate: '2026-12-15' });
      expect(goalTone(goal)).toBe('upcoming');
      expect(statusLabel(goal)).toBe('Not started');
      expect(progressDetail(goal)).toContain('Starts');
    });

    it('describes an active goal that can no longer be met', () => {
      const goal = streak({ canStillBeMet: false });
      expect(goalTone(goal)).toBe('blocked');
      expect(statusLabel(goal)).toBe('Can no longer be met');
    });

    it('describes each ended outcome', () => {
      expect(statusLabel(streak({ status: 'Achieved' }))).toBe('Achieved');
      expect(statusLabel(streak({ status: 'Missed' }))).toBe('Missed');
      expect(statusLabel(streak({ status: 'Abandoned' }))).toBe('Ended early');
    });
  });

  describe('progress', () => {
    it('counts days for a streak', () => {
      expect(progressText(streak())).toBe('8 of 20 days');
      expect(progressDetail(streak())).toBe('12 days to go');
    });

    it('names the missed day of a broken streak', () => {
      const goal = streak({
        canStillBeMet: false,
        progress: { asOf: '2026-12-09', percentComplete: 10, streakDays: 2, brokenOn: '2026-12-03' },
      });
      expect(progressDetail(goal)).toContain('No workout on');
    });

    it('counts periods for a frequency goal and reports the current one', () => {
      expect(progressText(weekly())).toBe('0 of 8 weeks met');
      expect(progressDetail(weekly())).toBe('This week: 3 of 6 days');
    });

    it('leads with missed periods', () => {
      const goal = weekly({ canStillBeMet: false });
      goal.progress = { ...goal.progress, periodsMissed: 1 };
      expect(progressDetail(goal)).toBe('1 week missed · This week: 3 of 6 days');
    });

    it('uses the singular for one period', () => {
      const goal = weekly({ periodCount: 1 });
      goal.progress = { ...goal.progress, periodsTotal: 1, periodsMet: 1 };
      expect(progressText(goal)).toBe('1 of 1 week met');
    });
  });
});

describe('goal-display: target-value goals', () => {
  function timeGoal(overrides: Partial<GoalResponse> = {}): GoalResponse {
    return {
      id: 'g3',
      name: 'Finish Fran in 10:00 or less',
      hasCustomName: false,
      measure: 'WorkoutTime',
      rule: 'TargetValue',
      direction: 'AtMost',
      targetValue: 600,
      workoutId: 'w1',
      workoutName: 'Fran',
      periods: [],
      startDate: '2026-12-01',
      endDate: null,
      status: 'Active',
      canStillBeMet: true,
      progress: { asOf: '2026-12-09', percentComplete: 50, baselineValue: 702, bestValue: 651 },
      ...overrides,
    };
  }

  it('describes a body-weight goal in the unit of the athlete', () => {
    const goal = timeGoal({
      name: 'Reach 80 kg',
      measure: 'BodyWeight',
      targetValue: 80,
      unit: 'Kilograms',
      workoutId: null,
      workoutName: null,
      progress: { asOf: '2026-12-09', percentComplete: 40, baselineValue: 85, bestValue: 83.2 },
    });

    expect(ruleSentence(goal)).toBe('Reach 80 kg');
    expect(progressText(goal)).toBe('Now 83.2 kg');
    expect(progressDetail(goal)).toBe('Target 80 kg · started from 85 kg');
    expect(ruleSentence({ measure: 'BodyWeight', rule: 'TargetValue', targetValue: 172.5 })).toBe(
      'Reach 172.5 lb',
    );
    expect(
      progressText({ ...goal, progress: { asOf: '2026-12-09', percentComplete: 0 } }),
    ).toBe('No weigh-in yet');
  });

  it('formats times', () => {
    expect(formatTime(600)).toBe('10:00');
    expect(formatTime(65)).toBe('1:05');
    expect(formatTime(3725)).toBe('1:02:05');
  });

  it('matches the names the API generates', () => {
    expect(ruleSentence(timeGoal())).toBe('Finish Fran in 10:00 or less');
    expect(ruleSentence(timeGoal({ workoutName: null }))).toBe(
      'Finish the workout in 10:00 or less',
    );
    expect(
      ruleSentence({
        measure: 'ExerciseLoad',
        rule: 'TargetValue',
        targetValue: 300,
        targetReps: 5,
        exerciseName: 'Back Squat',
      }),
    ).toBe('Lift 300 lb for 5 reps on Back Squat');
    expect(
      ruleSentence({
        measure: 'ExerciseLoad',
        rule: 'TargetValue',
        targetValue: 102.5,
        targetReps: 1,
        exerciseName: 'Back Squat',
      }),
    ).toBe('Lift 102.5 lb for 1 rep on Back Squat');
  });

  it('is null while a draft is incomplete', () => {
    expect(ruleSentence({ measure: 'WorkoutTime', rule: 'TargetValue' })).toBeNull();
    expect(
      ruleSentence({ measure: 'ExerciseLoad', rule: 'TargetValue', targetValue: 300 }),
    ).toBeNull();
  });

  it('reports the best result, the target and the baseline', () => {
    expect(progressText(timeGoal())).toBe('Best 10:51');
    expect(progressDetail(timeGoal())).toBe('Target 10:00 · started from 11:42');
  });

  it('says when there is no result yet, and includes a deadline', () => {
    const goal = timeGoal({
      endDate: '2027-03-31',
      progress: { asOf: '2026-12-09', percentComplete: 0 },
    });
    expect(progressText(goal)).toBe('No result yet');
    expect(progressDetail(goal)).toContain('Target 10:00 · by ');
  });

  it('shows weights in pounds', () => {
    const goal = timeGoal({
      measure: 'ExerciseLoad',
      direction: 'AtLeast',
      targetValue: 300,
      targetReps: 5,
      progress: { asOf: '2026-12-09', percentComplete: 80, bestValue: 285 },
    });
    expect(progressText(goal)).toBe('Best 285 lb');
    expect(progressDetail(goal)).toBe('Target 300 lb');
  });

  it('describes an open-ended goal', () => {
    expect(formatDateRange('2026-12-01', null)).toContain('no end date');
    expect(formatDateRange('2026-12-01', '2026-12-31')).not.toContain('no end date');
  });
});

describe('goal-display: markers and percent line', () => {
  const states = (goal: GoalResponse) => goalMarkers(goal)?.markers.map((m) => m.state);

  it('draws one dot per day of a streak, with today ringed until it is done', () => {
    // Started Dec 1, 8 days done, so the ninth day is Dec 9: today.
    const markers = goalMarkers(streak());
    expect(markers?.shape).toBe('dot');
    expect(states(streak())).toEqual([
      ...Array(8).fill('done'),
      'current',
      ...Array(11).fill('upcoming'),
    ]);
    expect(markers?.markers[0].fill).toBe(100);
    expect(markers?.markers[8].fill).toBe(0);
  });

  it('does not ring tomorrow once today is done', () => {
    const goal = streak({ progress: { asOf: '2026-12-09', percentComplete: 45, streakDays: 9 } });
    expect(states(goal)?.slice(8, 10)).toEqual(['done', 'upcoming']);
  });

  it('marks the day a streak broke', () => {
    const goal = streak({
      canStillBeMet: false,
      progress: { asOf: '2026-12-09', percentComplete: 10, streakDays: 2, brokenOn: '2026-12-03' },
    });
    expect(states(goal)?.slice(0, 4)).toEqual(['done', 'done', 'missed', 'upcoming']);
  });

  it('fills every dot of an achieved streak', () => {
    const goal = streak({
      status: 'Achieved',
      progress: { asOf: '2026-12-20', percentComplete: 100, streakDays: 20 },
    });
    expect(states(goal)).toEqual(Array(20).fill('done'));
  });

  it('keeps the bar for a streak over 60 days', () => {
    expect(goalMarkers(streak({ targetDays: 60 }))?.markers.length).toBe(60);
    expect(goalMarkers(streak({ targetDays: 61 }))).toBeNull();
  });

  it('draws one pill per period, filled by the share of its target done', () => {
    const period = { startDate: '2026-12-07', endDate: '2026-12-13', targetDays: 6 };
    const goal = weekly({
      periodCount: 4,
      periods: [
        { ...period, activeDays: 7, state: 'Met' },
        { ...period, activeDays: 2, state: 'Missed' },
        { ...period, activeDays: 3, state: 'InProgress' },
        { ...period, activeDays: 0, state: 'Upcoming' },
      ],
    });
    expect(goalMarkers(goal)).toEqual({
      shape: 'pill',
      markers: [
        { state: 'done', fill: 100 },
        { state: 'missed', fill: 33 },
        { state: 'current', fill: 50 },
        { state: 'upcoming', fill: 0 },
      ],
    });
  });

  it('keeps the bar for a frequency goal with no periods or more than 60', () => {
    const period = {
      startDate: '2026-12-07',
      endDate: '2026-12-13',
      targetDays: 6,
      activeDays: 0,
      state: 'Upcoming' as const,
    };
    expect(goalMarkers(weekly())).toBeNull();
    expect(goalMarkers(weekly({ periods: Array(61).fill(period) }))).toBeNull();
  });

  it('keeps the bar for a target-value goal', () => {
    expect(goalMarkers(streak({ rule: 'TargetValue', measure: 'BodyWeight' }))).toBeNull();
  });

  it('draws a dot per target day of one period, up to 31 days', () => {
    const period = {
      startDate: '2026-12-07',
      endDate: '2026-12-13',
      targetDays: 4,
      activeDays: 3,
      state: 'InProgress' as const,
    };
    expect(periodDayMarkers(period)?.markers.map((m) => m.state)).toEqual([
      'done',
      'done',
      'done',
      'upcoming',
    ]);
    expect(periodDayMarkers({ ...period, targetDays: 31 })?.markers.length).toBe(31);
    expect(periodDayMarkers({ ...period, targetDays: 32 })).toBeNull();
  });

  it('gives the percent line only for an active goal on track between 1 and 99', () => {
    expect(percentLine(streak())).toBe("You're 40% of the way there");
    expect(percentLine(streak({ progress: { asOf: '2026-12-09', percentComplete: 0 } }))).toBeNull();
    expect(percentLine(streak({ canStillBeMet: false }))).toBeNull();
    expect(percentLine(streak({ status: 'Missed' }))).toBeNull();
    expect(percentLine(streak({ status: 'Abandoned' }))).toBeNull();
    expect(
      percentLine(
        streak({ status: 'Achieved', progress: { asOf: '2026-12-20', percentComplete: 100 } }),
      ),
    ).toBeNull();
    // Not started yet.
    expect(percentLine(streak({ startDate: '2026-12-15' }))).toBeNull();
  });
});

describe('goal-display: check-in strip', () => {
  const today = '2026-12-15';
  const ends = (start: string, end: string | null) => {
    const days = checkInStripDays(start, end, today);
    return [days[0], days[days.length - 1], days.length];
  };

  it('starts on the first day of a goal that started today or within 3 days', () => {
    expect(ends('2026-12-15', '2027-01-13')).toEqual(['2026-12-15', '2026-12-21', 7]);
    expect(ends('2026-12-14', '2027-01-12')).toEqual(['2026-12-14', '2026-12-20', 7]);
    expect(ends('2026-12-12', '2027-01-10')).toEqual(['2026-12-12', '2026-12-18', 7]);
  });

  it('puts today in the middle once the goal is more than 3 days old', () => {
    expect(ends('2026-12-11', '2027-01-09')).toEqual(['2026-12-12', '2026-12-18', 7]);
    const days = checkInStripDays('2026-06-01', null, today);
    expect(days).toHaveLength(7);
    expect(days[3]).toBe(today);
  });

  it('stops on the last day of a goal that is about to end', () => {
    expect(ends('2026-11-01', '2026-12-16')).toEqual(['2026-12-10', '2026-12-16', 7]);
  });

  it('shows only its own days for a goal shorter than 7 days', () => {
    expect(ends('2026-12-14', '2026-12-16')).toEqual(['2026-12-14', '2026-12-16', 3]);
  });

  it('shows the first 7 days of a goal that has not started', () => {
    expect(ends('2026-12-20', '2027-01-18')).toEqual(['2026-12-20', '2026-12-26', 7]);
  });
});

describe('goal-display: pace', () => {
  function weightGoal(
    state: 'Ahead' | 'OnPace' | 'Behind',
    overrides: Partial<GoalResponse> = {},
    daysLeft = 49,
  ): GoalResponse {
    return {
      id: 'g9',
      name: 'Reach 190 lb',
      hasCustomName: false,
      measure: 'BodyWeight',
      rule: 'TargetValue',
      direction: 'AtMost',
      targetValue: 190,
      unit: 'Pounds',
      startDate: '2026-12-01',
      endDate: '2027-02-09',
      status: 'Active',
      canStillBeMet: true,
      periods: [],
      progress: {
        asOf: '2026-12-22',
        percentComplete: 25,
        baselineValue: 200,
        bestValue: 197.5,
        pace: {
          state,
          requiredWeeklyChange: 1,
          expectedValue: 197,
          expectedPercent: 30,
          remainingWeeklyChange: 1.5,
          daysLeft,
        },
      },
      ...overrides,
    };
  }

  it('gives the planned weekly change while on or ahead of pace', () => {
    const on = paceDisplay(weightGoal('OnPace'));
    expect(on?.label).toBe('On pace');
    expect(on?.tone).toBe('on');
    expect(on?.line).toContain('Lose 1 lb a week to reach 190 lb by ');
    expect(on?.tickPercent).toBe(30);
    expect(on?.weeklyChange).toBe('1 lb');
    expect(on?.weeklyNote).toBe('to lose each week');
    expect(paceDisplay(weightGoal('Ahead'))?.label).toBe('Ahead of pace');
  });

  it('says what is needed from here when behind', () => {
    const behind = paceDisplay(weightGoal('Behind'));
    expect(behind?.label).toBe('Behind pace');
    expect(behind?.tone).toBe('behind');
    expect(behind?.line).toContain('Lose 1.5 lb a week from here to reach 190 lb by ');
  });

  it('says gain for a goal to gain weight', () => {
    const gain = paceDisplay(weightGoal('OnPace', { direction: 'AtLeast' }));
    expect(gain?.line).toContain('Gain 1 lb a week');
    expect(gain?.weeklyNote).toBe('to gain each week');
  });

  it('gives the amount to go in the last week', () => {
    expect(paceDisplay(weightGoal('Behind', {}, 3))?.line).toBe('1.5 lb to go to reach 190 lb in 3 days');
    expect(paceDisplay(weightGoal('Behind', {}, 1))?.line).toBe('1.5 lb to go to reach 190 lb in 1 day');
    expect(paceDisplay(weightGoal('Behind', {}, 0))?.line).toBe('1.5 lb to go to reach 190 lb today');
  });

  it('is null when the API reports no pace', () => {
    const goal = weightGoal('OnPace');
    goal.progress = { ...goal.progress, pace: null };
    expect(paceDisplay(goal)).toBeNull();
    expect(paceDisplay(streak())).toBeNull();
  });
});

describe('goal-rules', () => {
  it('finds the Monday that starts a week', () => {
    expect(periodStartIso('2026-12-07', 'Week')).toBe('2026-12-07');
    expect(periodStartIso('2026-12-09', 'Week')).toBe('2026-12-07');
    expect(periodStartIso('2026-12-13', 'Week')).toBe('2026-12-07');
  });

  it('finds the first of the month and the first of the year', () => {
    expect(periodStartIso('2026-12-31', 'Month')).toBe('2026-12-01');
    expect(periodStartIso('2026-12-09', 'Year')).toBe('2026-01-01');
  });

  it('calculates the last day of a goal', () => {
    expect(streakEndIso('2026-12-07', 20)).toBe('2026-12-26');
    expect(frequencyEndIso('2026-12-07', 'Week', 8)).toBe('2027-01-31');
    expect(frequencyEndIso('2026-12-01', 'Month', 3)).toBe('2027-02-28');
    expect(frequencyEndIso('2028-01-01', 'Year', 1)).toBe('2028-12-31');
  });

  it('offers only period starts, including the current period', () => {
    const options = periodStartOptions('2026-12-09', 'Week');
    expect(options.find((o) => o.offset === 0)?.value).toBe('2026-12-07');
    expect(options.every((o) => periodStartIso(o.value, 'Week') === o.value)).toBe(true);
    expect(options[0].offset).toBeGreaterThan(0);
  });
});
