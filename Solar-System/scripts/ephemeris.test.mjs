import { readFile } from "node:fs/promises";
import { getPlanetPositionAU } from "../src/simulation/positions.js";
import { getInterpolatedEphemerisPositionAU } from "../src/simulation/orbitalRuntime.js";
import { meanElementPositionAU, orbitPoint } from "../src/simulation/meanElements.js";
import { decodeAsteroids } from "../src/simulation/asteroids.js";
import { resonanceAU, stackAsteroids } from "../src/simulation/beltGaps.js";
import { eccentricAnomaly, normalizeAngle } from "../src/simulation/kepler.js";
import { flightStateAt } from "../src/simulation/flightPosition.js";
import { flights, encounters } from "../data/flights.js";
import { comets } from "../data/comets.js";

const planets = JSON.parse(await readFile(new URL("../data/solar-system.json", import.meta.url), "utf8"));
let checks = 0;
function assert(condition, message) {
  if (!condition) throw new Error(message);
  checks++;
}

for (const config of planets) {
  const samples = config.ephemeris.samples;
  // Stored Horizons samples are the oracle, independent of either runtime solver.
  for (const index of [0, 65, 173, 365, 620, samples.length - 1]) {
    const sample = samples[index];
    const days = sample.jd - config.kepler.epochJD;
    const actual = getPlanetPositionAU(config, days);
    assert(Math.hypot(actual.x - sample.x, actual.y - sample.y, actual.z - sample.z) < 1e-12,
      `${config.name} must use the recorded Horizons position at sample ${index}`);
  }
  // The solver changes at either end of the samples; the planet must not jump there.
  for (const [edge, outside] of [[samples[0], -1e-6], [samples.at(-1), 1e-6]]) {
    const next = getPlanetPositionAU(config, edge.jd + outside - config.kepler.epochJD);
    assert(Math.hypot(next.x - edge.x, next.y - edge.y, next.z - edge.z) < 1e-5,
      `${config.name} moves smoothly past the end of its samples`);
  }
  for (const jd of [samples[0].jd - 1, samples.at(-1).jd + 1]) {
    const days = jd - config.kepler.epochJD;
    assert(getInterpolatedEphemerisPositionAU(config, days) === null,
      `${config.name} must identify dates outside its ephemeris coverage`);
    const position = getPlanetPositionAU(config, days);
    assert([position.x, position.y, position.z].every(Number.isFinite),
      `${config.name} must still propagate outside its ephemeris coverage`);
  }
}

const separation = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
for (const config of planets) {
  // Mean elements leave out mutual perturbations, which are largest for Saturn.
  const worst = Math.max(...config.ephemeris.samples.map((sample) =>
    separation(meanElementPositionAU(config.name, sample.jd), sample)));
  assert(worst < 0.02, `${config.name}'s mean elements stay near Horizons (${worst.toFixed(4)} AU off)`);
}

// Horizons positions of the two largest asteroids check the catalog's elements, epoch and
// column order. Two-body orbits leave out Jupiter's pull, so the error grows with time.
const catalog = await readFile(new URL("../data/asteroids.bin", import.meta.url));
const epochJD = planets[0].kepler.epochJD;
const asteroids = decodeAsteroids(new Uint8Array(catalog).buffer, epochJD);
for (const [name, index, jd, x, y, z, limit] of [
  ["Ceres", 0, 2460780.5, 2.705187515, -1.143307892, -0.534549198, 0.002],
  ["Ceres", 0, 2461397.5, -0.590434061, 2.539779720, 0.189162282, 0.002],
  ["Ceres", 0, 2464328.5, 2.818988741, 0.615330242, -0.498649054, 0.03],
  ["Vesta", 1, 2460780.5, -1.753384075, -1.286582926, 0.251705430, 0.002],
  ["Vesta", 1, 2461397.5, 2.004090000, 1.500261035, -0.288567585, 0.002],
  ["Vesta", 1, 2464328.5, -0.487888004, 2.501525834, -0.014310789, 0.03],
]) {
  const { a, e, i, Omega, omega, M0, T } = asteroids[index];
  const E = eccentricAnomaly(normalizeAngle(M0 + 2 * Math.PI * (jd - epochJD) / T), e);
  const miss = separation(orbitPoint({ a, e, i, Ω: Omega, ω: omega }, E), { x, y, z });
  assert(miss < limit, `${name} is near its Horizons position at JD ${jd} (${miss.toFixed(4)} AU off)`);
}
assert(asteroids.every(({ a, e }) => a > 1.8 && a < 4.6 && e < 0.6), "every asteroid orbits between Mars and Jupiter");

// Jupiter's three widest gaps must be empty in the real catalog, at the places the graph marks.
const { countAt } = stackAsteroids(asteroids);
const jupiterAU = planets.find(({ name }) => name === "Jupiter").orbitRadiusAU;
for (const ratio of [[3, 1], [5, 2], [2, 1]]) {
  const a = resonanceAU(ratio, jupiterAU);
  const beside = Math.max(...[0.04, 0.05, 0.06, 0.07].map((away) => countAt(a - away)));
  assert(countAt(a) < 0.2 * beside, `the ${ratio.join(":")} gap is empty (${countAt(a)} asteroids, ${beside} beside it)`);
}

// Real flybys check the solver decades from the samples. Every pass was within 0.07 AU
// of the planet, and straight segments between samples cut the corner slightly.
for (const [name, stops] of Object.entries(encounters)) {
  const { points } = flights[name];
  for (const [place, date] of stops) {
    const config = planets.find((planet) => place.startsWith(planet.name));
    if (!config) continue;
    const jd = Date.parse(date + "T12:00:00Z") / 86400000 + 2440587.5;
    const miss = separation(flightStateAt(points, jd), getPlanetPositionAU(config, jd - config.kepler.epochJD));
    assert(miss < 0.1, `${name} reaches ${config.name} on ${date} (${miss.toFixed(3)} AU away)`);
  }
  const [first, second] = points;
  const middle = flightStateAt(points, (first[0] + second[0]) / 2);
  assert(Math.abs(middle.x - (first[1] + second[1]) / 2) < 1e-12, `${name} is interpolated between samples`);
  assert(flightStateAt(points, first[0] - 100).x === first[1] && flightStateAt(points, points.at(-1)[0] + 100).x === points.at(-1)[1],
    `${name} holds its first and last recorded positions outside the record`);
}

// Horizons positions on dates between the comet's rows, where the app draws a curve.
const halley = comets["Halley's Comet"].points;
for (const [jd, x, y, z] of [
  [2469807.5, -9.50432705, 20.28779024, -5.96421605],
  [2474057.5, -0.28400069, -0.71901056, 0.03960987],
]) {
  assert(halley.every((row) => row[0] !== jd), `JD ${jd} is between rows`);
  const miss = separation(flightStateAt(halley, jd), { x, y, z });
  assert(miss < 2e-5, `Halley's Comet is at its Horizons position at JD ${jd} (${miss.toExponential(1)} AU off)`);
}
const fastest = Math.max(...halley.map(([jd]) => flightStateAt(halley, jd).speedKms));
assert(Math.abs(fastest - 54.2) < 0.3, `Halley's Comet rounds the Sun at ${fastest.toFixed(1)} km/s`);
console.log(`Ephemeris contracts passed (${checks} checks across ${planets.length} planets)`);
