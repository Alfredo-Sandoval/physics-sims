import { installTools } from "../../../shared/tools.mjs";
import { cameraFields, cameraView, setCameraView, range, flag } from "../../../shared/view.mjs";
import { getState, findCelestialBodyByName, updateFollowTarget, cancelCameraFraming, seekToDays } from "../core/state.js";
import { emit } from "../core/events.js";
import { updatePositions, updateRotations } from "../simulation/bodyUpdates.js";
import { applySimulationSpeed, getResumeSpeed } from "./playback.js";
import { selectObject } from "./index.js";
import { trips } from "../../data/trips.js";

export function setupViewTools(modes, flightView) {
  const state = getState();
  const lookup = name => findCelestialBodyByName(name, state.celestialBodies);
  const defaults = { layers: modes.layers.read(), system: false, flight: null };
  const keys = Object.keys(defaults.layers);
  const fields = {
    system: flag, flight: value => value === null || (typeof value === "string" && Object.hasOwn(trips, value)),
    layers: value => value !== null && typeof value === "object" && !Array.isArray(value) &&
      Object.keys(value).length === keys.length && keys.every(key => flag(value[key])),
    ...cameraFields, days: range(-1e7,1e7), speed: range(-5,5), tracking: flag, focus: flag,
    scale: value => ["relative","enhanced"].includes(value),
    selected: value => value === null || (typeof value === "string" && Boolean(lookup(value))),
  };
  function snapshot() {
    return {
      ...cameraView(state.camera,state.controls), ...modes.read(), days: state.simulatedDays,
      speed: getResumeSpeed(), selected: state.selectedObject?.userData.name ?? null,
      tracking: Boolean(state.followTarget), system: state.systemView, flight: flightView.current(),
    };
  }
  function restore(view) {
    if (view.tracking && !view.selected && !view.flight) throw new RangeError("Missing tracking target");
    if (view.system && (!view.tracking || !lookup(view.selected)?.userData.config?.moons?.length)) {
      throw new RangeError("Missing moon system");
    }
    if (view.flight) flightView.open(view.flight, { play: false });
    else flightView.close({ restore: false });
    applySimulationSpeed(view.speed);
    applySimulationSpeed(0);
    seekToDays(view.days);
    updatePositions(state.planets,view.days);
    updateRotations(state.planets,view.days);
    modes.set(view.scale,view.focus);
    modes.layers.set(view.layers);
    if (view.selected) selectObject(lookup(view.selected),view.tracking,{ remember: false });
    else if (view.tracking) flightView.follow();
    if (view.system) updateFollowTarget(state.selectedObject, undefined, true);
    cancelCameraFraming();
    setCameraView(state.camera,state.controls,view);
  }
  return installTools({name:"solar",canvas:state.renderer.domElement,fields,defaults,snapshot,restore,redraw:()=>emit("render")});
}
