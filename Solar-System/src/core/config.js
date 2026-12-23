// --- Constants and Configuration ---
import * as THREE from "three";

/* Debugging ------------------------------------------------------------- */
export const DEBUG = false; // Set true to enable extra console output

/* Zoom behaviour -------------------------------------------------------- */
export const ZOOM = {
  DEFAULT_MIN_DISTANCE: 10,
  MIN_DISTANCE_BASE: 20,
  NEAR_SUN_FACTOR: 1.5,
  SELECTION_FACTOR: 1.2,
  MIN_SELECTION_DISTANCE: 0.0001,
  OUTWARD_EPSILON: 0.5,
  LERP_FACTOR: 0.3,
  IDLE_DELAY_MS: 800,
};

/* Camera helpers ------------------------------------------------------- */
export const DEFAULT_CAMERA_DISTANCE = 150; // when nothing selected
export const PLANET_CAMERA_DISTANCE_MULTIPLIER = 4.15;
export const MOON_CAMERA_DISTANCE_MULTIPLIER = 3.8;

/* Basic sizes ---------------------------------------------------------- */
export const SUN_RADIUS = 25; // render‑unit radius of Sun
// Enhanced mode sizes planets as 4 × √(radius in Earth radii) (the data's scaledRadius
// values), so the giants stay prominent. The same rule would make the Sun 42 units and
// swallow Mercury's orbit, so it is capped at 19.1: still larger than Jupiter (13.4)
// and clear of Mercury's perihelion (30.7 units). Relative mode keeps this Sun size.
export const SUN_ENHANCED_SCALE = 19.1 / SUN_RADIUS;
export const SUN_RADIUS_KM = 695700; // Matches the mean diameter in the Sun's data card
export const EARTH_RADIUS_KM = 6378.1366; // JPL equatorial radius (km) for info display

/* Colours -------------------------------------------------------------- */
// Distant-planet markers and the Explore diagrams share these.
export const BODY_COLORS = Object.freeze({
  Sun: "#ffd18b", Mercury: "#b9afa6", Venus: "#f2dfb4", Earth: "#65baff", Moon: "#b9bec6", Mars: "#e8794a",
  Jupiter: "#e2b586", Saturn: "#f4d49e", Uranus: "#a6e6e8", Neptune: "#8db9f2", Pluto: "#d8bfa3",
});
export const ORBIT_LINE_COLOR = 0x5d6f91; // Brighter slate-blue for clearer orbit readability
export const SELECTED_HIGHLIGHT_COLOR = 0xffbd50;

/* Selection/Outline ---------------------------------------------------- */
export const SELECTION_OUTLINE_OPACITY = 0.35; // Keep selection visible without overpowering atmosphere

/* Scale factors -------------------------------------------------------- */
export const ORBIT_SCALE_FACTOR = 100; // AU → scene units (balanced for visibility)
// Moon distances in planet radii are compressed outward from the ring edge (or the
// surface), r′ = edge·(r/edge)^k, which keeps their order and never enters the rings.
export const MOON_DISTANCE_COMPRESSION = 0.3;
export const PLANET_DISPLAY_SCALE_FACTOR = 2; // Fallback scaling for planets without scaledRadius
export const MOON_DISPLAY_SCALE_FACTOR = 1.5; // Moon scaling relative to planet size
export const MIN_PLANET_RADIUS = 1.0; // Minimum visual size for planets
export const MIN_MOON_RADIUS = 0.15; // Minimum visual size for moons
export const MAX_MOON_RADIUS = 2; // Maximum visual size for moons
// Relative mode keeps planets and moons to scale with each other, with Jupiter
// (71,492 km) at its Enhanced size of 13.4. The Sun would be about 130 units on this
// scale, so it keeps its Enhanced size and the UI says it is not to scale.
export const RELATIVE_SCALE_EARTH_RADIUS = 13.4 * EARTH_RADIUS_KM / 71492;

