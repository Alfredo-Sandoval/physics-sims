# Solar System Simulation

An interactive 3D Solar System with approximate orbital mechanics,
texture-mapped bodies, asteroid and Kuiper belts, and educational controls.

Part of the [physics-sims](../README.md) collection.

## Run it

Serve the repository root over HTTP so the app can load its modules, JSON and textures.

```bash
cd physics-sims
python3 -m http.server 8888
```

Open <http://localhost:8888/Solar-System/>. The dependencies are bundled.

## Features

- **Planets and moons** — texture-mapped bodies, with atmospheres and cloud
  layers where configured
- **Orbital motion** — the timeline identifies whether the planets use
  interpolated JPL Horizons samples or the two-body Kepler approximation.
  Moon orbits and surface rotations are illustrative.
- **Asteroid and Kuiper belts** — rendered as point fields, with a worker
  handling the heavy position updates
- **Time navigation** — jump immediately to a UTC date, step by one day, return
  to today, or reverse playback; date changes preserve pause/play state
- **Scale modes** — *Enhanced Visibility* enlarges bodies independently;
  *Planets to Scale* keeps planets and moons at true relative sizes (Jupiter at
  13.4 units, Earth 1.2, the Moon 0.33); the Sun, which would be about 130 units,
  keeps its Enhanced size and is marked not to scale. Orbital spacing still uses a
  separate scale.
- **Focus mode** — dim the rest of the scene to highlight a selected body
- **Information panel** — collapse the card without losing tracking, or open
  Measurements and facts for physical properties and observations
- **Toggleable labels** — planet and moon labels for spatial navigation
- **Quiet overview** — a sparse, dim starfield, compact controls, neutral labels
  with selection emphasis, and moon paths shown only for the selected system
- **Repeatable time** — planet positions, moon phases, and spins derive from
  the date; illustrative moon phases and belt layouts are seeded consistently
- **Readable surface rotation** — fixed poles with illustrative surface spin:
  Earth turns about once every 20 seconds at 1×, and Mercury and Venus once
  per minute. Moon rotation remains tied to its orbital clock.
- **Inspection lighting** — a sunlit approach, soft fill, atmospheric rims
  and approximate ring shadows help show surface shape and depth
- **Adaptive detail** — distant bodies use simpler geometry; close inspection
  uses finer geometry and up to 2048px textures when the source supports it
- **Idle rendering** — paused scenes redraw for changes, then stop drawing

## Controls

- **Left-click and drag** — rotate the camera
- **Right-click and drag** — pan
- **Mouse wheel** — zoom in/out
- **Click a body or its label** — select it, open details, and frame it once;
  subsequent orbit, zoom, and pan gestures preserve your viewing offset while
  tracking the moving body. Dragging does not select a body.
- **Find** — search the Sun, planets and all modeled moons by name. Use the
  arrow keys and Enter to choose a result. View also offers dropdowns.
- **View moons** — frame the parent and its moons together with labels and paths
- **Speed slider** — adjust simulation speed beside the playback controls
- **Forward / Reverse** — change time direction, including while paused
- **Timeline date** — open the date picker to jump to noon UTC, step one
  day, return to today or reset speed to 1×
- **Back to previous view** — restore the prior body, camera position, and tracking
- **Follow** — resume tracking with the current pan and zoom if the body is
  visible. An offscreen target is framed again. Reduced motion skips the flight.
- **View** — toggle orbit lines, asteroid belt, labels, scale mode,
  focus mode, shadows, and orbital planes
- **Inner system / Whole system** — return to the inner planets or fit all eight
  planetary orbits in view
- **Top-Down (Ecliptic)** — look from ecliptic north (prograde = CCW)
- **Keyboard** — Space pauses/resumes; + and − change speed without changing
  direction or unpausing; 0–8 selects a body; Esc deselects; R restores the
  inner view; O, L, and M toggle orbits, planet labels, and moon labels; S and V
  switch scale and focus modes; F toggles fullscreen; ? or H lists shortcuts;
  / or Ctrl/Cmd+K searches bodies. Shortcuts work after clicking a button;
  only text fields and dropdowns keep keys to themselves

## Explore

**Learn** starts a seven-stop guided tour through the inner planets, Earth
and Moon, Mars and the asteroid belt, Jupiter's moons, Saturn, the outer
planets and a size comparison. Leaving the tour restores the initial layers.

