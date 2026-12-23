import * as THREE from "three";
import { rememberView } from "../navigation/history.js";
import * as CONSTANTS from "../core/config.js";
import { getSelectedObject, updateFollowTarget, stopCameraFollow, setSelectedObject as setSelectedObjectState } from "../core/state.js";
import { debug as logDebug, warn as logWarn } from "../core/logger.js";
import { hasAnime, stopAnime } from "./animationLibrary.js";
import { initBodyDetails, displayObjectInfo, cleanupBodyDetails } from "./bodyDetails.js";
import { initLabels, cleanupLabels } from "./labels.js";
import { initMenuToggle, cleanupMenu } from "./menu.js";
import { initTelemetry, cleanupTelemetry } from "./telemetry.js";
export { buildInitialLabels, updatePlanetLabels, updateLabelsVisibility } from "./labels.js";
export { updateInfoFollow } from "./bodyDetails.js";
export { setEpochLabel, setFrameLabel, setEpochDate, setEphemerisMetadata,
  updateDayCounter, updateUIDisplay, updateScaleBar } from "./telemetry.js";

const outlineMeshes = new Map(); // Object3D → outline Mesh
// Outlines share body geometry; the detail controller owns its disposal.
const OUTLINE_RENDER_ORDER = 2;

export function initUI() {
  initBodyDetails(deselectObject);
  initLabels(selectObject);
  initMenuToggle();
  initTelemetry();
}

export function updateOutlines() {
  outlineMeshes.forEach((outline, obj) => {
    if (!outline || !obj) {
      logWarn("UI", "Invalid outline or object found, cleaning up...");
      if (hasAnime()) {
        if (outline?.scale) stopAnime(outline.scale);
      }
      outlineMeshes.delete(obj);
      return;
    }

    // Get the main mesh (planet or moon)
    const mesh = obj.userData.planetMesh ?? obj;
    if (!mesh || !mesh.isMesh) {
      logWarn("UI", `Invalid mesh for ${obj.userData?.name}, cleaning up outline...`);
      if (hasAnime()) {
        if (outline?.scale) stopAnime(outline.scale);
      }
      if (outline.parent) outline.parent.remove(outline);
      if (outline.material) outline.material.dispose();
      outlineMeshes.delete(obj);
      return;
    }

    if (outline.parent !== mesh) {
      if (outline.parent) outline.parent.remove(outline);
      mesh.add(outline);
    }

    outline.geometry = mesh.geometry;
    outline.visible = mesh.userData.detailLevel !== "high" && !document.body.classList.contains("presenting");
  });
}
export function selectObject(obj, follow = true, { remember = true } = {}) {
  if (remember) rememberView();
  deselectObject(); // clear previous

  setSelectedObjectState(obj);
  if (follow) {
    updateFollowTarget(obj);
  }

  // Create outline for the main mesh (planet or sun)
  const mesh = obj.userData.planetMesh ?? obj;
  if (mesh && mesh.isMesh) {
    const outlineGeom = mesh.geometry;

    // Create a smooth silhouette outline by rendering the backfaces of a slightly
    // scaled clone so only the rim shows through the original mesh.
    const outlineMat = new THREE.MeshBasicMaterial({
      color: CONSTANTS.SELECTED_HIGHLIGHT_COLOR,
      transparent: true,
      opacity: CONSTANTS.SELECTION_OUTLINE_OPACITY,
      depthWrite: false,
      side: THREE.BackSide,
    });

    const outline = new THREE.Mesh(outlineGeom, outlineMat);
    outline.renderOrder = OUTLINE_RENDER_ORDER;
    outline.raycast = () => {};
    outline.scale.setScalar(1.025);
    outline.position.set(0, 0, 0);
    outline.rotation.set(0, 0, 0);

    // Attach outline to the mesh so it inherits transforms automatically
    mesh.add(outline);
    outlineMeshes.set(obj, outline);

    // Single flash effect
    logDebug("UI", `Added outline to ${obj.userData.name}`);
  }

  displayObjectInfo(obj);
  window.dispatchEvent(new CustomEvent("solar-system:selection-changed", { detail: {
    name: obj.userData.name,
    type: obj.userData.type,
    parentPlanetName: obj.userData.parentPlanetName,
  } }));
  return { cameraTarget: follow ? obj : null };
}

export function deselectObject() {
  const selectedObject = getSelectedObject();
  if (!selectedObject) return;

  // Remove outline with proper cleanup
  const outline = outlineMeshes.get(selectedObject);
  if (outline) {
    if (hasAnime()) {
      if (outline.scale) stopAnime(outline.scale);
    }
    if (outline.parent) {
      outline.parent.remove(outline);
    }

    // Properly dispose of resources
    if (outline.material) {
      if (outline.material.map) outline.material.map.dispose();
      outline.material.dispose();
    }

    outlineMeshes.delete(selectedObject);
    logDebug("UI", `Removed outline from ${selectedObject.userData.name}`);
  }

  displayObjectInfo(null);
  setSelectedObjectState(null);
  stopCameraFollow();
  window.dispatchEvent(new CustomEvent("solar-system:selection-changed", { detail: { name: null } }));
}

export function cleanupUI() {
  cleanupBodyDetails();
  cleanupLabels();
  cleanupMenu();
  cleanupTelemetry();
  // Clear and dispose outline meshes
  outlineMeshes.forEach((outline, obj) => {
    if (outline) {
      if (outline.parent) {
        outline.parent.remove(outline);
      }
      if (outline.material) {
        if (outline.material.map) outline.material.map.dispose();
        outline.material.dispose();
      }
    }
  });
  outlineMeshes.clear();

  setSelectedObjectState(null);
}
