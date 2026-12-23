// --- Celestial Bodies Module ------------------------------------------
import * as THREE from "three";
import { initialMoonPhase } from "../simulation/positions.js";
import * as CONSTANTS from "../core/config.js";
import { createTextSprite } from "./materials.js";
import { createAtmosphere } from "./atmosphere.js";
import { createClouds, createSurfaceMaterial } from "./surface.js";
import { createSunGlare, createSunMaterial } from "./sun.js";
import { createOrbitLine, createOrbitalPlaneBand } from "./orbitLines.js";
import { loadTexture } from "./textures.js";
import { getMoonLocalPosition, getMoonOrbitFrameQuaternion, getMoonOrbitLineQuaternion } from "../simulation/moonPosition.js";
import { getSpinFrameQuaternion } from "../simulation/frames.js";
import { debug as logDebug, warn as logWarn } from "../core/logger.js";

/* ---------------------------------------------------------------------- */
/*                               Sun                                      */
/* ---------------------------------------------------------------------- */
export function createSun(scene, loader) {
  const tex = loadTexture("sun.jpg", loader);
  const geom = new THREE.SphereGeometry(CONSTANTS.SUN_RADIUS, 64, 32);
  const sun = new THREE.Mesh(geom, createSunMaterial(tex));
  sun.add(createSunGlare());
  sun.userData = {
    ...(sun.userData || {}),
    isSelectable: true,
    name: "Sun",
    type: "star",
    config: {
      name: "Sun",
      actualRadius: CONSTANTS.SUN_RADIUS_KM / CONSTANTS.EARTH_RADIUS_KM,
      info: {
        Mass: "332,900 Earths",
        Composition: "Mostly hydrogen and helium",
        Temperature: "Photosphere ~5,500 C",
        Rotation: "25 days (equator), ~36 days (poles)",
        Diameter: `${(CONSTANTS.SUN_RADIUS_KM * 2).toLocaleString("en-US")} km (mean)`,
        Type: "G2 V",
        Age: "4.6 billion years",
      },
    },
    clickTarget: null,
    displayRadiusEnhanced: CONSTANTS.SUN_RADIUS * CONSTANTS.SUN_ENHANCED_SCALE,
    // Not to scale in either mode; see RELATIVE_SCALE_EARTH_RADIUS.
    displayRadiusRelative: CONSTANTS.SUN_RADIUS * CONSTANTS.SUN_ENHANCED_SCALE,
  };
  sun.userData.displayRadius = sun.userData.displayRadiusEnhanced;
  applyScaleModeProfile(sun, { enhanced: CONSTANTS.SUN_ENHANCED_SCALE, relative: CONSTANTS.SUN_ENHANCED_SCALE });
  sun.scale.setScalar(CONSTANTS.SUN_ENHANCED_SCALE);
  sun.userData.clickTarget = sun;
  scene.add(sun);
  return { mesh: sun, config: sun.userData.config };
}

