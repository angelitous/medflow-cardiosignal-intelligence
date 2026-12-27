/** Shared guards for finite numeric sequences; DataView is intentionally excluded. */
export function isNumericSequence(value) {
  return (Array.isArray(value) || (ArrayBuffer.isView(value) && !(value instanceof DataView))) && Number.isSafeInteger(value.length);
}

export function assertNumericSequence(value, { name = "samples", allowEmpty = false } = {}) {
  if (!isNumericSequence(value)) {
    throw new TypeError(`${name} must be an array or numeric typed array; DataView is not supported`);
  }
  if (!allowEmpty && value.length === 0) throw new RangeError(`${name} must be non-empty`);
  for (let index = 0; index < value.length; index += 1) {
    if (typeof value[index] !== "number" || !Number.isFinite(value[index])) {
      throw new TypeError(`${name}[${index}] must be a finite number`);
    }
  }
  return value;
}