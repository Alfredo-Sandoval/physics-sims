import * as THREE from "three";
import { CLOUD_OPACITY, CLOUD_SCALE_FACTOR, PLANET_AIR, PLANET_ROUGHNESS } from "../core/config.js";
import { loadTexture } from "./textures.js";

// The normal maps store slopes steeper than they are (RELIEF_GAIN in
// scripts/build_surface_maps.py). These scales leave the Moon, Mercury, Pluto and Charon
// at about twice their true relief and Mars at about three times.
const NORMAL_SCALE = { Moon: 0.5, Mercury: 0.5, Mars: 0.36, Pluto: 0.5, Charon: 0.5 };

function pixel(r, g, b) {
  const texture = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
  texture.needsUpdate = true;
  return texture;
}

const VERTEX = `
varying vec3 vAt, vSun;
`;
const VERTEX_MAIN = `#include <project_vertex>
  vAt = normalize(position);
  vSun = normalize(transpose(mat3(modelMatrix)) * -modelMatrix[3].xyz);`;

const SUNLIGHT = `
varying vec3 vAt, vSun;
uniform vec3 airDepth;
vec3 toSunInView() { return normalize((viewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz + vViewPosition); }
// Sunlight crosses more air near the day/night line, which reddens and dims it.
vec3 throughAir(float up) { return exp(-airDepth * (30.0 / (29.0 * max(0.0, up) + 1.0) - 1.0)); }
// How far the map coordinate moves on the way from here to a layer above, along the sunbeam.
vec2 towardSun(float height) {
  vec3 at = normalize(vAt), above = normalize(at + vSun * height / max(0.12, dot(at, vSun)));
  float across = (atan(above.z, -above.x) - atan(at.z, -at.x)) / 6.283185;
  return vec2(across - floor(across + 0.5), (acos(clamp(at.y, -1.0, 1.0)) - acos(clamp(above.y, -1.0, 1.0))) / 3.141593);
}`;

const airDepth = (name) => {
  const air = PLANET_AIR[name];
  return { value: air ? new THREE.Vector3().fromArray(air.rayleigh.map((value, i) => 0.45 * value + 0.3 * air.haze[i])) : new THREE.Vector3() };
};

/**
 * Material for a body with a visible surface. Extra maps start as single pixels and are
 * swapped in for close views, so inspecting a body never compiles a shader.
 */
