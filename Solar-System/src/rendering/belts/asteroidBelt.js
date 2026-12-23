import * as THREE from "three";
import { EARTH_RADIUS_KM, RELATIVE_SCALE_EARTH_RADIUS } from "../../core/config.js";
import { createRandom } from "../../core/random.js";
import { getSimulatedDays } from "../../core/state.js";
import { beltPosition, createBeltOrbits, orbitAxes } from "../../simulation/beltOrbits.js";
import { displayedSpinPeriod } from "../../simulation/bodyUpdates.js";
import { getSpinFrameQuaternion } from "../../simulation/frames.js";
import { stackAsteroids } from "../../simulation/beltGaps.js";
import { angleAtDays } from "../../simulation/positions.js";
import { namedAsteroids } from "../../../data/named-asteroids.js";
import { ASTEROID_LAP } from "../fastOrbits.js";
import { createDotTexture } from "../markers.js";

// Asteroids are far too small to see at any true scale, so each is a dot of constant
// screen size. The largest also have a rock that takes over from the dot up close.
const ROCK_COUNT = 500;
const ROCK_MIN_PX = 1.5; // radius; the dot fades out from just above this
const STONY_ALBEDO = 0.1; // carbon-rich asteroids are darker than this, stony ones brighter
const DARK_DOT = 0xa8a39c, DARK_ROCK = 0x67625c;
const STONY_DOT = 0xd9b48a, STONY_ROCK = 0xa9825c;
const DOTS = { color: 0xffffff, opacity: 0.6, size: 1 };
const HIGHLIGHTED_DOTS = { color: 0xffb25e, opacity: 1, size: 1.5 };

const isStony = ({ albedo }) => albedo >= STONY_ALBEDO;
// Rocks follow the planets' rules: 4·√(Earth radii) in Enhanced mode, true size beside
// the planets in Planets to Scale.
function rockRadius({ diameterKm }, relative) {
  const earthRadii = diameterKm / 2 / EARTH_RADIUS_KM;
  return relative ? earthRadii * RELATIVE_SCALE_EARTH_RADIUS : 4 * Math.sqrt(earthRadii);
}

