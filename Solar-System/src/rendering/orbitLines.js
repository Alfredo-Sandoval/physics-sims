import * as THREE from "three";
import * as CONSTANTS from "../core/config.js";
import { meanElementsAt, orbitPoint } from "../simulation/meanElements.js";
import { eclipticToScene } from "../simulation/frames.js";
import { warn as logWarn } from "../core/logger.js";

/* Orbit line generator ------------------------------------------------- */
/**
 * Creates an elliptical orbit line based on Keplerian elements.
 *
 * @param {object} cfg Planet configuration object containing kepler elements and orbitRadiusAU.
 * @param {number} scaleFactor Scale factor (e.g., CONSTANTS.ORBIT_SCALE_FACTOR).
 * @param {number} colour Line color.
 * @param {number} segments Number of line segments.
 * @param {THREE.Object3D} parent Object to add the line to.
 * @returns {THREE.LineLoop}
 */
export function createOrbitLine(cfg, scaleFactor, colour, segments, parent) {
  const segmentCount = Number.isFinite(segments) ? Math.floor(segments) : 0;
  const scale = Number(scaleFactor);
  if (segmentCount < 3 || !Number.isFinite(scale)) {
    logWarn("OrbitLine", `Skipping for ${cfg?.name ?? "unknown"}: invalid segment/scale config`);
    return null;
  }

  const elements = getOrbitElements(cfg);
  if (!elements) return null;

  const points = buildOrbitPoints(elements, segmentCount, scale);
  const geom = new THREE.BufferGeometry().setFromPoints(points);
  const style = resolveOrbitLineStyle(cfg, elements.a, colour);
  const mat = new THREE.LineBasicMaterial({
    color: style.color,
    transparent: true,
    opacity: style.opacity,
    depthWrite: false,
    toneMapped: false,
  });
  const line = new THREE.LineLoop(geom, mat);
  line.userData = {
    isOrbitLine: true,
    orbitClass: style.orbitClass,
    orbitDistanceAU: elements.a,
    bodyName: cfg.name,
  };
  if (parent) parent.add(line);
  return line;
}

// Planets run on JPL mean elements outside the Horizons samples, so their lines do too.
function getOrbitElements(cfg) {
  const mean = meanElementsAt(cfg?.name, cfg?.kepler?.epochJD);
  if (mean) return mean;

  const semiMajor = Number(cfg?.orbitRadiusAU);
  if (!Number.isFinite(semiMajor) || semiMajor <= 0) {
    logWarn("OrbitLine", `Skipping for ${cfg?.name ?? "unknown"}: invalid semi-major axis ${semiMajor}`);
    return null;
  }
  const finite = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
  return {
    a: semiMajor,
    e: Math.max(0, Math.min(0.99, finite(cfg?.info?.orbitalEccentricity))),
    i: finite(cfg?.kepler?.inclinationDeg ?? cfg?.info?.orbitalInclinationDeg) * THREE.MathUtils.DEG2RAD,
    Ω: finite(cfg?.kepler?.longAscNodeDeg) * THREE.MathUtils.DEG2RAD,
    ω: finite(cfg?.kepler?.argPeriapsisDeg) * THREE.MathUtils.DEG2RAD,
  };
}

function buildOrbitPoints(elements, segmentCount, scale) {
  return Array.from({ length: segmentCount }, (_, k) => {
    const { x, y, z } = orbitPoint(elements, (k / segmentCount) * 2 * Math.PI);
    return eclipticToScene(x, y, z, new THREE.Vector3()).multiplyScalar(scale);
  });
}

/** A translucent band along a planet's orbit, spanning the plane it moves in. */
export function createOrbitalPlaneBand(cfg, scale, segmentCount, inner = 0.96, outer = 1.04) {
  const elements = getOrbitElements(cfg);
  if (!elements) return null;
  const vertices = buildOrbitPoints(elements, segmentCount, scale)
    .flatMap((point) => [point.clone().multiplyScalar(inner), point.multiplyScalar(outer)]);
  const indices = [];
  for (let k = 0; k < segmentCount; k++) {
    const a = 2 * k, b = 2 * ((k + 1) % segmentCount);
    indices.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const geometry = new THREE.BufferGeometry().setFromPoints(vertices);
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color: 0x4aa3ff, transparent: true, opacity: 0.045, side: THREE.DoubleSide, depthWrite: false,
  }));
  mesh.userData = { isOrbitalPlane: true, bodyName: cfg.name };
  return mesh;
}

function resolveOrbitLineStyle(cfg, semiMajorAU, baseColor) {
  const orbitClass = getOrbitClass(cfg, semiMajorAU);
  const distanceCap = Number(CONSTANTS.ORBIT_MAX_VISUAL_DISTANCE_AU);
  const cappedDistance = Math.max(0, Math.min(semiMajorAU, Number.isFinite(distanceCap) ? distanceCap : semiMajorAU));
  const distanceT = clamp01(Math.log1p(cappedDistance) / Math.log1p(Math.max(1, distanceCap)));
  const color = new THREE.Color(Number.isFinite(baseColor) ? baseColor : CONSTANTS.ORBIT_LINE_COLOR);
  color.lerp(new THREE.Color(CONSTANTS.ORBIT_ICE_GIANT_TINT), distanceT * CONSTANTS.ORBIT_DISTANCE_COLOR_BLEND);
  if (orbitClass === "inner") color.lerp(new THREE.Color(CONSTANTS.ORBIT_INNER_TINT), 0.32);
  if (orbitClass === "gas") color.lerp(new THREE.Color(CONSTANTS.ORBIT_GAS_GIANT_TINT), 0.28);
  if (orbitClass === "ice") color.lerp(new THREE.Color(CONSTANTS.ORBIT_ICE_GIANT_TINT), 0.38);
  const opacity = THREE.MathUtils.lerp(CONSTANTS.ORBIT_OPACITY_NEAR, CONSTANTS.ORBIT_OPACITY_FAR, distanceT);
  return { orbitClass, color, opacity: clamp01(opacity) };
}

function getOrbitClass(cfg, semiMajorAU) {
  const name = String(cfg?.name ?? "").toLowerCase();
  if (name === "jupiter" || name === "saturn") return "gas";
  if (name === "uranus" || name === "neptune") return "ice";
  const composition = String(cfg?.info?.composition ?? "").toLowerCase();
  if (composition.includes("ice giant")) return "ice";
  if (composition.includes("gas giant")) return "gas";
  if (semiMajorAU <= 2.5) return "inner";
  return "outer";
}

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}
