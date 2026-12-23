import { isTextEntryTarget } from "../navigation/shortcutTargets.js";

import { getAsteroidBelt, getCelestialBodies, getMoons, getPlanets, getSun, findCelestialBodyByName } from "../core/state.js";
import { ORBIT_SCALE_FACTOR } from "../core/config.js";
import { comets } from "../../data/comets.js";
import { selectObject } from "./index.js";
import { drawDiameters } from "./explore.js";

const INSTANCE_KEY = "__solarSystemLearningTools";

const TOUR_STOPS = [
  { title: "Inner planets", view: "inner",
    body: "Trace the four orbits closest to the Sun. Watch Mercury gain on Earth, then compare their speeds." },
  { title: "Earth and Moon", planet: "Earth", view: "system",
    body: "Follow the Moon around Earth. Drag to tilt the orbit, or select the Moon for a closer look. The orbit is enlarged for visibility." },
  { title: "Mars and the belt", planet: "Mars", view: "belt",
    body: "Look beyond the orbit of Mars. The highlighted belt lies between the paths of Mars and Jupiter. Each dot is a real asteroid on its own orbit." },
  { title: "Jupiter and its moons", planet: "Jupiter", view: "system",
    body: "Find Io and Callisto. Which one completes a circuit first? When time runs fast, all four slow down together, so their pace relative to each other stays real." },
  { title: "Saturn", planet: "Saturn",
    body: "Drag around Saturn until its rings look edge-on. How does their apparent width change as you orbit?" },
  { title: "Outer planets", planet: "Neptune", view: "outer",
    body: "Compare the wide gap between Uranus and Neptune with the four orbits clustered near the Sun." },
  { title: "Earth and Jupiter", planet: "Earth", view: "sizes",
    body: "How many Earths fit across Jupiter? Both diameters below use the same scale." },
];

function getDocument() {
  return typeof document === "undefined" ? null : document;
}

function getWindow() {
  return typeof window === "undefined" ? null : window;
}

function byId(id) {
  const doc = getDocument();
  return doc ? doc.getElementById(id) : null;
}

function createElement(tagName, options = {}) {
  const doc = getDocument();
  const element = doc.createElement(tagName);

  if (options.className) element.className = options.className;
  if (options.id) element.id = options.id;
  if (options.text !== undefined) element.textContent = options.text;
  if (options.type) element.type = options.type;

  if (options.attributes) {
    Object.entries(options.attributes).forEach(([name, value]) => {
      if (value !== null && value !== undefined) {
        element.setAttribute(name, String(value));
      }
    });
  }

  return element;
}

function clearChildren(node) {
  while (node && node.firstChild) node.removeChild(node.firstChild);
}

function normalizeText(value) {
  return String(value || "").trim().toLowerCase();
}

function getBodyResults(flightView) {
  const asteroids = getAsteroidBelt()?.userData.named ?? [];
  const rides = flightView ? Object.keys(comets).map((name) =>
    ({ name, kind: "comet", group: "Comet · ride along", open: () => flightView.open(name) })) : [];
  const bodies = [getSun(), ...getPlanets(), ...asteroids, ...getMoons()].map(body => {
    const { name, type, parentPlanetName, config } = body.userData;
    const group = parentPlanetName ?? (type === "star" ? "Star"
      : type === "asteroid" ? (config.classification === "Asteroid" ? "" : `${config.classification} · `) + "Asteroid belt" : config.classification ?? "Planet");
    return { name, kind: type, group, body };
  });
  return [...bodies, ...rides];
}

function createTextBlock(className, text) {
  return createElement("span", { className, text });
}

