/** A log-scale axis from `min` to `max` gp: where a value sits, 0 to 100 per cent. */
export function logAxis(min: number, max: number) {
  const lo = Math.log(min)
  const span = Math.log(max) - lo
  return (value: number) =>
    value <= min ? 0 : value >= max ? 100 : ((Math.log(value) - lo) / span) * 100
}

/** Round down and up to a power of ten, so the ends of an axis read as round numbers. */
export const floorPower = (value: number) => 10 ** Math.floor(Math.log10(Math.max(1, value)))
export const ceilPower = (value: number) => 10 ** Math.ceil(Math.log10(Math.max(1, value)))
