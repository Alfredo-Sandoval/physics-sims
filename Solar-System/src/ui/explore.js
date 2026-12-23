import { flights } from "../../data/flights.js";
import { comets } from "../../data/comets.js";
import { isComet, trips } from "../../data/trips.js";
import { BODY_COLORS as colors, EARTH_RADIUS_KM, SUN_RADIUS_KM } from "../core/config.js";
import { getPlanetPositionAU } from "../simulation/positions.js";
import { updatePositions } from "../simulation/bodyUpdates.js";
import { seekToDays, getState, findCelestialBodyByName, stopCameraFollow } from "../core/state.js";
import { drawBeltPreview } from "./beltGraph.js";
import { propagationLabel } from "./telemetry.js";
import { applySimulationSpeed } from "./playback.js";
import { selectObject, deselectObject } from "./index.js";
import { rememberView } from "../navigation/history.js";

const events = {
  "Jupiter at opposition": ["2026-01-10", "Jupiter", ["Sun","Earth","Jupiter"], "Earth lies between Jupiter and the Sun. Follow the line from the Sun through Earth."],
  "Lunar eclipse · full Moon": ["2026-03-03", "Earth", ["Sun","Earth","Moon"], "Earth lies between the Sun and Moon. The lunar orbit is approximate. Shadow contacts are not predicted."],
  "Solar eclipse · new Moon": ["2026-08-12", "Earth", ["Sun","Moon","Earth"], "The Moon passes between Earth and the Sun. The enlarged Moon and its orbit cannot predict visibility."],
  "Saturn and Moon conjunction": ["2026-01-23", "Saturn", ["Earth","Moon","Saturn"], "Compare the directions from Earth. Saturn and the Moon appear close in the sky despite their separation."],
};
const comparisons = {
  "Earth and Jupiter": ["Earth", "Jupiter"],
  "Earth, Jupiter and Sun": ["Earth", "Jupiter", "Sun"],
  "Earth and Moon": ["Earth", "Moon"],
};
// Paired bodies need colors that stay distinct from each other and from the Sun.
const pairColors = ["#84caff", "#c9a2ff"];
const byId = (id) => document.getElementById(id);

function alignment(names) {
  const sizes = { Sun: 44, Earth: 24, Moon: 10, Jupiter: 37, Saturn: 30 };
  const conjunction = names[2] === "Saturn";
  const guides = conjunction ? "M90 112 L470 78 M90 112 L470 146" : "M90 112 H470";
  const line = `<path d="${guides}" stroke="#8ae4d5" stroke-dasharray="6 4" stroke-width="2"/>`;
  byId("plot").innerHTML = line + names.map((name,i) => {
    const x = 90 + 190*i, y = conjunction ? [112,129,78][i] : 112;
    const rings = name === "Saturn" ? `<ellipse cx="${x}" cy="${y}" rx="54" ry="11"
      stroke="#bda98a" stroke-width="6" fill="none" transform="rotate(-18 ${x} ${y})"/>` : "";
    return `<circle cx="${x}" cy="${y}" r="${sizes[name]}" fill="${colors[name]}"/>${rings}
      <text x="${x}" y="200" fill="#e4eefd" text-anchor="middle" font-size="23">${name}</text>`;
  }).join("");
}

