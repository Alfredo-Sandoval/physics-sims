# Gargantua Black Hole

Trace rays around a spinning black hole, change the observer's viewpoint
and compare two ways of shading the same accretion disk.

This folder is intentionally **web-only**: an older Python prototype was retired
so the browser demo is the single active implementation. Part of the
[physics-sims](../README.md) collection.

## Quick start

With npm and Vite, for live reload and a production build:

```bash
cd gargantua
npm install
npm run dev      # http://localhost:5173/
```

For a production bundle:

```bash
npm run build    # output in dist/
```

For the full collection, serve the repository root. This uses the bundled
Three.js import map and fonts and works without an internet connection.

```bash
cd ..
python3 -m http.server 8888
```

Open <http://localhost:8888/gargantua/>. The standalone Vite server only serves
this scene, so it omits the link to the collection.

### npm scripts

| Script            | What it does                              |
| ----------------- | ----------------------------------------- |
| `npm run dev`     | Vite dev server with live reload          |
| `npm run build`   | Production bundle into `dist/`            |
| `npm run preview` | Serve the built bundle locally            |
| `npm run check`   | Node smoke checks (`scripts/smoke.mjs`)   |
| `npm test`        | `check` followed by `build`               |

## Controls

Open the gear button to reveal the controls.

- Choose **Compare** to see the same camera and disk with uniform cinematic
  shading on the left and the temperature and redshift model on the right.
  Use **Guide** to locate the disk, shadow and narrow ring.
- Tap a pixel to inspect its projected light path, its endpoint and the
  number of geometric disk crossings. The path can continue behind gas
  that obscures the view. The orange circle marks the horizon scale.
- Try **Tilted**, **Skim** or **Ring** for off-center, film-style shots with a
  slow drift.
- Try **Orbit** or **Approach**. These guide the viewpoint through a series
  of local observer positions. Neither simulates a freely falling observer.
- Use **Tools** to [share or capture a view](../README.md#shared-controls).

### Sliders

Distances are in Schwarzschild radii (r<sub>s</sub>).

| Control | What it changes                                                       |
| ------- | --------------------------------------------------------------------- |
| Distance | Camera distance from the black hole                                   |
| Tilt     | Viewing inclination: 0° looks down the spin axis, 90° is edge-on      |
| Orbit   | Camera azimuth around the spin axis (turns the background sky)        |
| Roll    | Camera tilt, which slants the disk across the frame                   |
| Inner   | Inner disk radius; it cannot go inside the ISCO for the current spin  |
| Outer   | Outer disk radius                                                     |
| Spin    | Dimensionless Kerr spin, 0 to 0.998                                   |
| Shading | Blend from the film's look at 0 to temperature gradients and frequency shifts at 1 |
| Temp    | Peak disk temperature, which sets its blackbody color                 |
| FOV     | Field of view across the shorter dimension of each view        |
| Glow    | Veiling flare, the soft haze of IMAX lenses, plus a little tight bloom |
| Cinema  | 2.39:1 letterbox (screens at least as wide as tall), vignette, and film grain |

The cinematic preset uses a camera at 37.05 Schwarzschild radii and 86.56°
inclination, spin 0.6, and a uniform 4500 K disk. Its starting parameters draw
on [James et al. (2015)](https://doi.org/10.1088/0264-9381/32/6/065001).
**Film** resets the camera and disk. **Edge** and **Top** change inclination.
The readout shows the horizon, innermost stable circular orbit (ISCO),
render resolution and accumulated samples.

### Mouse, touch, and keyboard

- **Drag** (mouse or one finger) — orbit the camera and change inclination
- **Shift+drag** — move the hole within the frame
- **Scroll or pinch** — zoom
- **Space** — toggle disk motion
- **1** to **4** — Film, Tilted, Skim and Ring shots
- **R** — restore the cinematic preset
- **C** — toggle Cinema mode
- **H** — show or hide the HUD
- **Esc** — close the guide, probe or controls

While the disk is moving or the view is being dragged, the renderer drops its
resolution as far as needed to hold a steady frame rate. If fewer pixels save no
time, the display is setting the pace and full resolution returns. While the disk plays,
each jittered frame is blended into the previous ones, which anti-aliases it and
adds a little motion blur along the orbit. Once the view is still, it renders at
full resolution and averages 24 jittered samples, then idles. Disk strands finer
than a pixel fade to their average brightness, so zoomed-out and edge-on views
stay clean instead of breaking into speckle. Disk motion pauses automatically when the tab is
hidden, and starts paused when the system asks for reduced motion.

## What's inside

```text
gargantua/
├── index.html      # shell markup, HUD, and Three.js import map
├── main.mjs        # renderer bootstrap, app state, interaction wiring
├── kerr.mjs        # single-ray integrator and path diagram
├── resolution.mjs  # picks the ray-tracing resolution from frame times
├── shaders.mjs     # geodesic ray tracer and display shaders
├── styles.css      # HUD and loading-card styling
├── scripts/
│   └── smoke.mjs   # static smoke checks run by npm run check
└── package.json    # dependencies and dev/build scripts
```

## Model and limits

Both the fragment shader and the single-ray probe numerically integrate the
Kerr null geodesic equations in [Gralla and Lupsasca (2020)](https://arxiv.org/abs/1910.12881).
The camera samples a zero-angular-momentum observer's local sky. Using inverse
radius and a rotating angular basis lets the integrator cross turning points
without guessing when to reverse the sign of a square root. This replaces
the previous spin correction fitted to equatorial orbits.

The shader takes up to 640 Runge–Kutta steps. The probe uses smaller steps,
tracks the radial invariant and reports a step limit for unresolved paths.
Inward rays below the innermost photon orbit are classified as captured
before reaching the coordinate singularity at the horizon. Highly wound
paths near the shadow boundary can exhaust the step budget. The projected
path is cropped around the hole and uses the center of the chosen pixel.
The shader also jitters samples for antialiasing and stops when the disk
blocks almost all remaining light.

At Shading 0 the disk is graded to resemble the film: a cream-white core,
peach strands and dim orange-brown outer wisps under a cool gray haze. That
grade, the ragged outer edge and the procedural stars are artistic choices,
not outputs of the model. Lens flare is added in linear light before the tone
curve, and each Compare view has its own, so neither brightens the other.

The thin disk uses circular prograde emitters, procedural strands, a
simplified zero-torque temperature profile and a blackbody color approximation.
The physical shading setting includes Doppler and gravitational frequency
shifts. Opacity, exposure, bloom, grain and temperature are illustrative.
The rendering does not solve radiative transfer through a plasma.

Run `node tests/kerr.test.mjs` from the repository root to check the CPU
probe against both equatorial capture boundaries at three spins, including
0.998, and test near-polar views and disk crossings.
