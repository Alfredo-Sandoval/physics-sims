import * as THREE from "three";
import { ENABLE_LOD } from "../core/config.js";
import { emit } from "../core/events.js";
import { getSelectedObject } from "../core/state.js";
import { CLOSE_UP_SIZE, PHONE_CLOSE_UP_SIZE, loadTexture, releaseTexture } from "./textures.js";
import { createTextureStream } from "./textureStream.js";

// Pixel radius thresholds with hysteresis prevent geometry flicker while zooming.
export function detailLevel(pixelRadius, current = "low") {
  if (pixelRadius > (current === "high" ? 55 : 75)) return "high";
  if (pixelRadius > (current === "low" ? 12 : 8)) return "medium";
  return "low";
}
export function createDetailController(bodies, renderer) {
  const world = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const meshes = [...new Set(bodies.map((body) => body.userData.planetMesh ?? body))]
    .filter((mesh) => mesh.isMesh && mesh.geometry?.type === "SphereGeometry")
    .map((mesh) => ({
      mesh, radius: mesh.geometry.parameters.radius, level: null,
      // Cloud and atmosphere shells form the visible edge, so they follow the globe's detail.
      layers: [mesh, mesh.userData.cloudMesh, mesh.userData.atmosphereMesh].filter(Boolean)
        .map((layer) => ({ layer, original: layer.geometry, cache: new Map() })),
    }));
  const capabilities = renderer.capabilities ?? {};
  const largest = capabilities.maxTextureSize ?? 2048;
  // An 8192 px map takes about 180 MB of graphics memory, too much for most phones.
  const onPhone = matchMedia("(pointer: coarse)").matches || navigator.deviceMemory < 4;
  const allowsLargest = largest >= 8192 && !(navigator.deviceMemory < 8) && !onPhone;
  // Earth has four of these, so together they would fill a phone just as fast.
  const closeUp = onPhone ? PHONE_CLOSE_UP_SIZE : CLOSE_UP_SIZE;
  const FULL_SIZE = 8192;
  const stream = createTextureStream(renderer);
  let inspectedMesh = null;
  let slots = [];

  // The copy on the graphics card is all that is needed once a map has been handed over.
  function drop(source) {
    if (!source) return;
    stream.cancel(source);
    releaseTexture(source);
    source.image?.close?.();
  }
  function stopInspecting() {
    for (const slot of slots) {
      slot.set(null);
      releaseTexture(slot.shown);
      drop(slot.loading);
    }
    slots = [];
    inspectedMesh = null;
  }
  function inspect(mesh) {
    stopInspecting();
    inspectedMesh = mesh;
    if (!mesh) return;
    const material = mesh.material, base = material.map;
    const extra = (mesh.userData.detailMaps ?? []).map((map) => ({ ...map, size: 0, shown: null, loading: null }));
    if (base?.userData.filename && base.userData.originalSize > 1024) {
      extra.unshift({ filename: base.userData.filename, colorSpace: base.colorSpace, size: 0, shown: null, loading: null, original: base.userData.originalSize,
        set: (texture) => { material.map = texture ?? base; } });
    }
    slots = extra;
  }
  // Loads each map at the size this view can show, and keeps the old one until it is ready.
  function sharpen(pixelRadius) {
    const visibleTexels = 2 * Math.PI * pixelRadius * renderer.getPixelRatio();
    for (const slot of slots) {
      const wantsFull = slot.original > CLOSE_UP_SIZE && allowsLargest && visibleTexels > 1.15 * CLOSE_UP_SIZE;
      const size = Math.min(largest, wantsFull && slot.shown ? FULL_SIZE : closeUp);
      if (slot.loading || size <= slot.size) continue;
      const texture = slot.loading = loadTexture(slot.filename, undefined, size, slot.colorSpace);
      texture.anisotropy = Math.min(8, capabilities.getMaxAnisotropy?.() ?? 1);
      texture.userData.ready.then(() => {
        const current = () => slot.loading === texture && slots.includes(slot);
        if (!current()) return;
        if (texture.userData.failed) { slot.size = Infinity; slot.loading = null; return; }
        stream.add(texture, (copy) => {
          slot.set(copy);
          releaseTexture(slot.shown);
          if (copy !== texture) drop(texture);
          Object.assign(slot, { shown: copy, loading: null, size });
        });
        emit("render");
      });
    }
  }
  return {
    update(camera) {
      const height = renderer.domElement.clientHeight;
      const pixelsPerUnit = height / (2 * Math.tan(camera.fov * Math.PI / 360));
      const selected = getSelectedObject();
      const selectedMesh = selected?.userData.planetMesh ?? selected;
      let inspectMesh = null, inspectRadius = 0;
      for (const record of meshes) {
        const { mesh, radius } = record;
        mesh.getWorldPosition(world).applyMatrix4(camera.matrixWorldInverse);
        mesh.getWorldScale(scale);
        const pixelRadius = world.z < 0 ? radius * Math.max(scale.x, scale.y, scale.z) / -world.z * pixelsPerUnit : 0;
        const level = detailLevel(pixelRadius, record.level ?? "low");
        if (ENABLE_LOD && record.level !== level) {
          const segments = { low: 16, medium: 40, high: 128 }[level];
          for (const { layer, original, cache } of record.layers) {
            if (!cache.has(level)) {
              cache.set(level, new THREE.SphereGeometry(original.parameters.radius, segments, Math.max(8, segments / 2)));
            }
            layer.geometry = cache.get(level);
          }
          mesh.userData.detailLevel = level;
          record.level = level;
        }
        if (mesh === selectedMesh && pixelRadius > 60) { inspectMesh = mesh; inspectRadius = pixelRadius; }
      }
      if (inspectMesh !== inspectedMesh) inspect(inspectMesh);
      sharpen(inspectRadius);
      return stream.step();
    },
    dispose() {
      stopInspecting();
      for (const { layer, original, cache } of meshes.flatMap((record) => record.layers)) {
        layer.geometry = original;
        for (const geometry of cache.values()) geometry.dispose();
      }
    },
  };
}
