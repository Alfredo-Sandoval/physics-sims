import { on, emit } from "../core/events.js";
import { rememberView, hasPreviousView, restorePreviousView, clearViewHistory } from "../navigation/history.js";
import * as THREE from "three";
import * as CONSTANTS from "../core/config.js";
import { selectObject, deselectObject } from "./index.js";
import { getSelectedObject, getCamera, getControls, getRenderer, getFollowTarget, getState,
  updateFollowTarget, stopCameraFollow, cancelCameraFraming, findCelestialBodyByName } from "../core/state.js";
import { initPlaybackControls, cleanupPlaybackControls } from "./playback.js";
import { getInnerSystemCameraPosition } from "../rendering/scene.js";
import { setLabelVisibility } from "./labels.js";

let navigationSubscriptions = [];
let selectionChangeHandler;
let panelListeners;
const SCALE_MODE_ENHANCED = "enhanced";
const SCALE_MODE_RELATIVE = "relative";
function listen(target, type, handler) {
  target?.addEventListener(type, handler, { signal: panelListeners.signal });
}

function broadcastUiModeEvent(name, detail) {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}
function getScaleMultiplierFromProfile(profile, mode) {
  if (!profile || typeof profile !== "object") return null;
  const raw =
    mode === SCALE_MODE_RELATIVE
      ? Number(profile.relative)
      : Number(profile.enhanced);
  return Number.isFinite(raw) && raw > 0 ? raw : null;
}

function applyScaleModeToScene(scene, mode) {
  if (!scene) return;
  scene.traverse((object) => {
    const profile = object.userData?.scaleModeProfile;
    const scale = getScaleMultiplierFromProfile(profile, mode);
    if (!Number.isFinite(scale)) return;
    object.scale.setScalar(scale);
  });

  scene.traverse((object) => {
    const ud = object.userData;
    if (!ud?.isSelectable) return;
    const enhanced = Number(ud.displayRadiusEnhanced);
    const relative = Number(ud.displayRadiusRelative);
    if (mode === SCALE_MODE_RELATIVE && Number.isFinite(relative) && relative > 0) {
      ud.displayRadius = relative;
      return;
    }
    if (Number.isFinite(enhanced) && enhanced > 0) {
      ud.displayRadius = enhanced;
    }
  });

  const selected = getSelectedObject();
  if (selected && getFollowTarget() === selected) {
    updateFollowTarget(selected, undefined, getState().systemView);
  }
}

function applyScaleMode(scaleModeBtn, scaleIndicator, scene, mode) {
  const activeMode = mode === SCALE_MODE_RELATIVE ? SCALE_MODE_RELATIVE : SCALE_MODE_ENHANCED;
  const isRelativeMode = activeMode === SCALE_MODE_RELATIVE;
  const modeLabel = isRelativeMode ? "Planets to Scale" : "Enhanced";
  const indicatorText = isRelativeMode
    ? "Relative sizes (Sun not to scale)"
    : "Enhanced scale";

  document.body.dataset.scaleMode = activeMode;
  document.documentElement.dataset.scaleMode = activeMode;

  if (scaleModeBtn) {
    scaleModeBtn.textContent = `Scale Mode: ${modeLabel}`;
    scaleModeBtn.setAttribute("aria-pressed", String(isRelativeMode));
  }
  if (scaleIndicator) {
    scaleIndicator.textContent = indicatorText;
    scaleIndicator.dataset.scaleMode = activeMode;
  }

  applyScaleModeToScene(scene, activeMode);
  broadcastUiModeEvent("solar-system:scale-mode-changed", { mode: activeMode });
  return activeMode;
}

function applyFocusMode(focusModeBtn, enabled) {
  const isEnabled = enabled === true;
  document.body.classList.toggle("focus-mode", isEnabled);
  document.body.dataset.focusMode = isEnabled ? "on" : "off";
  document.documentElement.dataset.focusMode = isEnabled ? "on" : "off";

  if (focusModeBtn) {
    focusModeBtn.textContent = isEnabled ? "Focus Mode: On" : "Focus Mode: Off";
    focusModeBtn.setAttribute("aria-pressed", String(isEnabled));
  }

  broadcastUiModeEvent("solar-system:focus-mode-changed", { enabled: isEnabled });
  return isEnabled;
}

