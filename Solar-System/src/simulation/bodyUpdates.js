import * as THREE from "three";
import * as CONSTANTS from "../core/config.js";
import { getSimulatedDays } from "../core/state.js";
import { getPlanetPositionAU, angleAtDays } from "./positions.js";
import { getMoonLocalPosition, getMoonOrbitFrameQuaternion, getMoonOrbitLineQuaternion } from "./moonPosition.js";
import { eclipticToScene } from "./frames.js";
import { applyMoonJ2PrecessionAtTime, getPlanetRadiusForMoonPrecession } from "./orbitalRuntime.js";

const moonPosition = new THREE.Vector3();
const moonOrbitFrame = new THREE.Quaternion();
const SPIN_AXIS = new THREE.Vector3(0, 1, 0);

// Mean anomaly runs at the anomalistic rate when the perigee itself moves.
const lapDays = (moon) => Math.abs(moon.userData.config.anomalisticPeriodDays ?? moon.userData.config.orbitalPeriod);

function moonsOf(group) {
  const ud = group.userData;
  if (!ud.__moonMeshes) {
    ud.__moonMeshes = [];
    group.traverse((child) => { if (child.isMesh && child.userData.type === "moon") ud.__moonMeshes.push(child); });
  }
  return ud.__moonMeshes;
}

/**
 * Advances the moons' clocks by one frame of playback. Each moon follows the real date
 * until its planet's quickest moon would lap faster than MIN_MOON_LAP_SECONDS. Beyond
 * that the whole system slows together, which keeps the moons' pace relative to each
 * other real, and each moon records how far it has fallen behind. Once there is time to
 * spare, or playback pauses, every moon returns to its place for the date.
 * Returns whether any moon is still away from that place.
 */
export function advanceMoonClocks(planets, playedDays, seconds) {
  let away = false;
  for (const planet of planets) {
    const moons = moonsOf(planet);
    if (!moons.length) continue;
    const lapSeconds = planet.userData.config.facesMoon ? CONSTANTS.MIN_LOCKED_PAIR_LAP_SECONDS : CONSTANTS.MIN_MOON_LAP_SECONDS;
    const mostDays = Math.min(...moons.map(lapDays)) * seconds / lapSeconds;
    const skippedDays = playedDays - THREE.MathUtils.clamp(playedDays, -mostDays, mostDays);
    const spareTurn = mostDays > 0 ? 2 * Math.PI * seconds / CONSTANTS.MIN_MOON_LAP_SECONDS * (1 - Math.min(1, Math.abs(playedDays) / mostDays)) : 0;
    for (const moon of moons) {
      const mu = moon.userData;
      let lag = mu.lag ?? 0;
      if (skippedDays) {
        lag = THREE.MathUtils.euclideanModulo(lag + 2 * Math.PI * (skippedDays / lapDays(moon) % 1) * mu.orbitDirection + Math.PI, 2 * Math.PI) - Math.PI;
      } else if (lag) {
        away = true;
        const turn = Math.min(spareTurn, Math.abs(lag) * (1 - Math.exp(-8 * seconds)));
        lag = Math.abs(lag) < 0.001 ? 0 : lag - Math.sign(lag) * turn;
      }
      mu.lag = lag;
      away ||= lag !== 0;
    }
  }
  return away;
}
/** Puts every moon in its place for the date, as after a jump to another date. */
export function resetMoonClocks(planets) {
  for (const moon of planets.flatMap(moonsOf)) moon.userData.lag = 0;
}

// Real rotation periods, slowed evenly so surfaces stay readable, with a cap for slow turners.
export function displayedSpinPeriod(periodDays) {
  return Math.min(Math.abs(periodDays) * CONSTANTS.PLANET_SPIN_SLOWDOWN,
    CONSTANTS.MAX_PLANET_SPIN_SECONDS_AT_1X * CONSTANTS.DAYS_PER_SIM_SECOND_AT_1X);
}

export function updatePositions(planets, days = getSimulatedDays()) {
  for (const group of planets) {
    const position = getPlanetPositionAU(group.userData.config, days);
    eclipticToScene(position.x, position.y, position.z, group.position).multiplyScalar(CONSTANTS.ORBIT_SCALE_FACTOR);
  }
}

export function updateRotations(planets, days = getSimulatedDays()) {
  for (const group of planets) {
    const ud = group.userData;
    const mesh = ud.planetMesh;
    const surfacePeriod = displayedSpinPeriod(ud.config.rotationPeriod);
    mesh.rotation.y = angleAtDays(days, surfacePeriod, ud.rotationDirection);
    const clouds = mesh.userData.cloudMesh;
    if (clouds) clouds.rotation.y = angleAtDays(days, surfacePeriod / CONSTANTS.CLOUD_ROTATION_SPEED_MULTIPLIER, ud.rotationDirection);
    for (const moon of moonsOf(group)) {
      const mu = moon.userData;
      mu.currentMeanAnomaly = angleAtDays(days, lapDays(moon), mu.orbitDirection, mu.initialMeanAnomaly - (mu.lag ?? 0));
      mu.currentAngle = mu.currentMeanAnomaly;
      applyMoonJ2PrecessionAtTime(mu, ud.name, getPlanetRadiusForMoonPrecession(ud), days);
      moon.position.copy(getMoonLocalPosition(mu.currentMeanAnomaly, mu, ud.spinFrameQuaternion, moonPosition));
      getMoonOrbitFrameQuaternion(mu, ud.spinFrameQuaternion, moonOrbitFrame);
      if (mu.orbitLine) getMoonOrbitLineQuaternion(mu, ud.spinFrameQuaternion, mu.orbitLine.quaternion);
      // Locked moons turn with their mean orbital position, keeping the map's centre
      // (local +X, longitude 0) toward the planet up to libration.
      const spin = mu.config.tidallyLocked
        ? mu.currentMeanAnomaly + (mu.orbitArgPeriapsisRad || 0) + Math.PI
        : angleAtDays(days, displayedSpinPeriod(mu.config.rotationPeriod), mu.rotationDirection, mu.initialMeanAnomaly);
      moon.quaternion.setFromAxisAngle(SPIN_AXIS, spin).premultiply(moonOrbitFrame);
      // Pluto and Charon are locked to each other: longitude 0 always faces the moon.
      if (mu.name === ud.config.facesMoon) {
        mesh.rotation.y = mu.currentMeanAnomaly + mu.orbitArgPeriapsisRad + mu.orbitAscendingNodeRad;
      }
    }
  }
}
