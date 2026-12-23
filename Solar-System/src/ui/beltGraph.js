import { emit } from "../core/events.js";
import { findCelestialBodyByName, getState } from "../core/state.js";
import { BAR_AU, RESONANCES, resonanceAU, stackAsteroids } from "../simulation/beltGaps.js";

const FROM_AU = 1.8, TO_AU = 4.6;
const OUT_SECONDS = 4.5, BACK_SECONDS = 2.5;
const NEAR_RESONANCE_AU = 0.02;
const byId = (id) => document.getElementById(id);
const jupiterAU = () => findCelestialBodyByName("Jupiter", getState().celestialBodies).userData.config.orbitRadiusAU;

/** A small still version for the Explore dialog. */
export function drawBeltPreview(plot, readout, note) {
  const { asteroids } = getState().asteroidBelt.userData;
  const { tallest, countAt } = stackAsteroids(asteroids);
  const x = (a) => 20 + 520 * (a - FROM_AU) / (TO_AU - FROM_AU);
  let bars = "";
  for (let a = FROM_AU + BAR_AU / 2; a < TO_AU; a += BAR_AU) {
    if (countAt(a)) bars += `M${x(a).toFixed(1)} 210V${(210 - 190 * countAt(a) / tallest).toFixed(1)}`;
  }
  plot.innerHTML = `<path d="${bars}" stroke="#d9b48a" stroke-width="1.6"/>` + [2, 2.5, 3, 3.5, 4, 4.5].map((a) =>
    `<text x="${x(a)}" y="234" fill="#b7b6b9" text-anchor="middle" font-size="16">${a} AU</text>`).join("");
  readout.textContent = `${asteroids.length.toLocaleString("en-US")} asteroids by average distance from the Sun`;
  note.textContent = "The empty lanes are the Kirkwood gaps, cleared by Jupiter. Sort the belt to watch its asteroids fly into this graph.";
}