export function drawDiameters(names, plot, readout, prefix) {
  const bodies = getState().celestialBodies;
  const radii = names.map((name) => name === "Sun" ? SUN_RADIUS_KM :
    findCelestialBodyByName(name, bodies).userData.config.actualRadius * EARTH_RADIUS_KM);
  const max = Math.max(...radii);
  const scale = Math.min(108 / max, 240 / radii.reduce((sum, r) => sum + r, 0));
  let edge = 280 - scale * radii.reduce((sum, r) => sum + r, 0) - 14 * (names.length - 1);
  plot.innerHTML = names.map((name, i) => {
    const r = radii[i] * scale;
    const color = colors[name] ?? pairColors[i % 2];
    const x = edge + r;
    edge += 2 * r + 28;
    return `<defs><radialGradient id="${prefix}${i}" cx=".32" cy=".28" r=".75">
      <stop stop-color="${color}"/><stop offset="1" stop-color="${color}" stop-opacity=".24"/>
    </radialGradient></defs><circle cx="${x}" cy="122" r="${r}" fill="url(#${prefix}${i})"/>`;
  }).join("");
  readout.textContent = names.map((name, i) =>
    name + "  " + (radii[i] / EARTH_RADIUS_KM).toLocaleString("en-US", { maximumSignificantDigits: 4 }) + "×").join("   ·   ");
}

// A separate plan view keeps a uniform AU scale even while the main scene enlarges bodies.
function plotFlight(name, index) {
  const apollo = name === "Apollo 11";
  const samples = apollo ? null : trips[name].points;
  const extent = apollo ? 1 : Math.max(...samples.map(([,x,y]) => Math.hypot(x,y)));
  const points = apollo ? Array.from({ length: 101 }, (_, i) =>
    [70 + i * 4.2, 130 - 74 * Math.sin(i * Math.PI / 100)]) :
    samples.map(([,x,y]) => [280 + x * 110 / extent, 122 - y * 110 / extent]);
  const [x,y] = points[index];
  const rings = [1, 5, 10, 20, 30, 40].filter(au => au < extent);
  const centers = apollo ? '<circle cx="70" cy="130" r="19" fill="#68b7ff"/><circle cx="490" cy="130" r="7" fill="#bbb"/>' :
    '<circle cx="280" cy="122" r="5" fill="#ffca75"/>' +
    rings.map(au =>
      `<circle cx="280" cy="122" r="${au * 110 / extent}" fill="none" stroke="#293644"/>`).join("");
  byId("plot").innerHTML = centers +
    `<polyline fill="none" stroke="#526378" points="${points.join(" ")}"/>
     <polyline fill="none" stroke="#8ae4d5" stroke-width="2" points="${points.slice(0,index+1).join(" ")}"/>
     <circle cx="${x}" cy="${y}" r="4" fill="white"/>`;
  byId("sample").max = String(points.length - 1);
  byId("sample").value = String(index);
  byId("plotNote").textContent = apollo ?
    "Earth to Moon, July 1969. Schematic outbound arc. The slider shows progress only. No measured positions or times." :
    `JPL Horizons · View from ecliptic north. Drag to follow the ${isComet(name) ? "comet" : "spacecraft"}. Rings at ${rings.join(", ")} AU.`;
  if (apollo) {
    byId("plotReadout").textContent = "Earth  →  Moon  ·  " + index + "%";
    return;
  }
  const [jd,...xyz] = samples[index];
  const date = new Date((jd - 2440587.5) * 86400000).toISOString().slice(0,10);
  byId("plotReadout").textContent = date + " TDB  ·  " + Math.hypot(...xyz).toFixed(2) + " AU from Sun";
}

function visitEvent(name, epochJD) {
  const [date, target] = events[name];
  const { camera, controls, celestialBodies } = getState();
  rememberView();
  applySimulationSpeed(0);
  seekToDays(Date.parse(date + "T12:00:00Z") / 86400000 + 2440587.5 - epochJD);
  deselectObject();
  const body = findCelestialBodyByName(target, celestialBodies);
  selectObject(body, false, { remember: false });
  stopCameraFollow();
  updatePositions(getState().planets);
  const distance = target === "Earth" ? 64 : body.userData.orbitRadius * 2.45;
  const center = target === "Earth" ? body.position : getState().sun.position;
  controls.target.copy(center);
  camera.position.copy(center);
  camera.position.y += distance / Math.min(1, camera.aspect);
  camera.position.z += 0.001;
  controls.update();
}

