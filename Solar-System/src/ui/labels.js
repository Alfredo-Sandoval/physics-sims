import * as THREE from "three";
import { getSelectedObject, getState, getFollowTarget } from "../core/state.js";
import { getViewportSize } from "../core/viewport.js";
import { formatMeasurement } from "./dom.js";

/* Planet labels */
const labelSizes = new Map();
let labelViewportKey = "";
const planetLabels = new Map(); // Object3D → HTML label element
const planetLabelLines = new Map(); // Object3D → SVG line element
const labelSpots = new Map(); // Object3D → { spot, since }, the place around the body it last took
const SETTLE_MS = 1000;
const SVG_NS = "http://www.w3.org/2000/svg";
let planetLabelsVisible = true;
let moonLabelsVisible = false;
let planetLabelLayer = null;
let selectBody;

export function initLabels(onSelect) {
  selectBody = onSelect;

  if (planetLabelLayer?.parentElement) {
    planetLabelLayer.parentElement.removeChild(planetLabelLayer);
  }

  planetLabelLayer = document.createElementNS(SVG_NS, "svg");
  planetLabelLayer.classList.add("planet-label-layer");
  planetLabelLayer.setAttribute("aria-hidden", "true");
  planetLabelLayer.setAttribute("focusable", "false");
  planetLabelLayer.setAttribute("width", "100%");
  planetLabelLayer.setAttribute("height", "100%");
  document.body.appendChild(planetLabelLayer);
}

// Labels float over the scene, so scrolling or dragging that starts on one must still
// move the camera. The canvas then tells a tap from a drag and presses the label.
function passToScene(label) {
  const forward = (event) => {
    event.preventDefault();
    getState().renderer.domElement.dispatchEvent(new event.constructor(event.type, event));
  };
  label.addEventListener("pointerdown", forward);
  label.addEventListener("wheel", forward, { passive: false });
  label.addEventListener("mousedown", (event) => event.preventDefault()); // keep focus off a dragged label
}

export function createPlanetLabel(celestialBody) {
  if (!celestialBody?.userData?.name) return;

  const label = document.createElement("button");
  label.type = "button";
  label.className = "planet-label";
  label.dataset.planet = celestialBody.userData.name;
  label.setAttribute("aria-label", `Focus ${celestialBody.userData.name}`);
  label.setAttribute("aria-pressed", "false");

  const labelText = document.createElement("span");
  labelText.textContent = celestialBody.userData.name;
  label.appendChild(labelText);

  // Add appropriate class based on object type
  if (celestialBody.userData.type === "star") {
    label.classList.add("sun");
  } else if (celestialBody.userData.type === "moon") {
    label.classList.add("moon");
  }

  // Create extended info panel
  const extendedInfo = document.createElement("span");
  extendedInfo.className = "planet-label-extended";
  extendedInfo.setAttribute("aria-hidden", "true");

  // Add basic info to extended panel
  const config = celestialBody.userData.config;
  let hasLine = false;
  if (config?.info) {
    const addLine = (label, value) => {
      if (value === undefined || value === null || value === "") return;
      if (hasLine) extendedInfo.appendChild(document.createElement("br"));
      extendedInfo.appendChild(document.createTextNode(`${label}: ${value}`));
      hasLine = true;
    };
    if (config.info.massEarths !== undefined) addLine("Mass", formatMeasurement(config.info.massEarths, "× Earth", 3));
    if (config.info.orbitalPeriod !== undefined)
      addLine("Orbit", formatMeasurement(config.info.orbitalPeriod, "days"));
    if (config.info.composition) addLine("Type", config.info.composition.split(" ")[0]);
    // The Sun's card uses display-ready fields instead.
    addLine("Mass", config.info.Mass);
    addLine("Type", config.info.Type);
  }

  // An empty card would hover as a blank black box.
  if (hasLine) label.appendChild(extendedInfo);

  const connectorLine = document.createElementNS(SVG_NS, "line");
  connectorLine.classList.add("planet-label-line");
  planetLabelLayer?.appendChild(connectorLine);
  planetLabelLines.set(celestialBody, connectorLine);

  // Add click handler for camera following
  label.addEventListener("click", (e) => {
    e.stopPropagation();
    // A mouse or finger tap arrives through the canvas, see passToScene.
    if (e.detail > 0) return;
    (celestialBody.userData.onSelect ?? selectBody)(celestialBody);
  });

  passToScene(label);

  // Attach label to DOM
  document.body.appendChild(label);

  planetLabels.set(celestialBody, label);

  return label;
}

export function updateLabelsVisibility() {
  planetLabels.forEach((label, body) => {
    const isMoon = body.userData?.type === "moon";
    const shouldShow = isMoon ? moonLabelsVisible : planetLabelsVisible;
    const line = planetLabelLines.get(body);
    label.style.display = shouldShow ? "block" : "none";
    if (line) {
      line.style.display = shouldShow ? "block" : "none";
    }
  });
}

