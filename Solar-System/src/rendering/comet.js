import * as THREE from "three";
import { ORBIT_SCALE_FACTOR } from "../core/config.js";
import { createRandom } from "../core/random.js";
import { eclipticToScene } from "../simulation/frames.js";
import { flightStateAt } from "../simulation/flightPosition.js";
import { createRockGeometry } from "./belts/asteroidBelt.js";
import { createDotTexture } from "./markers.js";

const DUST_GRAINS = 24000, GAS_PUFFS = 7000;
const DUST_DAYS = 110; // dust older than this has faded out
const TRACK_POINTS = 25; // where the comet was over those days
const GAS_TAIL_AU = 0.75; // at full strength
const NUCLEUS_KM = [14.9, 8.2]; // measured by Giotto in 1986
const NUCLEUS_RADIUS = 0.25; // drawn far larger than life, as the planets are
const JET_PUFFS = 2200, JET_LIFE = 1.3; // a puff's life, in radians of the nucleus' spin
// The nucleus turns every 2.2 days. That would blur, so on screen a turn takes at least this long.
const TURN_DAYS = 2.2, MIN_TURN_SECONDS = 16;
const FULL_RATE = 3.2; // water loss at Halley's closest point, where 1 AU is 1

/**
 * How fast sunlight boils off the comet's ice at r AU, relative to 1 AU: Marsden's water
 * sublimation curve with the constants JPL lists for Halley. It collapses beyond 3 AU.
 */
export function waterRate(r) {
  return 0.1112620426 * (r / 2.808) ** -2.15 * (1 + (r / 2.808) ** 5.093) ** -4.6142;
}
const WATER_RATE = `float waterRate(float r) {
    return 0.1112620426 * pow(r / 2.808, -2.15) * pow(1.0 + pow(r / 2.808, 5.093), -4.6142);
  }`;
/** 0 for a bare, frozen comet to 1 at its closest point. The eye sees brightness this way. */
export const tailStrength = (r) => Math.min(1, waterRate(r) / FULL_RATE) ** 0.45;

const SHARED = `
  uniform vec3 track[${TRACK_POINTS}], pace[${TRACK_POINTS}]; // now first, then back in time
  uniform float pixelsPerUnit, strength;
  attribute float seed;
  varying vec4 tint;
  // Soft sprites: "size" is in scene units. Any drawn larger than life are dimmed to match.
  void place(vec3 awayAU, float size, float alpha, vec3 color) {
    vec4 seen = modelViewMatrix * vec4(${ORBIT_SCALE_FACTOR}.0 * vec3(awayAU.x, awayAU.z, -awayAU.y), 1.0);
    float real = size * pixelsPerUnit / max(-seen.z, 0.1);
    gl_PointSize = clamp(real, 2.0, 160.0);
    tint = vec4(color, alpha * clamp(real / gl_PointSize, 0.15, 1.0));
    // Skip those too faint to show: they cost as much to draw as bright ones.
    gl_Position = tint.a < 0.002 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * seen;
  }`;
const SOFT_SPRITE = `
  varying vec4 tint;
  void main() {
    float out2 = dot(gl_PointCoord - 0.5, gl_PointCoord - 0.5) * 4.0;
    if (out2 > 1.0) discard;
    gl_FragColor = vec4(tint.rgb, tint.a * (1.0 - out2) * (1.0 - out2));
  }`;

// Each grain left the comet some days ago, from where the comet was then. Sunlight pushes
// back on it by the fraction "push" of the Sun's gravity, more for smaller grains, so it
// falls behind on a wider orbit of its own. Together the grains make the curved tail.
const DUST = `${SHARED}
  ${WATER_RATE}
  attribute float age, push;
  const float SUN = 2.9591220828e-4; // AU^3 per day^2
  vec3 fall(vec3 p) { float r = length(p); return -SUN * (1.0 - push) * p / (r * r * r); }
  void main() {
    float back = age * ${TRACK_POINTS - 1}.0;
    int i = int(min(back, ${TRACK_POINTS - 2}.0));
    float t = back - float(i), h = -${DUST_DAYS}.0 / ${TRACK_POINTS - 1}.0;
    vec3 a = track[i], b = track[i + 1], va = h * pace[i], vb = h * pace[i + 1];
    vec3 p = a + t * (va + t * (3.0 * (b - a) - 2.0 * va - vb + t * (2.0 * (a - b) + va + vb)));
    vec3 v = mix(pace[i], pace[i + 1], t);
    float r = length(p), released = min(1.0, waterRate(r) / ${FULL_RATE.toFixed(1)});
    v += position * 3.5e-4 * sqrt(push / r);
    float dt = age * ${DUST_DAYS}.0 / 16.0;
    vec3 g = fall(p);
    for (int k = 0; k < 16; k++) { v += 0.5 * dt * g; p += dt * v; g = fall(p); v += 0.5 * dt * g; }
    float grain = step(0.88, seed); // a few sharp ones give the haze some texture
    // Fresh grains crowd together at the head, so each one there counts for less.
    float fade = (1.0 - age) * (1.0 - age) * pow(released, 0.5) * mix(0.4, 1.0, strength) * (0.01 + pow(smoothstep(0.0, 0.8, age), 1.3));
    place(p - track[0], mix(1.0 + 14.0 * age, 0.13, grain), fade * mix(0.072, 0.9, grain),
      mix(vec3(1.0, 0.96, 0.89), vec3(1.0, 0.89, 0.77), age));
  }`;

