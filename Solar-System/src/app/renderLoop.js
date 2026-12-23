import * as THREE from "three";
import * as CONSTANTS from "../core/config.js";
import * as SceneSetup from "../rendering/scene.js";
import * as UI from "../ui/index.js";
import { CameraFollowController } from "../navigation/cameraFollow.js";
import { createDetailController } from "../rendering/detail.js";
import { createFastOrbitFade } from "../rendering/fastOrbits.js";
import { createPlanetMarkers } from "../rendering/markers.js";
import { createSunView } from "../rendering/sun.js";
import { advanceMoonClocks, resetMoonClocks, updatePositions, updateRotations } from "../simulation/bodyUpdates.js";
import { placeAsteroidBelt, showAsteroidRocks } from "../rendering/belts/asteroidBelt.js";
import { updateKuiperBelt } from "../rendering/belts/kuiperBelt.js";
import { updateJupiterTrojans } from "../rendering/belts/trojans.js";
import { getState, getSimulationSpeed, getSimulatedDays, setSimulatedDays, getAsteroidBelt } from "../core/state.js";
import { on } from "../core/events.js";

function frameBesidePanel(camera, selected) {
  const { innerWidth: width, innerHeight: height } = window;
  const card = document.querySelector(".learning-tools-tour:not([hidden]), #flightCard:not([hidden])");
  if ((!selected && !card) || document.body.classList.contains("presenting")) {
    if (camera.view?.enabled) camera.clearViewOffset();
    return;
  }
  const portrait = width <= 768 && height > width;
  const dock = document.getElementById("inspectionDock").getBoundingClientRect();
  const top = document.getElementById("metadataDock").getBoundingClientRect().bottom;
  const margin = height <= 580 ? 0.2 : 0.1;
  const x = portrait ? 0 : Math.round(Math.min(width * margin, dock.width * 0.46));
  const y = portrait ? Math.max(0, Math.round((height - top - dock.top) / 2)) : 0;
  const v = camera.view;
  if (!v?.enabled || v.offsetX !== x || v.offsetY !== y || v.width !== width || v.height !== height) {
    camera.setViewOffset(width, height, x, y, width, height);
  }
}

export function startAnimationLoop({ scene, camera, renderer, controls, clock, planets, celestialBodies, shadowManager, performanceTuner }) {
  let frameId = null, rendering = false, stopped = false;
  let lastDay = null, lastUiUpdate = 0, kuiperBelt = null;
  const starfield = scene.getObjectByName("starfield");
  const cameraFollow = new CameraFollowController();
  const detail = createDetailController(celestialBodies, renderer);
  const fadeFastOrbits = createFastOrbitFade(planets);
  const updateMarkers = createPlanetMarkers(scene, planets);
  const updateSun = createSunView(celestialBodies.find((body) => body.userData.type === "star"), celestialBodies);
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const listeners = new AbortController();
  const drawState = { frames: 0, lastFrameMs: 0 };
  renderer.userData.drawState = drawState;

  function wake() {
    if (stopped || rendering || frameId !== null || document.hidden) return;
    clock.start();
    frameId = requestAnimationFrame(animate);
  }
  function animate(timestamp) {
    frameId = null;
    if (stopped || document.hidden) return;
    rendering = true;
    const start = performance.now();
    const delta = Math.min(clock.getDelta(timestamp), 0.1);
    const speed = getSimulationSpeed();
    if (getSimulatedDays() !== lastDay) resetMoonClocks(planets); // jumped to another date
    const played = delta * speed * CONSTANTS.DAYS_PER_SIM_SECOND_AT_1X;
    if (speed !== 0) setSimulatedDays(getSimulatedDays() + played);
    const moonsMoving = advanceMoonClocks(planets, played, delta);
    const days = getSimulatedDays();
    const timeChanged = days !== lastDay;
    // Everything is placed here, for the date being drawn. The camera moves with the
    // followed body, so anything that lags it by a frame shakes on screen.
    if (timeChanged) {
      updatePositions(planets, days);
      getState().flightPath?.update(days);
      lastDay = days;
    }
    if (timeChanged || moonsMoving) updateRotations(planets, days);
    const belt = getAsteroidBelt();
    const kuiper = kuiperBelt ??= scene.getObjectByName("KuiperBelt");
    if (belt) placeAsteroidBelt(belt);
    if (kuiper?.visible) updateKuiperBelt(kuiper, delta);
    updateJupiterTrojans(scene, planets);
    cameraFollow.update(getState(), Math.max(delta, 1 / 120), reducedMotion.matches);
    const cameraChanged = controls.update();
    frameBesidePanel(camera, getState().selectedObject);
    UI.updateScaleBar(getState());
    camera.updateMatrixWorld();
    SceneSetup.updateBounceLight(camera, getState().selectedObject);
    const sharpening = detail.update(camera);
    const sunChanging = updateSun(camera, getState().selectedObject);
    fadeFastOrbits(delta, belt);
    updateMarkers(camera, renderer.domElement.clientHeight);
    if (belt) showAsteroidRocks(belt, camera, renderer.domElement.clientHeight);
    UI.updateOutlines();
    UI.updateDayCounter(days);
    const now = performance.now();
    const interval = speed !== 0 && delta > 0 ? performanceTuner?.tick(delta) ?? 33 : 0;
    if (now - lastUiUpdate >= interval || timeChanged) {
      lastUiUpdate = now;
      UI.updateInfoFollow(camera);
    }
    const craft = getState().flightPath?.craft;
    UI.updatePlanetLabels(camera, craft ? [...celestialBodies, craft] : celestialBodies);
    shadowManager.update(now);
    renderer.toneMappingExposure = THREE.MathUtils.clamp(
      THREE.MathUtils.mapLinear(camera.position.length(), 100, CONSTANTS.STARFIELD_RADIUS,
        CONSTANTS.TONE_MAPPING_EXPOSURE_MIN, CONSTANTS.TONE_MAPPING_EXPOSURE_MAX),
      CONSTANTS.TONE_MAPPING_EXPOSURE_MIN, CONSTANTS.TONE_MAPPING_EXPOSURE_MAX);
    // Stars are effectively at infinity: keep the sky centred on the camera so
    // zooming out never leaves it.
    starfield?.position.copy(camera.position);
    renderer.render(scene, camera);
    drawState.frames++; drawState.lastFrameMs = performance.now() - start;
    rendering = false;
    if (getSimulationSpeed() !== 0 || getState().frameRequested || cameraChanged || sunChanging || sharpening || moonsMoving) frameId = requestAnimationFrame(animate);
  }
  const unsubscribe = on("render", wake);
  controls.addEventListener("change", wake);
  for (const type of ["input", "change", "click", "toggle", "transitionend", "scroll"]) {
    document.addEventListener(type, wake, { capture: true, passive: true, signal: listeners.signal });
  }
  window.addEventListener("resize", wake, { signal: listeners.signal });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { cancelAnimationFrame(frameId); frameId = null; }
    else wake();
  }, { signal: listeners.signal });
  document.fonts?.ready.then(wake);
  wake();
  return () => {
    stopped = true; cancelAnimationFrame(frameId); unsubscribe(); listeners.abort();
    controls.removeEventListener("change", wake); detail.dispose();
  };
}
