# physics-sims

Three interactive physics and astronomy simulations that run in the browser,
built on [Three.js](https://threejs.org/). Serve the folder, open the launcher
and pick a scene. The collection runs without a build step.

<table>
  <tr>
    <td align="center" width="33%">
      <a href="./Solar-System/"><img src="./previews/solar.webp" alt="Saturn with tilted rings and a small moon" /></a>
      <br /><b><a href="./Solar-System/">Solar System</a></b>
      <br /><sub>Explore planets, moons, sky events and spacecraft paths</sub>
    </td>
    <td align="center" width="33%">
      <a href="./general-relativity/"><img src="./previews/relativity.webp" alt="Two equal masses orbiting a common center on the blue grid" /></a>
      <br /><b><a href="./general-relativity/">Spacetime Curvature</a></b>
      <br /><sub>Two-body orbits, precession and inspiral</sub>
    </td>
    <td align="center" width="33%">
      <a href="./gargantua/"><img src="./previews/gargantua.webp" alt="A black hole's shadow ringed by a glowing accretion disk that lensing bends above and below it" /></a>
      <br /><b><a href="./gargantua/">Gargantua</a></b>
      <br /><sub>Trace light paths around a spinning black hole</sub>
    </td>
  </tr>
</table>

## Quick start

```bash
git clone https://github.com/Alfredo-Sandoval/physics-sims.git
cd physics-sims
python3 serve.py
```

Open <http://localhost:8888/> for the launcher. Each scene also has its own URL,
such as <http://localhost:8888/Solar-System/>.

Use a static HTTP server for the repository root. The scenes use ES modules,
import maps and `fetch`, which browsers can block on `file://` pages.

## Shared controls

- **‹ Sims** returns to the launcher when the collection is served together.
- **Tools → Copy view link** saves the camera, simulation time and main scene
  parameters in the URL. Links open paused. If the browser blocks clipboard
  access, copy the selected address. A localhost link needs the same local
  server address on the receiving machine.
- **Present** hides the interface. Press **Esc** to return. The exit button
  appears over the Tools area on hover or on touchscreens.
- **Save PNG** and **Record clip** capture the WebGL canvas without the HTML
  controls, labels and dialogs. Stop the clip to download it, or let it
  finish after 60 seconds. Video requires canvas capture and MediaRecorder.
  The browser chooses the recording format.

The static pages share local copies of Three.js r184 and the required
OrbitControls module, Anime.js 4.4.1 for the Solar System, and Latin font
files from Fontsource 5.3.1. Bundling these under `shared/` keeps the apps
usable without external requests or an npm install. The Vite build uses
the npm copy of Three.js. Keep the two copies at the same revision.
The licenses are alongside the files in `shared/vendor/` and `shared/fonts/`.

The scene owns its simulation state. The shared tools call scene actions
to restore validated fields. Links omit transient dialogs, labels, orbit
trail history and random scenery to keep their size bounded. No server-side
storage is needed.

## The simulations

### Solar System

The eight planets and Pluto, their major moons, the asteroid and Kuiper belts, and named
asteroids, placed by date. Fly between bodies, run time forward or backward,
or jump to any date.

**Try this**

- Press <kbd>1</kbd>–<kbd>8</kbd> to fly to a planet, then pick one of its moons
  from the second dropdown.
- Press <kbd>S</kbd> to switch from enhanced sizes to true relative scale and
  see how small the planets really are.
- Open **Explore** and compare Earth, Jupiter and the Sun at one scale.
  Choose a spacecraft and scrub through its journey or jump to a sky event.
- Press <kbd>?</kbd> for every shortcut, or <kbd>/</kbd> to search for a body.

**How real is it?** Planet positions come from bundled
[JPL Horizons](https://ssd.jpl.nasa.gov/horizons/) samples, with Keplerian
elements outside the sampled window. Planet poles use IAU directions, so the
seasons fall on the right dates, and Earth's Moon matches its real phase to
within a day. Some things are scaled for viewing: bodies are enlarged by
default, orbital spacing is compressed, surface rotation is slowed, and the
fastest moons run on a compressed clock. The
[display policy](./Solar-System/README.md#display-policy) explains each choice.

[Full controls and details →](./Solar-System/README.md)

### Spacetime Curvature

Start with **Circular**, increase the primary mass and watch the path change.
Drag either body to relaunch it. Compare **Ellipse** with **Precession**, or
try **Binary** and **Inspiral** with equal masses.

The simulation advances two-body trajectories in scaled units. Choose
Newtonian or first post-Newtonian dynamics, or an accelerated circular inspiral.
The deformable sheet and wave pattern are illustrations.

[Full controls and model limits →](./general-relativity/README.md)

### Gargantua

Click a pixel to inspect its light path around a spinning black hole.
Open the gear menu and try **Compare** to see how frequency shifts affect
the same disk. Choose **Orbit** or **Approach** to move the viewpoint.

The shader and probe integrate Kerr light paths numerically.
Disk emissivity, opacity and the simulated camera motion are illustrative.
A finite step limit bounds the work near the critical curve.

[Full controls and model limits →](./gargantua/README.md)

## Requirements

- A recent desktop or mobile browser with WebGL 2. The Solar System also
  offers experimental WebGPU through `?webgpu=1`.
- A local HTTP server or static hosting for the repository root.
- Node.js `^20.19` or `>=22.12`, only for the Gargantua dev server and the
  Node-based checks.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Blank page, with module or CORS errors in the console | The page was opened from disk. Serve the folder as in [Quick start](#quick-start). |
| Scene never finishes loading | Check the browser console and make sure the server includes the shared folder and Solar System textures. |
| Black canvas or a WebGL error | WebGL 2 is unavailable. Turn on hardware acceleration in your browser settings; `chrome://gpu` shows its status in Chrome. |
| `Address already in use` | Port 8888 is taken. Run `python3 serve.py 8000` and open that port instead. |

## Development

### Gargantua with Vite

Gargantua also runs as a small npm + Vite app, with live reload and a
production build:

```bash
cd gargantua
npm install
npm run dev      # http://localhost:5173/
npm run build    # production bundle in dist/
```

### Tests

There is no top-level `package.json`, so run each `npm` command inside its
project folder.

| Suite | Command | What it checks |
| --- | --- | --- |
| Solar System data | `cd Solar-System && npm test` | Data, assets, module boundaries, and positions against the Horizons samples for the eight planets and Pluto |
| Solar System in the browser | `uv run --python 3.12 --with playwright tests/run_browser_tests.py` | Boots the app in headless Chromium and checks rendering, labels, navigation, time controls, layout, and cleanup |
| Ephemeris parser | `uv run --python 3.12 --with hypothesis tests/test_ephemeris_properties.py` | Property-based tests of the JavaScript ephemeris parser |
| Dynamics | `node tests/orbit.test.mjs` | Two-body orbits, launch, precession, inspiral and pause |
| Kerr probe | `node tests/kerr.test.mjs` | Capture boundaries, radial invariant and disk crossings |
| Resolution scaling | `node tests/resolution.test.mjs` | Full sharpness on displays capped at 30 fps, and lower resolution on slow devices |
| View links | `uv run --python 3.12 --with hypothesis tests/test_view_properties.py` | Round trips and malformed inputs |
| All three scenes | `uv run --python 3.12 --with playwright tests/run_scene_tests.py` | Local loading, interaction, shader capture boundaries, Gargantua's film look and shots, view restoration, presentation, downloads and launcher |
| Gargantua | `cd gargantua && npm ci && npm test` | Smoke checks, then a production build |

The browser suite needs Chromium for Playwright once:
`uv run --python 3.12 --with playwright playwright install chromium`. To watch
it run instead, serve the repo root and open
<http://localhost:8888/tests/index.test.html>.

### Repo layout

```text
physics-sims/
├── index.html              # launcher page
├── launcher.css            # launcher styling
├── previews/               # WebP stills captured from the simulations
├── Solar-System/           # modular Solar System app (static)
├── general-relativity/     # spacetime curvature demo (static)
├── gargantua/              # black hole renderer (static, or npm + Vite)
├── shared/                 # scene tools, local libraries, fonts and licenses
└── tests/                  # browser, numerical and property tests
```

## Credits

- [Three.js](https://threejs.org/) for rendering
- Planet ephemerides from [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/);
  asteroid orbits from the JPL Small-Body Database
- Moon texture (LRO LROC mosaic) and the Deep Star Maps 2020 sky from
  [NASA's Scientific Visualization Studio](https://svs.gsfc.nasa.gov/) (public
  domain). Titan, Titania, Umbriel, and Triton reuse other moons' maps until
  full-globe textures are added.
- Gargantua's reference geometry from O. James, E. von Tunzelmann, P. Franklin
  & K. S. Thorne, "Gravitational lensing by spinning black holes in
  astrophysics, and in the movie _Interstellar_", _Class. Quantum Grav._ 32,
  065001 (2015)

## License

MIT for the project code. See [LICENSE](LICENSE) and the bundled third-party licenses.
