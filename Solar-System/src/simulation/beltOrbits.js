import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { ORBIT_SCALE_FACTOR } from "../core/config.js";
import { eccentricAnomaly, normalizeAngle } from "./kepler.js";
import { orbitPoint } from "./meanElements.js";
import { eclipticToScene } from "./frames.js";

const eccentricAt = ({ e, M0, T }, days) => eccentricAnomaly(normalizeAngle(M0 + 2 * Math.PI * days / T), e);
const sceneOrbitPoint = ({ a, e, i, Omega, omega }, E) => {
  const point = orbitPoint({ a, e, i, Ω: Omega, ω: omega }, E);
  return eclipticToScene(point.x, point.y, point.z, new Vector3()).multiplyScalar(ORBIT_SCALE_FACTOR);
};

/** Scene vectors with position(E) = major·(cos E − e) + minor·sin E, so only E changes between frames. */
export function orbitAxes(params) {
  const major = sceneOrbitPoint(params, 0).divideScalar(1 - params.e);
  const minor = sceneOrbitPoint(params, Math.PI / 2).addScaledVector(major, params.e);
  return { major, minor };
}

/** Scene position of one body on fixed orbital elements at a simulated day. */
export function beltPosition(params, days) {
  return sceneOrbitPoint(params, eccentricAt(params, days));
}

/**
 * Returns update(days), which places every instance on its orbit. It runs in the frame
 * that draws: belts filled in later by a worker visibly shook beside a followed planet.
 */
export function createBeltOrbits(mesh, instances) {
  const rocks = instances.map(({ orbitalParams, rotation, rotationSpeed, scale }) => {
    return { orbitalParams, e: orbitalParams.e, ...orbitAxes(orbitalParams), rotation, rotationSpeed, scale: new Vector3(...scale) };
  });
  const position = new Vector3(), turn = new Quaternion(), angles = new Euler(), matrix = new Matrix4();
  return function update(days) {
    rocks.forEach(({ orbitalParams, e, major, minor, rotation, rotationSpeed, scale }, i) => {
      const E = eccentricAt(orbitalParams, days);
      position.copy(major).multiplyScalar(Math.cos(E) - e).addScaledVector(minor, Math.sin(E));
      angles.set(...rotation.map((angle, k) => angle + rotationSpeed[k] * days));
      mesh.setMatrixAt(i, matrix.compose(position, turn.setFromEuler(angles), scale));
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
}
