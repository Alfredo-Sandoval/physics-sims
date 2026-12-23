# Solar System Simulation

An interactive 3D Solar System with approximate orbital mechanics,
texture-mapped bodies, asteroid and Kuiper belts, and educational controls.

Part of the [physics-sims](../README.md) collection.

## Run it

Serve the repository root over HTTP so the app can load its modules, JSON and textures.

```bash
cd physics-sims
python3 serve.py
```

Open <http://localhost:8888/Solar-System/>. The dependencies are bundled.

## Features

- **Planets and moons** — texture-mapped bodies, with atmospheres and cloud
  layers where configured
- **Earth up close** — city lights on the night side, the Sun's glint on the oceans,
  cloud shadows, a blue rim and a warm band at sunrise and sunset
- **Real terrain** — measured heights make craters and canyons on the Moon, Mars, Mercury,
  Pluto and Charon catch the light near the line between day and night
- **Pluto and Charon** — a double world mapped by New Horizons, with Pluto's bright heart
  and blue haze. They always show each other the same face, in their real places for the date
- **Rings to scale** — Jupiter, Saturn, Uranus and Neptune each have their own rings at
  their real widths, and Saturn's shadow shows the gaps
- **Orbital motion** — the timeline identifies whether the planets use
  interpolated JPL Horizons samples or JPL's approximate mean elements.
  Moon orbits and surface rotations are illustrative.
- **Asteroid belt** — 10,874 real asteroids on their own JPL orbits, each a dot of
  constant screen size; the 500 largest become rocks up close. Ceres, Vesta, Pallas and
  Hygiea are labelled, searchable and followable like the planets
- **Belt graph** — sort the asteroids by average distance and watch them fly into a
  graph that shows the lanes Jupiter cleared (in View → Layers, or Explore)
- **Kuiper belt** — illustrative rocks on seeded orbits
- **Time navigation** — jump immediately to a UTC date, step by one day, return
  to today, or reverse playback; date changes preserve pause/play state
- **Scale modes** — *Enhanced Visibility* enlarges bodies independently;
  *Planets to Scale* keeps planets and moons at true relative sizes (Jupiter at
  13.4 units, Earth 1.2, the Moon 0.33); the Sun, which would be about 130 units,
  keeps its Enhanced size and is marked not to scale. Orbital spacing still uses a
  separate scale.
- **Spacecraft in 3D** — fly the recorded Voyager 2, Cassini and New Horizons
  paths among the moving planets, follow the craft, or jump to a flyby
- **Halley's Comet** — ride behind its tumbling nucleus from beyond Neptune, past
  the Sun on 28 July 2061 and within 0.055 AU of Venus three weeks later. Its jets
  start as it nears the Sun, and its two tails are simulated from the path. Search
  for it, or choose it in Explore
- **Distant planets stay visible** — a dot of constant screen size takes over
  when a planet covers less than about three pixels
- **Focus mode** — dim the rest of the scene to highlight a selected body
- **Information panel** — collapse the card without losing tracking, or open
  Measurements and facts for physical properties and observations
- **Toggleable labels** — planet and moon labels for spatial navigation
- **Quiet overview** — a sparse, dim starfield, compact controls, neutral labels
  with selection emphasis, and moon paths shown only for the selected system
- **Repeatable time** — planet positions, moon phases, and spins derive from
  the date; illustrative moon phases and the Kuiper belt are seeded consistently
- **Readable surface rotation** — fixed poles with illustrative surface spin:
  Earth turns about once every 20 seconds at the starting rate, and Mercury
  and Venus once per minute. Moon rotation remains tied to its orbital clock.
- **Inspection lighting** — planets are approached from their sunlit side, and night
  sides go nearly black. The Sun dazzles until you select it, which shows its disk as
  if through a filter
- **Adaptive detail** — distant bodies use simpler geometry. Close inspection uses finer
  geometry and maps up to 8192 px wide, loaded only for the body you are looking at