// Gas is swept straight out by the solar wind, about 400 km/s. Its rays ripple as the wind
// carries them off, so the pattern depends on when each puff left.
const GAS = `${SHARED}
  attribute float along, ray;
  uniform float days;
  const float WIND = 0.231; // AU per day
  void main() {
    float far = along * ${GAS_TAIL_AU} * strength, ago = far / WIND, r = length(track[0]);
    vec3 p = track[0] - pace[0] * ago - 0.5 * 2.96e-4 * track[0] / (r * r * r) * ago * ago;
    vec3 outward = normalize(p), side = normalize(cross(outward, vec3(0.0, 0.0, 1.0))), up = cross(side, outward);
    float left = days - ago, width = 0.004 + 0.075 * far;
    float ripple = 0.35 * sin(left * 2.6 + ray * 2.0) + 0.2 * sin(left * 6.1 + ray * 5.0);
    p += outward * far + side * width * (ray + ripple * along + 0.12 * position.x)
       + up * width * (0.55 * sin(ray * 9.0) + 0.12 * position.y);
    float knots = 0.65 + 0.35 * sin(left * 4.3 + ray * 7.0);
    place(p - track[0], 0.5 + 3.2 * along, 0.085 * pow(1.0 - along, 1.4) * knots * pow(strength, 1.7),
      mix(vec3(0.55, 0.85, 1.0), vec3(0.22, 0.42, 1.0), min(1.0, 2.0 * along)));
  }`;

// Gas bursts from a few vents where the Sun shines on them, lifting dust with it. Sunlight
// then pushes the dust back past the nucleus, which is how the tail begins.
const JETS = `
  uniform float turn, jets, pixelsPerUnit;
  uniform vec3 axis, outward;
  attribute vec3 vent;
  attribute float seed;
  varying vec4 tint;
  vec3 spun(vec3 v, float a) { return v * cos(a) + cross(axis, v) * sin(a) + axis * dot(axis, v) * (1.0 - cos(a)); }
  void main() {
    float age = fract(seed + turn / ${JET_LIFE});
    vec3 from = spun(vent, turn - age * ${JET_LIFE}); // where the vent pointed then
    float lit = smoothstep(-0.35, 0.7, dot(from, -outward));
    vec3 p = from * ${(0.8 * NUCLEUS_RADIUS).toFixed(2)} + (from + (0.08 + 0.2 * age) * position) * (0.5 + 1.3 * jets) * age
      + outward * 1.9 * age * age;
    vec4 seen = modelViewMatrix * vec4(p, 1.0);
    float real = mix(0.05, 0.6, age) * pixelsPerUnit / max(-seen.z, 0.1);
    gl_PointSize = clamp(real, 2.0, 300.0);
    tint = vec4(mix(vec3(1.0, 0.97, 0.9), vec3(0.8, 0.9, 1.0), age), 0.17 * jets * lit * smoothstep(0.0, 0.06, age) * pow(1.0 - age, 1.6) * clamp(real / gl_PointSize, 0.15, 1.0));
    gl_Position = tint.a < 0.002 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * seen;
  }`;

// Halley is a dark, cratered peanut about twice as long as it is wide.
function createNucleus(random) {
  const geometry = createRockGeometry(random, 0.45, { detail: 26, craterCount: 90, smallest: 0.07 });
  const position = geometry.getAttribute("position");
  const [long, wide] = NUCLEUS_KM.map((km) => km / Math.cbrt(NUCLEUS_KM[0] * NUCLEUS_KM[1] ** 2));
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), waist = wide * (1.06 - 0.24 * Math.exp(-(((x - 0.12) / 0.34) ** 2)));
    position.setXYZ(i, x * long, position.getY(i) * waist, position.getZ(i) * waist);
  }
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ color: 0x8d8478, roughness: 1, metalness: 0 });
  // The ride looks toward the Sun, at the night side. A little light from the camera shows its shape.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>",
      "outgoingLight += diffuseColor.rgb * vec3(0.25, 0.26, 0.29) * saturate(dot(normal, normalize(vViewPosition + vec3(-0.9, 1.2, 0.0))));\n#include <opaque_fragment>");
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "CometNucleus";
  mesh.scale.setScalar(NUCLEUS_RADIUS);
  mesh.raycast = () => {};
  return mesh;
}