function setupNavigation(planetConfigs, selectable, layers) {
  const back = document.getElementById("backViewBtn");
  const follow = document.getElementById("trackBodyBtn");
  const system = document.getElementById("systemBtn");
  const motion = document.getElementById("motionNote");
  const syncNavigation = () => {
    back.disabled = !hasPreviousView();
    const selected = getSelectedObject();
    const tracking = Boolean(selected && getFollowTarget() === selected);
    motion.hidden = !selected || selected.userData.type === "star";
    const lunar = selected?.userData.type === "moon" || getState().systemView;
    motion.textContent = lunar ? "Illustrative moon orbits and spin" : "Illustrative spin";
    follow.disabled = !selected;
    const action = tracking ? "Following" : "Follow";
    follow.querySelector("span").textContent = action;
    follow.setAttribute("aria-label", action + " " + (selected?.userData.name ?? "selected body"));
    system.hidden = !selected?.userData.config?.moons?.length && selected?.userData.type !== "moon";
    follow.setAttribute("aria-pressed", String(tracking));
  };
  navigationSubscriptions.forEach((unsubscribe) => unsubscribe());
  navigationSubscriptions = [on("history", syncNavigation), on("tracking", syncNavigation)];
  listen(window, "solar-system:selection-changed", syncNavigation);
  listen(back, "click", () => restorePreviousView(selectObject, deselectObject));
  listen(follow, "click", () => {
    const selected = getSelectedObject();
    if (!selected) return;
    if (getFollowTarget() === selected) stopCameraFollow();
    else {
      const center = selected.getWorldPosition(new THREE.Vector3()).project(getCamera());
      updateFollowTarget(selected);
      // Keep a deliberate pan or zoom only while the target is still visible.
      if (Math.abs(center.x) < 1 && Math.abs(center.y) < 1 && Math.abs(center.z) < 1) cancelCameraFraming();
    }
    syncNavigation();
  });
  listen(system, "click", () => {
    const selected = getSelectedObject();
    if (!selected) return;
    const name = selected.userData.parentPlanetName ?? selected.userData.name;
    frameSystem(findCelestialBodyByName(name, selectable), layers);
  });
  syncNavigation();
  setupDropdowns(planetConfigs, selectable);
}

function setupDropdowns(planetConfigs, selectable) {
  const planetNav = document.getElementById("planetNav");
  const moonNav = document.getElementById("moonNav");

  // Build planet-to-moons mapping from planetConfigs
  const planetMoonsMap = new Map();
  if (Array.isArray(planetConfigs)) {
    planetConfigs.forEach((cfg) => {
      if (cfg.name && Array.isArray(cfg.moons) && cfg.moons.length > 0) {
        planetMoonsMap.set(cfg.name, cfg.moons.map((m) => m.name));
      }
    });
  }

  // Helper to update moon dropdown based on selected planet
  const updateMoonDropdown = (planetName) => {
    if (!moonNav) return;

    const moons = planetMoonsMap.get(planetName);
    // Clear existing options
    while (moonNav.firstChild) moonNav.removeChild(moonNav.firstChild);

    if (moons && moons.length > 0) {
      moonNav.disabled = false;
      const defaultOpt = document.createElement("option");
      defaultOpt.value = "";
      defaultOpt.textContent = `-- Select Moon (${moons.length}) --`;
      moonNav.appendChild(defaultOpt);

      moons.forEach((moonName) => {
        const opt = document.createElement("option");
        opt.value = moonName;
        opt.textContent = moonName;
        moonNav.appendChild(opt);
      });
    } else {
      moonNav.disabled = true;
      const defaultOpt = document.createElement("option");
      defaultOpt.value = "";
      defaultOpt.textContent = planetName === "Sun" || planetName === "Mercury" || planetName === "Venus"
        ? "-- No moons --"
        : "-- Select a planet first --";
      moonNav.appendChild(defaultOpt);
    }
  };

  if (selectionChangeHandler) window.removeEventListener("solar-system:selection-changed", selectionChangeHandler);
  selectionChangeHandler = (event) => {
    const { name, type, parentPlanetName } = event.detail;
    const planetName = type === "moon" ? parentPlanetName : name;
    if (planetNav) planetNav.value = planetName || "";
    updateMoonDropdown(planetName);
    if (moonNav && type === "moon") moonNav.value = name;
  };
  listen(window, "solar-system:selection-changed", selectionChangeHandler);

  for (const select of [planetNav, moonNav]) {
    listen(select, "change", () => {
      const body = findCelestialBodyByName(select.value, selectable);
      if (body) selectObject(body);
    });
  }
}

function frameSystem(planet, layers) {
  selectObject(planet);
  layers.set({ ...layers.read(), moonLabels: true, planetLabels: true, orbits: true });
  updateFollowTarget(planet, undefined, true);
}

