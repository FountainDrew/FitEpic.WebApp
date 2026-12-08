import {
  addDaysIso,
  daysBetweenIso,
  isIsoDate,
  isoDateRange,
  startOfWeekIso,
  toIsoDate,
} from './iso-date';

describe('iso-date', () => {
  it('recognises ISO dates only', () => {
    expect(isIsoDate('2026-12-07')).toBe(true);
    expect(isIsoDate('2026-12-7')).toBe(false);
    expect(isIsoDate('')).toBe(false);
    expect(isIsoDate(null)).toBe(false);
  });

  it('formats local calendar fields, not the UTC instant', () => {
    // Late evening local time must still be the same local day.
    expect(toIsoDate(new Date(2026, 11, 7, 23, 30))).toBe('2026-12-07');
    expect(toIsoDate(new Date(2026, 0, 1, 0, 0))).toBe('2026-01-01');
  });

  it('adds days across month and year boundaries', () => {
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysIso('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDaysIso('2026-12-07', 0)).toBe('2026-12-07');
  });

  it('counts whole days between two dates', () => {
    expect(daysBetweenIso('2026-12-01', '2026-12-28')).toBe(27);
    expect(daysBetweenIso('2026-12-28', '2026-12-01')).toBe(-27);
    // Spans a daylight-saving change in zones that have one.
    expect(daysBetweenIso('2026-03-01', '2026-03-31')).toBe(30);
  });

  it('lists an inclusive range', () => {
    expect(isoDateRange('2026-12-30', '2027-01-02')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
    expect(isoDateRange('2026-12-07', '2026-12-07')).toEqual(['2026-12-07']);
    expect(isoDateRange('2026-12-07', '2026-12-06')).toEqual([]);
  });

  it('finds the Monday of a week', () => {
    // 2026-12-07 is a Monday; 2026-12-13 the following Sunday.
    expect(startOfWeekIso(new Date(2026, 11, 7))).toBe('2026-12-07');
    expect(startOfWeekIso(new Date(2026, 11, 13))).toBe('2026-12-07');
    expect(startOfWeekIso(new Date(2026, 11, 9, 22, 0))).toBe('2026-12-07');
  });
});
