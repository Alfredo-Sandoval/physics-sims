import * as THREE from "three";
import { SUN_RADIUS } from "../core/config.js";
import { createDotTexture } from "./markers.js";

const GLARE_EXTENT = 5; // in Sun radii
// 0: as a camera exposed for the planets records it. 1: through a solar filter.
const filter = { value: 0 };
const visible = { value: 1 };

// The photosphere dims and reddens toward its edge, because oblique sight lines end in
// higher, cooler gas. The map's filtered-light contrast is muted to match white light.
export function createSunMaterial(map) {
  const material = new THREE.MeshBasicMaterial({ map });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.solarFilter = filter;
    const varying = "varying vec3 vSunNormal;\nvarying vec3 vSunView;\n";
    shader.vertexShader = varying + shader.vertexShader.replace("#include <project_vertex>",
      `#include <project_vertex>
       vSunNormal = normalMatrix * normal;
       vSunView = -mvPosition.xyz;`);
    shader.fragmentShader = `uniform float solarFilter;\n${varying}` + shader.fragmentShader.replace("#include <map_fragment>",
      `#include <map_fragment>
       float mu = max(0.0, dot(normalize(vSunNormal), normalize(vSunView)));
       vec3 limb = 1.0 - vec3(0.5, 0.74, 0.92) * (1.0 - mu);
       vec3 filtered = mix(diffuseColor.rgb, vec3(1.0, 0.58, 0.2), 0.45) * limb * 1.35;
       vec3 dazzling = vec3(1.0, 0.9, 0.74) * limb * 14.0;
       diffuseColor.rgb = mix(dazzling, filtered, solarFilter);`);
  };
  return material;
}

/**
 * Light spread by the camera around the Sun. Most of it stays behind whatever passes in
 * front; the veil is the faint part that a lens scatters over nearer bodies too.
 */
export function createSunGlare() {
  const glare = new THREE.Group();
  glare.add(createHalo(1, true), createHalo(0.3, false));
  return glare;
}

function createHalo(strength, hiddenByBodies) {
  const falloff = (t) => 0.55 * Math.exp(-7 * t) + 0.3 * Math.exp(-2.6 * t) * (1 - t) ** 2;
  const edge = 1 / GLARE_EXTENT;
  const map = createDotTexture((context) => {
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    for (const t of [0, 0.1, 0.2, 0.35, 0.5, 0.75, 1]) gradient.addColorStop(edge + (1 - edge) * t, `rgba(255, 190, 110, ${falloff(t)})`);
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);
  });
  const material = new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, depthTest: hiddenByBodies, blending: THREE.AdditiveBlending, toneMapped: false });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { solarFilter: filter, sunVisible: visible, strength: { value: strength } });
    // Computed per pixel with a little noise, because an 8-bit gradient this wide shows bands.
    shader.fragmentShader = "uniform float solarFilter, sunVisible, strength;\n" + shader.fragmentShader.replace("#include <map_fragment>", `
      float t = clamp((length(vMapUv - 0.5) * 2.0 - ${edge.toFixed(4)}) / ${(1 - edge).toFixed(4)}, 0.0, 1.0);
      float near = exp(-7.0 * t), wide = exp(-2.6 * t) * (1.0 - t) * (1.0 - t);
      vec3 camera = (vec3(1.0, 0.86, 0.66) * 0.6 * near + vec3(1.0, 0.74, 0.46) * 0.2 * wide) * sunVisible;
      // A solar filter also removes the light scattered over nearer bodies.
      vec3 corona = vec3(1.0, 0.63, 0.28) * (0.42 * near + 0.14 * wide)${hiddenByBodies ? "" : " * 0.0"};
      float noise = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      // These are display values, so undo the encoding that follows.
      diffuseColor = vec4(pow(max(vec3(0.0), strength * mix(camera, corona, solarFilter) + noise / 255.0), vec3(2.2)), 1.0);`);
  };
  const halo = new THREE.Sprite(material);
  halo.scale.setScalar(2 * GLARE_EXTENT * SUN_RADIUS);
  halo.renderOrder = hiddenByBodies ? 0 : 4;
  halo.raycast = () => {};
  return halo;
}

const toSun = new THREE.Vector3();
const toBody = new THREE.Vector3();

/** Share of the Sun's disk that no body covers, seen from the camera. */
export function visibleSunShare(cameraPosition, sunRadius, bodies) {
  toSun.copy(cameraPosition).negate();
  const sunDistance = toSun.length();
  if (sunDistance <= sunRadius) return 1;
  const sunAngle = Math.asin(sunRadius / sunDistance);
  let share = 1;
  for (const { position, radius } of bodies) {
    const distance = toBody.copy(position).sub(cameraPosition).length();
    if (distance <= radius || distance >= sunDistance) continue;
    const angle = Math.asin(radius / distance), apart = toBody.angleTo(toSun);
    const covered = THREE.MathUtils.clamp((sunAngle + angle - apart) / (2 * Math.min(sunAngle, angle)), 0, 1);
    share = Math.min(share, 1 - covered * Math.min(1, (angle / sunAngle) ** 2));
  }
  return share;
}

/** Matches the Sun's look to the view. update() returns true while it is still changing. */
export function createSunView(sun, bodies) {
  const others = bodies.filter((body) => body !== sun).map((body) => ({ body, position: new THREE.Vector3(), radius: 0 }));
  return function update(camera, selected) {
    if (!sun) return false;
    for (const other of others) {
      other.body.getWorldPosition(other.position);
      other.radius = other.body.userData.displayRadius ?? 0;
    }
    visible.value = visibleSunShare(camera.position, sun.userData.displayRadius, others);
    const target = selected === sun ? 1 : 0, gap = target - filter.value;
    filter.value = Math.abs(gap) < 0.02 ? target : filter.value + 0.12 * gap;
    return filter.value !== target;
  };
}