/* ---------------------------------------------------------------------- */
/*                        Planets & moons                                 */
/* ---------------------------------------------------------------------- */
export async function createPlanetsAndOrbits(scene, loader, configs) {
  if (!configs?.length) return { planets: [], celestialBodies: [] };

  const planets = [];
  const allBodies = [];
  const getPlanetSegments = (radius) => {
    if (!Number.isFinite(radius)) return CONSTANTS.PLANET_SEGMENTS;
    const target = Math.round(CONSTANTS.PLANET_SEGMENTS + radius * 1.2);
    return Math.min(
      CONSTANTS.PLANET_SEGMENTS_MAX,
      Math.max(CONSTANTS.PLANET_SEGMENTS, target)
    );
  };
  const getPlanetHeightSegments = (widthSegments) => Math.max(12, Math.floor(widthSegments / 2));

  for (const cfg of configs) {
    const orbitR = cfg.orbitRadiusAU * CONSTANTS.ORBIT_SCALE_FACTOR;
    // Derive a display radius robustly across data variants
    const explicitScaled =
      (Number.isFinite(cfg.scaledRadiusDisplayUnits) ? cfg.scaledRadiusDisplayUnits : undefined) ??
      (Number.isFinite(cfg.scaledRadius) ? cfg.scaledRadius : undefined);
    const actualER = Number.isFinite(cfg.actualRadiusEarthRadii)
      ? cfg.actualRadiusEarthRadii
      : Number.isFinite(cfg.actualRadius)
        ? cfg.actualRadius
        : undefined;
    const computedFromActual = Number.isFinite(actualER)
      ? actualER * CONSTANTS.EARTH_RADIUS_KM * CONSTANTS.PLANET_DISPLAY_SCALE_FACTOR
      : undefined;
    const dispRRaw = explicitScaled ?? computedFromActual ?? CONSTANTS.MIN_PLANET_RADIUS;
    const dispR = Math.max(CONSTANTS.MIN_PLANET_RADIUS, dispRRaw);
    const planetScaleProfile = createPlanetScaleProfile(actualER, dispR);

    /* Planet group (holds mesh and moons) ------------------------------ */
    const group = new THREE.Group();
    group.userData = {
      isSelectable: true,
      name: cfg.name,
      type: "planet",
      config: cfg,
      orbitRadius: orbitR,
      rotationDirection: cfg.rotationDirection,
      initialAngle: cfg.initialAngleRad ?? 0,
      currentAngle: cfg.initialAngleRad ?? 0,
      spinFrameQuaternion: getSpinFrameQuaternion(cfg),
      displayRadius: planetScaleProfile.enhancedRadius,
      displayRadiusEnhanced: planetScaleProfile.enhancedRadius,
      displayRadiusRelative: planetScaleProfile.relativeRadius,
    };

    /* Planet mesh ------------------------------------------------------ */
    const planetSegments = CONSTANTS.ENABLE_LOD
      ? getPlanetSegments(dispR)
      : CONSTANTS.PLANET_SEGMENTS;
    const planetHeightSegments = getPlanetHeightSegments(planetSegments);
    const geom = new THREE.SphereGeometry(dispR, planetSegments, planetHeightSegments);
    const surface = createSurfaceMaterial(cfg, cfg.textureUrl ? loadTexture(cfg.textureUrl, loader) : null);
    const mat = surface.material;
    const mesh = new THREE.Mesh(geom, mat);
    // Only enable shadows for larger planets (performance optimization)
    const shouldHaveShadows = dispR > CONSTANTS.MIN_PLANET_RADIUS * 2;
    mesh.castShadow = shouldHaveShadows;
    mesh.receiveShadow = true; // All planets receive shadows
    // A fixed pole owns the tilt; only the surface rotates within that frame.
    const spinFrame = new THREE.Group();
    spinFrame.quaternion.copy(group.userData.spinFrameQuaternion);
    group.add(spinFrame);
    // Set up click target to point to the selectable parent group
    mesh.userData.clickTarget = group;
    applyScaleModeProfile(mesh, planetScaleProfile);
    group.userData.planetMesh = mesh;
    mesh.userData.detailMaps = surface.detailMaps;
    spinFrame.add(mesh);
    mesh.name = cfg.name + "_mesh";

    // Optional sprite name label (disabled by default to avoid duplicates with UI labels)
    if (CONSTANTS.SHOW_SPRITE_LABELS) {
      const label = createTextSprite(cfg.name, { font: "14px Arial" });
      label.position.set(0, dispR * 1.6, 0);
      label.renderOrder = 999;
      label.userData = { ...(label.userData || {}), isLabel: true };
      group.add(label);
    }

    // Debug logging
    logDebug(
      "CelestialBodies",
      `Created planet ${cfg.name}: radius=${dispR}, material=${mat.type}, geometry=${geom.type}`
    );
    if (!mat.map && cfg.textureUrl) {
      logWarn("CelestialBodies", `Texture missing for ${cfg.name}: ${cfg.textureUrl}`);
    }

    /* Earth cloud layer ------------------------------------------------ */
    if (cfg.cloudTextureUrl) {
      const clouds = createClouds(cfg, dispR, planetSegments, planetHeightSegments, mesh, surface);
      applyScaleModeProfile(clouds, planetScaleProfile);
      mesh.userData.cloudMesh = clouds;
      spinFrame.add(clouds);
    }

    /* Atmosphere shell ------------------------------------------------ */
    const atmosphereShell = createAtmosphere(cfg.name, dispR, planetSegments, planetHeightSegments);
    if (atmosphereShell) {
      applyScaleModeProfile(atmosphereShell, planetScaleProfile);
      mesh.userData.atmosphereMesh = atmosphereShell;
      spinFrame.add(atmosphereShell);
    }

    /* Rings ----------------------------------------------------------- */
    if (planetHasRings(cfg)) {
      // Rings lie in the equator, so they share the pole's frame.
      await createRings(cfg, dispR, spinFrame, loader, planetScaleProfile, mat);
    }

    /* Initial placement ------------------------------------------------ */
    group.position.set(
      orbitR * Math.cos(group.userData.initialAngle),
      0,
      orbitR * Math.sin(group.userData.initialAngle)
    );
    scene.add(group);
    planets.push(group);
    allBodies.push(group);

    /* Orbit line ------------------------------------------------------- */
    // Use the updated createOrbitLine which takes the config object
    createOrbitLine(
      cfg, // Pass the full config
      CONSTANTS.ORBIT_SCALE_FACTOR, // Pass the scale factor explicitly
      CONSTANTS.ORBIT_LINE_COLOR,
      CONSTANTS.ORBIT_SEGMENTS,
      scene
    );

    /* Orbital plane (educational) ------------------------------------- */
    const plane = createOrbitalPlaneBand(cfg, CONSTANTS.ORBIT_SCALE_FACTOR, CONSTANTS.ORBIT_SEGMENTS);
    if (plane) {
      scene.add(plane);
    }

    /* Moons ------------------------------------------------------------ */
    if (cfg.moons?.length) {
      const moonData = createMoonSystem(cfg, group, dispR, loader);
      allBodies.push(...moonData.moonBodies);
    }
  }

  return { planets, celestialBodies: allBodies };
}

