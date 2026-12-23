import * as CONSTANTS from "../core/config.js";
import { getResumeSpeed } from "./playback.js";
let scaleBar;
let dayCounter, datePicker, epochLabel, frameLabel, clockTime;
let propagationMode, ephemerisSource, ephemerisRange;
let lastDisplayedDay = null;
const dateFormatter = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
let simulationEpochMs = null; // epoch timestamp in ms for date computation
let ephemerisMinJD = null;
let ephemerisMaxJD = null;

export function initTelemetry() {
  scaleBar = document.getElementById("scaleBar");
  clockTime = document.getElementById("clockTime");
  dayCounter = document.getElementById("dayCounter");
  datePicker = document.getElementById("datePicker");
  epochLabel = document.getElementById("epochLabel");
  frameLabel = document.getElementById("frameLabel");
  propagationMode = document.getElementById("propagationMode");
  ephemerisSource = document.getElementById("ephemerisSource");
  ephemerisRange = document.getElementById("ephemerisRange");
  setFrameLabel("--");
}

export function setEpochLabel(text) {
  if (!epochLabel) return;
  epochLabel.textContent = text || "--";
}

export function setFrameLabel(text) {
  if (!frameLabel) return;
  frameLabel.textContent = text || "--";
}

export function setEpochDate(isoDateUtc) {
  if (!isoDateUtc) return;
  const ms = Date.parse(isoDateUtc);
  if (Number.isFinite(ms)) { simulationEpochMs = ms; lastDisplayedDay = null; }
}

function julianDayToUtcDate(jd) {
  if (!Number.isFinite(jd)) return null;
  const date = new Date((jd - 2440587.5) * 86400000);
  return Number.isFinite(date.getTime()) ? date : null;
}

function formatMonthYearUtc(jd) {
  const date = julianDayToUtcDate(jd);
  if (!date) return null;
  return date.toLocaleString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
}

export function setEphemerisMetadata({ source, minJD, maxJD } = {}) {
  ephemerisMinJD = Number.isFinite(minJD) ? minJD : null;
  ephemerisMaxJD = Number.isFinite(maxJD) ? maxJD : null;

  if (ephemerisSource) {
    ephemerisSource.textContent = source || CONSTANTS.EPHEMERIS_SOURCE_NAME;
  }
  if (ephemerisRange) {
    const start = formatMonthYearUtc(ephemerisMinJD);
    const end = formatMonthYearUtc(ephemerisMaxJD);
    ephemerisRange.textContent = start && end ? `valid ${start}–${end}` : "valid range unavailable";
  }
}

export function propagationLabel(jd) {
  const inRange = Number.isFinite(ephemerisMinJD) && Number.isFinite(ephemerisMaxJD) &&
    jd >= ephemerisMinJD && jd <= ephemerisMaxJD;
  return inRange ? "Horizons ephemeris" : "JPL mean elements";
}

function updatePropagationMode(days) {
  if (!propagationMode || simulationEpochMs === null || !Number.isFinite(days)) return;
  const label = propagationLabel(simulationEpochMs / 86400000 + 2440587.5 + days);
  if (propagationMode.textContent === label) return;
  propagationMode.textContent = label;
  propagationMode.dataset.mode = label === "Horizons ephemeris" ? "ephemeris" : "kepler";
}

export function updateDayCounter(days) {
  const timestamp = (simulationEpochMs ?? 0) + days * 86400000;
  const day = simulationEpochMs !== null ? Math.floor(timestamp / 86400000) : Math.floor(days);
  updatePropagationMode(days);
  updateClockTime(timestamp);
  if (!dayCounter || day === lastDisplayedDay) return;
  lastDisplayedDay = day;
  dayCounter.textContent = simulationEpochMs !== null
    ? dateFormatter.format(new Date(timestamp))
    : `Day ${day}`;
  // Keep the picker on the simulated date so choosing any other date always jumps.
  if (datePicker && simulationEpochMs !== null && document.activeElement !== datePicker) {
    datePicker.value = new Date(timestamp).toISOString().slice(0, 10);
  }
}

// The hour only helps once a day lasts longer than a second.
function updateClockTime(timestamp) {
  if (!clockTime) return;
  const slow = simulationEpochMs !== null && Math.abs(getResumeSpeed()) * CONSTANTS.DAYS_PER_SIM_SECOND_AT_1X < 0.999;
  if (clockTime.hidden === slow) clockTime.hidden = !slow;
  if (!slow) return;
  const text = new Date(Math.floor(timestamp / 600000) * 600000).toISOString().slice(11, 16) + " UTC";
  if (clockTime.textContent !== text) clockTime.textContent = text;
}

// Only the plane through the orbit pivot has this scale. A body's radius and
// the AU grid have different magnifications, so label which one the ruler uses.
export function updateScaleBar({ camera, controls, followTarget, systemView }) {
  const distance = camera.position.distanceTo(controls.target);
  const body = followTarget?.userData;
  const local = body && !systemView && distance < 14 * body.displayRadius;
  const km = body?.config?.actualRadius * CONSTANTS.EARTH_RADIUS_KM;
  const unit = local ? km / body.displayRadius : 1 / CONSTANTS.ORBIT_SCALE_FACTOR;
  const perPixel = 2 * distance * Math.tan(camera.fov * Math.PI / 360) * unit / window.innerHeight;
  const target = window.innerWidth < 768 ? 100 : 155;
  const length = Number((perPixel * target).toPrecision(2));
  const valid = Number.isFinite(length) && length > 0 && !(followTarget && systemView);
  if (scaleBar.hidden === valid) scaleBar.hidden = !valid;
  if (!valid) return;
  const width = Math.round(length / perPixel) + "px";
  if (scaleBar.style.width !== width) scaleBar.style.width = width;
  const text = length.toLocaleString("en-US", { maximumSignificantDigits: 2 }) +
    (local ? " km · " + body.name : " AU · orbits");
  if (scaleBar.textContent !== text) scaleBar.textContent = text;
}

export function cleanupTelemetry() {
  scaleBar = null;
  dayCounter = datePicker = epochLabel = frameLabel = clockTime = null;
  propagationMode = ephemerisSource = ephemerisRange = null;
  ephemerisMinJD = ephemerisMaxJD = simulationEpochMs = null;
  lastDisplayedDay = null;
}
