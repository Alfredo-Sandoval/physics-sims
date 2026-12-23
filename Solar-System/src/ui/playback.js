import * as CONSTANTS from "../core/config.js";
import { getSimulationSpeed, setSimulationSpeed } from "../core/state.js";
import { emit } from "../core/events.js";
let lastActiveSimulationSpeed = 1;
let listeners;

export function isPausedSpeed(speed) {
  return !Number.isFinite(speed) || speed === 0;
}

function clampSimulationSpeed(speed) {
  if (!Number.isFinite(speed)) return 1.0;
  return Math.max(-CONSTANTS.MAX_SIMULATION_SPEED, Math.min(CONSTANTS.MAX_SIMULATION_SPEED, speed));
}

// The slider is logarithmic: each step changes the rate by the same factor, so an
// hour per second and a month per second are equally easy to set.
const SPEED_SPAN = Math.log(CONSTANTS.MAX_SIMULATION_SPEED / CONSTANTS.MIN_SIMULATION_SPEED);
export function sliderToSpeed(position) {
  return clampSimulationSpeed(CONSTANTS.MIN_SIMULATION_SPEED * Math.exp(position * SPEED_SPAN));
}
export function speedToSlider(speed) {
  return Math.max(0, Math.min(1, Math.log(Math.abs(speed) / CONSTANTS.MIN_SIMULATION_SPEED) / SPEED_SPAN));
}

export function getResumeSpeed() {
  return lastActiveSimulationSpeed || 1;
}

function syncPlaybackUi(speed) {
  const speedSlider = document.getElementById("speedSlider");
  const speedSpan = document.getElementById("speedValue");
  const speedRate = document.getElementById("speedRate");
  const togglePlaybackBtn = document.getElementById("togglePlaybackBtn");
  const resetSpeedBtn = document.getElementById("resetSpeedBtn");
  const paused = isPausedSpeed(speed);
  // While paused, the control keeps showing the rate that playback will resume at.
  const rate = paused ? getResumeSpeed() : speed;
  const reverse = document.getElementById("reversePlaybackBtn");
  const backwards = rate < 0;
  if (reverse) { reverse.title = backwards ? "Switch to forward" : "Reverse playback direction"; reverse.setAttribute("aria-pressed", String(backwards)); }

  if (speedSlider) {
    speedSlider.value = String(speedToSlider(rate));
    speedSlider.setAttribute("aria-valuetext", CONSTANTS.formatSimulationRate(rate));
  }
  if (speedSpan) speedSpan.textContent = CONSTANTS.formatRate(rate);
  if (speedRate) speedRate.textContent = (paused ? "Paused · " : "") + CONSTANTS.formatSimulationRate(rate);
  if (togglePlaybackBtn) {
    togglePlaybackBtn.title = paused ? "Resume" : "Pause";
    togglePlaybackBtn.setAttribute("aria-label", togglePlaybackBtn.title);
    togglePlaybackBtn.setAttribute("aria-pressed", String(!paused));
  }
  if (resetSpeedBtn) {
    resetSpeedBtn.disabled = Math.abs(rate - 1) < 0.001;
  }
}

export function applySimulationSpeed(speed) {
  const normalized = clampSimulationSpeed(speed);
  if (!isPausedSpeed(normalized)) {
    lastActiveSimulationSpeed = normalized;
  }
  setSimulationSpeed(normalized);
  syncPlaybackUi(normalized);
}

// Set the rate's size but keep its direction; a paused simulation stays paused.
function setSpeedSize(size) {
  const next = Math.sign(getResumeSpeed()) *
    Math.max(CONSTANTS.MIN_SIMULATION_SPEED, Math.min(CONSTANTS.MAX_SIMULATION_SPEED, size));
  if (!isPausedSpeed(getSimulationSpeed())) return applySimulationSpeed(next);
  lastActiveSimulationSpeed = next;
  syncPlaybackUi(0);
  emit("render");
}

/** Lets a guided ride skim quiet years faster than the speed control goes. */
export function pacePlayback(size) {
  if (isPausedSpeed(getSimulationSpeed())) return setSpeedSize(size);
  const speed = Math.sign(getResumeSpeed()) * size;
  lastActiveSimulationSpeed = clampSimulationSpeed(speed);
  setSimulationSpeed(speed);
  syncPlaybackUi(speed);
}

export function scaleSimulationSpeed(factor) {
  setSpeedSize(Math.abs(getResumeSpeed()) * factor);
}

export function initPlaybackControls() {
  cleanupPlaybackControls();
  listeners = new AbortController();
  const options = { signal: listeners.signal };
  /* Speed slider ------------------------------------------------------- */
  const speedSlider = document.getElementById("speedSlider");
  const togglePlaybackBtn = document.getElementById("togglePlaybackBtn");
  const resetSpeedBtn = document.getElementById("resetSpeedBtn");
  if (speedSlider) {
    // Ensure a sane default: 1.0x on first load
    let simulationSpeed = getSimulationSpeed();
    // If speed is not valid or is zero, default to 1.0
    if (!Number.isFinite(simulationSpeed) || simulationSpeed === 0) {
      simulationSpeed = 1.0;
    }
    applySimulationSpeed(simulationSpeed);

    speedSlider.addEventListener("input", () => {
      setSpeedSize(sliderToSpeed(speedSlider.valueAsNumber));
    }, options);
  }

  togglePlaybackBtn?.addEventListener("click", () => {
    const currentSpeed = getSimulationSpeed() ?? 1;
    applySimulationSpeed(isPausedSpeed(currentSpeed) ? getResumeSpeed() : 0);
  }, options);

  document.getElementById("reversePlaybackBtn")?.addEventListener("click", () => {
    lastActiveSimulationSpeed = -getResumeSpeed();
    applySimulationSpeed(isPausedSpeed(getSimulationSpeed()) ? 0 : -getSimulationSpeed());
  }, options);

  resetSpeedBtn?.addEventListener("click", () => {
    lastActiveSimulationSpeed = 1;
    setSpeedSize(1);
  }, options);
}

export function cleanupPlaybackControls() {
  listeners?.abort();
  listeners = null;
}
