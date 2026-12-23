import { isComet, trips, tripStops } from "../../data/trips.js";
import { DAYS_PER_SIM_SECOND_AT_1X, MAX_SIMULATION_SPEED } from "../core/config.js";
import { getState, setFlightPath, seekToDays, updateFollowTarget, stopCameraFollow } from "../core/state.js";
import { on } from "../core/events.js";
import { createComet } from "../rendering/comet.js";
import { createFlightPath } from "../rendering/flightPath.js";
import { updatePositions } from "../simulation/bodyUpdates.js";
import { captureView, restoreView } from "../navigation/history.js";
import { applySimulationSpeed, getResumeSpeed, isPausedSpeed, pacePlayback } from "./playback.js";
import { createPlanetLabel, removeLabel } from "./labels.js";
import { selectObject, deselectObject } from "./index.js";

const FOLLOW_DISTANCE = 130;
// A comet spends decades far out and weeks near the Sun, so its ride keeps its own pace:
// this many days per second at 1 AU, and more in proportion to the length of a year there.
const COMET_PACE = 7;
const COMET_TOP_PACE = 730; // two years a second, where Jupiter still takes six seconds per lap
const COMET_START_AU = 33; // just beyond Neptune, skipping the slow years farther out
const COMET_JOIN_AU = 29; // after a few seconds' look at the whole path, the camera joins the comet
const byId = (id) => document.getElementById(id);
const julianDay = (date) => Date.parse(date + "T12:00:00Z") / 86400000 + 2440587.5;
const isoDate = (jd) => new Date((jd - 2440587.5) * 86400000).toISOString().slice(0, 10);

/**
 * Flies a spacecraft's or comet's path in the main scene. The simulation date drives it
 * and the planets together, so each flyby happens beside its planet.
 */