export const CLOUD_SCALE_FACTOR = 1.006;
export const CLOUD_OPACITY = 0.94;
export const CLOUD_ROTATION_SPEED_MULTIPLIER = 1.1;
// Slow illustrative surface rotation relative to orbital time: Earth takes ~20 s at 1×.
export const PLANET_SPIN_SLOWDOWN = 120;
export const MAX_PLANET_SPIN_SECONDS_AT_1X = 60;
// When time runs fast, a planet's moons all slow down together so that the quickest
// takes this long per lap. Io would otherwise circle Jupiter three times a second at 1×.
export const MIN_MOON_LAP_SECONDS = 4;
// Pluto turns once per lap of Charon, so the pair keeps to a pace its surface can be seen at.
export const MIN_LOCKED_PAIR_LAP_SECONDS = 20;

/* Planetary rings (visual only) --------------------------------------- */
export const SATURN_RING_INNER_RADIUS_FACTOR = 1.15;
// Puts the image's gaps at the Cassini Division, the Encke Gap and the F ring.
export const SATURN_RING_OUTER_RADIUS_FACTOR = 2.341;
export const SATURN_RING_OPACITY = 0.88;
export const RING_MIN_INNER_RADIUS_FACTOR = 1.02;
export const RING_MIN_WIDTH_FACTOR = 0.03;
export const RING_MIN_OPACITY = 0.08;
export const RING_MAX_OPACITY = 1.0;
export const RING_DEFAULT_COLOR = 0xe9e1d2;
export const PLANET_RING_PRESETS = Object.freeze({
  Saturn: Object.freeze({
    innerRadiusFactor: SATURN_RING_INNER_RADIUS_FACTOR,
    outerRadiusFactor: SATURN_RING_OUTER_RADIUS_FACTOR,
    opacity: SATURN_RING_OPACITY,
    textureUrl: "saturn_ring.png",
    color: 0xffffff,
    alphaTest: 0.05,
    thetaSegments: 256,
    phiSegments: 8,
  }),
});

/* Atmospheres ---------------------------------------------------------- */
// Optical depths looking straight up, in red, green and blue. Rayleigh scattering is by
// gas and haze by dust or droplets; `forward` is how strongly haze scatters onward.
// Heights are in planet radii. They are three to four times the real ones, which would
// be thinner than a pixel. Values for the giants and Venus are for the air above the
// clouds the maps show, tuned to photographs.
const air = (height, scaleHeight, rayleigh, haze, absorption, forward, brightness) =>
  Object.freeze({ height, scaleHeight, rayleigh, haze, absorption, forward, brightness });
export const PLANET_AIR = Object.freeze({
  Venus: air(0.022, 0.0042, [0.02, 0.03, 0.05], [0.22, 0.2, 0.15], [0, 0.01, 0.05], 0.7, 1.5),
  Earth: air(0.03, 0.005, [0.05, 0.11, 0.26], [0.03, 0.03, 0.03], [0, 0.004, 0], 0.76, 1.6),
  Mars: air(0.024, 0.0045, [0.002, 0.004, 0.008], [0.12, 0.092, 0.06], [0, 0.004, 0.016], 0.6, 2.2),
  Jupiter: air(0.01, 0.0018, [0.02, 0.035, 0.07], [0.07, 0.06, 0.045], [0.02, 0.035, 0.06], 0.5, 1.2),
  Saturn: air(0.012, 0.0022, [0.02, 0.03, 0.05], [0.1, 0.085, 0.055], [0.02, 0.035, 0.07], 0.5, 1.2),
  Uranus: air(0.012, 0.0024, [0.05, 0.1, 0.16], [0.03, 0.04, 0.04], [0.09, 0.02, 0.01], 0.4, 1.2),
  Neptune: air(0.012, 0.0024, [0.05, 0.11, 0.22], [0.02, 0.03, 0.04], [0.11, 0.035, 0.01], 0.4, 1.2),
  // Pluto's thin blue haze really does reach 200 km up, a sixth of its radius.
  Pluto: air(0.15, 0.04, [0.004, 0.007, 0.012], [0.006, 0.01, 0.018], [0, 0, 0], 0.7, 1.6),
});

