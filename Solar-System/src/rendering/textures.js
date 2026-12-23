import * as THREE from "three";
import { MAX_TEXTURE_SIZE } from "../core/config.js";
import { emit } from "../core/events.js";
import { ORIGINAL_TEXTURE_SIZES } from "./textureSizes.js";

const textureCache = new Map();
// Bodies render at MAX_TEXTURE_SIZE, so they load WebP copies already scaled to it
// (built by scripts/build_textures.py) instead of downloading and shrinking 2048 px
// originals. Larger requests, the sky and close inspection, load the original file.
// Originals above CLOSE_UP_SIZE also have a copy at that size, for a normal close-up.
export const CLOSE_UP_SIZE = 4096;
export const PHONE_CLOSE_UP_SIZE = 2048;
// The detail/ maps are not listed; they are all 4096 px wide.
const originalWidth = (filename) => ORIGINAL_TEXTURE_SIZES[filename]?.[0] ?? CLOSE_UP_SIZE;
function sourcePath(filename, maxSize) {
  const original = Math.max(...(ORIGINAL_TEXTURE_SIZES[filename] ?? [0]));
  const size = maxSize <= MAX_TEXTURE_SIZE ? MAX_TEXTURE_SIZE : CLOSE_UP_SIZE;
  const hasCopy = original && maxSize <= CLOSE_UP_SIZE && (size === MAX_TEXTURE_SIZE || original > CLOSE_UP_SIZE);
  return hasCopy ? `${size}/${filename.replace(/\.[^./]+$/, ".webp")}` : filename;
}
// Decoding a 2048 px image takes long enough to drop frames, so browsers that support
// it decode off the main thread. The version limits match three's GLTFLoader: older
// Safari and Firefox ignore the options that flip the image.
function canDecodeInBackground() {
  if (typeof createImageBitmap !== "function") return false;
  const agent = navigator.userAgent;
  const safari = /^((?!chrome|android).)*safari/i.test(agent) && agent.match(/Version\/(\d+)/);
  const firefox = agent.match(/Firefox\/(\d+)/);
  return !(safari && Number(safari[1]) < 17) && !(firefox && Number(firefox[1]) < 98);
}
class BackgroundTextureLoader extends THREE.Loader {
  decodeWidth = null; // shrinks the next image while decoding, when set
  load(url, onLoad, onProgress, onError) {
    const resize = this.decodeWidth ? { resizeWidth: this.decodeWidth, resizeQuality: "high" } : {};
    const texture = new THREE.Texture();
    texture.flipY = false; // WebGL cannot flip a bitmap on upload, so decoding does it
    new THREE.ImageBitmapLoader(this.manager).setPath(this.path)
      .setOptions({ imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none", ...resize })
      .load(url, (bitmap) => {
        texture.image = bitmap;
        texture.needsUpdate = true;
        onLoad?.(texture);
      }, onProgress, onError);
    return texture;
  }
}
let basePath = new URL("../../textures/", import.meta.url).toString();
let loader;
export function initTextureLoader(path = basePath) {
  basePath = path;
  const TextureLoader = canDecodeInBackground() ? BackgroundTextureLoader : THREE.TextureLoader;
  loader = new TextureLoader(new THREE.LoadingManager(() => emit("render"))).setPath(basePath);
  return loader;
}
export function setTextureLoader(value) { loader = value; }
export function getTextureLoader() { return loader ?? initTextureLoader(); }

/**
 * Load a texture once per (filename, maxSize, colorSpace), downscaling it to maxSize.
 * Color maps use sRGB; pass THREE.NoColorSpace for data maps such as alphaMap.
 */
export function loadTexture(
  filename,
  textureLoader = getTextureLoader(),
  maxSize = MAX_TEXTURE_SIZE,
  colorSpace = THREE.SRGBColorSpace
) {
  const key = `${filename}@${maxSize}@${colorSpace}`;
  if (textureCache.has(key)) return textureCache.get(key);
  let resolveReady;
  const ready = new Promise((resolve) => { resolveReady = resolve; });
  // Only phones ask for a size between the stored ones.
  if ("decodeWidth" in textureLoader) textureLoader.decodeWidth = maxSize === PHONE_CLOSE_UP_SIZE && originalWidth(filename) > maxSize ? maxSize : null;
  const texture = textureLoader.load(sourcePath(filename, maxSize), (loaded) => {
    const source = loaded.image;
    const width = source.naturalWidth || source.width;
    const height = source.naturalHeight || source.height;
    // Close inspection compares this with the copy to decide whether the original is sharper.
    loaded.userData.originalSize = Math.max(...(ORIGINAL_TEXTURE_SIZES[filename] ?? [width, height]));
    if (Math.max(width, height) > maxSize) {
      const scale = maxSize / Math.max(width, height);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext("2d");
      if (context) { context.drawImage(source, 0, 0, canvas.width, canvas.height); loaded.image = canvas; }
    }
    loaded.colorSpace = colorSpace;
    loaded.needsUpdate = true;
    resolveReady(loaded);
    emit("render");
  }, undefined, (error) => {
    console.warn(`[Texture] Could not load ${filename}`, error);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d");
    if (context) { context.fillStyle = "#666"; context.fillRect(0, 0, 1, 1); }
    texture.image = canvas; texture.needsUpdate = true;
    texture.userData.failed = true;
    resolveReady(texture); emit("render");
  });
  texture.colorSpace = colorSpace;
  texture.userData = { filename, maxSize, key, ready };
  textureCache.set(key, texture);
  return texture;
}

export function releaseTexture(texture) {
  if (!texture) return;
  textureCache.delete(texture.userData.key);
  texture.dispose();
}
export function clearTextureCache() {
  for (const texture of textureCache.values()) texture.dispose();
  textureCache.clear();
}
