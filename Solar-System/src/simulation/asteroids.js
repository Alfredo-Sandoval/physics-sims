import { meanMotion } from "./kepler.js";

// Date of the elements in data/asteroids.bin, printed by scripts/build_asteroids.py.
const ASTEROID_EPOCH_JD = 2461200.5;
const TURN = 2 * Math.PI / 65536;
// One uint16 column each, in file order. Keep equal to build_asteroids.py.
const SCALES = [5 / 65535, 1 / 65535, TURN, TURN, TURN, TURN, 1 / 64, 1 / 65535];

/**
 * Asteroids from largest to smallest, with M0 moved to simulated day 0 (epochJD).
 * An albedo of 0 means JPL lists none.
 */
export function decodeAsteroids(buffer, epochJD) {
  const values = new Uint16Array(buffer);
  const count = values.length / SCALES.length;
  return Array.from({ length: count }, (_, row) => {
    const [a, e, i, Omega, omega, M, diameterKm, albedo] =
      SCALES.map((scale, column) => values[column * count + row] * scale);
    const n = meanMotion(a);
    return { a, e, i, Omega, omega, M0: M + n * (epochJD - ASTEROID_EPOCH_JD), T: 2 * Math.PI / n, diameterKm, albedo };
  });
}

export async function loadAsteroids(epochJD) {
  const response = await fetch(new URL("../../data/asteroids.bin", import.meta.url));
  if (!response.ok) throw new Error(`Asteroid catalog: HTTP ${response.status}`);
  return decodeAsteroids(await response.arrayBuffer(), epochJD);
}