/* ---------------------------------------------------------------------- */
/*                            Rings                                       */
/* ---------------------------------------------------------------------- */
function planetHasRings(cfg) {
  if (!cfg || cfg?.rings?.exists === false) return false;
  if (cfg?.rings && typeof cfg.rings === "object") return true;
  if (CONSTANTS.PLANET_RING_PRESETS?.[cfg.name]) return true;
  const ringCount = readFiniteNumber(cfg?.info?.ringCount);
  return Number.isFinite(ringCount) && ringCount > 0;
}

async function createRings(cfg, planetR, group, loader, scaleProfile, planetMaterial) {
  const visual = resolveRingVisualConfig(cfg);
  if (!visual) return;

  const texture = visual.textureUrl ? loadTexture(visual.textureUrl, loader) : createRingTexture(cfg, visual);
  // U runs inner→outer edge once; repeating it would blend the two edges into a seam.
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;

  const innerRadius = planetR * visual.innerRadiusFactor;
  const outerRadius = planetR * visual.outerRadiusFactor;
  const geom = createRingGeometry(innerRadius, outerRadius, visual.thetaSegments, visual.phiSegments);
  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: visual.opacity,
    depthWrite: false,
    toneMapped: false,
  });
  mat.alphaTest = visual.alphaTest;
  shadeRingSystem(mat, planetMaterial, visual, planetR, texture);

  const ring = new THREE.Mesh(geom, mat);
  ring.rotation.x = -Math.PI / 2;
  ring.raycast = () => {};
  ring.userData = { isRing: true, bodyName: cfg?.name };
  applyScaleModeProfile(ring, scaleProfile);
  group.add(ring);
  logDebug("CelestialBodies", `Ring added for ${cfg?.name}`, visual);
}

