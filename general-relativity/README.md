# Spacetime Curvature

Launch two masses and watch their motion around a common center of mass.
The surface beneath them is a drawing of their combined gravitational wells.
It has no influence on the motion.

Serve the [repository root](../README.md#quick-start) with
`python3 -m http.server 8888` and open <http://localhost:8888/general-relativity/>.
The runtime dependencies are local.

## Experiments

- Start with **Circular**. Increase the primary mass during the orbit. The
  current position and velocity are preserved as the acceleration changes.
- Compare **Ellipse** and **Escape**. Try different launch speeds at the
  same radius. The readout gives the relative separation, speed and elapsed time.
- Choose **Binary**. The two equal masses trace opposite paths around the center.
- Pick **Precession** and let the closest approach move around the center.
  Switch to **Newtonian** to relaunch with the same initial conditions.
- Select **Inspiral** to watch a circular binary shrink. The ripples are a
  visual illustration. The run ends at the close-encounter cutoff.

Drag either body to set a new separation and launch angle in Newtonian or
1PN mode. Adjusting the launch speed or radius also starts a new trajectory.
Drag empty space to rotate, right-drag to pan and scroll to zoom.
**Reset view** moves the camera. **Relaunch** starts from the launch settings.
Use **Space** for playback, **W** for the grid, **H** for controls and
**Esc** to close them. **Sheet falloff**, **Surface** and **Grid** affect
only the drawing. **Tools** provides the [shared controls](../README.md#shared-controls).

## Model and limits

`orbit.mjs` advances relative position and velocity in dimensionless units
with G = 16 and c = 58. A fixed 1/120 time step keeps the result independent
of how frequently the display redraws. Each frame contributes at most 0.1
seconds of wall time before scaling, so a slow device can fall behind.
The two positions are reconstructed about the barycenter. Prescribing a
circular path would prevent the orbit from responding to changes in mass.

- Newtonian and first post-Newtonian (1PN) motion use fourth-order Runge–Kutta.
  The conservative 1PN acceleration follows the two-body expansion reviewed
  by [Will (2014)](https://link.springer.com/article/10.12942/lrr-2014-4).
  Large velocities and small radii can exceed the weak-field regime.
- Inspiral uses the leading circular [quadrupole energy loss](https://arxiv.org/abs/gr-qc/9402014).
  It advances the fourth power of the separation, with decay accelerated
  tenfold for visibility. The speed readout here is the circular tangential speed.
  This separate approximation omits the merger and ringdown.
- All runs stop beyond 105 units or below 5 units. Relativistic modes also
  stop below 6 G M / c² for total mass M. These are display cutoffs.
- `field.mjs` draws a softened inverse-power surface with shader grid lines.
  Its height and ripples are illustrative. The program does not solve the
  Einstein field equations or compute a gravitational waveform.

`main.mjs` owns the scene and render loop. Pausing lets the camera settle
and rendering sleep until input, a resize or capture requests a frame.
Run `node tests/orbit.test.mjs` from the repository root to exercise the dynamics.