const speedLesson = "Mean orbital speeds";
const sizeLesson = "Measure diameters";
const distanceLesson = "Distance between worlds";
const seasonsLesson = "Earth’s tilt and seasons";
const gapsLesson = "Gaps in the asteroid belt";
const measurements = [sizeLesson, distanceLesson, speedLesson];

function textAt(x, y, value, anchor = "middle") {
  return `<text x="${x}" y="${y}" fill="#f3f2ef" text-anchor="${anchor}" font-size="21">${value}</text>`;
}

// A circular orbit keeps solar distance constant, isolating the effect of tilt.
// The diagram shows the pole's projection into the Sun–Earth vertical plane.
function drawSeasons(degrees) {
  const earth = findCelestialBodyByName("Earth", getState().planets);
  const rad = Math.PI / 180;
  const tilt = earth.userData.config.axialTilt;
  const declination = Math.asin(Math.sin(tilt * rad) * Math.sin(degrees * rad)) / rad;
  const sunward = declination > 0 ? "north" : "south";
  const overhead = Math.abs(declination) < 0.01 ? "the equator" :
    Math.abs(declination).toFixed(1) + "° " + sunward;
  byId("plot").innerHTML = `
    <circle cx="48" cy="122" r="59" fill="#ffbe54"/>
    <path d="M128 74H275M128 122H256M128 170H275" stroke="#ffcd77" stroke-width="2"/>
    <circle cx="370" cy="122" r="80" fill="#1b3046"/>
    <path d="M370 42a80 80 0 0 0 0 160Z" fill="#6cb5f3"/>
    <g transform="rotate(${-declination} 370 122)">
      <path d="M370 19V225" stroke="white" stroke-width="3"/>
      <path d="M290 122H450" stroke="white" stroke-dasharray="6 4"/>
      ${textAt(390, 32, "N")}${textAt(390, 222, "S")}
    </g>`;
  byId("plotReadout").textContent = `Tilt ${tilt}° · Sun overhead at ${overhead}`;
  byId("plotNote").textContent = "Move through a year from the March equinox. As the north pole leans toward the Sun, the Northern Hemisphere gets longer days. The axis stays fixed in space as its projected angle changes.";
}

function drawEclipse(names, offset) {
  const solar = names[1] === "Moon";
  const y = 108 + offset;
  const source = solar ? y : 108;
  // Continue both shadow boundaries away from the Sun using the same
  // slope as the rays from its upper and lower edges through the occulter.
  const slope = (535 - 275) / (275 - 66);
  const center = source + (source - 108) * slope;
  const radius = solar ? 13 : 28;
  const halfWidth = radius - slope * (34 - radius);
  const tip = solar ? `${275 + 209 * radius / (34 - radius)} ${source + (source - 108) * radius / (34 - radius)}`
    : `535 ${center - halfWidth}L535 ${center + halfWidth}`;
  byId("plot").innerHTML = `
    <path d="M66 108H525" stroke="#797979" stroke-dasharray="5 6" />
    <path d="M66 74L275 ${source - radius}L${tip}L275 ${source + radius}L66 142"
      fill="#ffbd5014" stroke="#eeba64"/>
    <path d="M275 ${source - radius}L${tip}L275 ${source + radius}Z" fill="#6e7894"/>
    <circle cx="66" cy="108" r="34" fill="${colors.Sun}"/>
    <circle cx="${solar ? 400 : 275}" cy="108" r="28" fill="${colors.Earth}"/>
    <circle cx="${solar ? 275 : 400}" cy="${y}" r="13" fill="${colors.Moon}"/>
    ${names.map((name, i) => textAt([66,275,400][i], 217, name)).join("")}`;
}

