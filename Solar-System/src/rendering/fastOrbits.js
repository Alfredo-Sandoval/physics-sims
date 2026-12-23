import * as THREE from "three";
import { DAYS_PER_SIM_SECOND_AT_1X } from "../core/config.js";
import { getFollowTarget, getSelectedObject, getSimulationSpeed } from "../core/state.js";

// A body that laps its orbit in a second or two flickers instead of moving. Those fade
// out until time slows, and their orbit lines stay. Seconds per lap: gone, then solid.
const PLANET_LAP = [1.5, 2.5]; // Mercury takes 2.9 seconds at the speed control's top rate
export const ASTEROID_LAP = [2.5, 5]; // a swarm turning together is harder to watch

/** Returns a function that sets each body's userData.presence, from 0 (hidden) to 1. */
export function createFastOrbitFade(planets) {
  let rate = 0; // days per second, eased so bodies fade instead of blinking
  return function update(delta, belt) {
    const target = Math.abs(getSimulationSpeed()) * DAYS_PER_SIM_SECOND_AT_1X;
    rate = target === 0 ? 0 : THREE.MathUtils.damp(rate, target, 6, delta);
    const kept = new Set([getFollowTarget(), getSelectedObject()]);
    for (const body of [...kept]) body?.traverseAncestors((ancestor) => kept.add(ancestor));
    const fade = (body, [gone, solid]) => {
      const lap = body.userData.config.info.orbitalPeriod / rate;
      body.userData.presence = rate === 0 || kept.has(body) ? 1 : THREE.MathUtils.smoothstep(lap, gone, solid);
    };
    for (const planet of planets) {
      fade(planet, PLANET_LAP);
      planet.visible = planet.userData.presence > 0.05;
    }
    if (!belt) return;
    for (const asteroid of belt.userData.named) fade(asteroid, ASTEROID_LAP);
    belt.userData.setRate(rate);
  };
}