export function createSurfaceMaterial(cfg, map) {
  const maps = cfg.surfaceMaps ?? {};
  const airless = !cfg.atmosphere?.exists && !PLANET_AIR[cfg.name];
  const uniforms = {
    airDepth: airDepth(cfg.name),
    nightMap: { value: pixel(0, 0, 0) }, waterMap: { value: pixel(0, 0, 0) },
    cloudMap: { value: pixel(0, 0, 0) }, cloudTurn: { value: 0 },
  };
  const material = new THREE.MeshStandardMaterial({ map, color: map ? 0xffffff : 0x888888, roughness: PLANET_ROUGHNESS, metalness: 0 });
  const detailMaps = [];
  const slot = (filename, colorSpace, set) => { if (filename) detailMaps.push({ filename, colorSpace, set }); };
  if (maps.normal) {
    const flat = pixel(128, 128, 255);
    material.normalMap = flat;
    material.normalScale.setScalar(NORMAL_SCALE[cfg.name] ?? 0.5);
    slot(maps.normal, THREE.NoColorSpace, (texture) => { material.normalMap = texture ?? flat; });
  }
  for (const [name, filename] of [["nightMap", maps.night], ["waterMap", maps.water]]) {
    const empty = uniforms[name].value;
    slot(filename, THREE.NoColorSpace, (texture) => { uniforms[name].value = texture ?? empty; });
  }
  const isEarth = Boolean(maps.night);
  material.customProgramCacheKey = () => `surface-${airless}-${isEarth}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = VERTEX + shader.vertexShader.replace("#include <project_vertex>", VERTEX_MAIN);
    let fragment = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform sampler2D nightMap, waterMap, cloudMap;
        uniform float cloudTurn;`)
      .replace("void main() {", `${SUNLIGHT}\nvoid main() {`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        float sunUp = dot(nonPerturbedNormal, toSunInView());`);
    if (isEarth) {
      fragment = fragment
        // Waves spread the Sun's reflection into a broad glint; land has none.
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(0.95, 0.42, texture2D(waterMap, vMapUv).g);")
        .replace("#include <emissivemap_fragment>", `
          float city = texture2D(nightMap, vMapUv).g;
          totalEmissiveRadiance += mix(vec3(1.0, 0.45, 0.14), vec3(1.0, 0.78, 0.5), city) * city * city * (1.0 - smoothstep(-0.13, 0.03, sunUp));`);
    }
    shader.fragmentShader = fragment.replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
      vec3 arriving = throughAir(sunUp);
      ${isEarth ? `arriving *= 1.0 - 0.7 * texture2D(cloudMap, vMapUv + vec2(cloudTurn, 0.0) + towardSun(0.008)).g * smoothstep(0.0, 0.2, sunUp);` : ""}
      ${airless ? `
        // Dust reflects back the way light came, so a full Moon looks flat, not shaded
        // like a ball (Lommel-Seeliger). Tilted slopes stay dark once the Sun has set.
        float facing = max(0.0, dot(nonPerturbedNormal, normalize(vViewPosition)));
        arriving *= mix(1.0, min(2.5, 2.0 / (max(0.0, sunUp) + facing + 0.05)), 0.75);` : ""}
      arriving *= smoothstep(-0.05, 0.03, sunUp);
      reflectedLight.directDiffuse *= arriving;
      reflectedLight.directSpecular *= arriving${isEarth ? " * 0.15" : ""};`);
  };
  return { material, uniforms, detailMaps };
}

/** Earth's clouds: a shell just above the globe that also shades the ground below it. */
export function createClouds(cfg, radius, widthSegments, heightSegments, globe, surface) {
  const base = loadTexture(cfg.cloudTextureUrl, undefined, undefined, THREE.NoColorSpace);
  const material = new THREE.MeshPhongMaterial({
    color: 0xffffff, alphaMap: base, opacity: CLOUD_OPACITY, transparent: true, depthWrite: false, shininess: 0, specular: 0x000000,
    // The gap to the ground is thinner than distant depth values can resolve.
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8,
  });
  const uniforms = { airDepth: airDepth(cfg.name) };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = VERTEX + shader.vertexShader.replace("#include <project_vertex>", VERTEX_MAIN);
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", `${SUNLIGHT}\nvoid main() {`)
      .replace("#include <alphamap_fragment>", "diffuseColor.a *= smoothstep(0.02, 0.9, texture2D(alphaMap, vAlphaMapUv).g);")
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
        float sunUp = dot(normal, toSunInView());
        // Thicker cloud between here and the Sun casts shade; thinner cloud catches light.
        float rise = texture2D(alphaMap, vAlphaMapUv + towardSun(0.0035)).g - texture2D(alphaMap, vAlphaMapUv).g;
        reflectedLight.directDiffuse *= throughAir(sunUp) * clamp(1.0 - 1.1 * rise, 0.45, 1.25);`);
  };
  const clouds = new THREE.Mesh(new THREE.SphereGeometry(radius * CLOUD_SCALE_FACTOR, widthSegments, heightSegments), material);
  clouds.renderOrder = 1;
  clouds.raycast = () => {};
  surface.uniforms.cloudMap.value = base;
  // Clouds drift over the turning globe, so their map slides across the ground's.
  globe.onBeforeRender = () => { surface.uniforms.cloudTurn.value = (globe.rotation.y - clouds.rotation.y) / (2 * Math.PI); };
  surface.detailMaps.push({ filename: cfg.cloudTextureUrl, colorSpace: THREE.NoColorSpace, set(texture) {
    material.alphaMap = surface.uniforms.cloudMap.value = texture ?? base;
  } });
  return clouds;
}
