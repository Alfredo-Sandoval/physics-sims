import { Vector3, Quaternion } from "three";
import { cancelCameraFraming } from "../core/state.js";

const latitudes = { Mercury: 14, Venus: 23, Earth: 16, Mars: 12, Jupiter: 8, Saturn: 19, Uranus: 34, Neptune: 18, Pluto: 14 };

// Approach on the lit side, above the planet's equator so its rings stay open.
function inspectionDirection(target, position, camera, out, system) {
  const { spinFrameQuaternion, name } = target.userData;
  if (target.userData.type === "moon") {
    // Approach moons from the day side, even when arriving from a distant planet.
    return out.copy(position).negate().normalize().addScaledVector(new Vector3(0, 1, 0), 0.38);
  }
  if (!spinFrameQuaternion && !target.userData.atPlanet) return out.subVectors(camera.position, position);
  const pole = new Vector3(0, 1, 0);
  if (spinFrameQuaternion) pole.applyQuaternion(spinFrameQuaternion);
  out.copy(position).negate().normalize();
  const side = Math.sign(out.dot(pole)) || 1;
  out.addScaledVector(pole, -out.dot(pole));
  if (out.lengthSq() < 1e-8) out.set(1, 0, 0).applyQuaternion(spinFrameQuaternion);
  const tangent = new Vector3().crossVectors(pole, out.normalize());
  const elevation = system ? 66 : latitudes[name] ?? 15;
  return out.multiplyScalar(0.54).addScaledVector(tangent, 0.842)
    .addScaledVector(pole, side * Math.tan(elevation * Math.PI / 180));
}

function framingDistance({ camera, controls, followTarget, followDistance, moons, systemView }) {
  const body = followTarget.userData;
  const narrow = window.innerHeight <= 580 && window.innerWidth > window.innerHeight;
  const width = camera.aspect * (narrow ? 0.58 : 1);
  if (systemView) {
    const satellites = moons.filter(moon => moon.userData.parentPlanetName === body.name);
    if (!satellites.length) throw new RangeError("This planet has no modeled moons");
    const extent = Math.max(...satellites.map(({ userData: m }) =>
      m.orbitSemiMajor * (1 + m.orbitEccentricity) + m.displayRadius));
    const halfAngle = Math.atan(Math.tan(camera.fov * Math.PI / 360) * Math.min(1, width));
    return extent * 1.16 / Math.sin(halfAngle);
  }
  const span = body.name === "Saturn" ? 2.2 : 1;
  const fit = span * body.displayRadius * 2.24 / Math.min(1.55, width);
  const margin = span > 1 && width > 0.9 ? 1.22 : 1;
  return Math.max(followDistance, controls.minDistance * 1.2, fit * margin);
}

// Frame once on selection, then carry the user's camera offset with the body.
// OrbitControls owns all subsequent orbit, zoom, and pan gestures.
export class CameraFollowController {
  constructor() {
    this.target = null;
    this.requestId = -1;
    this.lastPosition = new Vector3();
    this.position = new Vector3();
    this.translation = new Vector3();
    this.direction = new Vector3();
    this.startAim = new Vector3();
    this.startDirection = new Vector3();
    this.turn = new Quaternion();
    this.rotation = new Quaternion();
    this.offset = new Vector3();
    this.riding = false;
  }

  // Some targets, such as a comet, choose where they are watched from as they move. The
  // user can still zoom, or turn the view and keep it turned; panning away ends the ride.
  ride({ camera, controls, followTarget }) {
    const seen = this.translation.subVectors(camera.position, controls.target);
    const distance = seen.length(), last = this.offset.length();
    if (controls.target.distanceTo(this.position) > 1e-3 * distance) { this.riding = false; return; }
    if (Math.abs(distance / last - 1) > 1e-4) this.zoom *= distance / last;
    if (seen.angleTo(this.offset) > 1e-3) this.turned = true;
    followTarget.userData.rideOffset(camera.aspect, this.offset);
    const range = this.offset.length() * this.zoom;
    if (this.turned) this.offset.copy(seen);
    this.offset.setLength(Math.max(range, controls.minDistance));
    camera.position.copy(controls.target).add(this.offset);
  }