function buildCommandPalette(api) {
  const doc = getDocument();
  const overlay = createElement("div", {
    className: "learning-tools-palette",
    attributes: {
      hidden: "",
      role: "presentation",
    },
  });

  const dialog = createElement("section", {
    className: "learning-tools-dialog",
    attributes: {
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "learningToolsPaletteTitle",
    },
  });

  const header = createElement("div", { className: "learning-tools-search-header" });
  const titleRow = createElement("div", { className: "learning-tools-title-row" });
  const title = createElement("h2", {
    id: "learningToolsPaletteTitle",
    className: "learning-tools-title",
    text: "Find a body",
  });
  const shortcut = createElement("span", { className: "learning-tools-kbd", text: "/ or Ctrl/Cmd K" });
  const input = createElement("input", {
    className: "learning-tools-input",
    attributes: {
      type: "search",
      "aria-label": "Search the Sun, planets, moons and asteroids",
      autocomplete: "off",
      autocapitalize: "none",
      spellcheck: "false",
      placeholder: "Search planets, moons and asteroids",
      role: "combobox",
      "aria-autocomplete": "list",
      "aria-expanded": "false",
      "aria-controls": "learningToolsResults",
    },
  });
  const results = createElement("ul", {
    id: "learningToolsResults",
    className: "learning-tools-results",
    attributes: { role: "listbox" },
  });

  titleRow.append(title, shortcut);
  header.append(titleRow, input);
  dialog.append(header, results);
  overlay.appendChild(dialog);
  doc.body.appendChild(overlay);

  return {
    overlay,
    dialog,
    input,
    results,
    selectedIndex: 0,
    renderedResults: [],
    api,
  };
}

function renderPaletteResults(state) {
  const query = normalizeText(state.input.value);
  const allResults = getBodyResults(state.flightView);
  const filtered = allResults.filter((result) => {
    if (!query) return true;
    return normalizeText(result.name).includes(query) || normalizeText(result.group).includes(query);
  });

  filtered.sort((a, b) => Number(normalizeText(b.name) === query) - Number(normalizeText(a.name) === query));
  state.renderedResults = filtered;
  state.selectedIndex = Math.min(state.selectedIndex, Math.max(0, filtered.length - 1));
  clearChildren(state.results);

  if (filtered.length === 0) {
    const empty = createElement("li", {
      className: "learning-tools-empty",
      text: "No matching planet, moon or asteroid. Try another name.",
    });
    state.results.appendChild(empty);
    return;
  }

  filtered.forEach((result, index) => {
    const item = createElement("li", { attributes: { role: "presentation" } });
    const button = createElement("button", {
      className: "learning-tools-result",
      type: "button",
      attributes: {
        role: "option",
        "aria-selected": String(index === state.selectedIndex),
      },
    });
    const name = createTextBlock("learning-tools-result-name", result.label || result.name);
    const meta = createTextBlock(
      "learning-tools-result-meta",
      result.kind === "moon" ? `Moon of ${result.group}` : result.group
    );

    button.append(name, meta);
    button.addEventListener("click", () => {
      choosePaletteResult(state, index);
    });
    item.appendChild(button);
    state.results.appendChild(item);
  });
}

function setPaletteSelectedIndex(state, index) {
  const count = state.renderedResults.length;
  if (count === 0) return;
  state.selectedIndex = (index + count) % count;
  Array.from(state.results.querySelectorAll("[role='option']")).forEach((option, optionIndex) => {
    option.setAttribute("aria-selected", String(optionIndex === state.selectedIndex));
    if (optionIndex === state.selectedIndex) {
      option.scrollIntoView({ block: "nearest" });
    }
  });
}

function choosePaletteResult(state, index = state.selectedIndex) {
  const result = state.renderedResults[index];
  if (!result) return false;

  state.api.closeCommandPalette();
  state.api.endTour();
  if (result.open) result.open(); else selectObject(result.body);
  return true;
}

function buildTourPanel(api) {
  const doc = getDocument();
  const launcher = createElement("button", {
    className: "learning-tools-launcher",
    type: "button",
    text: "Learn",
    attributes: { "aria-label": "Start guided solar system tour" },
  });

  const panel = createElement("aside", {
    className: "learning-tools-tour",
    attributes: {
      hidden: "",
      role: "region",
      "aria-live": "polite",
      "aria-labelledby": "learningToolsTourTitle",
    },
  });

  const content = createElement("div", { className: "learning-tools-tour-content" });
  const count = createElement("div", { className: "learning-tools-tour-count" });
  const title = createElement("h2", {
    id: "learningToolsTourTitle",
    className: "learning-tools-tour-title",
  });
  const body = createElement("p", { className: "learning-tools-tour-body" });
  const actions = createElement("div", {
    className: "learning-tools-tour-actions",
    attributes: { role: "group", "aria-label": "Guided tour controls" },
  });
  const closeButton = createElement("button", {
    className: "learning-tools-button",
    type: "button",
    text: "End",
  });
  const previousButton = createElement("button", {
    className: "learning-tools-button",
    type: "button",
    text: "Back",
  });
  const nextButton = createElement("button", {
    className: "learning-tools-button",
    type: "button",
    text: "Next",
  });

  actions.append(closeButton, previousButton, nextButton);
  const figure = createElement("div", { className: "tour-figure" });
  figure.innerHTML = '<svg viewBox="0 0 560 244" aria-label="Diameters at one scale"></svg><div></div>';
  content.append(count, title, body, figure, actions);
  panel.appendChild(content);
  byId("metadataDock").appendChild(launcher);
  (byId("inspectionDock") || doc.body).appendChild(panel);

  launcher.addEventListener("click", () => api.startTour());
  closeButton.addEventListener("click", () => api.endTour());
  previousButton.addEventListener("click", () => api.previousTourStop());
  nextButton.addEventListener("click", () => api.nextTourStop());

  return {
    launcher,
    figure,
    panel,
    count,
    title,
    body,
    closeButton,
    previousButton,
    nextButton,
  };
}