function setupCameraPresets(planetConfigs) {
  // OrbitControls only reads camera.up at construction, so every preset keeps +Y up.
  const getFitDistance = (camera, radius) => {
    const halfFov = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.min(1, camera.aspect));
    return radius / Math.sin(halfFov) * 1.12;
  };
  const setCameraView = (position, { keepSelection = false } = {}) => {
    const camera = getCamera();
    const controlsRef = getControls();
    if (!camera || !controlsRef) return;
    rememberView();
    if (!keepSelection) deselectObject();
    stopCameraFollow();
    // Flush residual drag damping before applying an explicit view preset.
    const damping = controlsRef.enableDamping;
    controlsRef.enableDamping = false;
    controlsRef.update();
    camera.position.copy(position);
    camera.up.set(0, 1, 0);
    camera.near = 0.1;
    camera.updateProjectionMatrix();
    controlsRef.target.set(0, 0, 0);
    controlsRef.update();
    controlsRef.enableDamping = damping;
  };

  for (const [id, factor] of [["zoomIn", 0.75], ["zoomOut", 1 / 0.75]]) {
    listen(document.getElementById(id), "click", () => {
      const { target } = getControls();
      const camera = getCamera();
      cancelCameraFraming();
      camera.position.sub(target).multiplyScalar(factor).add(target);
      getControls().update();
      emit("render");
    });
  }
  function inner() {
    const camera = getCamera();
    if (camera) setCameraView(getInnerSystemCameraPosition(camera));
  }
  listen(document.getElementById("resetCameraBtn"), "click", inner);
  listen(document.getElementById("wholeSystemBtn"), "click", () => {
    const camera = getCamera();
    if (!camera) return;
    const radius = Math.max(...planetConfigs.map((cfg) =>
      cfg.orbitRadiusAU * (1 + (cfg.info?.orbitalEccentricity || 0)) * CONSTANTS.ORBIT_SCALE_FACTOR));
    setCameraView(new THREE.Vector3(1, 0.8, 1).normalize().multiplyScalar(getFitDistance(camera, radius)));
  });
  // View from ecliptic north (+Y); +X is screen-right, prograde is CCW. A tiny +Z
  // offset keeps screen-up on −Z without leaving OrbitControls at its pole singularity.
  // A selected body stays selected and in view.
  function topDown(radius = 0) {
    const camera = getCamera();
    if (!camera) return;
    const selected = getSelectedObject();
    const selectedRadius = selected ? selected.getWorldPosition(new THREE.Vector3()).length() * 1.15 : 0;
    const distance = radius ? getFitDistance(camera, radius) :
      Math.max(camera.position.length(), CONSTANTS.DEFAULT_CAMERA_DISTANCE, getFitDistance(camera, selectedRadius));
    setCameraView(new THREE.Vector3(0, distance, distance * 2e-6), { keepSelection: true });
  }
  listen(document.getElementById("topDownBtn"), "click", () => topDown());
  return { inner, topDown };
}

function highlightBelt(asteroidBelt, asteroidBeltHighlighted) {
  // The belt switches representation as the camera moves. Tint all levels together.
  asteroidBelt.userData.highlighted = asteroidBeltHighlighted;
  const impostor = asteroidBelt.getObjectByName("AsteroidBeltImpostor");
  if (impostor && impostor.material) {
    if (asteroidBeltHighlighted) {
      impostor.material.color.setHex(0xff8c42);
      impostor.material.opacity = 0.07;
    } else {
      impostor.material.color.setHex(0x88837a);
      impostor.material.opacity = 0.16;
    }
  }

  // Toggle emissive glow on all asteroid materials
  if (asteroidBelt.userData?.materials) {
    asteroidBelt.userData.materials.forEach((material) => {
      if (asteroidBeltHighlighted) {
        material.emissive.setHex(0x8b4513);
        material.emissiveIntensity = 0.4;
      } else {
        material.emissive.setHex(0x000000);
        material.emissiveIntensity = 0;
      }
    });
  }

  const dustMaterial = asteroidBelt.userData?.dustMaterial;
  if (dustMaterial) {
    dustMaterial.color.setHex(asteroidBeltHighlighted ? 0xffc375 : 0xffffff);
    dustMaterial.opacity = asteroidBeltHighlighted ? 0.95 : 0.35;
    dustMaterial.size = asteroidBeltHighlighted ? 3.2 : 1.2;
    if (dustMaterial.sizeAttenuation === asteroidBeltHighlighted) {
      dustMaterial.sizeAttenuation = !asteroidBeltHighlighted;
      dustMaterial.needsUpdate = true;
    }
  }

  // Toggle glow on named asteroids
  if (asteroidBelt.userData?.namedAsteroids) {
    asteroidBelt.userData.namedAsteroids.forEach((asteroid) => {
      if (asteroid.material) {
        if (asteroidBeltHighlighted) {
          asteroid.material.emissive.setHex(0xff8c42);
          asteroid.material.emissiveIntensity = 0.7;
        } else {
          asteroid.material.emissive.setHex(0x000000);
          asteroid.material.emissiveIntensity = 0;
        }
      }
    });
  }
}

