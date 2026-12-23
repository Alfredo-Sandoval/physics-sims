import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { installTools } from "../shared/tools.mjs";
import { cameraFields, cameraView, setCameraView, range, vector, flag } from "../shared/view.mjs";
import { initial, limits, scenarios, restoreOrbit, change, tick, launch, place, toggle, positions, choose, G } from "./orbit.mjs";
import { makeSheet, height } from "./field.mjs";

const byId = id => document.getElementById(id);
const state = initial();
const sliderNames = { centralMass:"Primary mass",orbitingMass:"Secondary mass",orbitRadius:"Launch radius",
  orbitSpeed:"Launch speed",timeScale:"Time rate",falloff:"Sheet falloff" };
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(48,innerWidth/innerHeight,0.1,900);
const renderer = new THREE.WebGLRenderer({ antialias:true });
byId("viewport").appendChild(renderer.domElement);
const controls = new OrbitControls(camera,renderer.domElement);
controls.enableDamping = true;
controls.minDistance = 14;
controls.maxDistance = 420;
controls.maxPolarAngle = Math.PI/2.08;
const sheet = makeSheet();
const trails = [0xffc684,0x96efff].map(makeTrail);
const TAU = 2*Math.PI;
let centralSphere, orbitingSphere, centralGlow, primaryLight, starfield;
let frame = 0, last = null, drag = null;
scene.background = new THREE.Color("#030810");
scene.add(sheet,...trails);
addLights();
addStarfield();
addBodies();
bindControls();
bindDragging();
if (matchMedia("(prefers-reduced-motion: reduce)").matches) toggle(state,"playing");
resetView();
sync();
setupTools();

function setupTools() {
  const fields = {
    ...cameraFields, ...Object.fromEntries(Object.entries(limits).map(([key,bounds]) => [key,range(...bounds)])),
    name:value => typeof value === "string" && (Object.hasOwn(scenarios,value) || value === "Custom"),
    mode:value => ["Newtonian","1PN","Waves"].includes(value),
    status:value => ["","Outside grid","Close encounter"].includes(value),
    surface:flag, grid:flag, trails:flag, q:vector(4,150), phase:range(-1e9,1e9), elapsed:range(0,1e9),
  };
  function snapshot() {
    const { trail, playing, remainder, hud, ...orbit } = state;
    return { ...orbit, ...cameraView(camera,controls) };
  }
  function restore({ eye, aim, ...orbit }) {
    restoreOrbit(state,orbit);
    setCameraView(camera,controls,{eye,aim});
    sync();
  }
  installTools({name:"gravity",canvas:renderer.domElement,fields,snapshot,restore,redraw:resize});
}

function addLights() {
  const ambient = new THREE.HemisphereLight("#7bb8ff", "#04101c", 0.6);
  scene.add(ambient);

  primaryLight = new THREE.PointLight("#ffd8a0", 38, 240, 2);
  primaryLight.position.set(0, 18, 0);
  scene.add(primaryLight);

  const fill = new THREE.DirectionalLight("#7ce3ff", 0.9);
  fill.position.set(-28, 20, 24);
  scene.add(fill);
}

function addStarfield() {
  const starCount = 2200;
  const starPositions = new Float32Array(starCount * 3);
  const starColors = new Float32Array(starCount * 3);
  const point = new THREE.Vector3();
  const color = new THREE.Color();

  for (let index = 0; index < starCount; index += 1) {
    const radius = 220 + Math.random() * 340;
    const theta = Math.random() * TAU;
    const phi = Math.acos(2 * Math.random() - 1);
    point.setFromSphericalCoords(radius, phi, theta);

    starPositions[index * 3] = point.x;
    starPositions[index * 3 + 1] = point.y;
    starPositions[index * 3 + 2] = point.z;

    color
      .setHSL(0.54 + Math.random() * 0.08, 0.55, 0.7 + Math.random() * 0.2);
    starColors[index * 3] = color.r;
    starColors[index * 3 + 1] = color.g;
    starColors[index * 3 + 2] = color.b;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(starColors, 3));

  const material = new THREE.PointsMaterial({
    size: 1.1,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.9,
    vertexColors: true,
  });

  starfield = new THREE.Points(geometry, material);
  scene.add(starfield);
}

