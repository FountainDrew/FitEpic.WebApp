import { niceTicks } from './weight-trend-chart';

describe('niceTicks', () => {
  it('uses round steps and leaves room around the data', () => {
    expect(niceTicks(180, 190)).toEqual([175, 180, 185, 190, 195]);
    expect(niceTicks(183.4, 188.2)).toEqual([182, 184, 186, 188, 190]);
  });

  it('copes with a single value', () => {
    const ticks = niceTicks(185, 185);
    expect(ticks[0]).toBeLessThan(185);
    expect(ticks[ticks.length - 1]).toBeGreaterThan(185);
  });
});
