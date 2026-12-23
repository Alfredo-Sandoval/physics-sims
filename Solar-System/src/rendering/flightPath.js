import * as THREE from "three";
import { ORBIT_SCALE_FACTOR } from "../core/config.js";
import { eclipticToScene } from "../simulation/frames.js";
import { flightStateAt } from "../simulation/flightPosition.js";
import { createDotTexture } from "./markers.js";

const PATH_COLOR = 0x8ae4d5, COMET_PATH_COLOR = 0x9db8e8;

// A point of constant screen size: at this scale a real spacecraft is invisible. It
// ignores depth because flybys pass inside the enlarged planets' surfaces.
function createCraft(name) {
  const craft = new THREE.Points(
    new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(3), 3)),
    new THREE.PointsMaterial({
      size: 15, sizeAttenuation: false, transparent: true, depthWrite: false, depthTest: false, toneMapped: false,
      map: createDotTexture((context) => {
        context.lineWidth = 6;
        context.strokeStyle = "#8ae4d5";
        context.arc(32, 32, 26, 0, 2 * Math.PI);
        context.stroke();
        context.beginPath();
        context.fillStyle = "white";
        context.arc(32, 32, 13, 0, 2 * Math.PI);
        context.fill();
      }),
    }));
  craft.frustumCulled = false;
  craft.renderOrder = 4;
  craft.name = name;
  // The camera controller frames displayRadius; it is a viewing size, not a real one.
  craft.userData = { name, type: "spacecraft", displayRadius: 3 };
  return craft;
}

/** A trajectory in the main scene: the whole path, the part flown, and the craft or comet. */
export function createFlightPath(scene, name, samples, comet = null) {
  const group = new THREE.Group();
  group.name = "FlightPath";
  const points = samples.map(([, x, y, z]) =>
    eclipticToScene(x, y, z, new THREE.Vector3()).multiplyScalar(ORBIT_SCALE_FACTOR));
  const line = (opacity) => {
    const object = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),
      new THREE.LineBasicMaterial({ color: comet ? COMET_PATH_COLOR : PATH_COLOR, transparent: true, opacity, depthWrite: false, toneMapped: false }));
    object.frustumCulled = false;
    object.renderOrder = 2;
    group.add(object);
    return object;
  };
  line(0.28);
  const flown = line(comet ? 0.45 : 0.95);
  const flownPositions = flown.geometry.attributes.position;

  const craft = comet?.nucleus ?? createCraft(name);
  group.add(craft);
  if (comet) group.add(comet.tails);
  scene.add(group);

  return {
    craft,
    bounds: new THREE.Box3().setFromPoints([...points, new THREE.Vector3()]).getBoundingSphere(new THREE.Sphere()),
    moveTo(jd) {
      const state = flightStateAt(samples, jd);
      eclipticToScene(state.x, state.y, state.z, craft.position).multiplyScalar(ORBIT_SCALE_FACTOR);
      points.slice(0, state.index + 1).forEach((point, i) => flownPositions.setXYZ(i, point.x, point.y, point.z));
      flownPositions.setXYZ(state.index + 1, craft.position.x, craft.position.y, craft.position.z);
      flownPositions.needsUpdate = true;
      flown.geometry.setDrawRange(0, state.index + 2);
      comet?.update(jd);
      return state;
    },
    dispose() {
      scene.remove(group);
      group.traverse((object) => {
        object.geometry?.dispose();
        object.material?.map?.dispose();
        object.material?.dispose();
      });
    },
  };
}
