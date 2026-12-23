export async function checkRotation(win, { assert, nextDraw, app, state, config }) {
  const THREE = await win.eval('import("three")');
  const pole = (mesh) => new THREE.Vector3(0, 1, 0).applyQuaternion(mesh.getWorldQuaternion(new THREE.Quaternion()));
  await nextDraw(() => app.seekToDays(0));
  const poles = state.planets.map((body) => pole(body.userData.planetMesh));
  for (const seconds of [0.1, 1, 5]) {
    await nextDraw(() => app.seekToDays(seconds * config.DAYS_PER_SIM_SECOND_AT_1X));
    for (const [index, body] of state.planets.entries()) {
      const mesh = body.userData.planetMesh;
      assert(pole(mesh).distanceTo(poles[index]) < 1e-10,
        `${body.userData.name}'s pole stays fixed while its surface rotates (${seconds}s)`);
      // Pluto keeps Charon's real pace instead; checkPluto covers it.
      if (seconds === 1 && !body.userData.config.facesMoon) {
        // At most one minute per displayed turn; catch the old 19/80-minute rotations.
        assert(mesh.rotation.y >= 2 * Math.PI / 60 - 1e-10 && mesh.rotation.y < Math.PI,
          `${body.userData.name} has visible, readable surface motion at 1×`);
      }
    }
    const earth = state.planets.find((body) => body.userData.name === "Earth");
    assert(earth.userData.planetMesh.rotation.y > seconds * 2 * Math.PI / 21 &&
      earth.userData.planetMesh.rotation.y < seconds * 2 * Math.PI / 19,
      `Earth's surface takes about 20 seconds per turn at 1× (${seconds}s)`);
  }
}

// Checks orbits and spins against each other, so a mirrored scene or a mis-aimed pole fails.
export async function checkOrientation(win, { assert, nextDraw, app, state, config }) {
  const THREE = await win.eval('import("three")');
  const epoch = Date.parse(state.planets[0].userData.config.kepler.epochDateUtc);
  const daysAt = (iso) => (Date.parse(iso) - epoch) / 86400000;
  const world = (object) => object.getWorldPosition(new THREE.Vector3());
  const turn = (object) => object.getWorldQuaternion(new THREE.Quaternion());
  const longitude = (v) => Math.atan2(-v.z, v.x);
  const degreesBetween = (a, b) => a.angleTo(b) * 180 / Math.PI;
  // Axis about which the body turned positively between two orientations.
  const spinAxis = (before, after) => {
    const delta = after.clone().multiply(before.clone().invert());
    if (delta.w < 0) delta.set(-delta.x, -delta.y, -delta.z, -delta.w);
    return new THREE.Vector3(delta.x, delta.y, delta.z).normalize();
  };
  const sample = async (days, read) => { await nextDraw(() => app.seekToDays(days)); return read(); };

  const start = daysAt("2026-03-01T00:00:00Z");
  const before = await sample(start, () => state.planets.map((body) => [world(body), turn(body.userData.planetMesh)]));
  const after = await sample(start + 1, () => state.planets.map((body) => [world(body), turn(body.userData.planetMesh)]));
  for (const [index, body] of state.planets.entries()) {
    const orbitNormal = before[index][0].clone().cross(after[index][0]).normalize();
    const axis = spinAxis(before[index][1], after[index][1]);
    assert(orbitNormal.y > 0.95, `${body.userData.name} orbits counterclockwise seen from ecliptic north`);
    assert(Math.abs(degreesBetween(orbitNormal, axis) - body.userData.config.axialTilt) < 0.6,
      `${body.userData.name}'s spin sits at its axial tilt from its own orbit, including retrograde spins`);
  }

  const earth = state.planets.find((body) => body.userData.name === "Earth");
  for (const [iso, sign, season] of [["2026-06-21T08:00:00Z", 1, "June"], ["2026-12-21T20:00:00Z", -1, "December"]]) {
    const lean = await sample(daysAt(iso), () => {
      const toSun = world(earth).negate().normalize();
      return new THREE.Vector3(0, 1, 0).applyQuaternion(turn(earth.userData.planetMesh)).dot(toSun);
    });
    assert(Math.abs(lean - sign * Math.sin(23.44 * Math.PI / 180)) < 0.01,
      `Earth's north pole leans ${sign > 0 ? "toward" : "away from"} the Sun at the ${season} solstice`);
  }

  for (const name of ["Moon", "Triton"]) {
    const moon = state.moons.find((body) => body.userData.name === name);
    const planet = state.planets.find((body) => body.userData.name === moon.userData.parentPlanetName);
    const period = Math.abs(moon.userData.config.orbitalPeriod);
    const facing = [];
    for (let step = 0; step < 4; step++) {
      facing.push(await sample(start + step * period / 4, () =>
        world(planet).sub(world(moon)).applyQuaternion(turn(moon).invert()).normalize()));
    }
    const drift = Math.max(...facing.map((dir) => degreesBetween(dir, facing[0])));
    assert(drift < 15, `${name} keeps one face toward ${planet.userData.name} (drift ${drift.toFixed(1)}°)`);
    if (name === "Triton") {
      const relative = async (days) => sample(days, () => world(moon).sub(world(planet)));
      const orbitNormal = (await relative(start)).cross(await relative(start + period / 8)).normalize();
      const neptunePole = new THREE.Vector3(0, 1, 0).applyQuaternion(turn(planet.userData.planetMesh));
      assert(orbitNormal.dot(neptunePole) < -0.8, "Triton orbits against Neptune's spin");
    }
  }

  // Mean lunations from the Meeus series; true phases differ by under a day (~12°).
  const moon = state.moons.find((body) => body.userData.name === "Moon");
  for (const [iso, expected, phase] of [["2026-09-11T16:37:00Z", 0, "new"], ["2026-09-26T11:00:00Z", 180, "full"]]) {
    const elongation = await sample(daysAt(iso), () => {
      const toMoon = world(moon).sub(world(earth));
      return THREE.MathUtils.euclideanModulo((longitude(toMoon) - longitude(world(earth).negate())) * 180 / Math.PI, 360);
    });
    const miss = Math.abs(THREE.MathUtils.euclideanModulo(elongation - expected + 180, 360) - 180);
    assert(miss < 10, `the Moon is ${phase} on its ${iso.slice(0, 10)} lunation (off by ${miss.toFixed(1)}°)`);
  }

  // Precessing moon paths rotate with their elements, so the Moon stays on its drawn path.
  const offPath = async (days) => sample(days, () => {
    const line = moon.userData.orbitLine;
    const normal = new THREE.Vector3(0, 1, 0).applyQuaternion(line.quaternion);
    return Math.abs(moon.position.clone().normalize().dot(normal));
  });
  assert(await offPath(start) < 1e-6 && await offPath(start + 3650) < 1e-6,
    "the Moon stays on its drawn path as its orbit precesses over a decade");
  const nearSide = await sample(start, () => new THREE.Vector3(1, 0, 0).applyQuaternion(turn(moon))
    .angleTo(world(earth).sub(world(moon))) * 180 / Math.PI);
  assert(nearSide < 10, `the Moon's near side faces Earth (${nearSide.toFixed(1)}°)`);

  const trojans = await sample(start, () => {
    const jupiter = state.planets.find((body) => body.userData.name === "Jupiter");
    const lead = state.scene.getObjectByName("JupiterL4");
    const centroid = new THREE.Vector3();
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < lead.count; i++) {
      lead.getMatrixAt(i, matrix);
      centroid.add(new THREE.Vector3().setFromMatrixPosition(matrix.premultiply(lead.matrixWorld)));
    }
    return THREE.MathUtils.euclideanModulo((longitude(centroid) - longitude(world(jupiter))) * 180 / Math.PI + 180, 360) - 180;
  });
  assert(Math.abs(trojans - 60) < 10, `the L4 Trojans lead Jupiter by about 60° (${trojans.toFixed(1)}°)`);
}