/** Halley's nucleus, its glowing head and its two tails. Tail lengths are real; brightness is illustrative. */
export function createComet(name, samples) {
  const random = createRandom("comet:" + name);
  const track = Array.from({ length: TRACK_POINTS }, () => new THREE.Vector3());
  const pace = Array.from({ length: TRACK_POINTS }, () => new THREE.Vector3());
  const uniforms = { track: { value: track }, pace: { value: pace }, pixelsPerUnit: { value: 1 }, strength: { value: 0 }, days: { value: 0 } };

  function sprites(count, vertexShader, attributes, uniformsUsed = uniforms) {
    const geometry = new THREE.BufferGeometry();
    const jitter = () => random() + random() + random() - 1.5;
    geometry.setAttribute("position", new THREE.BufferAttribute(Float32Array.from({ length: 3 * count }, jitter), 3));
    for (const [key, value] of Object.entries({ seed: random, ...attributes })) {
      geometry.setAttribute(key, new THREE.BufferAttribute(Float32Array.from({ length: count }, () => value()), 1));
    }
    const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
      uniforms: uniformsUsed, vertexShader, fragmentShader: SOFT_SPRITE, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    points.frustumCulled = false; // positions exist only on the GPU
    points.renderOrder = 3;
    points.raycast = () => {};
    points.onBeforeRender = (renderer, _scene, camera) => {
      uniforms.pixelsPerUnit.value = renderer.domElement.height / 2 * camera.projectionMatrix.elements[5];
    };
    return points;
  }
  const dust = sprites(DUST_GRAINS, DUST, { age: () => random() ** 1.5, push: () => 0.02 + 0.9 * random() ** 2 });
  const rays = Array.from({ length: 9 }, (_, i) => (i - 4) / 4 + 0.1 * (random() - 0.5));
  const gas = sprites(GAS_PUFFS, GAS, { along: () => random() ** 1.3, ray: () => rays[Math.floor(random() * rays.length)] });
  dust.name = "CometDust"; gas.name = "CometGas";

  const glow = (size, stops) => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
      map: createDotTexture((context) => {
        const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
        stops.forEach(([at, color]) => gradient.addColorStop(at, color));
        context.fillStyle = gradient;
        context.fillRect(0, 0, 64, 64);
      }),
    }));
    sprite.userData.size = size;
    sprite.renderOrder = 3;
    sprite.raycast = () => {};
    return sprite;
  };
  // Carbon molecules make a comet's head glow green.
  const heads = [
    glow(16, [[0, "rgba(150,255,205,.55)"], [0.25, "rgba(90,220,170,.2)"], [1, "rgba(40,150,130,0)"]]),
    glow(5, [[0, "rgba(255,255,250,1)"], [0.3, "rgba(220,255,240,.55)"], [1, "rgba(150,255,220,0)"]]),
  ];

  const rock = createNucleus(random);
  const axis = new THREE.Vector3(0.35, 0.9, 0.25).normalize(), upright = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
  const jetUniforms = { turn: { value: 0 }, jets: { value: 0 }, pixelsPerUnit: uniforms.pixelsPerUnit, axis: { value: axis }, outward: { value: new THREE.Vector3(1, 0, 0) } };
  const jets = sprites(JET_PUFFS, JETS, {}, jetUniforms);
  const vents = Array.from({ length: 9 }, (_, i) => new THREE.Vector3().setFromSphericalCoords(1, Math.acos(random.range(-0.8, 0.8)), i * 2.4));
  jets.geometry.setAttribute("vent", new THREE.BufferAttribute(new Float32Array(Array.from({ length: JET_PUFFS }, (_, i) => vents[i % vents.length].toArray()).flat()), 3));
  jets.name = "CometJets";

  // A dot of constant screen size keeps the bare comet findable in deep space.
  const nucleus = new THREE.Points(
    new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(3), 3)),
    new THREE.PointsMaterial({
      size: 9, sizeAttenuation: false, transparent: true, depthWrite: false, toneMapped: false,
      map: createDotTexture((context) => {
        const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
        [[0, "rgba(255,255,255,1)"], [0.35, "rgba(235,246,255,.9)"], [1, "rgba(200,230,255,0)"]].forEach(([at, color]) => gradient.addColorStop(at, color));
        context.fillStyle = gradient;
        context.fillRect(0, 0, 64, 64);
      }),
    }));
  nucleus.frustumCulled = false;
  nucleus.renderOrder = 4;
  nucleus.name = name;
  // The camera controller frames displayRadius; it is a viewing size, not a real one.
  nucleus.userData = { name, type: "comet", displayRadius: 2, rideOffset };
  nucleus.onBeforeRender = (renderer, _scene, camera) => {
    const radiusPx = NUCLEUS_RADIUS * renderer.domElement.clientHeight / 2 * camera.projectionMatrix.elements[5] / camera.position.distanceTo(nucleus.position);
    nucleus.material.opacity = 1 - THREE.MathUtils.smoothstep(radiusPx, 2, 6); // the nucleus itself takes over
  };

  const tails = new THREE.Group();
  tails.name = "CometTails";
  tails.add(dust, gas, ...heads);

  const outward = jetUniforms.outward.value, ahead = new THREE.Vector3(), above = new THREE.Vector3();
  let reach = 0, lastDay = null, lastTime = 0;
  // How much of its tails the comet shows, 0 to 1. The dust outlasts the burst that made it.
  const showing = (jd) => {
    const [now, before] = [0, 45].map((ago) => { const { x, y, z } = flightStateAt(samples, jd - ago); return tailStrength(Math.hypot(x, y, z)); });
    return (now ** 4 + (0.8 * before) ** 4) ** 0.25;
  };
  /**
   * Where to watch the ride from, relative to the comet: close behind the bare nucleus
   * with the Sun ahead, then back and to the side as the tails grow. The Sun stays at the
   * same angle from the comet on screen, until the comet is nearly beside it.
   */
  function rideOffset(aspect, out) {
    const { degToRad, lerp, smoothstep } = THREE.MathUtils;
    const tall = aspect < 1; // the Sun goes above the comet instead of beside it
    const distance = 2.6 + 128 * reach * Math.max(1, 1.1 / aspect);
    const sunAngle = degToRad(tall ? 11 : 27), sunDistance = nucleus.position.length();
    const across = distance * Math.sin(sunAngle) / sunDistance;
    const behind = sunAngle + Math.asin(across / (1 + (across / 0.8) ** 4) ** 0.25); // levels off smoothly at 0.8
    const lift = degToRad(tall ? 72 : lerp(10, 48, smoothstep(reach, 0, 0.9)));
    return out.copy(outward).multiplyScalar(Math.cos(behind))
      .addScaledVector(ahead, Math.sin(behind) * Math.cos(lift)).addScaledVector(above, Math.sin(behind) * Math.sin(lift))
      .multiplyScalar(distance);
  }

  return {
    nucleus, tails, bodies: [rock, jets],
    /** Call after moving the nucleus to this date. */
    update(jd) {
      const { x, y, z, vx, vy, vz } = flightStateAt(samples, jd);
      const strength = tailStrength(Math.hypot(x, y, z));
      eclipticToScene(x, y, z, outward).normalize();
      eclipticToScene(vx, vy, vz, ahead).addScaledVector(outward, -ahead.dot(outward)).normalize();
      above.crossVectors(outward, ahead);
      if (above.y < 0) above.negate();
      reach = showing(jd);

      const now = performance.now(), seconds = Math.min(0.1, (now - lastTime) / 1000);
      const turned = lastDay === null ? 0 : (jd - lastDay) / TURN_DAYS;
      const most = seconds / MIN_TURN_SECONDS;
      jetUniforms.turn.value += 2 * Math.PI * Math.max(-most, Math.min(most, turned));
      lastDay = jd; lastTime = now;
      rock.position.copy(nucleus.position);
      rock.quaternion.setFromAxisAngle(axis, jetUniforms.turn.value).multiply(upright);
      jets.position.copy(nucleus.position);
      // The sixth root spreads a millionfold rise in boiled-off ice over the way in. Halley's
      // first haze was seen near 6 AU, and here the jets start to show at about 5.
      jetUniforms.jets.value = Math.min(1, waterRate(Math.hypot(x, y, z))) ** (1 / 6);
      jets.visible = jetUniforms.jets.value > 0.04;

      tails.position.copy(nucleus.position);
      tails.visible = strength > 0.01;
      if (!tails.visible) return;
      uniforms.strength.value = strength;
      uniforms.days.value = jd - samples[samples.length >> 1][0];
      for (let i = 0; i < TRACK_POINTS; i++) {
        const past = flightStateAt(samples, jd - i * DUST_DAYS / (TRACK_POINTS - 1));
        track[i].set(past.x, past.y, past.z);
        pace[i].set(past.vx, past.vy, past.vz);
      }
      for (const head of heads) {
        head.scale.setScalar(head.userData.size * (0.35 + 0.65 * strength));
        head.material.opacity = Math.min(1, 1.6 * strength);
      }
    },
  };
}