function hideLabelConnector(body) {
  const line = planetLabelLines.get(body);
  if (line) line.style.display = "none";
}

function updateLabelConnector(body, screenX, screenY, labelX, labelY) {
  const line = planetLabelLines.get(body);
  if (!line) return;

  const yOffset = body.userData?.type === "moon" ? 10 : 12;
  line.setAttribute("x1", screenX.toFixed(1));
  line.setAttribute("y1", screenY.toFixed(1));
  line.setAttribute("x2", (labelX - 10).toFixed(1));
  line.setAttribute("y2", (labelY + yOffset).toFixed(1));
  line.style.display = "block";
  line.style.opacity = body === getSelectedObject() ? "0.78" : "0.42";
}

/* ---------------------------------------------------------------------- */
/*                 Label bootstrap (create once at init)                  */
/* ---------------------------------------------------------------------- */
export function buildInitialLabels(celestialBodies) {
  if (!Array.isArray(celestialBodies)) return;
  celestialBodies.forEach((body) => {
    if (!body?.userData?.name) return;
    if (!planetLabels.has(body)) {
      createPlanetLabel(body);
    }
  });
  updateLabelsVisibility();
}

export function removeLabel(body) {
  planetLabels.get(body)?.remove();
  planetLabelLines.get(body)?.remove();
  labelSizes.delete(planetLabels.get(body));
  planetLabels.delete(body);
  labelSpots.delete(body);
  planetLabelLines.delete(body);
}

/* ---------------------------------------------------------------------- */
/*                      Per-frame label positioning                       */
/* ---------------------------------------------------------------------- */
const labelTempVector = new THREE.Vector3();
const occlusionCameraPos = new THREE.Vector3();
const occlusionTargetPos = new THREE.Vector3();
const occlusionDirection = new THREE.Vector3();
const occluderBounds = new Map();
const occlusionToOther = new THREE.Vector3();
const occlusionScale = new THREE.Vector3();
const labelViewPosition = new THREE.Vector3();

function getOcclusionMesh(body) {
  if (!body) return null;
  const mesh = body.userData?.planetMesh;
  if (mesh?.isMesh) return mesh;
  if (body.isMesh) return body;
  return null;
}

function getWorldRadius(mesh) {
  const r = mesh?.geometry?.parameters?.radius;
  if (!Number.isFinite(r)) return null;
  mesh.getWorldScale(occlusionScale);
  const s = Math.max(
    Math.abs(occlusionScale.x || 0),
    Math.abs(occlusionScale.y || 0),
    Math.abs(occlusionScale.z || 0)
  );
  return r * (Number.isFinite(s) && s > 0 ? s : 1);
}

function isBodyOccluded(targetBody, targetPos, camera, bodies) {
  if (!targetBody || !targetPos || !camera || !Array.isArray(bodies)) return false;

  camera.getWorldPosition(occlusionCameraPos);

  const targetMesh = getOcclusionMesh(targetBody);
  const targetRadius = targetMesh ? getWorldRadius(targetMesh) : null;
  const targetRadiusPad = Number.isFinite(targetRadius) && targetRadius > 0 ? targetRadius : 0;

  occlusionDirection.subVectors(targetPos, occlusionCameraPos);
  const targetDistance = occlusionDirection.length();
  if (!Number.isFinite(targetDistance) || targetDistance <= 0) return false;
  occlusionDirection.multiplyScalar(1 / targetDistance);

  for (const [other, bound] of occluderBounds) {
    if (other === targetBody) continue;
    const radius = bound.radius;
    if (!Number.isFinite(radius) || radius <= 0) continue;
    occlusionToOther.subVectors(bound.position, occlusionCameraPos);
    const t = occlusionToOther.dot(occlusionDirection);
    if (t <= 0 || t >= targetDistance) continue;
    const d2 = occlusionToOther.lengthSq() - t * t;
    // A small body behind a larger one hides on any overlap; a large target such as
    // the Sun only hides when the occluder covers its centre.
    const effectiveRadius = radius + (targetRadiusPad < radius ? targetRadiusPad : 0);
    if (d2 <= effectiveRadius * effectiveRadius) return true;
  }

  return false;
}

function getLabelPriority(body) {
  if (!body) return 0;
  if (body === getSelectedObject()) return 100;
  const type = body.userData?.type;
  if (type === "spacecraft" || type === "comet") return 95;
  if (type === "star") return 90;
  if (type === "planet") return 70;
  if (type === "asteroid") return 60;
  if (type === "moon") return 50;
  return 10;
}

