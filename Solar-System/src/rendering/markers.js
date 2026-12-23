import * as THREE from "three";
import { BODY_COLORS } from "../core/config.js";

const SIZE_PX = 6;

export function createDotTexture(draw) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d");
  draw(context);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// From far out a planet covers under two pixels. A dot of constant screen size takes
// over there and fades as the planet itself grows large enough to see.
export function createPlanetMarkers(scene, planets) {
  const positions = new THREE.BufferAttribute(new Float32Array(planets.length * 3), 3);
  const colors = new THREE.BufferAttribute(new Float32Array(planets.length * 4), 4);
  const color = new THREE.Color();
  planets.forEach((planet, i) => {
    color.set(BODY_COLORS[planet.userData.name] ?? "#ffffff");
    colors.setXYZW(i, color.r, color.g, color.b, 0);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", positions);
  geometry.setAttribute("color", colors);
  const markers = new THREE.Points(geometry, new THREE.PointsMaterial({
    size: SIZE_PX, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false,
    map: createDotTexture((context) => {
      context.fillStyle = "white";
      context.arc(32, 32, 28, 0, 2 * Math.PI);
      context.fill();
    }),
  }));
  markers.name = "PlanetMarkers";
  markers.frustumCulled = false;
  markers.renderOrder = 3;
  markers.raycast = () => {};
  scene.add(markers);

  return function update(camera, viewportHeight) {
    const pixelsPerUnit = viewportHeight / (2 * Math.tan(camera.fov * Math.PI / 360));
    planets.forEach((planet, i) => {
      const { x, y, z } = planet.position;
      positions.setXYZ(i, x, y, z);
      const radiusPx = planet.userData.displayRadius / camera.position.distanceTo(planet.position) * pixelsPerUnit;
      colors.setW(i, (planet.userData.presence ?? 1) * (1 - THREE.MathUtils.smoothstep(radiusPx, 1.5, SIZE_PX / 2)));
    });
    positions.needsUpdate = colors.needsUpdate = true;
  };
}