/* Material properties -------------------------------------------------- */
export const PLANET_ROUGHNESS = 0.82;

/* Asteroid Belt -------------------------------------------------------- */
export const ASTEROID_BELT_ENABLED = true;

/* Kuiper Belt ---------------------------------------------------------- */
export const KUIPER_BELT_ENABLED = true;
export const KUIPER_COUNT = 150; // Restored with optimizations
export const KUIPER_BELT_INNER_RADIUS_AU = 30; // Just beyond Neptune
export const KUIPER_BELT_OUTER_RADIUS_AU = 50; // Classical Kuiper Belt
export const KUIPER_BELT_THICKNESS_AU = 2.0; // More spread out
export const KUIPER_MIN_SIZE = 0.08; // Smaller, more distant
export const KUIPER_MAX_SIZE = 0.3; // Smaller, more distant
export const KUIPER_COLOR_ICE = 0xe6f3ff; // Blue-white icy appearance
export const KUIPER_COLOR_ROCK = 0xcccccc; // Gray rocky appearance
export const KUIPER_VISUAL_SCALE = 12; // Artificial scale-up so distant objects stay visible

/* Jupiter Trojans ------------------------------------------------------- */
export const JUPITER_TROJANS_ENABLED = true;
export const JUPITER_TROJANS_COUNT = 150; // Restored with optimizations
export const JUPITER_L4_OFFSET_DEG = 60; // L4 point (ahead of Jupiter)
export const JUPITER_L5_OFFSET_DEG = -60; // L5 point (behind Jupiter)
export const JUPITER_TROJAN_SPREAD_DEG = 10; // Spread around Lagrange points
export const JUPITER_TROJAN_INCLINATION_MAX_DEG = 15; // Maximum inclination
export const JUPITER_TROJAN_SIZE_MIN = 0.05;
export const JUPITER_TROJAN_SIZE_MAX = 0.2;
export const JUPITER_TROJAN_COLOR = 0x8b7355; // Brownish like C-type asteroids

/* Geometry detail ------------------------------------------------------ */
export const PLANET_SEGMENTS = 24; // Base segments for adaptive planet detail
export const PLANET_SEGMENTS_MAX = 64; // Upper bound for large planets
export const MOON_SEGMENTS = 18; // Smoother moon silhouettes without a large perf cost
// A chord sits a·(1 − cos(π/n)) inside its ellipse. At 512 segments that is 0.06 units
// for Neptune, whose true-scale radius is 4.6.
export const ORBIT_SEGMENTS = 512;
export const MOON_ORBIT_SEGMENTS = 128;

/* Performance optimizations -------------------------------------------- */
export const ENABLE_LOD = true; // Level of Detail system
export const ENABLE_FRUSTUM_CULLING = true; // Only render visible objects
export const MAX_TEXTURE_SIZE = 1024; // Preserve more detail when zooming in

/* Star‑field ----------------------------------------------------------- */
export const STARFIELD_RADIUS = 5000;
// Multiplies the sky map toward naked-eye brightness: a black sky, a faint grey
// Milky Way, and stars as points.
export const STARFIELD_SKY_COLOR = 0x505050;

/* Orbit visual hierarchy ---------------------------------------------- */
export const ORBIT_MAX_VISUAL_DISTANCE_AU = 30.5;
export const ORBIT_OPACITY_NEAR = 0.52;
export const ORBIT_OPACITY_FAR = 0.24;
export const ORBIT_DISTANCE_COLOR_BLEND = 0.62;
export const ORBIT_INNER_TINT = 0xffd59a;
export const ORBIT_GAS_GIANT_TINT = 0xf5ddac;
export const ORBIT_ICE_GIANT_TINT = 0x96c3ff;