function overlaps(a, b, gap = 6) {
  return a.left < b.right + gap && a.right + gap > b.left && a.top < b.bottom + gap && a.bottom + gap > b.top;
}
const MERGED_PX = 14;
const MIN_BELT_RADIUS_PX = 150;
const parentPoint = new THREE.Vector3();
function screenDistance(world, projected, camera, width, height) {
  parentPoint.copy(world).project(camera);
  return Math.hypot((parentPoint.x - projected.x) * width / 2, (parentPoint.y - projected.y) * height / 2);
}
function coversDisk(box, { x, y, radius }, limit = Infinity) {
  const dx = x - Math.max(box.left, Math.min(x, box.right));
  const dy = y - Math.max(box.top, Math.min(y, box.bottom));
  return Math.hypot(dx, dy) < Math.min(radius, limit) + 2;
}
// Near spots first, then a widening ring for crowded views such as the inner planets.
function labelCandidates(x, y, { width, height }, clearance) {
  const spots = [
    [x + clearance, y - height / 2], [x - width - clearance, y - height / 2],
    [x - width / 2, y + clearance], [x - width / 2, y - height - clearance],
    [x + clearance, y - height - 8], [x - width - clearance, y - height - 8],
    [x + clearance, y + 40], [x - width - clearance, y + 40],
  ];
  for (const reach of [clearance + 14, clearance + 36, clearance + 62]) {
    for (let k = 0; k < 12; k++) {
      const angle = k * Math.PI / 6;
      spots.push([x + Math.cos(angle) * (reach + width / 2) - width / 2,
        y + Math.sin(angle) * (reach + height / 2) - height / 2]);
    }
  }
  return spots;
}
function panelBounds() {
  const elements = [...document.querySelectorAll("#controlSurface, #cameraBar, #metadataDock, #info, .learning-tools-tour, #simTools, #toolPanel, #searchBar, #timeline, #timePanel, #scaleBar, #flightCard")];
  // A closed <details> keeps its contents' layout box, so its rectangle alone would
  // reserve empty sky. checkVisibility reports whether the panel is really drawn.
  return elements.filter((element) => element.checkVisibility({ opacityProperty: true, visibilityProperty: true })).map((element) => element.getBoundingClientRect()).filter((rect) => rect.width && rect.height);
}
function measureLabel(label) {
  if (!labelSizes.has(label)) {
    const display = label.style.display;
    label.style.display = "block";
    labelSizes.set(label, { width: label.offsetWidth, height: label.offsetHeight });
    label.style.display = display;
  }
  return labelSizes.get(label);
}