**Compare diameters** uses one scale for each group of bodies. **Measure
diameters** lets you choose any two catalog bodies. The 3D scene retains
its own display scale.

**Distance between worlds** measures the 3D separation of the selected
centers in AU. It samples both positions at the same instant using the
scene's planet solver, starting when the experiment opens. The slider
advances this separate measurement clock up to 365 days. The overhead
diagram projects the positions onto the ecliptic.

**Mean orbital speeds** compares catalog averages. **Earth’s tilt and
seasons** moves through orbital angles from the March equinox and shows
the latitude where the Sun is overhead for the catalog axial tilt.

**Sky events** uses [NASA’s January sky guide](https://science.nasa.gov/solar-system/skywatching/whats-up-january-2026-skywatching-tips-from-nasa/)
and [2026 eclipse list](https://eclipse.gsfc.nasa.gov/OH/OH2026.html).
Drag the Moon through each schematic eclipse to explore alignment.
The date button pauses at noon
UTC on the listed day. It does not compute eclipse contacts or local visibility.

**Spacecraft paths** uses a separate Sun-centered plan view to preserve a
uniform distance scale. The time slider moves between recorded samples
independently of the main simulation clock. The arcs connect samples and
do not resolve individual maneuvers. Apollo 11 has a separate schematic
Earth-to-Moon path with a progress slider and no measured positions.

The three sampled paths in `data/flights.js` come from the
[JPL Horizons API](https://ssd-api.jpl.nasa.gov/doc/horizons.html).
Each row contains Julian day (TDB) and geometric x, y, z in J2000 ecliptic AU,
rounded to eight decimal places. The display projects x and y and reports
the full three-dimensional distance. Queries used `CENTER='500@10'`,
`EPHEM_TYPE=VECTORS`, `VEC_TABLE=1`, `OUT_UNITS=AU-D` and `CSV_FORMAT=YES`.

| Spacecraft | Horizons ID | First sample | Last sample | Interval |
| --- | --- | --- | --- | --- |
| Voyager 2 | -32 | 1977-08-22 | 1990-01-01 | 15 days |
| Cassini | -82 | 1997-10-16 | 2004-06-29 | 8 days |
| New Horizons | -98 | 2006-01-20 | 2018-12-28 | 15 days |

**Tools** provides the [shared controls](../README.md#shared-controls). A link
stores the camera, target, date, tracking, moon system view, layers, scale,
focus and playback rate. Older links use the initial layer settings.
Resume to continue at the saved rate.

## Technical details

- Built with Three.js (local import map under `../shared/`)
- Modular runtime split across focused ES modules (see below)
- Planet and moon data live in `data/solar-system.json`, with lightweight
  annotations for placeholder texture reuse
- Worker and main-thread planet updates use the same orbital solver
- Earth's Moon uses mean elements at the simulation epoch with Sun-driven node
  and perigee rates, so its phase matches the date to within a day; other moon
  phases are illustrative, and their J2 precession uses physical radii
  independently of the display scale
- Orbit and belt updates use separate Web Workers under `src/simulation/workers/`
- Coordinate frame: J2000 ecliptic with +Y as north; prograde orbits appear
  counterclockwise when viewed from +Y
- Planet poles use IAU pole directions, so seasons fall on the right dates;
  rings and equatorial moon orbits follow each planet's equator
- Earth's fallback orbit outside the sampled window uses Earth–Moon barycenter
  mean elements, so it joins the Horizons samples without a visible jump

## Project structure

```text
Solar-System/
├── index.html              # markup, import map, file:// help
├── data/solar-system.json  # planet and moon catalog
├── textures/               # body texture assets (originals)
│   └── 1024/               # generated 1024 px WebP copies loaded by default
├── src/
│   ├── app/                # entry.js, startup/cleanup, one render loop
│   ├── core/               # shared state, configuration, events, viewport
│   ├── simulation/         # catalog loading, orbital math, body updates
│   │   └── workers/        # orbit and belt worker entry points
│   ├── rendering/          # scene, bodies, materials, textures, quality
│   │   └── belts/          # asteroid, Kuiper, and Trojan rendering
│   ├── navigation/         # pointer, keyboard, camera tracking
│   └── ui/                 # controls, labels, body details, telemetry, CSS
└── scripts/
    ├── smoke.mjs           # data, asset, and module-boundary checks
    └── build_textures.py   # regenerates textures/1024/ and textureSizes.js
```

`src/app/entry.js` starts the application. `application.js` owns setup and cleanup;
`renderLoop.js` coordinates each frame. Simulation modules do not import UI or
rendering modules. Keep feature-specific behavior with its owner instead of
adding to a shared utility file. All paths work directly over HTTP; no build step.

Bodies load 1024 px WebP copies of their textures, and close inspection fetches
the 2048 px original. After adding or replacing a texture, `git add` it and run
`uv run --with pillow Solar-System/scripts/build_textures.py` from the repo root;
`npm test` fails with that instruction when a copy is missing or stale.

## Tests

Run `npm test` inside `Solar-System/` for data, assets, module paths,
dependency-cycle checks, and position comparisons against the bundled Horizons
samples across all eight planets.

A browser smoke test for this app lives in the repo's [tests/](../tests/)
directory. Serve the repo root and open
<http://localhost:8888/tests/index.test.html>; it boots the app in an iframe and
checks rendering, labels, navigation, relative sizes, camera tracking, readouts,
desktop/mobile layout, worker agreement, repeatable date changes, reverse time,
Back/Follow navigation, adaptive detail, idle drawing, and cleanup/restart.
Regression checks cover fixed spin axes, readable rotation, direct worker
comparison against Horizons, labels outside the globe, keyboard access, and
drawer resizing. Additional checks cover global moon search, time input,
offscreen tracking, tour layer restoration and compact body cards.

From the repository root, run `python3.12 tests/test_ephemeris_properties.py`
with Hypothesis installed (or `uv run --python 3.12 --with hypothesis
tests/test_ephemeris_properties.py`). These generated JSON tests exercise the
JavaScript parser's sample round trip and rejection of missing coordinates.

## Display policy

Planet poles remain fixed while surfaces turn around their local axes. Surface
spin is illustrative: physical periods are slowed 120× relative to orbital
time, with a maximum displayed period of 60 seconds at 1×. A uniform slowdown
without that limit was rejected because Mercury and Venus appeared stationary
for normal viewing sessions. Increasing the entire simulation speed was also
rejected because it makes orbital navigation harder. Date seeking and reverse
playback apply to the same deterministic surface clock.

Moons that would orbit in under 4 seconds at 1× (periods below about 24 days,
such as Io or Phobos) run on a compressed clock, P′ = Pmin·(P/Pmin)^0.2, so the
fastest takes about 1.7 seconds per orbit and inner moons still outpace outer
ones. Earth's Moon is slower than the threshold, so it stays on the real date.

Enhanced Visibility sizes planets as 4 × √(radius in Earth radii): Jupiter is
13.4 units, Saturn 12.3, Uranus 8.0, Earth 4.0, and Mercury 2.5. The Sun would be
42 units under the same rule and swallow Mercury's orbit, so it is capped at 19.1,
still the largest body. Planets to Scale mode keeps that Sun size.

The ruler measures a plane through the camera's orbit pivot. It uses the
orbital scale in AU for wide views and the tracked body's scale in kilometers
for close views. The moon system view hides the ruler because the displayed
orbits and body sizes have different magnifications.

The Sun sets the day side. A shallow light falloff keeps the outer planets
visible, and a soft inspection light reveals detail on the night side.
The WebGL ring shadows and atmospheric rims are illustrative. The renderer
does not calculate physical irradiance or eclipse contacts.

## Future improvements

- Realistic-distance toggle (true orbital spacing, not just body sizes)
- Additional moons for the outer planets
- Comet trajectories and spacecraft tracks in the main 3D view

## Credits

- Texture assets are included in the repo; some moon entries intentionally reuse
  placeholder textures until exact assets are added
- Earth's Moon texture is the LRO LROC color mosaic from the NASA SVS CGI Moon
  Kit (public domain)
- Named asteroid orbits use JPL Small-Body Database elements
- The sky is NASA SVS Deep Star Maps 2020 (public domain), oriented to the J2000
  sky and toned toward naked-eye brightness: faint colour, a dim grey Milky Way
- [Three.js](https://threejs.org/) for the rendering engine
- Developed by Alif

## License

See the repository [LICENSE](../LICENSE) for details.
