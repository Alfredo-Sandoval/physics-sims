import { flights, encounters } from "./flights.js";
import { comets, cometStops } from "./comets.js";

/** Every path that can be ridden in 3D, by name, and the dates each can jump to. */
export const trips = { ...flights, ...comets };
export const tripStops = { ...encounters, ...cometStops };
export const isComet = (name) => Object.hasOwn(comets, name);