function applyTourStop(instance, index) {
  const stop = TOUR_STOPS[index];
  const { modes } = instance.options;
  const planet = findCelestialBodyByName(stop.planet, getCelestialBodies());
  modes.layers.set({ ...instance.initialLayers, planetLabels: true, moonLabels: false,
    orbits: true, belt: stop.view === "belt" || instance.initialLayers.belt, highlight: stop.view === "belt" });
  if (stop.view === "inner") modes.presets.inner();
  else if (stop.view === "system") modes.system(planet);
  else {
    selectObject(planet);
    if (stop.view === "belt") modes.presets.topDown(5.7 * ORBIT_SCALE_FACTOR);
    if (stop.view === "outer") modes.presets.topDown(32 * ORBIT_SCALE_FACTOR);
  }
  const figure = instance.tour.figure;
  figure.hidden = stop.view !== "sizes";
  if (!figure.hidden) {
    drawDiameters(["Earth", "Jupiter"], figure.querySelector("svg"), figure.querySelector("div"), "tour");
  }
}

function renderTourPanel(instance) {
  const stop = TOUR_STOPS[instance.tourIndex];
  if (!stop) return;

  instance.tour.panel.hidden = false;
  instance.tour.panel.scrollTop = 0;
  instance.tour.launcher.setAttribute("aria-expanded", "true");
  instance.tour.count.textContent = `Stop ${instance.tourIndex + 1} of ${TOUR_STOPS.length}`;
  instance.tour.title.textContent = stop.title;
  instance.tour.body.textContent = stop.body;
  instance.tour.previousButton.disabled = instance.tourIndex === 0;
  instance.tour.nextButton.textContent = instance.tourIndex === TOUR_STOPS.length - 1 ? "Finish" : "Next";
  applyTourStop(instance, instance.tourIndex);
}

