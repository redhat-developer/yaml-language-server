/**
 * Splits a finite number into an integer mantissa and a power-of-ten exponent, so that
 * `mantissa * 10 ** exponent` is the decimal value the number prints as.
 */
function decimalParts(value: number): { mantissa: bigint; exponent: number } {
  const [coefficient, power] = value.toString().split('e');
  const [integer, fraction = ''] = coefficient.split('.');
  return {
    mantissa: BigInt(integer + fraction),
    exponent: (power ? parseInt(power, 10) : 0) - fraction.length,
  };
}

/**
 * Returns 0 when `val` is a multiple of `step`, and a non-zero value otherwise.
 *
 * The numbers are compared as the decimal values they print as, so `4e-8` is a multiple
 * of `1e-8` and `1e-20` is not a multiple of `1`, instead of being decided by the
 * floating point residue of the division.
 */
export function floatSafeRemainder(val: number, step: number): number {
  if (!Number.isFinite(val) || !Number.isFinite(step)) {
    return NaN;
  }
  const valParts = decimalParts(val);
  const stepParts = decimalParts(step);
  if (stepParts.mantissa === 0n) {
    return NaN;
  }
  const exponent = Math.min(valParts.exponent, stepParts.exponent);
  const valInt = valParts.mantissa * 10n ** BigInt(valParts.exponent - exponent);
  const stepInt = stepParts.mantissa * 10n ** BigInt(stepParts.exponent - exponent);
  return Number(valInt % stepInt);
}