// In planet radii, parallel rays from the Sun intersect a unit sphere and an
// equatorial annulus. These soft WebGL shadows follow the pole in either size mode.
function shadeRingSystem(ring, surface, visual, radius, texture) {
  const varying = "varying vec3 radial, toSun, pole, toEye;\n";
  function vertex(shader, axis) {
    shader.uniforms.bodyRadius = { value: radius };
    shader.vertexShader = varying + "uniform float bodyRadius;\n" + shader.vertexShader.replace(
      "#include <project_vertex>", `#include <project_vertex>
        radial = mat3(modelMatrix) * position / (bodyRadius * length(modelMatrix[0].xyz));
        toSun = normalize(-modelMatrix[3].xyz);
        toEye = cameraPosition - modelMatrix[3].xyz;
        pole = normalize(modelMatrix[${axis}].xyz);`);
  }
  ring.onBeforeCompile = shader => {
    vertex(shader, 2);
    shader.fragmentShader = varying + shader.fragmentShader.replace("#include <opaque_fragment>", `
      float miss = length(cross(radial, toSun));
      float shade = step(dot(radial, toSun), 0.0) * (1.0 - smoothstep(0.97, 1.03, miss));
      float light = abs(dot(pole, toSun));
      // From the side facing away from the Sun, only light that leaks through shows:
      // thin rings stay bright and dense ones turn dark.
      float lit = step(0.0, dot(pole, toSun) * dot(pole, toEye));
      float leaking = 0.42 + 0.7 * (1.0 - sampledDiffuseColor.a);
      outgoingLight *= (1.35 + 0.7 * light) * (1.0 - 0.97 * shade) * mix(leaking, 1.0, lit);
      diffuseColor.a *= 0.78 + 0.22 * sqrt(light);
      #include <opaque_fragment>`);
  };
  surface.onBeforeCompile = shader => {
    vertex(shader, 1);
    shader.uniforms.innerRing = { value: visual.innerRadiusFactor };
    shader.uniforms.outerRing = { value: visual.outerRadiusFactor };
    shader.uniforms.ringOpacity = { value: visual.opacity };
    shader.uniforms.ringMap = { value: texture };
    shader.fragmentShader = varying + "uniform float innerRing, outerRing, ringOpacity;\nuniform sampler2D ringMap;\n" +
      shader.fragmentShader.replace("#include <opaque_fragment>", `
        float incidence = dot(pole, toSun);
        if (abs(incidence) > 0.002) {
          float t = -dot(pole, radial) / incidence;
          float r = length(radial + t * toSun);
          // The gaps between rings let sunlight through, so they show in the shadow.
          float across = (r - innerRing) / (outerRing - innerRing);
          float band = texture2D(ringMap, vec2(across, 0.5)).a * step(0.0, across) * step(across, 1.0);
          float day = smoothstep(0.0, 0.25, dot(radial, toSun));
          if (t > 0.0) outgoingLight *= 1.0 - 0.8 * ringOpacity * band * day;
        }
        #include <opaque_fragment>`);
  };
}