// Snapshot both positions at the same model time. Displayed radii and the
// stretched moon trajectories must never enter the distance calculation.
function drawDistance(pair, days, epochJD) {
  const points = pair.map(({ userData: body }) => body.type === "star"
    ? { x: 0, y: 0, z: 0 } : getPlanetPositionAU(body.config, days));
  const [a,b] = points;
  const separation = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const scale = 91 / Math.max(...points.map(p => Math.hypot(p.x, p.y)));
  const xy = points.map(p => [280 + scale * p.x, 122 - scale * p.y]);
  const date = new Date((epochJD + days - 2440587.5) * 86400000).toISOString().slice(0,10);
  const orbits = points.map(p => Math.hypot(p.x, p.y) * scale).filter(Boolean)
    .map(r => `<circle cx="280" cy="122" r="${r}" fill="none" stroke="#293644"/>`).join("");
  const sunLabel = pair.some(({ userData }) => userData.type === "star") ? "" :
    `<text x="280" y="143" fill="${colors.Sun}" text-anchor="middle" font-size="14">Sun</text>`;
  byId("plot").innerHTML = `${orbits}<circle cx="280" cy="122" r="6" fill="${colors.Sun}"/>${sunLabel}
    <path d="M${xy[0]}L${xy[1]}" stroke="#e7e5dd" stroke-dasharray="6 4" stroke-width="2"/>` +
    xy.map(([x,y], i) => {
      const name = pair[i].userData.name;
      const color = pairColors[i];
      return `<circle cx="${x}" cy="${y}" r="6" fill="${color}"/>
        <circle cx="${i ? 426 : 14}" cy="117" r="5" fill="${color}"/>` +
        textAt(i ? 438 : 26, 124, name, "start");
    }).join("");
  byId("plotReadout").textContent = `${date} UTC · ${separation.toFixed(4)} AU · ${propagationLabel(epochJD + days)}`;
  byId("plotNote").textContent = "The line joins the two centers as seen from above. The measurement includes vertical separation. Drag to sample up to one year after the starting date.";
}

function drawSpeeds(pair) {
  const values = pair.map(p => p.userData.config.info.meanOrbitalSpeedKms);
  const max = Math.max(...values);
  byId("plot").innerHTML = pair.map((p, i) => {
    const y = 56 + i * 104;
    return textAt(35, y, p.userData.name, "start") + textAt(525, y, values[i].toFixed(2) + " km/s", "end") +
      `<rect x="35" y="${y+13}" width="${490 * values[i] / max}" height="23" rx="4"
        fill="${pairColors[i]}"/>`;
  }).join("");
  const faster = values.indexOf(max);
  byId("plotReadout").textContent = `${pair[faster].userData.name} travels ${(max / Math.min(...values)).toFixed(2)}× as fast as ${pair[1-faster].userData.name} on average.`;
  byId("plotNote").textContent = "Choose two planets to compare their average speeds. A planet moves faster as it approaches the Sun during its orbit.";
}

function populatePair(name) {
  const { planets, sun, moons } = getState();
  const bodies = name === speedLesson ? planets : [sun, ...planets];
  if (name === sizeLesson) bodies.push(...moons);
  for (const id of ["measureFrom", "measureTo"]) {
    const picker = byId(id);
    picker.replaceChildren(...bodies.map(b => new Option(b.userData.name, b.userData.name)));
    picker.value = id === "measureFrom" ? "Earth" : "Jupiter";
  }
}

function drawMeasurement(name, days, epochJD) {
  const from = byId("measureFrom"), to = byId("measureTo");
  for (const option of to.options) option.disabled = option.value === from.value;
  if (from.value === to.value) to.value = from.value === "Earth" ? "Jupiter" : "Earth";
  const names = [from.value, to.value];
  const pair = names.map(n => findCelestialBodyByName(n, getState().celestialBodies));
  if (name === speedLesson) return drawSpeeds(pair);
  if (name === distanceLesson) return drawDistance(pair, days, epochJD);
  drawDiameters(names, byId("plot"), byId("plotReadout"), "measure");
  byId("plotNote").textContent = pair.map(({ userData: body }) => {
    const diameter = 2 * EARTH_RADIUS_KM * body.config.actualRadius;
    return body.name + " diameter " + diameter.toLocaleString("en-US", { maximumFractionDigits: 1 }) + " km";
  }).join("  ·  ");
}

