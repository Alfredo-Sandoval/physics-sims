import { seedFromName } from "../core/random.js";
import { getOrbitalState, normalizeAngle } from "./kepler.js";
import { getInterpolatedEphemerisPositionAU } from "./orbitalRuntime.js";
import { meanElementPositionAU } from "./meanElements.js";

// Mean elements miss the last sample by up to 0.013 AU, larger than Mars is drawn. Fade
// that offset out over the following months so a planet never jumps at the boundary.
const JOIN_DAYS = 240;
function joinSamples(config, jd, mean) {
  const samples = config.ephemeris?.samples;
  if (!samples?.length) return mean;
  const edge = jd < samples[0].jd ? samples[0] : samples.at(-1);
  const t = Math.abs(jd - edge.jd) / JOIN_DAYS;
  if (t >= 1) return mean;
  const weight = (1 - t) ** 2 * (1 + 2 * t);
  const atEdge = meanElementPositionAU(config.name, edge.jd);
  return {
    x: mean.x + (edge.x - atEdge.x) * weight,
    y: mean.y + (edge.y - atEdge.y) * weight,
    z: mean.z + (edge.z - atEdge.z) * weight,
  };
}

export function getPlanetPositionAU(config, days) {
  const sampled = getInterpolatedEphemerisPositionAU(config, days);
  if (sampled) return sampled;
  // Outside the samples, JPL's mean elements stay within a planet's drawn radius for
  // decades. One epoch's osculating elements drift: Uranus was 0.5 AU off by 1986.
  const jd = config.kepler?.epochJD + days;
  const mean = meanElementPositionAU(config.name, jd);
  if (mean) return joinSamples(config, jd, mean);
  const radians = Math.PI / 180;
  const { x, y } = getOrbitalState(days, {
    a: config.orbitRadiusAU, e: config.info?.orbitalEccentricity ?? 0,
    w: (config.kepler?.argPeriapsisDeg ?? 0) * radians,
    M0: (config.kepler?.meanAnomalyDeg ?? 0) * radians,
  });
  const inclination = (config.kepler?.inclinationDeg ?? config.info?.orbitalInclinationDeg ?? 0) * radians;
  const node = (config.kepler?.longAscNodeDeg ?? 0) * radians;
  return {
    x: x * Math.cos(node) - y * Math.sin(node) * Math.cos(inclination),
    y: x * Math.sin(node) + y * Math.cos(node) * Math.cos(inclination),
    z: y * Math.sin(inclination),
  };
}

export function angleAtDays(days, periodDays, direction = 1, initialAngle = 0) {
  const period = Math.abs(periodDays);
  if (!Number.isFinite(period) || period === 0) return initialAngle;
  return normalizeAngle(initialAngle + ((days % period) / period) * 2 * Math.PI * direction);
}

// No measured epoch phases are available for these illustrative moon paths.
export function initialMoonPhase(config) {
  if (Number.isFinite(config.meanAnomalyDeg)) return config.meanAnomalyDeg * Math.PI / 180;
  return seedFromName(config.name ?? "moon") / 4294967296 * 2 * Math.PI;
}