export function setupFlightView({ epochJD, modes }) {
  const card = byId("flightCard"), progress = byId("flightProgress"), follow = byId("flightFollow");
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  let active = null;

  function seek(jd) {
    seekToDays(jd - epochJD);
    updatePositions(getState().planets);
    update(jd - epochJD);
  }

  function update(days) {
    const { path, samples, first, last } = active;
    const jd = days + epochJD;
    const state = path.moveTo(jd);
    // Stop once on reaching either end, so playback can still continue past it.
    const speed = getState().simulationSpeed;
    if ((speed > 0 && active.jd < last && jd >= last) || (speed < 0 && active.jd > first && jd <= first)) applySimulationSpeed(0);
    active.jd = jd;
    progress.value = String(toProgress(jd));
    byId("flightDate").textContent = jd < first - 0.5 ? "Before the record" : jd > last + 1 ? "After the record" : isoDate(jd);
    const distance = Math.hypot(state.x, state.y, state.z);
    byId("flightDistance").textContent = distance.toFixed(2) + " AU";
    byId("flightSpeed").textContent = state.speedKms.toFixed(1) + " km/s";
    progress.setAttribute("aria-valuetext", isoDate(Math.max(samples[0][0], Math.min(last, jd))));
    if (active.comet) ride(distance);
  }

  // A comet's rows crowd together near the Sun, so its slider counts rows instead of days.
  function toProgress(jd) {
    const { samples, comet } = active;
    if (!comet) return jd;
    const next = samples.findIndex((row) => row[0] > jd);
    if (next <= 0) return next === 0 ? 0 : samples.length - 1;
    return next - 1 + (jd - samples[next - 1][0]) / (samples[next][0] - samples[next - 1][0]);
  }
  function fromProgress(value) {
    const { samples, comet } = active;
    if (!comet) return value;
    const row = Math.min(samples.length - 2, Math.floor(value));
    return samples[row][0] + (value - row) * (samples[row + 1][0] - samples[row][0]);
  }

  function ride(distance) {
    if (active.pace) {
      const speed = Math.abs(getState().simulationSpeed || getResumeSpeed());
      // Any other speed was chosen on the speed control, which then stays in charge.
      const expected = [active.pace, Math.min(MAX_SIMULATION_SPEED, active.pace)];
      if (!expected.some((value) => Math.abs(speed - value) < 1e-9)) active.pace = null;
      else {
        active.pace = Math.min(COMET_TOP_PACE, COMET_PACE * distance ** 1.5) / DAYS_PER_SIM_SECOND_AT_1X;
        pacePlayback(active.pace);
      }
    }
    if (active.joinAt && distance < active.joinAt) { active.joinAt = null; followCraft(); }
  }

  // Leave a margin for the timeline and card, which cover the edges of the view.
  function showWholePath() {
    const { center, radius } = active.path.bounds;
    // In portrait the card covers the lower part of the view, not one side.
    modes.presets.fit(center, radius * (innerWidth < innerHeight ? 1.7 : 1.35));
  }

  // At a flyby, come close enough to see even Pluto beside the craft, from its sunlit side.
  function followCraft(planet) {
    if (getState().selectedObject) deselectObject();
    active.path.craft.userData.atPlanet = Boolean(planet);
    updateFollowTarget(active.path.craft, planet ? Math.min(FOLLOW_DISTANCE, 14 * planet.userData.displayRadius) : FOLLOW_DISTANCE);
  }

  function open(name, { jd, play = true } = {}) {
    const before = active?.before ?? { view: captureView(), days: getState().simulatedDays,
      speed: getResumeSpeed(), paused: isPausedSpeed(getState().simulationSpeed) };
    close({ restore: false });
    const samples = trips[name].points;
    const comet = isComet(name) && !getState().renderer.isWebGPURenderer ? createComet(name, samples) : null;
    const first = samples[0][0], last = samples.at(-1)[0];
    const path = createFlightPath(getState().scene, name, samples, comet);
    path.craft.userData.onSelect = () => followCraft();
    active = { name, path, samples, first, last, before, jd: first, comet: isComet(name), pace: null, joinAt: null };
    setFlightPath({ craft: path.craft, update });
    createPlanetLabel(path.craft);

    byId("flight-title").textContent = name;
    byId("flightInterval").textContent = active.comet ? "Speed" : `Speed (${samples[1][0] - samples[0][0]}-day average)`;
    byId("flightNote").textContent = active.comet
      ? "JPL Horizons prediction for its next visit. The tails are simulated on the orbits’ AU scale. The nucleus has its measured proportions but is enlarged, and its spin is slowed. Craters, jets and brightness are illustrative. Planets circling too fast to see are hidden until time slows."
      : "JPL Horizons positions joined by straight lines. Distances share the orbits’ AU scale; planets are enlarged.";
    progress.step = active.comet ? "any" : "1";
    progress.min = String(toProgress(first));
    progress.max = String(toProgress(last));
    byId("flightStops").replaceChildren(...tripStops[name].map(([place, date]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = place;
      button.title = `${place}, ${date}`;
      button.addEventListener("click", () => {
        applySimulationSpeed(0);
        active.joinAt = null;
        seek(Math.min(last, julianDay(date)));
        followCraft(active.comet ? null : getState().planets.find((body) => body.userData.name === place.split(" ")[0]));
      });
      return button;
    }));
    card.hidden = false;
    if (getState().selectedObject) deselectObject();
    const [start] = active.comet ? samples.find(([, x, y, z]) => Math.hypot(x, y, z) < COMET_START_AU) : samples[0];
    seek(jd ?? start);
    showWholePath();
    applySimulationSpeed(MAX_SIMULATION_SPEED);
    if (active.comet) {
      active.pace = MAX_SIMULATION_SPEED;
      if (play) active.joinAt = COMET_JOIN_AU;
    }
    if (!play) applySimulationSpeed(0);
    // Closing the Explore dialog returns focus to its button, where Space would reopen it.
    card.focus({ preventScroll: true });
  }

  // Closing returns to the speed, date and view from before the flight, because a
  // mission would otherwise leave the scene decades in the past. Callers that set
  // their own date and view next pass restore: false.
  function close({ restore = true } = {}) {
    if (!active) return;
    const { path, before } = active;
    if (getState().followTarget === path.craft) stopCameraFollow();
    active = null;
    setFlightPath(null);
    removeLabel(path.craft);
    path.dispose();
    card.hidden = true;
    applySimulationSpeed(before.speed);
    if (before.paused) applySimulationSpeed(0);
    if (!restore) return;
    seekToDays(before.days);
    updatePositions(getState().planets);
    restoreView(before.view, selectObject, deselectObject);
  }

  progress.addEventListener("input", () => seek(fromProgress(progress.valueAsNumber)), options);
  // Moving the camera, or choosing a view, means the ride should leave it alone.
  const keepCamera = () => { if (active) active.joinAt = null; };
  getState().controls.addEventListener("start", keepCamera);
  for (const id of ["flightFollow", "flightOverview"]) byId(id).addEventListener("click", keepCamera, options);
  follow.addEventListener("click", () => {
    if (getState().followTarget === active.path.craft) stopCameraFollow(); else followCraft();
  }, options);
  byId("flightOverview").addEventListener("click", showWholePath, options);
  byId("flightClose").addEventListener("click", () => close(), options);
  const unsubscribe = on("tracking", () => {
    const tracking = Boolean(active) && getState().followTarget === active.path.craft;
    follow.setAttribute("aria-pressed", String(tracking));
    follow.textContent = tracking ? "Following" : "Follow";
  });

  return {
    open, close, follow: followCraft,
    current: () => active?.name ?? null,
    destroy() { close({ restore: false }); listeners.abort(); unsubscribe(); getState().controls?.removeEventListener("start", keepCamera); },
  };
}