function createDots(asteroids) {
  const geometry = new THREE.BufferGeometry();
  const attribute = (name, itemSize, values) =>
    geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(asteroids.flatMap(values)), itemSize));
  const axes = new Map(asteroids.map((asteroid) => [asteroid, orbitAxes(asteroid)]));
  const dark = new THREE.Color(DARK_DOT), stony = new THREE.Color(STONY_DOT);
  // The shader turns "position", the orbit's major axis, into the place on the orbit.
  attribute("position", 3, (asteroid) => axes.get(asteroid).major.toArray());
  attribute("minor", 3, (asteroid) => axes.get(asteroid).minor.toArray());
  attribute("orbit", 3, ({ e, M0, T }) => [e, 2 * Math.PI / T, M0 % (2 * Math.PI)]);
  attribute("dotSize", 1, ({ diameterKm }) => 1.2 + 2.6 * Math.sqrt(diameterKm / 940));
  attribute("rock", 1, () => 0);
  const { places } = stackAsteroids(asteroids);
  attribute("stack", 2, ({ a }, i) => [a, places[i]]);
  attribute("color", 4, (asteroid) => [...(isStony(asteroid) ? stony : dark).toArray(), 1]);

  const days = { value: 0 }, rate = { value: 0 }; // rate: days per second
  // The belt graph: how far the dots have flown (0 to 1), and where it sits on screen.
  const graphAmount = { value: 0 }, graphFrame = { value: new THREE.Vector4() }, graphDot = { value: 3 };
  const material = new THREE.PointsMaterial({
    ...DOTS, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false,
    map: createDotTexture((context) => {
      context.fillStyle = "white";
      context.arc(32, 32, 30, 0, 2 * Math.PI);
      context.fill();
    }),
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { days, rate, graphAmount, graphFrame, graphDot });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        attribute vec3 minor, orbit;
        attribute float dotSize, rock;
        attribute vec2 stack; // average distance in AU, place in its bar
        uniform float days, rate, graphAmount, graphDot;
        uniform vec4 graphFrame;`)
      .replace("#include <begin_vertex>", `
        vec2 graphAt = graphFrame.xz + graphFrame.yw * stack;
        // Bars fill from the Sun outward, with some stragglers.
        float wait = 0.25 * (graphAt.x + 1.0) + 0.3 * fract(sin(orbit.z * 91.7) * 4375.5);
        float flown = smoothstep(0.0, 1.0, 1.8 * graphAmount - wait);
        float e = orbit.x, M = mod(orbit.z + orbit.y * days + 2.5 * flown, PI2), E = M + e * sin(M);
        for (int i = 0; i < 4; i++) E -= (E - e * sin(E) - M) / (1.0 - e * cos(E));
        vec3 transformed = position * (cos(E) - e) + minor * sin(E);`)
      .replace("gl_PointSize = size;", `
        gl_PointSize = size * dotSize;
        // "scale" is half the canvas height, so this is a length's size in CSS pixels.
        float pixelsPerUnit = scale * projectionMatrix[1][1] / -mvPosition.z;
        float orbitAlpha = 1.0 - smoothstep(1.7, 3.5, rock * pixelsPerUnit);
        // Farther out the same dots crowd into fewer pixels; dim them before they merge.
        orbitAlpha *= clamp(1.4 * pixelsPerUnit, 0.2, 1.0);
        orbitAlpha *= smoothstep(${ASTEROID_LAP.map((seconds) => seconds.toFixed(1)).join(", ")}, PI2 / max(orbit.y * rate, 1e-6));
        vColor.a *= mix(orbitAlpha, 1.7, flown);
        if (flown > 0.0) {
          // The graph faces the camera, as far away as the Sun is.
          float away = length(viewMatrix[3].xyz);
          vec2 lens = vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
          vec3 place = vec3((graphAt + projectionMatrix[2].xy) * away / lens, -away);
          mvPosition.xyz = mix(mvPosition.xyz, place, flown);
          mvPosition.y += 0.3 * sin(PI * flown) * away / lens.y;
          gl_Position = projectionMatrix * mvPosition;
          gl_PointSize = size * mix(dotSize, graphDot, flown);
        }`);
  };
  const dots = new THREE.Points(geometry, material);
  dots.name = "AsteroidBeltDots";
  dots.frustumCulled = false; // positions exist only on the GPU
  dots.raycast = () => {};
  // Dims the rest of the scene behind the graph.
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { opacity: { value: 0 } }, transparent: true, depthTest: false, depthWrite: false,
    vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: "uniform float opacity; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, opacity); }",
  }));
  backdrop.name = "AsteroidGraphBackdrop";
  backdrop.frustumCulled = backdrop.visible = false;
  backdrop.renderOrder = 1000;
  backdrop.raycast = () => {};
  const graph = {
    setAmount(amount) {
      graphAmount.value = amount;
      backdrop.visible = amount > 0;
      backdrop.material.uniforms.opacity.value = 0.95 * THREE.MathUtils.smoothstep(amount, 0, 0.5);
      material.depthTest = amount === 0;
      dots.renderOrder = amount > 0 ? 1001 : 0;
    },
    /** Screen position, -1 to 1, as x + y·AU across and z + w·(place in the bar) up; dots in CSS pixels. */
    setFrame(x, y, z, w, dotPx) {
      graphFrame.value.set(x, y, z, w);
      graphDot.value = dotPx;
    },
  };
  return { dots, days, rate, backdrop, graph };
}

// An icosphere with broad lumps and bowl-shaped craters. Faces share their corners, which
// keeps the surface sealed and its shading smooth.
export function createRockGeometry(random, roughness, { detail = 7, craterCount = 22, smallest = 0.16 } = {}) {
  const direction = () => new THREE.Vector3().setFromSphericalCoords(1, Math.acos(random.range(-1, 1)), random.range(0, 2 * Math.PI));
  const lumps = Array.from({ length: 7 }, () => ({ at: direction(), width: random.range(0.5, 0.9), height: roughness * random.range(-0.3, 0.35) }));
  // Rounder bodies get smaller, shallower craters.
  const depth = 0.1 + 0.12 * roughness, reach = 0.4 + 0.6 * roughness;
  const craters = Array.from({ length: craterCount }, () => ({ at: direction(), width: reach * (smallest + 0.4 * random() ** 3) }));
  const source = new THREE.IcosahedronGeometry(1, detail).getAttribute("position");
  const corners = new Map(), positions = [], index = [];
  const point = new THREE.Vector3();
  for (let i = 0; i < source.count; i++) {
    point.fromBufferAttribute(source, i).normalize();
    const key = point.toArray().map((value) => Math.round(value * 1e4)).join();
    if (!corners.has(key)) {
      corners.set(key, corners.size);
      let radius = 1;
      for (const { at, width, height } of lumps) radius += height * Math.exp(-((point.angleTo(at) / width) ** 2));
      for (const { at, width } of craters) {
        const out = point.angleTo(at) / width;
        if (out < 1) radius -= depth * width * (1 - out ** 2);
        else radius += 0.05 * width * Math.exp(-(((out - 1) / 0.3) ** 2)); // raised rim
      }
      positions.push(...point.multiplyScalar(radius));
    }
    index.push(corners.get(key));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function createRocks(asteroids, color, roughness, random) {
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.95, metalness: 0 });
  const mesh = new THREE.InstancedMesh(createRockGeometry(random, roughness), material, asteroids.length);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false; // the drawn rocks change with the camera
  mesh.raycast = () => {};
  // Holds every rock; the mesh in the scene draws only those large enough to see.
  const all = new THREE.InstancedMesh(mesh.geometry, material, asteroids.length);
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), tint = new THREE.Color();
  const rocks = asteroids.map((asteroid, i) => {
    // A grey tint: brighter for reflective surfaces, over the material's hue.
    for (const target of [all, mesh]) target.setColorAt(i, tint.setScalar(0.8 + 1.5 * asteroid.albedo));
    return {
      asteroid,
      rotation: Array.from({ length: 3 }, () => random.range(0, 2 * Math.PI)),
      rotationSpeed: Array.from({ length: 3 }, () => random.range(-0.02, 0.02)),
      stretch: [1, 1 - roughness * random.range(0, 0.35), 1 - roughness * random.range(0, 0.35)],
    };
  });
  let place, radii;
  return {
    mesh,
    setRelativeSizes(relative) {
      radii = asteroids.map((asteroid) => rockRadius(asteroid, relative));
      place = createBeltOrbits(all, rocks.map(({ asteroid, rotation, rotationSpeed, stretch }, i) => ({
        orbitalParams: asteroid, rotation, rotationSpeed, scale: stretch.map((length) => length * radii[i]),
      })));
    },
    place: (day) => place(day),
    // Each rock is 1,280 triangles, and at most distances nearly all are under a pixel.
    show(camera, pixelsPerUnit, daysPerSecond) {
      let count = 0;
      radii.forEach((radius, i) => {
        all.getMatrixAt(i, matrix);
        const distance = position.setFromMatrixPosition(matrix).distanceTo(camera.position);
        if (asteroids[i].T < ASTEROID_LAP[1] * daysPerSecond || radius * pixelsPerUnit < ROCK_MIN_PX * distance) return;
        mesh.setMatrixAt(count, matrix);
        all.getColorAt(i, tint);
        mesh.setColorAt(count++, tint);
      });
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = mesh.visible;
    },
  };
}

const SPIN_AXIS = new THREE.Vector3(0, 1, 0);
// The largest four are bodies like the planets: labelled, selectable and followable.
function createNamedAsteroid({ name, axesKm, rotationHours, pole, composition, densityGcm3, ...details }, asteroid, random) {
  const geometry = createRockGeometry(random, 0.1, { detail: 20, craterCount: 70, smallest: 0.1 });
  if (axesKm) {
    const [long, middle, short] = axesKm.map((axis) => axis / Math.cbrt(axesKm[0] * axesKm[1] * axesKm[2]));
    geometry.scale(long, short, middle); // local +Y is the spin axis, the shortest one
  }
  geometry.parameters = { radius: 1 }; // labels and camera framing read a body's radius here
  const material = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  material.color.set(DARK_ROCK).multiplyScalar(0.8 + 1.5 * asteroid.albedo);
  const mesh = new THREE.Mesh(geometry, material);
  const config = {
    ...details, name, axesKm, pole,
    actualRadius: asteroid.diameterKm / 2 / EARTH_RADIUS_KM,
    orbitRadiusAU: asteroid.a,
    rotationPeriod: rotationHours / 24,
    info: {
      composition, densityGcm3, orbitalPeriod: asteroid.T, orbitalEccentricity: asteroid.e,
      orbitalInclinationDeg: THREE.MathUtils.radToDeg(asteroid.i), albedoGeometric: asteroid.albedo,
    },
  };
  const enhanced = rockRadius(asteroid, false), relative = rockRadius(asteroid, true);
  const spinFrameQuaternion = getSpinFrameQuaternion(config);
  mesh.name = name;
  mesh.scale.setScalar(enhanced);
  mesh.userData = {
    name, type: "asteroid", isSelectable: true, config, spinFrameQuaternion,
    displayRadius: enhanced, displayRadiusEnhanced: enhanced, displayRadiusRelative: relative,
    scaleModeProfile: { enhanced, relative },
    detailLevel: "high", // no selection rim, as for planets seen close up
  };
  const spinPeriod = displayedSpinPeriod(config.rotationPeriod);
  return {
    mesh,
    place(day) {
      mesh.position.copy(beltPosition(asteroid, day));
      mesh.quaternion.setFromAxisAngle(SPIN_AXIS, angleAtDays(day, spinPeriod, 1)).premultiply(spinFrameQuaternion);
    },
    show(camera, pixelsPerUnit) {
      const visible = mesh.userData.presence > 0.5 && mesh.scale.x * pixelsPerUnit >= ROCK_MIN_PX * mesh.position.distanceTo(camera.position);
      geometry.setDrawRange(0, visible ? Infinity : 0); // its dot stands in until then
    },
  };
}

/** Draws every asteroid from loadAsteroids(), which lists them from largest to smallest. */
export function createAsteroidBelt(scene, asteroids) {
  const random = createRandom("createAsteroidBelt");
  const belt = new THREE.Group();
  belt.name = "AsteroidBelt";

  const { dots, days, rate, backdrop, graph } = createDots(asteroids);
  const large = asteroids.slice(0, ROCK_COUNT);
  const named = namedAsteroids.map((details, i) => createNamedAsteroid(details, asteroids[i], random));
  const irregular = large.slice(named.length);
  const rocks = [
    createRocks(irregular.filter((asteroid) => !isStony(asteroid)), DARK_ROCK, 1, random),
    createRocks(irregular.filter(isStony), STONY_ROCK, 1, random),
  ];
  belt.add(dots, ...[...rocks, ...named].map(({ mesh }) => mesh), backdrop);
  scene.add(belt);

  Object.assign(belt.userData, {
    asteroids,
    graph,
    named: named.map(({ mesh }) => mesh),
    highlighted: false,
    setHighlighted(highlighted) {
      belt.userData.highlighted = highlighted;
      const { color, opacity, size } = highlighted ? HIGHLIGHTED_DOTS : DOTS;
      dots.material.color.set(color);
      Object.assign(dots.material, { opacity, size });
      for (const { mesh } of [...rocks, ...named]) mesh.material.emissive.set(highlighted ? 0x6b3a10 : 0x000000);
    },
    setRelativeSizes(relative) {
      const radii = dots.geometry.getAttribute("rock");
      large.forEach((asteroid, i) => radii.setX(i, rockRadius(asteroid, relative)));
      radii.needsUpdate = true;
      for (const rock of rocks) rock.setRelativeSizes(relative);
      belt.userData.drawnDay = null;
    },
    place(day) {
      // The camera may follow one of these, or be sent to one while the belt is hidden.
      for (const body of named) body.place(day);
      if (!belt.visible || belt.userData.drawnDay === day) return;
      belt.userData.drawnDay = days.value = day;
      for (const rock of rocks) rock.place(day);
    },
    show(camera, viewportHeight) {
      const pixelsPerUnit = viewportHeight / (2 * Math.tan(camera.fov * Math.PI / 360));
      for (const rock of [...rocks, ...named]) rock.show(camera, pixelsPerUnit, rate.value);
    },
    /** Days per second, which hides the dots and rocks that circle too fast to see. */
    setRate(daysPerSecond) { rate.value = daysPerSecond; },
  });
  belt.userData.setRelativeSizes(false);
  return belt;
}

/** Moves the belt to the current date. Call before the camera follows a body. */
export function placeAsteroidBelt(belt) {
  belt.userData.place(getSimulatedDays());
}

/** Chooses the rocks large enough to draw. Call once the camera has moved for the frame. */
export function showAsteroidRocks(belt, camera, viewportHeight) {
  if (belt.visible) belt.userData.show(camera, viewportHeight);
}
