let listeners;

export function initMenuToggle() {
  cleanupMenu();
  listeners = new AbortController();
  const options = { signal: listeners.signal };
  const menu = document.getElementById("menuContainer");
  const toggle = document.getElementById("menuToggle");
  const surface = document.getElementById("controlSurface");
  const date = document.getElementById("datePickerContainer");
  const compact = document.getElementById("compactInfo");
  const summary = document.getElementById("bodySummary");

  function showDetails(open) {
    summary.hidden = !open;
    compact.setAttribute("aria-expanded", String(open));
    compact.setAttribute("aria-label", open ? "Collapse body details" : "Expand body details");
  }

  function showView(open) {
    if (open) date.open = false;
    if (!open && surface.contains(document.activeElement)) toggle.focus();
    surface.inert = !open;
    menu.classList.toggle("collapsed", !open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Close view settings" : "View settings");
  }
  function closeOutside(event) {
    if (!menu.contains(event.target)) showView(false);
    if (!date.contains(event.target)) date.open = false;
  }
  showView(false);
  compact.addEventListener("click", () => showDetails(summary.hidden), options);
  toggle.addEventListener("click", () => showView(surface.inert), options);
  window.addEventListener("solar-system:selection-changed", ({ detail }) => {
    if (detail.name) showView(false);
    showDetails(true);
  }, options);
  for (const id of ["resetCameraBtn", "wholeSystemBtn", "topDownBtn"]) {
    document.getElementById(id).addEventListener("click", () => showView(false), options);
  }
  document.addEventListener("pointerdown", closeOutside, options);
  window.addEventListener("keydown", event => {
    if (event.key !== "Escape" || (surface.inert && !date.open)) return;
    event.preventDefault();
    if (date.open) {
      date.open = false;
      date.querySelector("summary").focus();
    }
    showView(false);
  }, options);
}

export function cleanupMenu() {
  listeners?.abort();
  listeners = null;
}