export function updatePlanetLabels(camera, celestialBodies) {
  if (!camera || !Array.isArray(celestialBodies)) return;

  const { width, height } = getViewportSize();
  if (!planetLabelsVisible && !moonLabelsVisible) return;
  for (const body of celestialBodies) {
    if (body.userData?.type !== "planet" && body.userData?.type !== "star") continue;
    if (!body.visible) { occluderBounds.delete(body); continue; }
    let bound = occluderBounds.get(body);
    if (!bound) {
      bound = { position: new THREE.Vector3(), radius: 0 };
      occluderBounds.set(body, bound);
    }
    body.getWorldPosition(bound.position);
    bound.radius = getWorldRadius(getOcclusionMesh(body));
  }
  const viewportKey = `${width}:${height}:${document.fonts?.status}`;
  if (viewportKey !== labelViewportKey) { labelViewportKey = viewportKey; labelSizes.clear(); }
  const placedLabels = panelBounds();
  const bodies = [...celestialBodies].sort((a, b) => getLabelPriority(b) - getLabelPriority(a));
  const disks = [], pending = [];
  const planetsByName = new Map(celestialBodies.map((body) => [body.userData?.name, body]));

  // Locate every visible body before placing any label, so none can cover a planet.
  for (const body of bodies) {
    if (!body?.userData?.name) continue;
    const label = planetLabels.get(body);
    if (!label) continue;
    const selected = String(body === getSelectedObject());
    if (label.getAttribute("aria-pressed") !== selected) label.setAttribute("aria-pressed", selected);

    const isMoon = body.userData?.type === "moon";
    // The card already names a comet being followed, and a label would cover its tail.
    const present = body.visible && body.parent?.visible !== false && (body.userData.presence ?? 1) > 0.5;
    const visible = present && !(body.userData.type === "comet" && body === getFollowTarget()) && (isMoon ? moonLabelsVisible : planetLabelsVisible);
    if (!visible) {
      label.style.display = "none";
      hideLabelConnector(body);
      continue;
    }

    body.getWorldPosition(occlusionTargetPos);
    labelTempVector.copy(occlusionTargetPos);
    labelTempVector.project(camera);

    if (labelTempVector.z > 1 || labelTempVector.z < -1 || Math.abs(labelTempVector.x) > 1 || Math.abs(labelTempVector.y) > 1) {
      label.style.display = "none";
      hideLabelConnector(body);
      continue;
    }

    // From far away a moon and its planet are one dot, which already has a label.
    const parentBound = isMoon && occluderBounds.get(planetsByName.get(body.userData.parentPlanetName));
    const merged = parentBound && screenDistance(parentBound.position, labelTempVector, camera, width, height) < MERGED_PX;
    // Moons and the Sun hide behind nearer bodies too, not just planets. A spacecraft
    // never does: its marker is drawn over the enlarged planet it is passing.
    // Once the belt looks small, its labels would crowd out the inner planets.
    const crowded = body.userData.type === "asteroid" && body !== getSelectedObject() &&
      occlusionTargetPos.length() / camera.position.length() * height / (2 * Math.tan(camera.fov * Math.PI / 360)) < MIN_BELT_RADIUS_PX;
    if (merged || crowded || body.userData.type !== "spacecraft" && isBodyOccluded(body, occlusionTargetPos, camera, celestialBodies)) {
      label.style.display = "none";
      hideLabelConnector(body);
      continue;
    }

    const x = (labelTempVector.x * 0.5 + 0.5) * width;
    const y = (labelTempVector.y * -0.5 + 0.5) * height;

    const size = measureLabel(label);
    labelViewPosition.copy(occlusionTargetPos).applyMatrix4(camera.matrixWorldInverse);
    const radius = getWorldRadius(getOcclusionMesh(body)) ?? 0;
    // Project the tangent to a sphere. Projecting its equator underestimates
    // the silhouette at high zoom, especially when the camera is close.
    const depth = -labelViewPosition.z;
    const focalLength = height / (2 * Math.tan(camera.fov * Math.PI / 360));
    const screenRadius = depth > radius ? radius * focalLength / Math.sqrt(depth ** 2 - radius ** 2) : height;
    const disk = { body, x, y, radius: Math.max(3, screenRadius) };
    disks.push(disk);
    pending.push({ body, label, size, disk, screenRadius });
  }

  for (const { body, label, size, disk, screenRadius } of pending) {
    const { x, y } = disk;
    const open = labelCandidates(x, y, size, Math.max(18, screenRadius + 12))
      .map(([left, top], spot) => ({ spot, left, top, right: left + size.width, bottom: top + size.height }))
      .filter((box) => box.left >= 8 && box.top >= 8 && box.right <= width - 8 && box.bottom <= height - 8 &&
        !placedLabels.some((other) => overlaps(box, other)));
    // In front of a large neighbour, settle for keeping clear of its middle. The
    // selected body and small ones stay fully uncovered.
    const clear = (box) => !disks.some((other) => coversDisk(box, other));
    // Stay put while the last spot is still clear. Taking the best one every frame makes
    // the label hop back and forth as other bodies pass.
    const last = labelSpots.get(body), now = performance.now();
    const settled = last && now - last.since < SETTLE_MS && open.find((box) => box.spot === last.spot && clear(box));
    const placement = settled || open.find(clear) ||
      open.find((box) => !disks.some((other) =>
        coversDisk(box, other, other === disk || other.body === getSelectedObject() ? Infinity : 14)));
    if (!placement) { label.style.display = "none"; hideLabelConnector(body); continue; }
    if (last?.spot !== placement.spot) labelSpots.set(body, { spot: placement.spot, since: now });
    placedLabels.push(placement);
    label.style.translate = `${placement.left.toFixed(1)}px ${placement.top.toFixed(1)}px`;
    label.style.display = "block";
    label.style.opacity = 1;
    const labelX = placement.left + size.width / 2, labelY = placement.top + size.height / 2;
    const lineStart = Math.min(1, screenRadius / Math.hypot(labelX - x, labelY - y));
    updateLabelConnector(body, x + (labelX - x) * lineStart, y + (labelY - y) * lineStart, labelX, labelY);
  }
}
export function setLabelVisibility(planets, moons) {
  planetLabelsVisible = planets;
  moonLabelsVisible = moons;
  updateLabelsVisibility();
}

export function cleanupLabels() {
  // Clear planet labels
  planetLabels.forEach((label) => {
    if (label.parentElement) {
      label.parentElement.removeChild(label);
    }
  });
  planetLabels.clear();
  labelSizes.clear();
  labelSpots.clear();
  occluderBounds.clear();

  // Clear planet label lines
  planetLabelLines.forEach((line) => {
    if (line.parentElement) {
      line.parentElement.removeChild(line);
    }
  });
  planetLabelLines.clear();

  if (planetLabelLayer?.parentElement) {
    planetLabelLayer.parentElement.removeChild(planetLabelLayer);
  }
  planetLabelLayer = null;
  selectBody = null;
}