/** Flies every asteroid out of its orbit into a graph drawn over the scene, and back again. */
export function setupBeltGraph(modes) {
  const { asteroidBelt: belt, renderer } = getState();
  const button = byId("sortBeltBtn");
  // The dots are not drawn in the experimental WebGPU mode.
  if (!belt || renderer.isWebGPURenderer) { button.disabled = true; return null; }

  const dialog = byId("beltGraph"), axes = byId("beltAxes"), readout = byId("beltReadout");
  const { asteroids, graph } = belt.userData;
  const { tallest, countAt } = stackAsteroids(asteroids);
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  let plot, amount = 0, frame = null, layersBefore = null;

  const toX = (a) => plot.left + plot.width * (a - FROM_AU) / (TO_AU - FROM_AU);
  const toY = (count) => plot.bottom - plot.height * count / tallest;

  function layout() {
    const width = window.innerWidth, height = window.innerHeight;
    const side = Math.max(16, Math.min(64, width * 0.045));
    const top = byId("beltIntro").getBoundingClientRect().bottom + 44, bottom = height - 84;
    plot = { left: side, width: width - 2 * side, bottom, height: Math.max(80, bottom - top) };
    // Straight from AU and place in the bar to the screen's -1 to 1.
    const perAU = 2 * plot.width / (TO_AU - FROM_AU) / width, perPlace = 2 * plot.height / tallest / height;
    graph.setFrame(2 * plot.left / width - 1 - FROM_AU * perAU, perAU, 1 - 2 * plot.bottom / height + perPlace / 2, perPlace,
      Math.max(2, Math.min(4, 0.75 * toX(BAR_AU) - 0.75 * toX(0))));

    const text = (x, y, value, attributes = "") => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" ${attributes}>${value}</text>`;
    const compact = width < 700;
    axes.setAttribute("viewBox", `0 0 ${width} ${height}`);
    axes.innerHTML = `<path class="axis" d="M${plot.left} ${bottom + 3}H${plot.left + plot.width}"/>` +
      [2, 2.5, 3, 3.5, 4, 4.5].map((a) => text(toX(a), bottom + 22, compact ? a : `${a} AU`, 'class="tick"')).join("") +
      RESONANCES.map((ratio) => {
        const x = toX(resonanceAU(ratio, jupiterAU()));
        const [laps, jupiterLaps] = ratio;
        // 5:2 and 7:3 are close together, so on a phone one label sits higher.
        const y = bottom - plot.height - (compact && laps === 7 ? 26 : 10);
        return `<path class="${laps === 3 && jupiterLaps === 2 ? "kept" : "gap"}" d="M${x.toFixed(1)} ${bottom}V${(y + 5).toFixed(1)}"/>` +
          text(x, y, `${laps}:${jupiterLaps}`, 'class="ratio"');
      }).join("") + `<path id="beltCursor" class="cursor" hidden/>`;
    readout.textContent = compact ? "Tap the graph to read it" : "Move along the graph to read it";
  }

  function read(event) {
    if (!dialog.classList.contains("landed")) return;
    const a = FROM_AU + (event.clientX - plot.left) / plot.width * (TO_AU - FROM_AU);
    if (a < FROM_AU || a >= TO_AU || event.clientY > plot.bottom + 30 || event.clientY < plot.bottom - plot.height - 30) return;
    const cursor = byId("beltCursor");
    cursor.removeAttribute("hidden");
    cursor.setAttribute("d", `M${event.clientX} ${plot.bottom}V${toY(tallest)}`);
    const near = RESONANCES.find((ratio) => Math.abs(resonanceAU(ratio, jupiterAU()) - a) < NEAR_RESONANCE_AU);
    const count = countAt(a);
    readout.textContent = `${a.toFixed(2)} AU · ${count} asteroid${count === 1 ? "" : "s"} · ` + (!near
      ? `${((jupiterAU() / a) ** 1.5).toFixed(2)} laps per Jupiter lap`
      : `${near[0]} laps to Jupiter's ${near[1]}` + (near[0] === 3 && near[1] === 2 ? ", a rhythm that protects the Hilda asteroids" : ""));
  }

  function fly(to) {
    cancelAnimationFrame(frame);
    let last = null;
    const step = (now) => {
      const seconds = to ? OUT_SECONDS : BACK_SECONDS;
      const change = reducedMotion.matches ? 1 : last === null ? 0 : Math.min((now - last) / 1000, 0.1) / seconds;
      last = now;
      amount = to ? Math.min(1, amount + change) : Math.max(0, amount - change);
      graph.setAmount(amount);
      // The page returns once its scene shows again, not while asteroids fill the sky.
      if (!to && amount < 0.3) document.body.classList.remove("belt-graph");
      emit("render");
      if (amount !== to) { frame = requestAnimationFrame(step); return; }
      frame = null;
      if (to) dialog.classList.add("landed");
      else if (layersBefore) {
        // Undo only what opening changed.
        modes.layers.set({ ...modes.layers.read(), belt: layersBefore.belt, highlight: layersBefore.highlight });
        layersBefore = null;
      }
    };
    frame = requestAnimationFrame(step);
  }

  function open() {
    if (dialog.open) return;
    layersBefore ??= modes.layers.read();
    modes.layers.set({ ...modes.layers.read(), belt: true, highlight: false });
    document.body.classList.add("belt-graph");
    dialog.showModal();
    layout();
    fly(1);
  }

  button.addEventListener("click", open, options);
  // Escape and the button both end here.
  dialog.addEventListener("close", () => {
    dialog.classList.remove("landed");
    fly(0);
  }, options);
  dialog.addEventListener("pointermove", read, options);
  dialog.addEventListener("pointerdown", read, options);
  window.addEventListener("resize", () => { if (dialog.open) layout(); }, options);

  return {
    open,
    destroy() {
      listeners.abort();
      cancelAnimationFrame(frame);
      if (dialog.open) dialog.close();
      document.body.classList.remove("belt-graph");
    },
  };
}
