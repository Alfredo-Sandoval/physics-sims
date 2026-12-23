const KM_PER_AU = 149597870.7;

/**
 * Where a spacecraft or comet was at a Julian date, from samples in AU (J2000 ecliptic).
 * Rows of [jd, x, y, z] are joined by straight lines, and speedKms is the average over the
 * surrounding interval. Rows that add vx, vy, vz (AU/day) are joined by smooth curves, and
 * speedKms is the speed at that moment. Dates outside the record hold its ends.
 */
export function flightStateAt(samples, jd) {
  let low = 0, high = samples.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (samples[middle][0] <= jd) low = middle; else high = middle;
  }
  const a = samples[low], b = samples[high], days = b[0] - a[0];
  const t = Math.max(0, Math.min(1, (jd - a[0]) / days));
  const smooth = a.length > 4;
  const [x, y, z] = [1, 2, 3].map((k) => smooth
    ? a[k] + t * (days * a[k + 3] + t * (3 * (b[k] - a[k]) - days * (2 * a[k + 3] + b[k + 3]) +
      t * (2 * (a[k] - b[k]) + days * (a[k + 3] + b[k + 3]))))
    : a[k] + (b[k] - a[k]) * t);
  const [vx, vy, vz] = [1, 2, 3].map((k) => smooth
    ? a[k + 3] + t * (6 * (b[k] - a[k]) / days - 4 * a[k + 3] - 2 * b[k + 3] +
      t * (6 * (a[k] - b[k]) / days + 3 * (a[k + 3] + b[k + 3])))
    : (b[k] - a[k]) / days);
  return { x, y, z, vx, vy, vz, index: low, speedKms: Math.hypot(vx, vy, vz) * KM_PER_AU / 86400 };
}