function initNow(options = {}) {
  const win = getWindow();
  const doc = getDocument();
  if (!win || !doc || !doc.body) return null;

  if (win[INSTANCE_KEY]?.api && !win[INSTANCE_KEY]?.pending) {
    return win[INSTANCE_KEY].api;
  }


  const instance = {
    commandPalette: null,
    tour: null,
    tourIndex: 0,
    tourActive: false,
    initialLayers: null,
    listeners: [],

    options,
  };

  const api = {
    openCommandPalette(initialQuery = "") {
      const state = instance.commandPalette;
      if (!state) return false;
      state.input.value = initialQuery;
      state.overlay.hidden = false;
      state.input.setAttribute("aria-expanded", "true");
      state.selectedIndex = 0;
      renderPaletteResults(state);
      const active = getDocument()?.activeElement;
      state.returnFocus = active && !state.overlay.contains(active) ? active : null;
      state.input.focus();
      return true;
    },

    closeCommandPalette() {
      const state = instance.commandPalette;
      if (!state) return false;
      const hadFocus = state.overlay.contains(getDocument()?.activeElement);
      state.overlay.hidden = true;
      state.input.setAttribute("aria-expanded", "false");
      // Hand focus back so shortcuts resume where the palette was opened.
      if (hadFocus) {
        if (state.returnFocus?.isConnected) state.returnFocus.focus({ preventScroll: true });
        else state.input.blur();
      }
      state.returnFocus = null;
      return true;
    },

    refreshCommandPalette() {
      const state = instance.commandPalette;
      if (!state || state.overlay.hidden) return false;
      renderPaletteResults(state);
      return true;
    },

    startTour(startIndex = 0) {
      options.flightView?.close();
      if (!instance.tourActive) instance.initialLayers = options.modes.layers.read();
      instance.tourActive = true;
      instance.tourIndex = Math.min(Math.max(Number(startIndex) || 0, 0), TOUR_STOPS.length - 1);
      renderTourPanel(instance);
      return true;
    },

    nextTourStop() {
      if (!instance.tourActive) return api.startTour(0);
      if (instance.tourIndex >= TOUR_STOPS.length - 1) {
        api.endTour();
        return false;
      }
      instance.tourIndex += 1;
      renderTourPanel(instance);
      return true;
    },

    previousTourStop() {
      if (!instance.tourActive || instance.tourIndex === 0) return false;
      instance.tourIndex -= 1;
      renderTourPanel(instance);
      return true;
    },

    endTour() {
      if (!instance.tourActive) return false;
      instance.tourActive = false;
      instance.tour.panel.hidden = true;
      instance.tour.launcher.setAttribute("aria-expanded", "false");
      options.modes.layers.set(instance.initialLayers);
      instance.initialLayers = null;
      instance.tour.launcher.focus({ preventScroll: true });
      return true;
    },

    destroy() {
      api.endTour();
      api.closeCommandPalette();
      instance.listeners.forEach(({ target, type, handler, options: listenerOptions }) => {
        target.removeEventListener(type, handler, listenerOptions);
      });
      instance.listeners = [];
      instance.commandPalette?.overlay.remove();
      instance.tour?.launcher.remove();
      instance.tour?.panel.remove();
      if (win[INSTANCE_KEY]?.api === api) {
        delete win[INSTANCE_KEY];
      }
      return true;
    },

    getTourStops() {
      return TOUR_STOPS.map((stop) => ({ title: stop.title, body: stop.body }));
    },
  };

  instance.commandPalette = buildCommandPalette(api);
  instance.commandPalette.flightView = options.flightView;
  instance.tour = buildTourPanel(api);
  instance.commandPalette.api = api;

  const addListener = (target, type, handler, listenerOptions) => {
    target.addEventListener(type, handler, listenerOptions);
    instance.listeners.push({ target, type, handler, options: listenerOptions });
  };

  addListener(win, "keydown", (event) => {
    const paletteOpen = !instance.commandPalette.overlay.hidden;
    const shortcutPressed =
      event.key === "/" ||
      ((event.ctrlKey || event.metaKey) && normalizeText(event.key) === "k");

    if (paletteOpen) {
      if (event.key === "Tab") {
        event.preventDefault();
        instance.commandPalette.input.focus();
      } else if (event.key === "Escape") {
        event.preventDefault();
        api.closeCommandPalette();
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        setPaletteSelectedIndex(instance.commandPalette, instance.commandPalette.selectedIndex + 1);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setPaletteSelectedIndex(instance.commandPalette, instance.commandPalette.selectedIndex - 1);
      } else if (event.key === "Enter") {
        event.preventDefault();
        choosePaletteResult(instance.commandPalette);
      }
      return;
    }

    if (doc.querySelector("dialog[open]") || !shortcutPressed || isTextEntryTarget(event.target)) return;
    event.preventDefault();
    api.openCommandPalette();
  });

  addListener(instance.commandPalette.input, "input", () => {
    instance.commandPalette.selectedIndex = 0;
    renderPaletteResults(instance.commandPalette);
  });

  addListener(instance.commandPalette.overlay, "click", (event) => {
    if (event.target === instance.commandPalette.overlay) {
      api.closeCommandPalette();
    }
  });

  addListener(byId("findBody"), "click", () => api.openCommandPalette());

  win[INSTANCE_KEY] = { api, instance };
  return api;
}

export function initLearningTools(options = {}) {
  const doc = getDocument();
  const win = getWindow();
  if (!doc || !win) return null;

  if (doc.readyState === "loading") {
    if (win[INSTANCE_KEY]?.api) return win[INSTANCE_KEY].api;

    const pendingApi = {
      ready: new Promise((resolve) => {
        doc.addEventListener(
          "DOMContentLoaded",
          () => {
            resolve(initNow(options));
          },
          { once: true }
        );
      }),
    };
    win[INSTANCE_KEY] = { api: pendingApi, pending: true };
    return pendingApi;
  }

  return initNow(options);
}

export default initLearningTools;
