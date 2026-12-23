export const range = (low, high) => value => Number.isFinite(value) && value >= low && value <= high;
export const flag = value => typeof value === "boolean";
export const vector = (length, limit) => value => Array.isArray(value) && value.length === length &&
  value.every(range(-limit, limit));
export const cameraFields = { eye: vector(3, 1e7), aim: vector(3, 1e7) };

export function cameraView(camera, controls) {
  return { eye:camera.position.toArray(), aim:controls.target.toArray() };
}

export function setCameraView(camera, controls, view) {
  camera.position.fromArray(view.eye);
  controls.target.fromArray(view.aim);
  controls.update();
}

// Only validated, explicitly declared fields may reach a scene action.
export function readView(raw, fields, defaults = {}) {
  if (typeof raw !== "string" || raw.length > 4096) throw new RangeError("Invalid view length");
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new RangeError("Invalid view");
  // Earlier links omit settings added after they were shared. Explicit values still require validation.
  const data = { ...defaults, ...parsed };
  if (Object.keys(data).length !== Object.keys(fields).length) throw new RangeError("Invalid view fields");
  for (const [key, valid] of Object.entries(fields)) {
    if (!Object.hasOwn(data,key) || !valid(data[key])) throw new RangeError("Invalid view field " + key);
  }
  if (fields.eye && data.eye.every((v,i) => v === data.aim[i])) throw new RangeError("Missing view direction");
  return data;
}