  resizeFrame(state) {
    const { camera, controls } = state;
    if (this.requestId !== state.followRequestId || camera.aspect === this.aspect) return;
    this.aspect = camera.aspect;
    // Preserve user zoom, history and shared views. Only resize a completed fit.
    const current = camera.position.distanceTo(controls.target);
    if (Math.abs(current - this.fittedDistance) > 1e-6) return;
    this.fittedDistance = framingDistance(state);
    camera.position.sub(controls.target).setLength(this.fittedDistance).add(controls.target);
  }

  update(state, delta, reducedMotion = false) {
    const { camera, controls, followTarget: target } = state;
    if (!target || !camera || !controls) {
      this.target = null;
      return;
    }
    target.getWorldPosition(this.position);
    if (target === this.target) {
      this.translation.subVectors(this.position, this.lastPosition);
      camera.position.add(this.translation);
      controls.target.add(this.translation);
    }
    this.target = target;
    this.lastPosition.copy(this.position);

    const ownView = target.userData.rideOffset;
    // A scroll or drag stops other approaches where they are. Stopping this one would leave
    // the camera between places for the whole ride, so it always finishes.
    const arriving = ownView && this.requestId === state.followRequestId && this.elapsed < this.duration;
    if (!state.frameRequested && !arriving) {
      if (this.riding && this.requestId === state.followRequestId) return this.ride(state);
      this.riding = false;
      return ownView ? undefined : this.resizeFrame(state);
    }
    if (this.requestId !== state.followRequestId || this.aspect !== camera.aspect) {
      this.fittedDistance = ownView ? ownView(camera.aspect, this.direction).length() : framingDistance(state);
      this.aspect = camera.aspect;
    }
    if (this.requestId !== state.followRequestId) {
      this.requestId = state.followRequestId;
      this.elapsed = 0;
      this.startAim.copy(controls.target);
      this.startDirection.subVectors(camera.position, controls.target);
      this.startDistance = this.startDirection.length();
      this.startDirection.normalize();
      inspectionDirection(target, this.position, camera, this.direction, state.systemView);
      if (this.direction.lengthSq() < 1e-12) this.direction.set(1, 0.4, 1);
      this.turn.setFromUnitVectors(this.startDirection, this.direction.normalize());
      this.travel = this.position.distanceTo(this.startAim);
      this.duration = 0.6 + Math.min(0.65, Math.log1p(this.travel / this.fittedDistance) * 0.12);
      // From a view that already takes in a tiny target, zoom at an even rate. The usual
      // glide would keep it a dot until the last few frames.
      this.zoomsIn = Boolean(ownView) && this.startDistance > Math.max(this.travel, 4 * this.fittedDistance);
      if (this.zoomsIn) this.duration = 2.6;
    }
    if (ownView) {
      ownView(camera.aspect, this.direction);
      this.fittedDistance = this.direction.length();
      this.turn.setFromUnitVectors(this.startDirection, this.direction.normalize());
    }
    // Orbit between viewing directions, pulling back during long crossings. The
    // destination continues to move with simulation time throughout the flight.
    this.elapsed += delta;
    const t = reducedMotion ? 1 : Math.min(1, this.elapsed / this.duration);
    const u = t * t * (3 - 2 * t);
    const arc = this.travel * u * (1 - u);
    let range = this.startDistance * (1 - u) + this.fittedDistance * u + arc, there = u;
    if (this.zoomsIn) {
      range = this.startDistance * (this.fittedDistance / this.startDistance) ** u;
      there = (this.startDistance - range) / (this.startDistance - this.fittedDistance);
    }
    controls.target.lerpVectors(this.startAim, this.position, there);
    this.rotation.identity().slerp(this.turn, u);
    this.offset.copy(this.startDirection).applyQuaternion(this.rotation);
    camera.position.copy(controls.target).addScaledVector(this.offset, range);
    if (t < 1) return;
    cancelCameraFraming();
    this.elapsed = this.duration;
    this.riding = Boolean(ownView);
    this.zoom = 1;
    this.turned = reducedMotion;
    this.offset.subVectors(camera.position, controls.target);
  }
}
