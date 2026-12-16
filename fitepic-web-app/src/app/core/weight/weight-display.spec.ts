import { formatBodyWeight, unitLabel, weightError } from './weight-display';

describe('weight display', () => {
  it('labels the unit', () => {
    expect(unitLabel('Pounds')).toBe('lb');
    expect(unitLabel('Kilograms')).toBe('kg');
    expect(unitLabel(null)).toBe('lb');
  });

  it('formats a weight with at most one decimal', () => {
    expect(formatBodyWeight(180, 'Pounds')).toBe('180 lb');
    expect(formatBodyWeight(84.25, 'Kilograms')).toBe('84.3 kg');
  });

  it('accepts a weight inside the limits for its unit', () => {
    expect(weightError(184.6, 'Pounds')).toBeNull();
    expect(weightError(50, 'Pounds')).toBeNull();
    expect(weightError(454, 'Kilograms')).toBeNull();
  });

  it('rejects an empty, out-of-range or over-precise weight', () => {
    expect(weightError(null, 'Pounds')).toContain('50 to 1000 lb');
    expect(weightError(49.9, 'Pounds')).toContain('50 to 1000 lb');
    expect(weightError(455, 'Kilograms')).toContain('23 to 454 kg');
    expect(weightError(184.65, 'Pounds')).toBe('Use at most one decimal place.');
  });
});