function setupLayers(scene) {
  const paths = [], planes = [];
  scene.traverse(object => {
    if (object.userData.isOrbitLine) paths.push(object);
    if (object.userData.isOrbitalPlane) planes.push(object);
  });
  const belt = scene.getObjectByName("AsteroidBelt");
  const renderer = getRenderer();
  const buttons = {
    orbits: ["toggleOrbitsBtn", "Orbits"],
    planetLabels: ["togglePlanetLabelsBtn", "Planet Labels"],
    moonLabels: ["toggleMoonLabelsBtn", "Moon Labels"],
    belt: ["toggleAsteroidBeltBtn", "Asteroid Belt"],
    highlight: ["highlightAsteroidBeltBtn", "Highlight Asteroid Belt"],
  };
  const checks = { planes: "planesCheckbox", shadows: "shadowsCheckbox" };
  let state;
  function syncPaths() {
    const selected = getSelectedObject()?.userData;
    const name = selected?.parentPlanetName ?? selected?.name;
    for (const path of paths) {
      path.visible = state.orbits && (!path.userData.isMoonOrbit || path.userData.parentPlanetName === name);
    }
  }
  function set(next) {
    if (belt) {
      if (state?.belt !== next.belt) belt.userData.lastUpdateMs = 0;
      belt.visible = next.belt;
      if (state?.highlight !== next.highlight) highlightBelt(belt, next.highlight);
    }
    if (state?.shadows !== next.shadows) {
      renderer.shadowMap.enabled = next.shadows;
      renderer.shadowMap.needsUpdate = true;
    }
    state = { ...next };
    for (const plane of planes) plane.visible = state.planes;
    syncPaths();
    setLabelVisibility(state.planetLabels, state.moonLabels);
    for (const [key, [id, label]] of Object.entries(buttons)) {
      const button = document.getElementById(id);
      button.textContent = label;
      button.setAttribute("aria-pressed", String(state[key]));
      button.disabled = (key === "belt" && !belt) || (key === "highlight" && (!belt || !state.belt));
    }
    for (const [key, id] of Object.entries(checks)) document.getElementById(id).checked = state[key];
    emit("render");
  }
  set({ orbits: true, planetLabels: true, moonLabels: false, belt: Boolean(belt?.visible),
    highlight: false, planes: false, shadows: false });
  listen(window, "solar-system:selection-changed", syncPaths);
  for (const [key, [id]] of Object.entries(buttons)) {
    listen(document.getElementById(id), "click", () => set({ ...state, [key]: !state[key] }));
  }
  for (const [key, id] of Object.entries(checks)) {
    listen(document.getElementById(id), "change", event => set({ ...state, [key]: event.target.checked }));
  }
  return { read: () => ({ ...state }), set };
}

export function setupUIControls(planetConfigs, selectable, scene) {
  panelListeners?.abort();
  panelListeners = new AbortController();
  initPlaybackControls();
  const layers = setupLayers(scene);
  setupNavigation(planetConfigs, selectable, layers);
  const presets = setupCameraPresets(planetConfigs);
  /* Scale/focus UI mode toggles ---------------------------------------- */
  const scaleModeBtn = document.getElementById("toggleScaleModeBtn");
  const scaleIndicator = document.getElementById("scaleIndicator");
  const focusModeBtn = document.getElementById("toggleFocusModeBtn");

  let activeScaleMode, focusModeEnabled;
  function setModes(scale, focus) {
    activeScaleMode = applyScaleMode(scaleModeBtn, scaleIndicator, scene, scale);
    focusModeEnabled = applyFocusMode(focusModeBtn, focus);
  }
  setModes(SCALE_MODE_ENHANCED, false);
  listen(scaleModeBtn, "click", () => {
    const mode = activeScaleMode === SCALE_MODE_ENHANCED ? SCALE_MODE_RELATIVE : SCALE_MODE_ENHANCED;
    activeScaleMode = applyScaleMode(scaleModeBtn, scaleIndicator, scene, mode);
  });
  listen(focusModeBtn, "click", () => {
    focusModeEnabled = applyFocusMode(focusModeBtn, !focusModeEnabled);
  });
  return {
    read: () => ({ scale: activeScaleMode, focus: focusModeEnabled, layers: layers.read() }),
    set: setModes, layers, presets, system: planet => frameSystem(planet, layers),
  };
}

export function cleanupControls() {
  navigationSubscriptions.forEach((unsubscribe) => unsubscribe());
  navigationSubscriptions = [];
  clearViewHistory();
  cleanupPlaybackControls();
  panelListeners?.abort();
  panelListeners = null;
  if (selectionChangeHandler) window.removeEventListener("solar-system:selection-changed", selectionChangeHandler);
  selectionChangeHandler = null;
}