- **Background image decoding** — textures decode off the main thread, so
  selecting a planet does not drop frames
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
- **Speed slider** — set the rate from one hour to one month per second. The
  scale is logarithmic, and moving it while paused sets the rate to resume at.
  Below one day per second, the timeline also shows the time of day
- **Forward / Reverse** — change time direction, including while paused
- **Timeline date** — open the date picker to jump to noon UTC, step one
  day, return to today or reset speed to one Earth year per minute
- **Back to previous view** — restore the prior body, camera position, and tracking
- **Follow** — resume tracking with the current pan and zoom if the body is
  visible. An offscreen target is framed again. Reduced motion skips the flight.
- **View** — toggle orbit lines, asteroid belt, labels, scale mode,
  focus mode, shadows, and orbital planes
- **Inner system / Whole system** — return to the inner planets or fit all eight
  planetary orbits in view
- **Top-Down (Ecliptic)** — look from ecliptic north (prograde = CCW)
- **Keyboard** — Space pauses/resumes; + and − change speed without changing
  direction or unpausing; 0–9 selects a body; Esc deselects; R restores the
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

**Spacecraft paths** opens with a Sun-centered plan view whose time slider
moves between recorded samples independently of the main simulation clock.
**Fly this path in 3D** then plays the mission in the main scene from the
chosen sample. The simulation date drives the craft and the planets together,
so each flyby happens beside its planet. Closing the card restores the earlier
date, speed and view.
Segments between samples are straight, so they do not
resolve individual maneuvers, and the speed shown is the average over one
segment. Orbits and paths share one AU scale, but planets are enlarged, so
flybys pass inside their drawn surfaces and the craft is drawn on top. Apollo 11 has a separate schematic
Earth-to-Moon path with a progress slider and no measured positions.

**Halley's Comet** rides JPL's predicted path from one far point of its orbit
(2023) to the next (2097). Playback speeds up in the empty outer Solar System and
slows near the Sun; moving the speed control takes over. Planets that would lap in
under about two seconds, and asteroids in under about four, are hidden until time
slows, and their orbit lines stay. The dust tail follows
24,000 grains, each released at the comet's position up to 110 days earlier and
pushed back by sunlight according to its size. The gas tail blows outward at
400 km/s. Both fade with the ice's sublimation rate, using the constants JPL lists
for Halley. Tail lengths share the orbits' AU scale; brightness, colors and the gas
tail's 0.75 AU length are illustrative. The nucleus keeps the 14.9 × 8.2 km
proportions Giotto measured, drawn far larger than life. Its real 2.2-day turn is
slowed to 16 seconds or more, and its craters and vents are invented. The camera
keeps the Sun in view and backs away as the tails grow; you can still zoom or turn it. Run
`scripts/build_comet.py` to fetch the path again.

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
stores the camera, target, date, tracking, moon system view, spacecraft path,
layers, scale, focus and playback rate. Older links use the initial layer settings.
Resume to continue at the saved rate.

## Technical details

- Built with Three.js (local import map under `../shared/`)
- Modular runtime split across focused ES modules (see below)
- Planet and moon data live in `data/solar-system.json`, with lightweight
  annotations for placeholder texture reuse
- Each frame places the planets, moons and belts for the date it draws, so nothing
  shakes against a camera that follows a moving planet. This costs about 0.2 ms
- Earth's Moon uses mean elements at the simulation epoch with Sun-driven node
  and perigee rates, so its phase matches the date to within a day; other moon
  phases are illustrative, and their J2 precession uses physical radii
  independently of the display scale
- The workers under `src/simulation/workers/` are no longer loaded by the app
- Coordinate frame: J2000 ecliptic with +Y as north; prograde orbits appear
  counterclockwise when viewed from +Y
- Planet poles use IAU pole directions, so seasons fall on the right dates;
  rings and equatorial moon orbits follow each planet's equator