export function setupExplorer(epochJD, flightView, beltGraph) {
  const dialog = byId("explorer");
  const picker = byId("experiment");
  const sample = byId("sample");
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  const groups = {
    "Compare diameters": Object.keys(comparisons),
    "Experiments": [...measurements, seasonsLesson, ...(beltGraph ? [gapsLesson] : [])],
    "Sky events": Object.keys(events),
    "Comets": Object.keys(comets),
    "Spacecraft paths": [...Object.keys(flights), "Apollo 11"],
  };
  picker.replaceChildren();
  for (const [label, choices] of Object.entries(groups)) {
    const group = document.createElement("optgroup");
    group.label = label;
    for (const name of choices) group.append(new Option(name, name));
    picker.append(group);
  }
  let startDays;
  function plot() {
    const name = picker.value;
    const index = sample.valueAsNumber;
    if (measurements.includes(name)) return drawMeasurement(name, startDays + index, epochJD);
    if (name === seasonsLesson) return drawSeasons(index);
    if (name === gapsLesson) return drawBeltPreview(byId("plot"), byId("plotReadout"), byId("plotNote"));
    const event = events[name];
    if (event) {
      const eclipse = name.includes("eclipse");
      if (eclipse) drawEclipse(event[2], index - 60);
      else alignment(event[2]);
      byId("plotReadout").textContent = event[0] + " · noon UTC · schematic";
      byId("plotNote").textContent = event[3] + (eclipse ? " Move the Moon off the line to see why alignment matters." : "");
    } else if (comparisons[name]) {
      drawDiameters(comparisons[name], byId("plot"), byId("plotReadout"), "compare");
      byId("plotNote").textContent = "Diameters in Earth units at one scale. Choose Measure diameters to compare any two bodies.";
    } else plotFlight(name, index);
  }
  function render() {
    const name = picker.value;
    startDays = getState().simulatedDays;
    const measure = measurements.includes(name);
    const eclipse = name.includes("eclipse");
    byId("measurePair").hidden = !measure;
    if (measure) populatePair(name);
    sample.hidden = Boolean(comparisons[name] || name === gapsLesson || (events[name] && !eclipse) || (measure && name !== distanceLesson));
    sample.max = name === distanceLesson ? "365" : name === seasonsLesson ? "360" : "120";
    sample.value = eclipse ? "60" : name === seasonsLesson ? "90" : "0";
    sample.setAttribute("aria-label", eclipse ? "Moon offset" : name === distanceLesson ? "Days from starting date" :
      name === seasonsLesson ? "Orbit angle from March equinox" : "Mission progress");
    byId("visit").hidden = !events[name] && !trips[name] && name !== gapsLesson;
    byId("visit").textContent = isComet(name) ? "Ride this comet in 3D" : flights[name] ? "Fly this path in 3D" : name === gapsLesson ? "Sort the belt" : "Pause on this date";
    plot();
  }
  byId("explore").addEventListener("click", () => { render(); dialog.showModal(); }, options);
  picker.addEventListener("change", render, options);
  byId("measurePair").addEventListener("change", plot, options);
  sample.addEventListener("input", plot, options);
  byId("visit").addEventListener("click", () => {
    dialog.close();
    window.__solarSystemLearningTools?.api.endTour();
    if (picker.value === gapsLesson) return beltGraph.open();
    const flight = trips[picker.value];
    if (flight) {
      const index = sample.valueAsNumber;
      // From the last sample there is nothing left to fly, so start over.
      return flightView.open(picker.value, { jd: index % (flight.points.length - 1) ? flight.points[index][0] : undefined });
    }
    flightView.close({ restore: false });
    visitEvent(picker.value, epochJD);
  }, options);
  return () => { listeners.abort(); dialog.close(); };
}