function addBodies() {
  // Central star: bright core
  const centralGeometry = new THREE.SphereGeometry(4.2, 48, 48);
  const centralMaterial = new THREE.MeshBasicMaterial({
    color: "#fff8ee",
  });
  centralSphere = new THREE.Mesh(centralGeometry, centralMaterial);
  scene.add(centralSphere);

  // Soft glow sprite
  const glowCanvas = document.createElement("canvas");
  glowCanvas.width = 128;
  glowCanvas.height = 128;
  const ctx = glowCanvas.getContext("2d");
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255, 220, 140, 0.6)");
  grad.addColorStop(0.3, "rgba(255, 180, 80, 0.2)");
  grad.addColorStop(0.7, "rgba(255, 140, 40, 0.04)");
  grad.addColorStop(1, "rgba(255, 100, 20, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const glowTexture = new THREE.CanvasTexture(glowCanvas);
  const glowMat = new THREE.SpriteMaterial({
    map: glowTexture,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  centralGlow = new THREE.Sprite(glowMat);
  centralGlow.scale.set(28, 28, 1);
  scene.add(centralGlow);

  // Orbiting body
  const orbitingGeometry = new THREE.SphereGeometry(1.55, 28, 28);
  const orbitingMaterial = new THREE.MeshStandardMaterial({
    color: "#b9f4ff",
    emissive: "#3db6ff",
    emissiveIntensity: 0.62,
    roughness: 0.42,
    metalness: 0.05,
  });
  orbitingSphere = new THREE.Mesh(orbitingGeometry, orbitingMaterial);
  scene.add(orbitingSphere);
}

function makeTrail(color) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position",new THREE.BufferAttribute(new Float32Array(800*3),3));
  const trail = new THREE.Line(geometry,new THREE.LineBasicMaterial({ color, transparent:true }));
  trail.frustumCulled = false;
  trail.renderOrder = 2;
  return trail;
}

function drawTrail(line, index, field) {
  line.visible = state.trails;
  if (!line.visible) return;
  const attribute = line.geometry.attributes.position;
  state.trail.forEach((pair,i) => {
    const [x,z] = pair[index];
    attribute.setXYZ(i,x,height(x,z,field)+0.25,z);
  });
  line.geometry.setDrawRange(0,state.trail.length);
  attribute.needsUpdate = true;
}

function drawField() {
  const [first,second] = positions(state);
  const field = { a:[...first,state.centralMass], b:[...second,state.orbitingMass],
    exponent:state.falloff, phase:state.phase, wave:state.mode === "Waves" ? 1.7 : 0,
    grid:state.grid, surface:state.surface };
  for (const [key,value] of Object.entries(field)) sheet.material.uniforms[key].value = value;
  sheet.visible = state.surface || state.grid;
  for (const [i,body] of [centralSphere,orbitingSphere].entries()) {
    const [x,z,m] = i === 0 ? field.a : field.b;
    const radius = 0.65*Math.cbrt(m);
    body.scale.setScalar(radius/body.geometry.parameters.radius);
    body.position.set(x,height(x,z,field)+radius+0.3,z);
    drawTrail(trails[i],i,field);
  }
  centralGlow.position.copy(centralSphere.position);
  primaryLight.position.copy(centralSphere.position);
  primaryLight.position.y += 12;
}

function describe() {
  const [x,z,vx,vz] = state.q;
  const r = Math.hypot(x,z), v = Math.hypot(vx,vz);
  const mu = G*(state.centralMass+state.orbitingMass);
  const e = Math.hypot((v*v/mu-1/r)*x - (x*vx+z*vz)*vx/mu,
    (v*v/mu-1/r)*z - (x*vx+z*vz)*vz/mu);
  const kind = e < 0.001 ? "Circular" : e < 1 ? "Bound" : "Escape";
  byId("orbitType").textContent = state.status || (state.mode === "Newtonian" ? kind : state.mode === "1PN" ? "1PN" : "Inspiral");
  byId("distance").textContent = "r " + r.toFixed(2);
  byId("velocity").textContent = "v " + v.toFixed(2);
  byId("elapsed").textContent = state.elapsed.toFixed(1)+" t";
}

function resize() {
  camera.aspect = innerWidth/innerHeight;
  const offset = byId("hud").getBoundingClientRect().height/2;
  camera.setViewOffset(innerWidth,innerHeight,0,Math.max(0,offset-22),innerWidth,innerHeight);
  const ratio = Math.min(devicePixelRatio,2);
  if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
  if (renderer.domElement.clientWidth !== innerWidth || renderer.domElement.clientHeight !== innerHeight) {
    renderer.setSize(innerWidth,innerHeight);
  }
  wake();
}

function resetView() {
  const distance = Math.max(1,1.12*innerHeight/innerWidth);
  controls.target.set(0,-4,0);
  camera.position.set(30*distance,52*distance,74*distance);
  controls.update();
}

function wake() {
  if (!frame && !document.hidden) frame = requestAnimationFrame(animate);
}

function animate(now) {
  const delta = last === null ? 0 : Math.max(0,Math.min((now-last)/1000,0.1));
  last = now;
  if (state.playing && !drag) {
    tick(state,delta);
    if (!state.playing) sync();
  }
  drawField();
  describe();
  const moving = controls.update();
  renderer.render(scene,camera);
  frame = 0;
  if ((state.playing && !drag) || moving) wake();
  else last = null;
}

function bindSliders() {
  for (const [key,label] of Object.entries(sliderNames)) {
    const [min,max] = limits[key];
    const row = document.createElement("label");
    row.textContent = label;
    const input = document.createElement("input");
    const output = document.createElement("output");
    output.id = key+"Value";
    Object.assign(input,{id:key,type:"range",min,max,step:key.endsWith("Mass") ? 1 : 0.01});
    row.append(input,output);
    byId("sliders").append(row);
    input.addEventListener("input", () => { change(state,key,input.valueAsNumber); sync(); });
  }
}

function sync() {
  for (const key of Object.keys(sliderNames)) {
    byId(key).value = state[key];
    byId(key+"Value").textContent = state[key].toFixed(key.endsWith("Mass") ? 0 : 2);
  }
  byId("orbitSpeed").disabled = state.mode === "Waves";
  byId("scenario").value = state.name;
  byId("mode").value = state.mode;
  byId("hud").hidden = !state.hud;
  byId("hudToggleBtn").hidden = state.hud;
  byId("playPauseButton").textContent = state.playing ? "Pause" : state.status ? "Replay" : "Play";
  for (const [id,key] of [["surfaceToggle","surface"],["wireframeToggle","grid"],["trailToggle","trails"]]) {
    byId(id).setAttribute("aria-pressed",String(state[key]));
  }
  byId("lesson").textContent = {
    Newtonian:"Raise the primary mass mid-orbit. Drag a body to relaunch. The grid shows a softened potential in arbitrary units.",
    "1PN":"Watch the closest approach shift between orbits. First post-Newtonian approximation in scaled units.",
    Waves:"Circular inspiral with 10× faster decay. Ripples illustrate the wave pattern. The model ends before merger.",
  }[state.mode];
  resize();
}

function switchControl(key) {
  toggle(state,key);
  last = null;
  sync();
  if (key === "hud") byId(state.hud ? "scenario" : "hudToggleBtn").focus();
}

function bindControls() {
  bindSliders();
  byId("scenario").onchange = e => { choose(state,e.target.value); resetView(); sync(); };
  byId("mode").onchange = e => { change(state,"mode",e.target.value); sync(); };
  byId("restart").onclick = () => { launch(state); sync(); };
  byId("resetViewButton").onclick = () => { resetView(); wake(); };
  for (const [id,key] of Object.entries({surfaceToggle:"surface",wireframeToggle:"grid",trailToggle:"trails",
    playPauseButton:"playing",hudToggleBtn:"hud",hudClose:"hud"})) byId(id).onclick = () => switchControl(key);
  window.addEventListener("keydown", e => {
    if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === "Space" && e.target.matches("button,select,input")) return;
    const key = { Space:"playing",KeyW:"grid",KeyH:"hud",Escape:state.hud ? "hud" : null }[e.code];
    if (key) { e.preventDefault(); switchControl(key); }
  });
  controls.addEventListener("change",wake);
  window.addEventListener("resize",resize);
  document.addEventListener("visibilitychange", () => { last = null; wake(); });
}

function bindDragging() {
  const canvas = renderer.domElement;
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(), point = new THREE.Vector3();
  const aim = e => ray.setFromCamera({x:2*e.clientX/innerWidth-1,y:1-2*e.clientY/innerHeight},camera);
  canvas.addEventListener("pointerdown", e => {
    if (drag || e.button !== 0 || state.mode === "Waves") return;
    aim(e);
    const [hit] = ray.intersectObjects([centralSphere,orbitingSphere],false);
    if (!hit) return;
    plane.constant = -hit.object.position.y;
    drag = {id:e.pointerId,index:hit.object === centralSphere ? 0 : 1};
    controls.enabled = false;
    canvas.setPointerCapture(e.pointerId);
    e.stopImmediatePropagation();
  },true);
  plane.normal.set(0,1,0);
  canvas.addEventListener("pointermove", e => {
    if (drag?.id !== e.pointerId) return;
    aim(e);
    if (ray.ray.intersectPlane(plane,point)) { place(state,drag.index,point.x,point.z); sync(); }
  });
  canvas.addEventListener("lostpointercapture", e => {
    if (drag?.id !== e.pointerId) return;
    controls.enabled = true;
    drag = null;
    last = null;
    wake();
  });
}