// Draws a ring system from its listed bands. Narrow ringlets are widened to stay visible.
function createRingTexture(cfg, visual) {
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 1;
  const context = canvas.getContext("2d");
  const planetKm = cfg.actualRadius * CONSTANTS.EARTH_RADIUS_KM;
  const span = visual.outerRadiusFactor - visual.innerRadiusFactor;
  const place = (km) => (km / planetKm - visual.innerRadiusFactor) / span * canvas.width;
  const [r, g, b] = new THREE.Color(visual.color).toArray().map((value) => Math.round(255 * value));
  for (const [innerKm, outerKm, opacity] of cfg.rings?.bandsKm ?? []) {
    const middle = place((innerKm + outerKm) / 2);
    const width = Math.max(3, place(outerKm) - place(innerKm));
    context.fillStyle = `rgba(${r}, ${g}, ${b}, ${opacity})`;
    context.fillRect(middle - width / 2, 0, width, 1);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function resolveRingVisualConfig(cfg) {
  const preset = CONSTANTS.PLANET_RING_PRESETS?.[cfg?.name] ?? null;
  const ringConfig = cfg?.rings && typeof cfg.rings === "object" ? cfg.rings : {};
  if (!preset && Object.keys(ringConfig).length === 0) return null;

  const innerRaw = readFiniteNumber(
    ringConfig.innerRadiusFactor ?? ringConfig.innerFactor ?? preset?.innerRadiusFactor
  );
  const outerRaw = readFiniteNumber(
    ringConfig.outerRadiusFactor ?? ringConfig.outerFactor ?? preset?.outerRadiusFactor
  );
  const innerRadiusFactor = Math.max(
    CONSTANTS.RING_MIN_INNER_RADIUS_FACTOR,
    Number.isFinite(innerRaw) ? innerRaw : CONSTANTS.SATURN_RING_INNER_RADIUS_FACTOR
  );
  const outerRadiusFactor = Math.max(
    innerRadiusFactor + CONSTANTS.RING_MIN_WIDTH_FACTOR,
    Number.isFinite(outerRaw) ? outerRaw : CONSTANTS.SATURN_RING_OUTER_RADIUS_FACTOR
  );
  const opacityRaw = readFiniteNumber(ringConfig.opacity ?? preset?.opacity ?? CONSTANTS.SATURN_RING_OPACITY);
  const thetaRaw = readFiniteNumber(ringConfig.thetaSegments ?? preset?.thetaSegments);
  const phiRaw = readFiniteNumber(ringConfig.phiSegments ?? preset?.phiSegments);
  const alphaRaw = readFiniteNumber(ringConfig.alphaTest ?? preset?.alphaTest);

  return {
    innerRadiusFactor,
    outerRadiusFactor,
    opacity: clampNumber(
      Number.isFinite(opacityRaw) ? opacityRaw : CONSTANTS.SATURN_RING_OPACITY,
      CONSTANTS.RING_MIN_OPACITY,
      CONSTANTS.RING_MAX_OPACITY
    ),
    color: parseColorValue(ringConfig.colorHex ?? ringConfig.color ?? preset?.color, CONSTANTS.RING_DEFAULT_COLOR),
    textureUrl:
      typeof ringConfig.textureUrl === "string"
        ? ringConfig.textureUrl
        : typeof preset?.textureUrl === "string"
          ? preset.textureUrl
          : null,
    thetaSegments: Math.max(48, Math.floor(Number.isFinite(thetaRaw) ? thetaRaw : 96)),
    phiSegments: Math.max(2, Math.floor(Number.isFinite(phiRaw) ? phiRaw : 4)),
    alphaTest: clampNumber(Number.isFinite(alphaRaw) ? alphaRaw : 0.02, 0, 0.2),
  };
}

function createRingGeometry(innerRadius, outerRadius, thetaSegments, phiSegments) {
  const geom = new THREE.RingGeometry(innerRadius, outerRadius, thetaSegments, phiSegments);
  const positions = geom.attributes.position;
  const uv = geom.attributes.uv;
  const radialWidth = Math.max(outerRadius - innerRadius, 1e-6);

  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const radiusAtVertex = Math.sqrt(x * x + y * y);
    const radialT = (radiusAtVertex - innerRadius) / radialWidth;
    uv.setXY(i, radialT, 0.5);
  }

  uv.needsUpdate = true;
  return geom;
}

function parseColorValue(value, fallbackHex) {
  if (Number.isFinite(value)) return Number(value);
  if (typeof value !== "string") return fallbackHex;

  const normalized = value.trim().toLowerCase();
  if (/^#?[0-9a-f]{6}$/.test(normalized)) {
    return Number.parseInt(normalized.replace("#", ""), 16);
  }
  if (/^0x[0-9a-f]{6}$/.test(normalized)) {
    return Number.parseInt(normalized.slice(2), 16);
  }
  return fallbackHex;
}

function clampNumber(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function createScaleProfile(enhancedRadius, relativeRadius) {
  const enhanced = Number.isFinite(enhancedRadius) && enhancedRadius > 0 ? enhancedRadius : 1;
  const relative = Number.isFinite(relativeRadius) && relativeRadius > 0 ? relativeRadius : enhanced;
  return {
    enhanced: 1,
    relative: relative / enhanced,
    enhancedRadius: enhanced,
    relativeRadius: relative,
  };
}

function createPlanetScaleProfile(actualRadiusEarthRadii, enhancedRadius) {
  const actual = Number.isFinite(actualRadiusEarthRadii) ? actualRadiusEarthRadii : null;
  const relativeRadius = Number.isFinite(actual)
    ? actual * CONSTANTS.RELATIVE_SCALE_EARTH_RADIUS
    : enhancedRadius;
  return createScaleProfile(enhancedRadius, relativeRadius);
}

function createMoonScaleProfile(actualRadiusEarthRadii, enhancedRadius) {
  const actual = Number.isFinite(actualRadiusEarthRadii) ? actualRadiusEarthRadii : null;
  const relativeRadius = Number.isFinite(actual)
    ? actual * CONSTANTS.RELATIVE_SCALE_EARTH_RADIUS
    : enhancedRadius;
  return createScaleProfile(enhancedRadius, relativeRadius);
}

function applyScaleModeProfile(object, profile) {
  if (!object || !profile) return;
  object.userData = {
    ...(object.userData || {}),
    scaleModeProfile: {
      enhanced: profile.enhanced,
      relative: profile.relative,
      enhancedRadius: profile.enhancedRadius,
      relativeRadius: profile.relativeRadius,
    },
  };
}

/* ---------------------------------------------------------------------- */
/*                              Moons                                     */
/* ---------------------------------------------------------------------- */
function readFiniteNumber(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function resolveRadiusEarthRadii(body) {
  const fromEarthRadii = readFiniteNumber(body?.actualRadiusEarthRadii);
  if (Number.isFinite(fromEarthRadii)) return fromEarthRadii;
  const fromLegacy = readFiniteNumber(body?.actualRadius);
  if (Number.isFinite(fromLegacy)) return fromLegacy;
  return null;
}

function createMoonSystem(planetCfg, planetGroup, planetRadius, loader) {
  const moonGroup = new THREE.Group();
  moonGroup.userData.parentPlanetName = planetCfg.name;
  const moonBodies = [];
  const planetSpinFrame = planetGroup?.userData?.spinFrameQuaternion ?? null;
  const innerEdge = planetHasRings(planetCfg) ? resolveRingVisualConfig(planetCfg)?.outerRadiusFactor ?? 1 : 1;
  const planetRadiusKm = resolveRadiusEarthRadii(planetCfg) * CONSTANTS.EARTH_RADIUS_KM;

  planetCfg.moons.forEach((m) => {
    // Size moons proportionally to their actual size and parent planet
    const radiusEarthRadii = resolveRadiusEarthRadii(m);
    const moonActualRadius = Number.isFinite(radiusEarthRadii) ? radiusEarthRadii : 0.1;
    const baseMoonSize = moonActualRadius * CONSTANTS.MOON_DISPLAY_SCALE_FACTOR;
    // Scale relative to parent planet size for better visual balance
    const planetScale =
      Number.isFinite(planetRadius) && planetRadius > 0 ? Math.min(1.0, planetRadius / 10) : 1.0;
    // Charon keeps its true size next to Pluto; the usual rule would shrink it to a speck.
    const moonSizeRaw = readFiniteNumber(m.scaledRadius) ?? baseMoonSize * planetScale;
    const moonR = Math.max(
      CONSTANTS.MIN_MOON_RADIUS,
      Math.min(Number.isFinite(moonSizeRaw) ? moonSizeRaw : CONSTANTS.MIN_MOON_RADIUS, CONSTANTS.MAX_MOON_RADIUS)
    );

    // Calculate orbit radius relative to planet center
    const orbitRadiusKm = readFiniteNumber(m.orbitRadiusKm);
    const distanceInRadii = Math.max(innerEdge, orbitRadiusKm / planetRadiusKm);
    const orbitR = planetRadius * innerEdge * (distanceInRadii / innerEdge) ** CONSTANTS.MOON_DISTANCE_COMPRESSION;

    const moonSegments = CONSTANTS.ENABLE_LOD
      ? CONSTANTS.MOON_SEGMENTS
      : Math.max(6, Math.floor(CONSTANTS.MOON_SEGMENTS * 0.7));
    const geom = new THREE.SphereGeometry(moonR, moonSegments, Math.max(4, Math.floor(moonSegments / 2)));

    // Load texture with proper error handling and path correction
    let tex = null;
    if (m.textureUrl) {
      // Check if texture is in Moon_JPG_Collection subdirectory
      const texturePath = m.textureUrl.includes("/")
        ? m.textureUrl
        : `Moon_JPG_Collection/${m.textureUrl}`;
      tex = loadTexture(texturePath, loader);
    }

    const { material: mat, detailMaps } = createSurfaceMaterial(m, tex);
    const moon = new THREE.Mesh(geom, mat);

    // Moons don't cast shadows but can receive them
    moon.castShadow = false;
    moon.receiveShadow = true;

    /* Orbit parameters ------------------------------------------------ */
    const orbitEccRaw = Number(m.orbitEccentricity ?? m.orbitalEccentricity ?? 0);
    const orbitEccentricity = Math.max(0, Math.min(0.99, Number.isFinite(orbitEccRaw) ? orbitEccRaw : 0));
    const orbitInclinationDeg = Number.isFinite(m.orbitalInclinationDeg)
      ? m.orbitalInclinationDeg
      : Number.isFinite(m.inclinationDeg)
        ? m.inclinationDeg
        : 0;
    const orbitAscNodeDeg = Number.isFinite(m.longAscNodeDeg)
      ? m.longAscNodeDeg
      : Number.isFinite(m.ascendingNodeDeg)
        ? m.ascendingNodeDeg
        : 0;
    const orbitArgPeriDeg = Number.isFinite(m.argPeriapsisDeg)
      ? m.argPeriapsisDeg
      : Number.isFinite(m.argumentOfPeriapsisDeg)
        ? m.argumentOfPeriapsisDeg
        : 0;
    const orbitReference = m.orbitReference === "ecliptic" ? "ecliptic" : "equatorial";
    const orbitSpec = {
      orbitSemiMajor: orbitR,
      orbitRadius: orbitR,
      orbitEccentricity,
      orbitInclinationRad: orbitInclinationDeg * THREE.MathUtils.DEG2RAD,
      orbitAscendingNodeRad: orbitAscNodeDeg * THREE.MathUtils.DEG2RAD,
      orbitArgPeriapsisRad: orbitArgPeriDeg * THREE.MathUtils.DEG2RAD,
      orbitReference,
    };

    /* Position & userdata --------------------------------------------- */
    const M0 = initialMoonPhase(m);
    moon.position.copy(getMoonLocalPosition(M0, orbitSpec, planetSpinFrame));
    getMoonOrbitFrameQuaternion(orbitSpec, planetSpinFrame, moon.quaternion);
    const orbitalPeriodRaw = readFiniteNumber(m.orbitalPeriod ?? m.orbitalPeriodDays);
    const rotationPeriodRaw = readFiniteNumber(m.rotationPeriod ?? m.rotationPeriodDays);
    const orbitalPeriod = Number.isFinite(orbitalPeriodRaw) ? orbitalPeriodRaw : 0;
    const rotationPeriod = Number.isFinite(rotationPeriodRaw) ? rotationPeriodRaw : 0;
    const orbitDirection = readFiniteNumber(m.orbitDirection) ?? 1;
    const rotationDirection = readFiniteNumber(m.rotationDirection) ?? 1;
    const radiusKm = Number.isFinite(radiusEarthRadii) ? radiusEarthRadii * CONSTANTS.EARTH_RADIUS_KM : null;
    const moonScaleProfile = createMoonScaleProfile(radiusEarthRadii, moonR);
    const isTidallyLocked =
      Number.isFinite(rotationPeriodRaw) &&
      Number.isFinite(orbitalPeriodRaw) &&
      Math.abs(Math.abs(rotationPeriod) - Math.abs(orbitalPeriod)) < 1e-6;

    moon.userData = {
      detailMaps,
      isSelectable: true,
      name: m.name,
      type: "moon",
      parentPlanetName: planetCfg.name,
      config: m,
      orbitRadius: orbitR,
      orbitDirection: m.orbitDirection,
      rotationDirection: m.rotationDirection,
      orbitSemiMajor: orbitSpec.orbitSemiMajor,
      orbitEccentricity: orbitSpec.orbitEccentricity,
      orbitInclinationRad: orbitSpec.orbitInclinationRad,
      orbitAscendingNodeRad: orbitSpec.orbitAscendingNodeRad,
      orbitArgPeriapsisRad: orbitSpec.orbitArgPeriapsisRad,
      orbitReference: orbitSpec.orbitReference,
      initialAngle: M0,
      currentAngle: M0,
      initialMeanAnomaly: M0,
      currentMeanAnomaly: M0,
      displayRadius: moonScaleProfile.enhancedRadius,
      displayRadiusEnhanced: moonScaleProfile.enhancedRadius,
      displayRadiusRelative: moonScaleProfile.relativeRadius,
      displayInfo: {
        Size: Number.isFinite(radiusKm) ? `${radiusKm.toFixed(0)} km radius` : "—",
        Orbit: Number.isFinite(orbitRadiusKm)
          ? `${orbitRadiusKm.toLocaleString()} km from ${planetCfg.name}`
          : `Orbiting ${planetCfg.name}`,
        OrbitalPeriod:
          Math.abs(orbitalPeriod).toFixed(2) +
          " days" +
          (orbitDirection < 0 ? " (retrograde)" : ""),
        RotationPeriod:
          Math.abs(rotationPeriod).toFixed(2) +
          " days" +
          (rotationDirection < 0 ? " (retrograde)" : "") +
          (isTidallyLocked ? " (tidally locked)" : ""),
        ParentPlanet: planetCfg.name,
        ...(m.info || {}),
      },
      clickTarget: moon,
    };
    applyScaleModeProfile(moon, moonScaleProfile);
    moon.name = m.name;

    moonBodies.push(moon);

    /* Moon orbit line -------------------------------------------------- */
    // Drawn flat in the perifocal plane and oriented each update as the orbit precesses.
    const perifocalSpec = { ...orbitSpec, orbitInclinationRad: 0, orbitAscendingNodeRad: 0,
      orbitArgPeriapsisRad: 0, orbitReference: "ecliptic" };
    const moonOrbitPoints = [];
    for (let k = 0; k < CONSTANTS.MOON_ORBIT_SEGMENTS; k++) {
      const Mk = (k / CONSTANTS.MOON_ORBIT_SEGMENTS) * 2 * Math.PI;
      moonOrbitPoints.push(getMoonLocalPosition(Mk, perifocalSpec));
    }
    const moonOrbitGeom = new THREE.BufferGeometry().setFromPoints(moonOrbitPoints);
    // Moon paths are contextual guides, shown when their planet is selected.
    const moonOrbitMat = new THREE.LineBasicMaterial({
      color: CONSTANTS.ORBIT_LINE_COLOR, // Match planet orbit styling
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      toneMapped: false,
    });
    const moonOrbitLine = new THREE.LineLoop(moonOrbitGeom, moonOrbitMat);
    moonOrbitLine.visible = false;
    moonOrbitLine.renderOrder = 1; // Draw above the planet mesh for clarity
    moonOrbitLine.userData = {
      isOrbitLine: true,
      isMoonOrbit: true,
      parentPlanetName: planetCfg.name,
    };
    getMoonOrbitLineQuaternion(orbitSpec, planetSpinFrame, moonOrbitLine.quaternion);
    moon.userData.orbitLine = moonOrbitLine;
    moonGroup.add(moonOrbitLine);

    moonGroup.add(moon);
  });

  planetGroup.add(moonGroup);
  return { moonSystemGroup: moonGroup, moonBodies };
}

/* ---------------------------------------------------------------------- */
/*                      Memory Management / Cleanup                       */
/* ---------------------------------------------------------------------- */

/**
 * Dispose of a Three.js object and its children recursively
 * @param {THREE.Object3D} object - The object to dispose
 */
export function disposeObject(object) {
  if (!object) return;

  // Recursively dispose children first
  if (object.children && object.children.length > 0) {
    for (let i = object.children.length - 1; i >= 0; i--) {
      disposeObject(object.children[i]);
    }
  }

  // Dispose geometry
  if (object.geometry) {
    object.geometry.dispose();
  }

  // Dispose material(s)
  if (object.material) {
    if (Array.isArray(object.material)) {
      object.material.forEach((material) => {
        disposeMaterial(material);
      });
    } else {
      disposeMaterial(object.material);
    }
  }

  // Remove from parent if it has one
  if (object.parent) {
    object.parent.remove(object);
  }
}

/**
 * Dispose of a Three.js material and its textures
 * @param {THREE.Material} material - The material to dispose
 */
function disposeMaterial(material) {
  if (!material) return;

  // Dispose all texture properties
  Object.keys(material).forEach((key) => {
    const value = material[key];
    // Cached textures are shared; the cache owns them (see clearTextureCache).
    if (value?.isTexture && value.userData?.key) return;
    if (value && typeof value.dispose === "function") {
      value.dispose();
    }
  });

  // Dispose the material itself
  material.dispose();
}

/**
 * Clean up celestial bodies to prevent memory leaks
 * @param {Array} celestialBodies - Array of celestial body objects
 */
export function cleanupCelestialBodies(celestialBodies) {
  if (!celestialBodies || !Array.isArray(celestialBodies)) return;

  celestialBodies.forEach((body) => {
    disposeObject(body);
  });

  celestialBodies.length = 0; // Clear the array
}
