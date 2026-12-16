import { WeightUnit } from '../api/generated/models/weight-unit';

/**
 * Body-weight wording and limits. Kept free of Angular so the weight page and
 * the goal screens use the same rules, and so they can be unit tested directly.
 */

/** The weights the API accepts, per unit. */
export const WEIGHT_LIMITS: Record<WeightUnit, { min: number; max: number }> = {
  Pounds: { min: 50, max: 1000 },
  Kilograms: { min: 23, max: 454 },
};

/** "lb" or "kg". Pounds when the unit is not known. */
export function unitLabel(unit: WeightUnit | null | undefined): string {
  return unit === 'Kilograms' ? 'kg' : 'lb';
}

/** A weight with at most one decimal and its unit: "184.6 lb". */
export function formatBodyWeight(weight: number, unit: WeightUnit | null | undefined): string {
  return `${Math.round(weight * 10) / 10} ${unitLabel(unit)}`;
}

/**
 * Why a typed weight cannot be saved, or null when it can. Number inputs emit
 * a number, or null when empty or not a number.
 */
export function weightError(value: number | null, unit: WeightUnit): string | null {
  const { min, max } = WEIGHT_LIMITS[unit];
  if (typeof value !== 'number' || Number.isNaN(value) || value < min || value > max) {
    return `Enter a weight from ${min} to ${max} ${unitLabel(unit)}.`;
  }
  if (Math.abs(value * 10 - Math.round(value * 10)) > 1e-6) {
    return 'Use at most one decimal place.';
  }
  return null;
}