/* Time scaling --------------------------------------------------------- */
export const BASE_ORBIT_SPEED_UNIT_TIME = 60; // sim‑sec per Earth‑year when baseOrbitSpeedFactor = 1
export const DAYS_PER_SIM_SECOND_AT_1X = 365.25 / BASE_ORBIT_SPEED_UNIT_TIME;
// The speed control runs from one hour to one month (30.4 days) per second.
export const MIN_SIMULATION_SPEED = 1 / 24 / DAYS_PER_SIM_SECOND_AT_1X;
export const MAX_SIMULATION_SPEED = 5;
export const EPHEMERIS_SOURCE_NAME = "NASA/JPL Horizons";

const trimmed = (value) => String(Number(value.toFixed(value < 9.95 ? 1 : 0)));

/** Short label for the speed control, such as "6 hr/s" or "6.1 days/s". */
export function formatRate(simulationSpeed) {
  const days = Math.abs(simulationSpeed) * DAYS_PER_SIM_SECOND_AT_1X;
  if (days * 24 < 23.95) return `${trimmed(days * 24)} hr/s`;
  if (days >= 365.25) return `${trimmed(days / 365.25)} yr/s`;
  const value = trimmed(days);
  return `${value} ${value === "1" ? "day" : "days"}/s`;
}

export function formatSimulationRate(simulationSpeed) {
  const speed = Number(simulationSpeed);
  if (!Number.isFinite(speed) || speed === 0) return "Paused";

  const direction = speed < 0 ? "Reverse · " : "";
  const daysPerSecond = Math.abs(speed) * DAYS_PER_SIM_SECOND_AT_1X;
  if (daysPerSecond * 24 < 23.95) {
    const hours = trimmed(daysPerSecond * 24);
    return `${direction}${hours} simulated ${hours === "1" ? "hour" : "hours"}/s · 1 day every ${trimmed(1 / daysPerSecond)} s`;
  }
  const years = trimmed((daysPerSecond * 60) / 365.25);
  return `${direction}${trimmed(daysPerSecond)} simulated days/s · ${years} Earth ${years === "1" ? "year" : "years"}/min`;
}

/* Lighting ------------------------------------------------------------- */
// Night sides are nearly black, as in photographs. The fill only hints at their shape.
export const AMBIENT_LIGHT_INTENSITY = 0.02;
export const SUN_LIGHT = 8.75;
export const SUN_POINT_LIGHT_DECAY = 0.16; // Compress distance falloff so the outer planets stay legible.
export const HEMI_LIGHT_INTENSITY = 0.02;
export const HEMI_LIGHT_SKY_COLOR = 0x0d1f33;
export const HEMI_LIGHT_GROUND_COLOR = 0x030303;

export const BOUNCE_LIGHT_INTENSITY = 0.03;
export const INSPECTION_LIGHT_INTENSITY = 0.03;

/* Tone mapping --------------------------------------------------------- */
export const TONE_MAPPING_EXPOSURE_MIN = 0.7;
export const TONE_MAPPING_EXPOSURE_MAX = 1.6;

/* Visual flair --------------------------------------------------------- */
export const SHOW_SPRITE_LABELS = false; // 3D sprite labels (disable to avoid doubles)

/* Utility to create highlight / outline materials --------------------- */
export function createMaterials() {
  return {
    HIGHLIGHT_MATERIAL: new THREE.MeshBasicMaterial({
      color: SELECTED_HIGHLIGHT_COLOR,
      wireframe: true,
    }),
    OUTLINE_MATERIAL: new THREE.MeshBasicMaterial({
      color: SELECTED_HIGHLIGHT_COLOR,
      wireframe: true, // Use wireframe for proper outline effect
      transparent: true,
      opacity: SELECTION_OUTLINE_OPACITY,
      depthWrite: false,
    }),
  };
}
