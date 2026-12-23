import { readView } from "./view.mjs";

function download(blob, name) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function videoControl(button, { canvas, redraw, name }, announce) {
  if (!window.MediaRecorder || !canvas.captureStream) {
    button.disabled = true;
    button.textContent = "Video unavailable";
    return () => {};
  }
  let recorder, deadline, refresh;
  function stop() {
    if (recorder?.state === "recording") {
      button.disabled = true;
      recorder.stop();
    }
    clearInterval(refresh);
    clearTimeout(deadline);
  }
  function start() {
    const stream = canvas.captureStream(30);
    const chunks = [];
    try {
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        clearTimeout(deadline);
        clearInterval(refresh);
        button.disabled = false;
        stream.getTracks().forEach(track => track.stop());
        button.textContent = "Record clip";
        button.removeAttribute("aria-pressed");
        if (!chunks.length) return announce("No frames captured. Resume the simulation and try again.");
        const type = chunks[0].type;
        download(new Blob(chunks, { type }), name + (type.startsWith("video/mp4") ? ".mp4" : ".webm"));
        announce("Clip saved");
      };
      recorder.start();
    } catch (error) {
      stream.getTracks().forEach(track => track.stop());
      if (!(error instanceof DOMException)) throw error;
      announce(error.message);
      return;
    }
    // Idle scenes only draw on demand. Request occasional frames while
    // recording so a pause in the demonstration has a duration in the file.
    refresh = setInterval(redraw, 500);
    deadline = setTimeout(stop, 60000);
    button.textContent = "Stop and save";
    button.setAttribute("aria-pressed", "true");
    announce("Recording canvas · 60 s limit");
    redraw();
  }
  button.onclick = () => recorder?.state === "recording" ? stop() : start();
  return stop;
}

async function share(snapshot, input, announce) {
  const url = new URL(location.href);
  url.searchParams.set("view",JSON.stringify(snapshot()));
  input.value = url.href;
  input.hidden = false;
  input.select();
  announce("Copy this link. It opens paused.");
  if (!navigator.clipboard?.writeText) return;
  try {
    await navigator.clipboard.writeText(url.href);
    announce("Link copied · opens paused");
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
    announce("Clipboard unavailable. Copy the selected link.");
  }
}

function createMenu(name) {
  const nav = document.createElement("nav");
  nav.id = "simTools";
  nav.setAttribute("aria-label","Simulation tools");
  nav.dataset.sim = name;
  nav.innerHTML = `
    <a href="../" aria-label="All simulations">‹ Sims</a>
    <button id="toolToggle" aria-expanded="false" aria-controls="toolPanel">Tools</button>
    <div id="toolPanel" hidden>
      <button id="shareView">Copy view link</button>
      <input id="viewLink" aria-label="Link to paused view" readonly hidden>
      <button id="presentView">Present</button>
      <button id="savePicture">Save PNG</button>
      <button id="saveVideo">Record clip</button>
      <small role="status"></small>
    </div>
    <button id="endShow" hidden>Exit presentation</button>`;
  // The standalone Vite build can be served without the parent launcher.
  if (location.pathname === "/" || location.pathname === "/index.html") nav.querySelector("a").remove();
  document.body.append(nav);
  return nav;
}

export function installTools(options) {
  const { canvas, name, fields, snapshot, restore, redraw } = options;
  const nav = createMenu(name);
  const get = id => nav.querySelector("#"+id);
  const panel = get("toolPanel"), toggle = get("toolToggle"), exit = get("endShow");
  const announce = message => { nav.querySelector("small").textContent = message; };
  function open(show) {
    panel.hidden = !show;
    toggle.setAttribute("aria-expanded",String(show));
  }
  function present(enabled) {
    open(false);
    document.body.classList.toggle("presenting",enabled);
    exit.hidden = !enabled;
    if (!enabled) toggle.focus();
    redraw();
  }
  toggle.onclick = () => open(panel.hidden);
  get("presentView").onclick = () => present(true);
  exit.onclick = () => present(false);
  get("shareView").onclick = () => share(snapshot,get("viewLink"),announce);
  get("savePicture").onclick = () => {
    // Copy before the browser discards the WebGL drawing buffer after paint.
    redraw();
    requestAnimationFrame(() => canvas.toBlob(blob => {
      if (blob) download(blob,name+".png");
      announce(blob ? "Canvas saved" : "Capture failed");
    },"image/png"));
  };
  const stopRecording = videoControl(get("saveVideo"),options,announce);
  const listeners = new AbortController();
  const events = { capture:true, signal:listeners.signal };
  window.addEventListener("keydown", event => {
    if (event.key !== "Escape" || (exit.hidden && panel.hidden)) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    if (!exit.hidden) present(false);
    else { open(false); toggle.focus(); }
  },events);
  window.addEventListener("pointerdown", event => {
    if (!panel.hidden && !nav.contains(event.target)) open(false);
  },events);
  const raw = new URL(location.href).searchParams.get("view");
  if (raw !== null) {
    try {
      restore(readView(raw,fields,options.defaults));
    } catch (error) {
      if (!(error instanceof SyntaxError || error instanceof RangeError)) throw error;
      open(true);
      announce("Invalid view link. Check that you copied the entire address.");
    }
  }
  return () => {
    stopRecording();
    listeners.abort();
    document.body.classList.remove("presenting");
    nav.remove();
  };
}