export async function checkKeyboard(win, { assert, waitFor, app, playback, state }) {
  const doc = win.document;
  const press = (key, target = doc.body) =>
    target.dispatchEvent(new win.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  const selectedName = () => app.getSelectedObject()?.userData.name ?? null;

  playback.applySimulationSpeed(-1);
  press("-");
  assert(app.getSimulationSpeed() === -0.5, "slowing reverse playback keeps it in reverse");
  playback.applySimulationSpeed(0);
  press("+");
  assert(app.getSimulationSpeed() === 0 && playback.getResumeSpeed() === -1,
    "speeding up while paused stays paused and keeps the direction");

  const pause = doc.getElementById("togglePlaybackBtn");
  pause.focus();
  press("3", pause);
  assert(selectedName() === "Earth", "number shortcuts work while a button has focus");
  const heading = doc.getElementById("controls-view-heading");
  heading.focus();
  press(" ", heading);
  assert(app.getSimulationSpeed() === 0, "Space on a focused section heading leaves playback alone");

  press("Escape");
  assert(selectedName() === null, "Escape deselects the selected body");

  pause.focus();
  press("/", pause);
  await waitFor(() => doc.activeElement?.closest("[role='dialog']"), "search palette opens");
  press("Enter", doc.activeElement);
  assert(selectedName() === "Sun", "the search palette's first result is a body, not a placeholder");
  assert(doc.activeElement === pause, "the search palette returns focus where it opened");
  press("Escape");
  assert(selectedName() === null && state.planets.length > 0, "Escape still deselects after using the palette");
  win.__solarSystemLearningTools.api.openCommandPalette("Europa");
  press("Enter", doc.activeElement);
  assert(selectedName() === "Europa" && doc.getElementById("planetNav").value === "Jupiter",
    "global search selects a moon and syncs its parent without a prior selection");
  doc.getElementById("systemBtn").click();
  assert(state.systemView && selectedName() === "Jupiter", "View moons frames the parent system");
  doc.getElementById("toggleMoonLabelsBtn").click();

  press("8");
  doc.getElementById("topDownBtn").click();
  assert(selectedName() === "Neptune", "Top-Down keeps the selected body, as the outer-planets tour stop needs");
  const neptune = state.planets.find((body) => body.userData.name === "Neptune");
  const THREE = await win.eval('import("three")');
  state.camera.updateMatrixWorld(); // the projection otherwise uses the last drawn view
  const onScreen = neptune.getWorldPosition(new THREE.Vector3()).project(state.camera);
  assert(Math.abs(onScreen.x) < 1 && Math.abs(onScreen.y) < 1, "Top-Down frames the selected body");
  press("Escape");
}

export async function checkRendering(win, { assert, waitFor, nextDraw, app, playback, state, config }) {
  const belts = [];
  state.scene.traverse((object) => { if (object.isInstancedMesh && object.instanceColor) belts.push(object); });
  const tint = belts[0] && [0, 1, 2].map((channel) => belts[0].instanceColor.array[channel]);
  assert(belts.length > 0 && belts.every((mesh) => !mesh.material.vertexColors) &&
    tint[0] === tint[1] && tint[1] === tint[2], "belt rocks keep their material color, lightly jittered, not black");
  assert(state.renderer.capabilities.precision === "highp" || !state.renderer.capabilities.isWebGL2,
    "the renderer keeps high precision for distant lighting");
  const light = state.scene.children.find((child) => child.isPointLight && child.castShadow);
  const neptune = state.planets.find((body) => body.userData.name === "Neptune");
  assert(light.shadow.camera.far > neptune.position.length(), "point-light shadows reach Neptune");

  const sun = state.scene.children.find((child) => child.userData?.name === "Sun");
  const sizes = [sun, ...["Jupiter", "Saturn", "Uranus", "Earth", "Mars", "Mercury"]
    .map((name) => state.planets.find((body) => body.userData.name === name))].map((body) => body.userData.displayRadius);
  assert(sizes.every((size, i) => i === 0 || size < sizes[i - 1]),
    `enhanced sizes keep true order, Sun first (${sizes.map((size) => size.toFixed(1)).join(" > ")})`);
  const mercury = state.planets.find((body) => body.userData.name === "Mercury");
  const perihelion = mercury.userData.config.orbitRadiusAU * (1 - mercury.userData.config.info.orbitalEccentricity) *
    config.ORBIT_SCALE_FACTOR;
  assert(perihelion - config.SUN_RADIUS * sun.scale.x > 10, "Mercury clears the enhanced-visibility Sun");

  await nextDraw(() => state.controls.dispatchEvent({ type: "change" }));
  const sky = state.scene.getObjectByName("starfield");
  assert(sky.position.distanceTo(state.camera.position) < 1e-9, "the sky stays centred on the camera");
  // The equatorial sky map must sit on the real sky: the galactic centre (RA 266.4°,
  // Dec −28.9°) lies 5.5° south of the ecliptic, and the map's pole is Earth's pole.
  const skyMesh = sky.children.find((child) => child.userData.isSky);
  const THREE = await win.eval('import("three")');
  const fromEquatorial = (raDeg, decDeg) => {
    const ra = raDeg * Math.PI / 180, dec = decDeg * Math.PI / 180;
    const eq = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
    return new THREE.Vector3(eq[0], eq[2], eq[1]).applyMatrix4(skyMesh.matrix).normalize();
  };
  const earthPole = new THREE.Vector3(0, 1, 0).applyQuaternion(
    state.planets.find((body) => body.userData.name === "Earth").userData.spinFrameQuaternion);
  assert(fromEquatorial(0, 90).angleTo(earthPole) < 1e-6, "the sky map's celestial pole matches Earth's pole");
  const galacticLatitude = Math.asin(fromEquatorial(266.4, -28.94).y) * 180 / Math.PI;
  assert(Math.abs(galacticLatitude + 5.5) < 0.3, `the galactic centre sits 5.5° south of the ecliptic (${galacticLatitude.toFixed(2)}°)`);
  assert(state.controls.maxDistance + 50 * config.ORBIT_SCALE_FACTOR <= state.camera.far,
    "the farthest zoom keeps the Kuiper belt inside the far plane");

  // Anything placed for another date than the camera shakes beside a followed planet.
  const { getPlanetPositionAU } = await win.eval('import("/Solar-System/src/simulation/positions.js")');
  const { beltPosition } = await win.eval('import("/Solar-System/src/simulation/beltOrbits.js")');
  const asteroidBelt = app.getAsteroidBelt();
  const [dots] = asteroidBelt.children;
  const { asteroids, named: [ceres] } = asteroidBelt.userData;
  // Switched on; a hidden belt is not updated.
  const wasVisible = asteroidBelt.visible, savedCamera = state.camera.position.clone();
  asteroidBelt.visible = true;
  state.camera.position.copy(beltPosition(asteroids[0], app.getSimulatedDays())).add(new THREE.Vector3(0, 20, 20));
  const mars = state.planets.find((body) => body.userData.name === "Mars");
  const orbit = { a: 1, e: 0, i: 0, Omega: 0, omega: 0, M0: 0, T: 4 };
  assert(beltPosition(orbit, 0).distanceTo(new THREE.Vector3(100, 0, 0)) < 1e-9 &&
    beltPosition(orbit, 1).distanceTo(new THREE.Vector3(0, 0, -100)) < 1e-9, "belt bodies orbit counterclockwise on their period");
  const render = state.renderer.render;
  const late = [];
  let drawn = 0;
  state.renderer.render = function (scene, camera) {
    render.call(state.renderer, scene, camera);
    if (scene !== state.scene) return;
    drawn++;
    const days = app.getSimulatedDays();
    const { x, y, z } = getPlanetPositionAU(mars.userData.config, days);
    if (mars.position.distanceTo(new THREE.Vector3(x, z, -y).multiplyScalar(100)) > 1e-6) late.push("Mars");
    if (asteroidBelt.userData.drawnDay !== days) late.push("asteroids");
    if (ceres.position.distanceTo(beltPosition(asteroids[0], days)) > 1e-6) late.push("Ceres");
  };
  try {
    playback.applySimulationSpeed(1);
    await waitFor(() => drawn > 20, "playback draws frames");
  } finally {
    playback.applySimulationSpeed(0);
    state.renderer.render = render;
  }
  assert(!late.length, `every drawn frame places planets and asteroids at its own date (${[...new Set(late)].join(", ") || "none"} late in ${drawn} frames)`);
  asteroidBelt.visible = false;
  await nextDraw(() => app.seekToDays(app.getSimulatedDays() + 3));
  asteroidBelt.visible = true;
  await nextDraw(() => state.controls.dispatchEvent({ type: "change" }));
  assert(asteroidBelt.userData.drawnDay === app.getSimulatedDays(), "a belt shown again while paused is on the paused date");

  // The dots' orbits are solved on the GPU, so look for one where the solver puts it.
  const small = asteroids.at(-1), place = beltPosition(small, app.getSimulatedDays());
  const savedTarget = state.controls.target.clone();
  state.controls.target.copy(place);
  state.camera.position.copy(place).add(new THREE.Vector3(0, 40, 20));
  state.controls.update();
  asteroidBelt.userData.setHighlighted(true);
  const brightest = async (visible) => {
    dots.visible = visible;
    let peak;
    const { render: draw } = state.renderer;
    state.renderer.render = function (scene, camera) {
      draw.call(state.renderer, scene, camera);
      if (scene !== state.scene) return;
      // Read before the browser discards the drawn frame.
      const { domElement: canvas } = state.renderer, at = place.clone().project(camera);
      const copy = win.document.createElement("canvas").getContext("2d");
      copy.drawImage(canvas, Math.round((at.x + 1) / 2 * canvas.width) - 2, Math.round((1 - at.y) / 2 * canvas.height) - 2, 5, 5, 0, 0, 5, 5);
      peak = Math.max(...copy.getImageData(0, 0, 5, 5).data.filter((_, i) => i % 4 === 0));
    };
    try { await nextDraw(() => state.controls.dispatchEvent({ type: "change" })); }
    finally { state.renderer.render = draw; }
    return peak;
  };
  const [without, withDot] = [await brightest(false), await brightest(true)];
  assert(withDot > without + 60, `an asteroid's dot is drawn where its orbit puts it (brightness ${without} to ${withDot})`);
  asteroidBelt.userData.setHighlighted(false);
  state.controls.target.copy(savedTarget);
  state.camera.position.copy(savedCamera);
  asteroidBelt.visible = wasVisible;

  const { PerformanceTuner } = await win.eval('import("/Solar-System/src/rendering/quality.js")');
  let ratio = 2;
  const realNow = win.performance.now;
  let clock = 0;
  win.performance.now = () => clock;
  try {
    const tuner = new PerformanceTuner({ getPixelRatio: () => ratio, setPixelRatio: (value) => { ratio = value; } });
    clock = 5000;
    for (let frame = 0; frame < 20; frame++) { tuner.tick(0.1); clock += 100; }
    assert(ratio === 2, "startup stalls leave the drawing buffer at full resolution");

    tuner.tick(0.1);
    clock += 16;
    tuner.tick(0.016);
    assert(ratio === 2, "startup stalls stay out of the post-warm-up frame average");

    for (let frame = 0; frame < 60; frame++) { clock += 1000 / 30; tuner.tick(1 / 30); }
    assert(ratio < 2, "sustained slow frames trigger tuning after warm-up");
    for (let frame = 0; frame < 340; frame++) { clock += 1000 / 30; tuner.tick(1 / 30); }
    assert(ratio === 2, "a 30 Hz display cap does not leave quality stuck at its minimum");
    tuner.setMaxPixelRatio(1);
    assert(ratio === 1, "a device-pixel-ratio change resizes the drawing buffer");
  } finally {
    win.performance.now = realNow;
  }
}

export async function checkMenu(win, { assert, waitFor }) {
  const doc = win.document;
  const toggle = doc.getElementById("menuToggle");
  const surface = doc.getElementById("controlSurface");
  toggle.focus();
  doc.getElementById("planetNav").focus();
  assert(doc.activeElement === toggle, "collapsed controls cannot steal keyboard focus");
  const speed = doc.getElementById("speedSlider");
  speed.focus();
  assert(doc.activeElement === speed, "the timeline stays keyboard-accessible outside view settings");
  const frame = win.frameElement;
  const originalWidth = frame.style.width;
  frame.style.width = "390px";
  await waitFor(() => win.innerWidth === 390, "phone viewport applies");
  toggle.click(); toggle.click();
  frame.style.width = "1000px";
  await waitFor(() => win.innerWidth === 1000, "desktop viewport applies");
  await waitFor(() => {
    const r = toggle.getBoundingClientRect();
    return r.left >= 0 && r.right <= win.innerWidth &&
      doc.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === toggle;
  }, "collapsed control opener remains visible and clickable after phone-to-desktop resize");
  assert(true, "control opener survives resizing across the phone breakpoint");
  toggle.click();
  doc.getElementById("planetNav").focus();
  assert(surface.contains(doc.activeElement), "reopened controls accept keyboard focus");
  frame.style.width = originalWidth;
}

export async function checkInspectionLabel(win, body, state, { assert, waitFor }) {
  const mesh = body.userData.planetMesh;
  const center = body.getWorldPosition(state.camera.position.clone());
  const depth = -center.clone().applyMatrix4(state.camera.matrixWorldInverse).z;
  const radius = mesh.geometry.parameters.radius * mesh.scale.x / depth * win.innerHeight /
    (2 * Math.tan(state.camera.fov * Math.PI / 360));
  center.project(state.camera);
  const x = (center.x + 1) * win.innerWidth / 2, y = (1 - center.y) * win.innerHeight / 2;
  const label = win.document.querySelector(`.planet-label[data-planet="${body.userData.name}"]`);
  await waitFor(() => {
    const r = label.getBoundingClientRect();
    return win.getComputedStyle(label).display !== "none" &&
      (r.right < x - radius || r.left > x + radius || r.bottom < y - radius || r.top > y + radius);
  }, "selected planet label settles outside its visible surface");
  assert(true, "the selected planet's label stays outside its visible surface");
}

export async function checkSystemGeometry(win, { assert, nextDraw, app, state }) {
  const THREE = await win.eval('import("three")');
  const world = (object) => object.getWorldPosition(new THREE.Vector3());
  const ringEdge = (planet) => {
    let edge = planet.userData.displayRadius;
    planet.traverse((object) => {
      if (object.geometry?.type !== "RingGeometry") return;
      edge = Math.max(edge, object.geometry.parameters.outerRadius * object.getWorldScale(new THREE.Vector3()).x);
    });
    return edge;
  };
  const scaleButton = win.document.getElementById("toggleScaleModeBtn");
  for (const mode of ["first", "second"]) {
    for (const planet of state.planets) {
      const moons = state.moons.filter((moon) => moon.userData.parentPlanetName === planet.userData.name)
        .sort((a, b) => a.userData.config.orbitRadiusKm - b.userData.config.orbitRadiusKm);
      if (!moons.length) continue;
      const distances = moons.map((moon) => world(moon).distanceTo(world(planet)));
      assert(distances[0] > ringEdge(planet) && distances.every((distance, i) => !i || distance > distances[i - 1]),
        `${planet.userData.name}'s moons orbit outside its rings in their true order (${mode} scale mode)`);
    }
    await nextDraw(() => scaleButton.click());
  }

  // A planet off its own drawn orbit was visible at true relative sizes.
  const lines = new Map();
  state.scene.traverse((object) => {
    if (object.userData.isOrbitLine && !object.userData.isMoonOrbit) lines.set(object.userData.bodyName, object);
  });
  const worst = new Map();
  const segment = new THREE.Line3(), closest = new THREE.Vector3();
  for (const year of [-60, -45, -20, -1, 0, 1, 8, 23]) {
    await nextDraw(() => app.seekToDays(year * 365.25 + 1));
    for (const planet of state.planets) {
      const line = lines.get(planet.userData.name), points = line.geometry.attributes.position;
      const position = line.worldToLocal(world(planet));
      let gap = Infinity;
      for (let i = 0; i < points.count; i++) {
        segment.start.fromBufferAttribute(points, i);
        segment.end.fromBufferAttribute(points, (i + 1) % points.count);
        gap = Math.min(gap, segment.closestPointToPoint(position, true, closest).distanceTo(position));
      }
      const name = planet.userData.name;
      worst.set(name, Math.max(worst.get(name) ?? 0, gap / planet.userData.displayRadiusRelative));
    }
  }
  assert([...worst.values()].every((gap) => gap < 1), "every planet stays on its drawn orbit across eight decades (" +
    [...worst].map(([name, gap]) => `${name} ${gap.toFixed(2)}`).join(", ") + " radii)");
}

export async function checkLabelPlacement(win, { assert, wait, nextDraw, app, state }) {
  const THREE = await win.eval('import("three")');
  const frame = win.frameElement, original = frame.style.cssText;
  const focalLength = () => win.innerHeight / (2 * Math.tan(state.camera.fov * Math.PI / 360));
  try {
    for (const [device, width, height] of [["desktop", 1280, 800], ["phone", 390, 844]]) {
      Object.assign(frame.style, { width: `${width}px`, maxWidth: "none", height: `${height}px` });
      await wait(150);
      win.document.getElementById("resetCameraBtn").click();
      const covered = [], missing = [];
      for (let step = 0; step < 15; step++) {
        await nextDraw(() => app.seekToDays(-90 + step * 24));
        const boxes = [...win.document.querySelectorAll(".planet-label")]
          .filter((label) => label.style.display !== "none")
          .map((label) => [label.dataset.planet, label.getBoundingClientRect()]);
        for (const planet of state.planets) {
          const name = planet.userData.name;
          const center = planet.getWorldPosition(new THREE.Vector3());
          const radius = planet.userData.displayRadius * focalLength() / center.distanceTo(state.camera.position);
          center.project(state.camera);
          if (Math.abs(center.x) > 0.97 || Math.abs(center.y) > 0.97 || center.z > 1) continue;
          const x = (center.x + 1) * win.innerWidth / 2, y = (1 - center.y) * win.innerHeight / 2;
          if (!boxes.some(([label]) => label === name)) missing.push(`${name} on step ${step}`);
          for (const [label, box] of boxes) {
            const gap = Math.hypot(x - Math.max(box.left, Math.min(x, box.right)), y - Math.max(box.top, Math.min(y, box.bottom)));
            if (gap < radius) covered.push(`${name} under ${label} on step ${step}`);
          }
        }
      }
      assert(!covered.length, `no ${device} label covers a planet (${covered.join("; ") || "15 dates"})`);
      assert(!missing.length, `closed panels never cost an on-screen planet its ${device} label (${missing.join("; ") || "15 dates"})`);
    }
  } finally {
    frame.style.cssText = original;
    await wait(150);
  }
}

export async function checkSpeedControl(win, { assert, nextDraw, app, playback, config }) {
  const doc = win.document, slider = doc.getElementById("speedSlider");
  const slide = (value) => {
    slider.value = value;
    slider.dispatchEvent(new win.Event("input", { bubbles: true }));
  };
  const close = (a, b) => Math.abs(a - b) < 1e-9;
  playback.applySimulationSpeed(1);
  playback.applySimulationSpeed(0);
  await nextDraw(() => slide("0"));
  assert(app.getSimulationSpeed() === 0 && close(playback.getResumeSpeed() * config.DAYS_PER_SIM_SECOND_AT_1X, 1 / 24),
    "the slow end of the speed slider is one hour per second, set without unpausing");
  assert(doc.getElementById("speedValue").textContent === "1 hr/s" && !doc.getElementById("clockTime").hidden,
    "slow playback shows its hourly rate and the time of day");
  doc.getElementById("togglePlaybackBtn").click();
  assert(close(app.getSimulationSpeed() * config.DAYS_PER_SIM_SECOND_AT_1X, 1 / 24), "playback resumes at the rate set while paused");
  slide("1");
  assert(close(app.getSimulationSpeed(), config.MAX_SIMULATION_SPEED), "the fast end of the speed slider is the top rate");
  doc.getElementById("reversePlaybackBtn").click();
  slide("0.5");
  assert(app.getSimulationSpeed() < 0, "the speed slider keeps the playback direction");
  playback.applySimulationSpeed(1);
  playback.applySimulationSpeed(0);
  await nextDraw(() => app.seekToDays(app.getSimulatedDays()));
  assert(doc.getElementById("clockTime").hidden, "the clock hides again once days pass quickly");
}

export async function checkNamedAsteroids(win, { assert, waitFor, app, playback, state }) {
  const doc = win.document;
  const { named } = state.asteroidBelt.userData;
  const layer = doc.getElementById("toggleAsteroidBeltBtn");
  const label = (name) => doc.querySelector(`.planet-label[data-planet="${name}"]`);
  assert(named.map((body) => body.userData.name).join() === "Ceres,Vesta,Pallas,Hygiea" &&
    named.every((body) => label(body.userData.name)), "the four largest asteroids have labels");
  // The catalog is matched by size order, so check orbits that single these two out.
  const [, , pallas, hygiea] = named.map((body) => body.userData.config);
  assert(Math.abs(pallas.info.orbitalInclinationDeg - 34.9) < 0.2 && Math.abs(hygiea.orbitRadiusAU - 3.15) < 0.02,
    "each name is on its own orbit");

  if (layer.getAttribute("aria-pressed") === "true") layer.click();
  assert(named.every((body) => !body.visible), "hiding the belt hides its named asteroids");
  const tools = win.__solarSystemLearningTools.api;
  tools.openCommandPalette("ceres");
  doc.querySelector(".learning-tools-result").click();
  const [ceres] = named;
  assert(state.selectedObject === ceres && ceres.visible && layer.getAttribute("aria-pressed") === "true",
    "searching for Ceres selects it and shows the belt again");
  assert(doc.getElementById("info-title").textContent === "Ceres" &&
    doc.getElementById("info-type-badge").textContent === "Dwarf planet" &&
    doc.getElementById("info-size").textContent === "470 km" &&
    /^2\.\d{4} AU$/.test(doc.getElementById("info-distance").textContent), "Ceres has a filled-in body card");
  await waitFor(() => !state.frameRequested, "the camera frames Ceres");

  const { render } = state.renderer;
  let drawn = 0, worst = 0;
  state.renderer.render = function (scene, camera) {
    render.call(state.renderer, scene, camera);
    if (scene !== state.scene) return;
    drawn++;
    worst = Math.max(worst, state.controls.target.distanceTo(ceres.position));
  };
  try {
    playback.applySimulationSpeed(1);
    await waitFor(() => drawn > 10, "playback draws frames beside Ceres");
  } finally {
    playback.applySimulationSpeed(0);
    state.renderer.render = render;
  }
  assert(worst < 1e-6, `a followed asteroid stays centred while time runs (${worst.toExponential(1)} units off)`);

  layer.click();
  assert(state.selectedObject === null, "hiding the belt releases a selected asteroid");
  layer.click();
}

export async function checkBeltGraph(win, { assert, waitFor, nextDraw, state }) {
  const doc = win.document;
  const { stackAsteroids } = await win.eval('import("/Solar-System/src/simulation/beltGaps.js")');
  const { asteroids } = state.asteroidBelt.userData;
  const layer = doc.getElementById("toggleAsteroidBeltBtn"), dialog = doc.getElementById("beltGraph");
  if (layer.getAttribute("aria-pressed") === "true") layer.click();
  doc.getElementById("sortBeltBtn").click();
  assert(dialog.open && state.asteroidBelt.visible, "sorting the belt opens the graph and shows a hidden belt");
  await waitFor(() => dialog.classList.contains("landed"), "every asteroid reaches the graph");

  // The axis labels say where each distance is; the asteroids are drawn separately, on the GPU.
  const ticks = [...doc.querySelectorAll("#beltAxes .tick")].map((tick) => [parseFloat(tick.textContent), Number(tick.getAttribute("x"))]);
  const [[a0, x0], [a1, x1]] = [ticks[0], ticks.at(-1)];
  const { countAt } = stackAsteroids(asteroids);
  const tallest = asteroids.reduce((best, { a }) => countAt(a) > countAt(best) ? a : best, asteroids[0].a);
  let litAt;
  const { render } = state.renderer;
  state.renderer.render = function (scene, camera) {
    render.call(state.renderer, scene, camera);
    if (scene !== state.scene) return;
    const { domElement: canvas } = state.renderer;
    const copy = doc.createElement("canvas");
    copy.width = canvas.width; copy.height = canvas.height;
    const context = copy.getContext("2d");
    context.drawImage(canvas, 0, 0);
    litAt = (a) => {
      const x = Math.round((x0 + (a - a0) / (a1 - a0) * (x1 - x0)) / canvas.clientWidth * canvas.width);
      const { data } = context.getImageData(x - 1, 0, 3, canvas.height);
      return data.filter((value, i) => i % 4 === 0 && value > 90).length;
    };
  };
  try { await nextDraw(() => state.controls.dispatchEvent({ type: "change" })); }
  finally { state.renderer.render = render; }
  const [bar, gap] = [litAt(tallest), litAt(3.29)];
  assert(bar > 200 && gap < 0.05 * bar, `asteroids stack up beside an empty 2:1 gap (${bar} and ${gap} lit pixels)`);

  dialog.querySelector("form button").click();
  await waitFor(() => !state.asteroidBelt.visible, "closing the graph sends them home and hides the belt again");
  assert(!doc.body.classList.contains("belt-graph"), "the page returns after the graph");
  layer.click();
}

// Call from the overview, after Earth and the Moon have each been inspected once.
export async function checkCloseUpMaps(win, { assert, waitFor, nextDraw, ui, state, body }) {
  const THREE = await win.eval('import("three")');
  const { visibleSunShare } = await win.eval('import("/Solar-System/src/rendering/sun.js")');
  const { renderer, camera, controls, scene } = state;
  const mesh = body.userData.planetMesh;
  const kept = renderer.info.memory.textures;
  ui.selectObject(body);
  await waitFor(() => !state.frameRequested && mesh.material.map.userData.maxSize >= 4096 &&
    renderer.info.memory.textures === kept + 1 + mesh.userData.detailMaps.length, "every close-up map finishes loading");

  // Reads the middle of the globe, so the bright air at its edge does not count.
  const gl = renderer.getContext();
  const look = async (side) => {
    const center = body.getWorldPosition(new THREE.Vector3());
    const radius = mesh.geometry.parameters.radius * mesh.getWorldScale(new THREE.Vector3()).x;
    await nextDraw(() => {
      camera.position.copy(center).addScaledVector(center.clone().normalize(), -side * 5 * radius);
      controls.target.copy(center);
      controls.update();
    });
    renderer.render(scene, camera);
    const half = Math.floor(0.2 * gl.drawingBufferHeight / 5 / Math.tan(camera.fov * Math.PI / 360));
    const pixels = new win.Uint8Array(16 * half * half);
    gl.readPixels((gl.drawingBufferWidth >> 1) - half, (gl.drawingBufferHeight >> 1) - half, 2 * half, 2 * half,
      gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let sum = 0, brightest = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const level = (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3;
      sum += level; brightest = Math.max(brightest, level);
    }
    return { mean: sum / (pixels.length / 4), brightest };
  };
  const day = await look(1), night = await look(-1);
  const seen = `day ${day.mean.toFixed(0)}, night ${night.mean.toFixed(0)}, brightest at night ${night.brightest.toFixed(0)}`;
  assert(day.mean > 40 && night.mean < 0.3 * day.mean, `Earth is bright by day and dark by night (${seen})`);
  assert(night.brightest > 4 * night.mean, `city lights show on Earth's night side (${seen})`);

  win.document.getElementById("wholeSystemBtn").click();
  await waitFor(() => renderer.info.memory.textures === kept, "leaving a planet frees its close-up maps");
  assert(mesh.material.map.userData.maxSize === 1024, "a planet returns to its small map after a close view");

  const eye = new THREE.Vector3(100, 0, 0);
  const share = (x, z, radius) => visibleSunShare(eye, 5, [{ position: new THREE.Vector3(x, 0, z), radius }]);
  assert(share(50, 0, 5) === 0 && share(50, 20, 5) === 1 && share(150, 0, 5) === 1,
    "only a planet in front of the Sun hides its glare");
  const edge = share(50, 5, 5);
  assert(edge > 0 && edge < 1 && share(50, 0, 0.5) > 0.9, "a partly covered Sun keeps part of its glare");
}

export async function checkMoonSpeeds(win, { assert, wait, waitFor, nextDraw, app, playback, state, config }) {
  const { advanceMoonClocks, resetMoonClocks, updateRotations } = await win.eval('import("/Solar-System/src/simulation/bodyUpdates.js")');
  const angle = (moon) => moon.userData.currentMeanAnomaly;
  const turned = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
  const start = app.getSimulatedDays(), seconds = 1 / 60;
  const atDate = (days) => { resetMoonClocks(state.planets); updateRotations(state.planets, days); return state.moons.map(angle); };
  const topSpeed = config.MAX_SIMULATION_SPEED * config.DAYS_PER_SIM_SECOND_AT_1X;

  for (const daysPerSecond of [1 / 24, config.DAYS_PER_SIM_SECOND_AT_1X, topSpeed, -topSpeed]) {
    let previous = atDate(start), days = start;
    const total = previous.map(() => 0);
    let quickest = 0;
    for (let frame = 0; frame < 120; frame++) {
      days += daysPerSecond * seconds;
      advanceMoonClocks(state.planets, daysPerSecond * seconds, seconds);
      updateRotations(state.planets, days);
      const now = state.moons.map(angle);
      now.forEach((value, i) => {
        const step = turned(previous[i], value);
        total[i] += step;
        quickest = Math.max(quickest, Math.abs(step) / (2 * Math.PI * seconds));
      });
      previous = now;
    }
    const rate = `${daysPerSecond.toFixed(2)} days/s`;
    assert(quickest < 1.001 / config.MIN_MOON_LAP_SECONDS, `no moon laps in under ${config.MIN_MOON_LAP_SECONDS} seconds at ${rate} (quickest ${(1 / quickest).toFixed(1)} s)`);
    const lap = (name) => { const i = state.moons.findIndex((moon) => moon.userData.name === name); return total[i] * state.moons[i].userData.config.orbitalPeriod; };
    assert(Math.abs(lap("Io") / lap("Callisto") - 1) < 1e-3, `Jupiter's moons keep their real relative pace at ${rate}`);
    const kept = state.moons.map(angle), exact = atDate(days);
    const onDate = (i) => Math.abs(turned(kept[i], exact[i])) < 1e-6;
    const moon = state.moons.findIndex((body) => body.userData.name === "Moon");
    if (Math.abs(daysPerSecond) < 0.05) assert(kept.every((_, i) => onDate(i)), "every moon keeps to the date when time runs slowly");
    else if (daysPerSecond < topSpeed && daysPerSecond > 0) assert(onDate(moon), "Earth's Moon keeps to the date at the starting rate");
  }
  await nextDraw(() => app.seekToDays(start + 0.5));

  playback.applySimulationSpeed(config.MAX_SIMULATION_SPEED);
  await wait(500);
  playback.applySimulationSpeed(0);
  assert(state.moons.some((moon) => moon.userData.lag !== 0), "moons fall behind the date at the top rate");
  await waitFor(() => state.moons.every((moon) => moon.userData.lag === 0), "moons return to the date after a pause");
  const settled = state.moons.map(angle), exact = atDate(app.getSimulatedDays());
  assert(settled.every((value, i) => Math.abs(turned(value, exact[i])) < 1e-9), "after a pause every moon is where its date puts it");
  await nextDraw(() => app.seekToDays(start));
}

export async function checkCometRide(win, { assert, waitFor, nextDraw, state, playback }) {
  const doc = win.document;
  const THREE = await win.eval('import("three")');
  const before = { days: state.simulatedDays, speed: playback.getResumeSpeed(), camera: state.camera.position.clone() };
  win.__solarSystemLearningTools.api.openCommandPalette("halley");
  doc.querySelector(".learning-tools-result").click();
  const comet = state.flightPath.craft, tails = state.scene.getObjectByName("CometTails");
  await waitFor(() => state.simulationSpeed > 50, "the ride skims the quiet years far from the Sun");
  assert(!tails.visible && !state.followTarget, "the comet starts bare, with its whole path in view");

  const shown = (name) => state.planets.find((planet) => planet.userData.name === name).visible;
  await waitFor(() => !shown("Mercury") && !shown("Earth"), "planets that lap several times a second are hidden");
  assert(shown("Jupiter") && shown("Neptune"), "planets slow enough to follow stay in view");
  const spots = new Map();
  let jumps = 0;
  for (let frame = 0; frame < 60; frame++) {
    await new Promise((resolve) => win.requestAnimationFrame(resolve));
    for (const label of doc.querySelectorAll(".planet-label")) {
      if (label.style.display === "none") { spots.delete(label); continue; }
      const { left, top } = label.getBoundingClientRect(), last = spots.get(label);
      if (last && Math.hypot(left - last.left, top - last.top) > 30) jumps++;
      spots.set(label, { left, top });
    }
  }
  assert(jumps < 15, `labels hold still while the years fly by (${jumps} jumps in 60 frames)`);
  playback.applySimulationSpeed(0);
  await waitFor(() => state.planets.every((planet) => planet.visible), "pausing brings every planet back");
  doc.getElementById("togglePlaybackBtn").click();

  const slider = doc.getElementById("flightProgress");
  // Close enough that the ride itself soon brings the comet to life.
  while (parseFloat(doc.getElementById("flightDistance").textContent) > 5.4) {
    slider.value = String(slider.valueAsNumber + 0.5);
    slider.dispatchEvent(new win.Event("input", { bubbles: true }));
  }
  await waitFor(() => state.followTarget === comet, "the camera joins the comet after a look at its path");
  const onScreen = (position) => { const at = position.clone().project(state.camera); return Math.abs(at.x) < 1 && Math.abs(at.y) < 1 && at.z < 1; };
  const away = () => state.camera.position.distanceTo(comet.position);
  await waitFor(() => !state.frameRequested, "the camera arrives behind the comet");
  assert(onScreen(comet.position) && onScreen(new THREE.Vector3()), "the ride looks past the nucleus toward the Sun");
  assert(away() < 10, `the ride starts close to the nucleus (${away().toFixed(1)} units)`);
  await waitFor(() => tails.visible, "its tails appear on the way in");

  const stops = [...doc.querySelectorAll("#flightStops button")];
  stops.find((button) => button.textContent === "Skims Venus").click();
  const venus = state.planets.find((planet) => planet.userData.name === "Venus");
  const miss = comet.position.distanceTo(venus.position) / 100;
  assert(Math.abs(miss - 0.055) < 0.005, `the comet passes Venus at JPL's distance (${miss.toFixed(4)} AU)`);

  stops.find((button) => button.textContent === "Rounds the Sun").click();
  await waitFor(() => !state.frameRequested, "the camera frames the comet beside the Sun");
  assert(onScreen(comet.position) && onScreen(new THREE.Vector3()) && away() > 100, "the camera backs away to take in the tails and the Sun");
  const watching = away();
  await nextDraw(() => { state.camera.position.sub(comet.position).multiplyScalar(1.5).add(comet.position); state.controls.dispatchEvent({ type: "change" }); });
  await nextDraw(() => state.controls.dispatchEvent({ type: "change" }));
  assert(Math.abs(away() / watching - 1.5) < 0.01, "the ride keeps the zoom its viewer chose");
  // The gas tail is placed on the GPU. It must point away from the Sun, and only that way.
  const outward = comet.position.clone().normalize();
  const beside = [1, -1].map((way) => comet.position.clone().addScaledVector(outward, way * 22));
  const gas = tails.getObjectByName("CometGas"), dust = tails.getObjectByName("CometDust");
  dust.visible = false;
  const look = async (visible) => {
    gas.visible = visible;
    let blue;
    const { render } = state.renderer;
    state.renderer.render = function (scene, camera) {
      render.call(state.renderer, scene, camera);
      if (scene !== state.scene) return;
      const { domElement: canvas } = state.renderer;
      blue = beside.map((spot) => {
        const at = spot.clone().project(camera), size = 41;
        const copy = doc.createElement("canvas").getContext("2d");
        copy.drawImage(canvas, Math.round((at.x + 1) / 2 * canvas.width) - 20, Math.round((1 - at.y) / 2 * canvas.height) - 20, size, size, 0, 0, size, size);
        return Math.max(...copy.getImageData(0, 0, size, size).data.filter((_, i) => i % 4 === 2));
      });
    };
    try { await nextDraw(() => state.controls.dispatchEvent({ type: "change" })); }
    finally { state.renderer.render = render; }
    return blue;
  };
  const without = await look(false), withGas = await look(true);
  const [antisunward, sunward] = withGas.map((value, i) => value - without[i]);
  assert(antisunward > 40 && sunward < 10, `the gas tail points away from the Sun (${antisunward} brighter there, ${sunward} on the sunward side)`);

  doc.getElementById("flightClose").click();
  assert(!state.scene.getObjectByName("CometTails") && Math.abs(state.simulatedDays - before.days) < 1e-6 &&
    playback.getResumeSpeed() === before.speed && state.camera.position.distanceTo(before.camera) < 1e-3,
    "closing the ride returns to the earlier date, speed and view");
}

export async function checkPluto(win, { assert, waitFor, nextDraw, app, state, config }) {
  const THREE = await win.eval('import("three")');
  const { advanceMoonClocks, resetMoonClocks, updateRotations } = await win.eval('import("/Solar-System/src/simulation/bodyUpdates.js")');
  const start = app.getSimulatedDays();
  const named = (name) => state.celestialBodies.filter((body) => body.userData.name === name);
  assert(named("Pluto").length === 1 && named("Charon").length === 1, "there is one Pluto and one Charon");
  const [pluto] = named("Pluto"), [charon] = named("Charon"), globe = pluto.userData.planetMesh;
  const world = (object) => object.getWorldPosition(new THREE.Vector3());
  const front = (mesh) => new THREE.Vector3(1, 0, 0).applyQuaternion(mesh.getWorldQuaternion(new THREE.Quaternion()));

  // Charon's direction from Pluto in JPL Horizons, in ecliptic J2000 coordinates.
  const epochJD = pluto.userData.config.kepler.epochJD;
  for (const [jd, x, y, z] of [[2457218, -14385.916, -10726.269, 7879.686], [2463000, 277.018, 10583.23, 16487.817]]) {
    await nextDraw(() => app.seekToDays(jd - epochJD));
    const toCharon = world(charon).sub(world(pluto)).normalize();
    const miss = toCharon.angleTo(new THREE.Vector3(x, z, -y)) * 180 / Math.PI;
    assert(miss < 2, `Charon is where Horizons puts it at JD ${jd} (off by ${miss.toFixed(2)}°)`);
    assert(front(globe).angleTo(toCharon) < 1e-3 && front(charon).angleTo(toCharon.clone().negate()) < 1e-3,
      `Pluto and Charon face each other at JD ${jd}`);
  }

  resetMoonClocks(state.planets);
  let before = globe.rotation.y, turned = 0;
  for (let frame = 1; frame <= 60; frame++) {
    const played = config.DAYS_PER_SIM_SECOND_AT_1X / 60;
    advanceMoonClocks(state.planets, played, 1 / 60);
    updateRotations(state.planets, 2463000 - epochJD + frame * played);
    turned += Math.atan2(Math.sin(globe.rotation.y - before), Math.cos(globe.rotation.y - before));
    before = globe.rotation.y;
  }
  const lap = 2 * Math.PI / turned;
  assert(Math.abs(lap - config.MIN_LOCKED_PAIR_LAP_SECONDS) < 0.1, `Pluto turns slowly enough to see (${lap.toFixed(1)} s per turn at 1×)`);

  win.document.dispatchEvent(new win.KeyboardEvent("keydown", { key: "9", bubbles: true }));
  await waitFor(() => state.selectedObject === pluto, "9 selects Pluto");
  assert(win.document.getElementById("info-type-badge").textContent === "Dwarf planet", "Pluto's card calls it a dwarf planet");
  win.document.getElementById("wholeSystemBtn").click();
  await nextDraw(() => app.seekToDays(start));
}