- Outside the sampled window (April 2025 to April 2027), planets follow JPL's
  [approximate mean elements](https://ssd.jpl.nasa.gov/planets/approx_pos.html),
  which are fitted to 1800–2050. Orbit lines use the same elements. Dates outside
  that fit extrapolate them. The offset at each end of the samples fades out over
  240 days, so planets do not jump there

## Project structure

```text
Solar-System/
├── index.html              # markup, import map, file:// help
├── data/solar-system.json  # planet and moon catalog
├── data/asteroids.bin      # main-belt orbits, sizes and albedos
├── data/named-asteroids.js # facts for the four largest asteroids
├── data/comets.js          # Halley's path from JPL Horizons
├── textures/               # body texture assets (originals)
│   ├── 1024/               # generated 1024 px WebP copies loaded by default
│   ├── 4096/               # generated close-up copies of larger originals
│   └── detail/             # height, city-light and water maps for close views
├── src/
│   ├── app/                # entry.js, startup/cleanup, one render loop
│   ├── core/               # shared state, configuration, events, viewport
│   ├── simulation/         # catalog loading, orbital math, body updates
│   │   └── workers/        # earlier orbit and belt workers, unused
│   ├── rendering/          # scene, bodies, materials, textures, quality
│   │   └── belts/          # asteroid, Kuiper, and Trojan rendering
│   ├── navigation/         # pointer, keyboard, camera tracking
│   └── ui/                 # controls, labels, body details, telemetry, CSS
└── scripts/
    ├── smoke.mjs           # data, asset, and module-boundary checks
    ├── build_asteroids.py  # downloads data/asteroids.bin from JPL
    ├── build_planet_maps.py # draws the Venus and Neptune visible-light maps
    ├── build_surface_maps.py # builds the close-up maps from NASA and USGS data
    ├── build_pluto.py      # writes Pluto and Charon into the catalog from JPL Horizons
    └── build_textures.py   # regenerates textures/1024/, 4096/ and textureSizes.js
```

`src/app/entry.js` starts the application. `application.js` owns setup and cleanup;
`renderLoop.js` coordinates each frame. Simulation modules do not import UI or
rendering modules. Keep feature-specific behavior with its owner instead of
adding to a shared utility file. All paths work directly over HTTP; no build step.

Bodies load 1024 px WebP copies of their textures. Close inspection fetches a copy up to
4096 px wide plus any maps in `textures/detail/`, and the 8192 px original only when it
would look sharper on a computer with enough memory. `textureStream.js` copies them to the
graphics card a strip per frame, so a large map does not freeze the picture. After adding or replacing a texture, `git add` it and run
`uv run --with pillow Solar-System/scripts/build_textures.py` from the repo root;
`npm test` fails with that instruction when a copy is missing or stale.

## Tests

Run `npm test` inside `Solar-System/` for data, assets, module paths,
dependency-cycle checks, and position comparisons against the bundled Horizons
samples for the eight planets and Pluto.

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
time, with a maximum displayed period of 60 seconds at the starting rate. A uniform slowdown
without that limit was rejected because Mercury and Venus appeared stationary
for normal viewing sessions. Increasing the entire simulation speed was also
rejected because it makes orbital navigation harder. Date seeking and reverse
playback apply to the same deterministic surface clock. Slowing the simulation
slows this clock equally, so at one hour per second surfaces barely turn.

Moons orbit at their real rates until a planet's quickest moon would lap in under
4 seconds. Beyond that, all of that planet's moons slow down together, so Io still laps
twice for each lap of Europa. Slowing down or pausing brings each moon back to its place
for the date within about 3 seconds, and jumping to a date places it there at once.
Earth's Moon keeps to the date up to about 7 days per second, past the starting rate.

Pluto and Charon are locked to each other, so Pluto turns once per lap of Charon and its
spin is real rather than illustrative. When time runs fast the pair slows to one lap every
20 seconds. Pluto's axis is tipped 120°, so its north, and the top of the heart in
published pictures, points down here. The far south has never been photographed and is drawn
as a plain tone. Pluto's haze has its real height, but its brightness is illustrative, and
the maps' colors are toned down by eye from NASA's exaggerated ones. JPL's table of mean
elements no longer lists Pluto, so its row is one fixed ellipse fitted to Horizons for
1800–2110. It stays within 0.034 AU, and within 0.012 AU from 2000 to 2027. Charon keeps its true size next to Pluto in both scale modes.

Moon distances, in planet radii, are compressed outward from the edge of the
planet's rings, or from its surface: r′ = edge·(r/edge)^0.3. Moons keep their
order and stay outside the rings, but gaps between them are not to scale.

Enhanced Visibility sizes planets as 4 × √(radius in Earth radii): Jupiter is
13.4 units, Saturn 12.3, Uranus 8.0, Earth 4.0, and Mercury 2.5. The Sun would be
42 units under the same rule and swallow Mercury's orbit, so it is capped at 19.1,
still the largest body. Planets to Scale mode keeps that Sun size.

The asteroid belt holds every main-belt asteroid in JPL's database brighter than
absolute magnitude 13.5, most of them over 6 km across. Tan dots reflect at least 10% of
sunlight, as stony asteroids do; grey ones reflect less or have no measured albedo. The
500 largest turn into rocks up close, sized by the same rule as the planets in each scale
mode. Their shapes and spins are illustrative; Ceres, Vesta and Pallas have JPL's
measured proportions and spin poles under illustrative craters. Orbits ignore Jupiter's pull, so an
asteroid drifts from its true place over the years: Ceres is 0.02 AU off by 2035. The
graphics card solves the dots' orbits in a WebGL shader, so `?webgpu=1` shows only the rocks.

The ruler measures a plane through the camera's orbit pivot. It uses the
orbital scale in AU for wide views and the tracked body's scale in kilometers
for close views. The moon system view hides the ruler because the displayed
orbits and body sizes have different magnifications.

The Sun sets the day side. A shallow light falloff keeps the outer planets
visible, and a faint fill light keeps night sides from vanishing. In WebGL, the air
scatters sunlight along each line of sight, which gives the blue rim and the red band at
sunset. Some things are exaggerated or approximate:

- Air is drawn three to four times taller than it is, so its edge can be seen.
- Slopes are drawn two to three times steeper than measured.
- The clouds are one fixed picture, and their finest detail is generated.
- Mars's and Mercury's colors were adjusted by eye, because their source maps are not in
  natural color.
- Ring positions and widths are real; the faint rings are brighter than in life.

The Sun's disk darkens toward its edge as the real one does. Venus shows its
cloud tops instead of the radar map of its surface, and Neptune the pale blue of
[reprocessed Voyager 2 images](https://doi.org/10.1093/mnras/stad3761). The renderer
does not calculate physical irradiance or eclipse contacts.

## Future improvements

- Realistic-distance toggle (true orbital spacing, not just body sizes)
- Additional moons for the outer planets
- Comet trajectories and eclipse shadows in the main 3D view

## Credits

- Texture assets are included in the repo; some moon entries intentionally reuse
  placeholder textures until exact assets are added
- `scripts/build_surface_maps.py` lists the exact files behind the close-up maps. Earth is
  NASA Earth Observatory's Blue Marble and Black Marble; the Moon is the LRO LROC color
  mosaic from the NASA SVS CGI Moon Kit with LOLA heights; Mars is the USGS Viking color
  mosaic with MOLA heights; Mercury is the USGS MESSENGER mosaic and heights; Jupiter is
  NASA/JPL's Cassini map (PIA07782). Pluto and Charon are the USGS New Horizons mosaics and
  heights, with Pluto's color from NASA's map (PIA11707)
- `venus_clouds.webp` is drawn by `scripts/build_planet_maps.py`, which also recolors
  `neptune.jpg` into `neptune_natural.webp`. `venus.jpg` is no longer displayed
- Asteroid orbits, diameters and albedos come from the JPL Small-Body Database
- The sky is NASA SVS Deep Star Maps 2020 (public domain), oriented to the J2000
  sky and toned toward naked-eye brightness: faint colour, a dim grey Milky Way
- [Three.js](https://threejs.org/) for the rendering engine
- Developed by Alif

## License

See the repository [LICENSE](../LICENSE) for details.
