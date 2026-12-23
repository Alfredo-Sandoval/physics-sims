import * as THREE from "three";

// Handing an 8192 px map to the graphics card at once freezes the picture for a quarter
// of a second. Copying it in strips takes longer but never holds up a frame. The size is
// fixed because the calls return early, so timing them does not show their cost: about 2 ms.
const PIXELS_PER_FRAME = 2 ** 18;

export function createTextureStream(renderer) {
  const jobs = [];
  const region = new THREE.Box2();
  const place = new THREE.Vector2();

  function begin(source) {
    const { width, height } = source.image;
    const target = new THREE.DataTexture(null, width, height);
    target.source.dataReady = false; // reserve the memory only
    target.magFilter = THREE.LinearFilter;
    target.minFilter = THREE.LinearMipmapLinearFilter;
    target.generateMipmaps = true;
    target.colorSpace = source.colorSpace;
    target.anisotropy = source.anisotropy;
    target.userData = { ...source.userData };
    target.needsUpdate = true;
    renderer.initTexture(target);
    target.generateMipmaps = false;
    return target;
  }

  return {
    /** Copies a loaded texture over the next frames, then calls done(copy). */
    add(source, done) {
      const canStream = renderer.isWebGLRenderer && typeof ImageBitmap === "function" && source.image instanceof ImageBitmap;
      if (canStream) jobs.push({ source, done, target: null, row: 0 });
      else done(source);
    },
    cancel(source) {
      const index = jobs.findIndex((job) => job.source === source);
      if (index >= 0) jobs.splice(index, 1)[0].target?.dispose();
    },
    /** Does one frame's share of the copying. Returns true while there is more. */
    step() {
      const job = jobs[0];
      if (!job) return false;
      const { width, height } = job.source.image;
      job.target ??= begin(job.source);
      const end = Math.min(height, job.row + Math.max(1, Math.floor(PIXELS_PER_FRAME / width)));
      region.min.set(0, job.row);
      region.max.set(width, end);
      job.target.generateMipmaps = end === height;
      renderer.copyTextureToTexture(job.source, job.target, region, place.set(0, job.row));
      job.row = end;
      if (end === height) {
        jobs.shift();
        job.done(job.target);
      }
      return jobs.length > 0;
    },
  };
}
