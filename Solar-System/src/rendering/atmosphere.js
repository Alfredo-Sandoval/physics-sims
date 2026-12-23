import * as THREE from "three";
import { PLANET_AIR, SUN_LIGHT, SUN_POINT_LIGHT_DECAY } from "../core/config.js";

// Length of the path to the Sun through air of scale height H, in units of H, for a
// planet of radius 1 (Schüler's approximation of the Chapman function). It rises
// steeply below the horizon, which gives twilight and the planet's shadow in its air.
const CHAPMAN = `
float sunPath(float r, float up, float H) {
  float x = r / H, k = sqrt(1.5708 * x), here = exp((1.0 - r) / H);
  if (up >= 0.0) return k / (k * up + 1.0) * here;
  if (up < -0.3) return 1e4; // deeper in shadow than any of this air reaches out of
  float x0 = sqrt(max(0.0, 1.0 - up * up)) * x;
  return min(1e4, 2.0 * sqrt(1.5708 * x0) * exp(min(20.0, 1.0 / H - x0)) - k / (1.0 - k * up) * here);
}`;

// Single scattering through a thin exponential atmosphere. Away from the rim a sight line
// drops almost straight through the air, so three samples that each stand for a third of
// it are enough. Near the rim it needs more, packed where the air is densest.
const FRAGMENT = `
#define STEEP 0.75
#define STEPS 10
uniform vec3 rayleigh, haze, absorption;
uniform float scaleHeight, top, forward, brightness;
varying vec3 at, eye, toSun;
varying float sunlight;
#include <common>
#include <dithering_pars_fragment>
${CHAPMAN}
vec3 display(vec3 light) {
  #ifdef TONE_MAPPING
    light = toneMapping(light);
  #endif
  return linearToOutputTexel(vec4(light, 1.0)).rgb;
}
void main() {
  vec3 ray = normalize(at - eye);
  vec3 nearest = at - ray * dot(at, ray);
  float miss = dot(nearest, nearest);
  float reach = sqrt(max(0.0, top * top - miss));
  bool ground = miss < 1.0;
  float end = ground ? -sqrt(1.0 - miss) : reach, depth = 0.0;
  vec3 extinction = (rayleigh + haze + absorption) / scaleHeight, scattered = vec3(0.0);
  if (miss < STEEP) {
    depth = scaleHeight / -end;
    vec3 above = vec3(5.0, 3.0, 1.0) / 6.0; // share of the air above each sample
    vec3 height = scaleHeight * vec3(0.1823, 0.6931, 1.7918);
    float sunHere = dot(nearest + ray * end, toSun), sunAhead = dot(ray, toSun);
    vec3 up = (sunHere + sunAhead * height / end) / (1.0 + height), k = sqrt(1.5708 * (1.0 + height) / scaleHeight);
    vec3 path = sunHere > 0.05 ? k / (k * up + 1.0) * above : vec3(
      sunPath(1.0 + height.x, up.x, scaleHeight), sunPath(1.0 + height.y, up.y, scaleHeight), sunPath(1.0 + height.z, up.z, scaleHeight));
    path = above * depth + scaleHeight * path;
    scattered = depth / 3.0 * (exp(-extinction * path.x) + exp(-extinction * path.y) + exp(-extinction * path.z));
  } else {
    for (int i = 0; i < STEPS; i++) {
      vec3 t = (vec3(i) + vec3(0.0, 0.5, 1.0)) / float(STEPS), x = 2.0 * t - 1.0;
      vec3 along = ground ? end - (reach + end) * (1.0 - t) * (1.0 - t) : reach * x * abs(x);
      vec3 p = nearest + ray * along.y;
      float r = length(p), column = exp((1.0 - r) / scaleHeight) * (along.z - along.x);
      depth += 0.5 * column;
      scattered += column * exp(-extinction * (depth + scaleHeight * sunPath(r, dot(p, toSun) / r, scaleHeight)));
      depth += 0.5 * column;
    }
  }
  float c = dot(ray, toSun), g = forward;
  vec3 phase = rayleigh * 0.75 * (1.0 + c * c) + haze * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5);
  vec3 glow = brightness * sunlight * phase * scattered / scaleHeight / (4.0 * PI);
  vec3 clear = exp(-extinction * depth);
  // The canvas blends display values, not light, which would double-count haze over a
  // bright disk. Solve for the color that is right over ground of average brightness.
  vec3 below = ground ? vec3(0.11) * sunlight / PI * max(0.0, dot(nearest + ray * end, toSun)) : vec3(0.0);
  float keep = pow(dot(clear, vec3(1.0 / 3.0)), 1.0 / 2.2);
  gl_FragColor = vec4(max(vec3(0.0), display(below * clear + glow) - display(below) * keep), 1.0 - keep);
  gl_FragColor.rgb = dithering(gl_FragColor.rgb);
}`;

const VERTEX = `
uniform float bodyRadius;
varying vec3 at, eye, toSun;
varying float sunlight;
void main() {
  float size = bodyRadius * length(modelMatrix[0].xyz);
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  at = mat3(modelMatrix) * position / size;
  eye = -transpose(mat3(viewMatrix)) * modelViewMatrix[3].xyz / size;
  toSun = normalize(-modelMatrix[3].xyz);
  sunlight = ${SUN_LIGHT.toFixed(3)} * pow(length(modelMatrix[3].xyz), -${SUN_POINT_LIGHT_DECAY.toFixed(3)});
  gl_Position = projectionMatrix * mvPosition;
}`;

/** A transparent shell that draws a planet's air: its lit rim, haze and twilight. */
export function createAtmosphere(name, radius, widthSegments, heightSegments) {
  const air = PLANET_AIR[name];
  if (!air) return null;
  const material = new THREE.MeshPhongMaterial({
    // WebGPU ignores the shader below and shows this faint lit shell instead.
    color: new THREE.Color(...air.rayleigh.map((value, i) => value + air.haze[i])).multiplyScalar(2),
    opacity: 0.12, shininess: 0,
    transparent: true, depthWrite: false, premultipliedAlpha: true, dithering: true,
  });
  const uniforms = {
    bodyRadius: { value: radius }, top: { value: 1 + air.height }, scaleHeight: { value: air.scaleHeight },
    rayleigh: { value: new THREE.Vector3(...air.rayleigh) }, haze: { value: new THREE.Vector3(...air.haze) },
    absorption: { value: new THREE.Vector3(...air.absorption) }, forward: { value: air.forward }, brightness: { value: air.brightness },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = VERTEX;
    shader.fragmentShader = FRAGMENT;
  };
  const shell = new THREE.Mesh(new THREE.SphereGeometry(radius * (1 + air.height), widthSegments, heightSegments), material);
  shell.renderOrder = 2;
  shell.raycast = () => {};
  shell.userData = { isAtmosphere: true, bodyName: name };
  return shell;
}
