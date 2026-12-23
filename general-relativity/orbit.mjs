// Dimensionless teaching units. The surface height never enters the equations of motion.
export const G = 16;
export const C = 58;
export const step = 1 / 120;
export const scenarios = {
  Circular: [165, 18, 31, 1, "Newtonian"],
  Ellipse: [165, 18, 38, 0.76, "Newtonian"],
  Escape: [165, 18, 24, 1.49, "Newtonian"],
  Binary: [130, 130, 35, 1, "Newtonian"],
  Precession: [165, 18, 36, 0.76, "1PN"],
  Inspiral: [130, 130, 24, 1, "Waves"],
};
export const limits = {
  centralMass: [70,260], orbitingMass: [6,180], orbitRadius: [16,54], orbitSpeed: [0,30],
  timeScale: [0.2,2.5], falloff: [0.85,2.35],
};

export function initial(name = "Circular") {
  if (!Object.hasOwn(scenarios, name)) throw new RangeError("Unknown orbit preset");
  const [centralMass,orbitingMass,orbitRadius,ratio,mode] = scenarios[name];
  const orbitSpeed = ratio * Math.sqrt(G * (centralMass + orbitingMass) / orbitRadius);
  return { name, centralMass, orbitingMass, orbitRadius, orbitSpeed, mode, falloff: 1.42,
    timeScale: 1, playing: true, surface: true, grid: true, trails: true, hud: true,
    phase: 0, elapsed: 0, remainder: 0, status: "", trail: [], q: [orbitRadius,0,0,orbitSpeed] };
}

/** Relative position and velocity in the orbital plane. Harmonic-coordinate 1PN
 * correction as in Will (2014), doi:10.12942/lrr-2014-4, equations of motion. */
function derivative([x,z,vx,vz], mu, eta, pn) {
  const r = Math.hypot(x,z);
  const vr = (x*vx + z*vz) / r;
  const radial = pn ? ((4+2*eta)*mu/r - (1+3*eta)*(vx*vx+vz*vz) + 1.5*eta*vr*vr)/(C*C) : 0;
  const tangent = pn ? (4-2*eta)*vr/(C*C) : 0;
  const f = mu/(r*r);
  return [vx, vz, f*((radial-1)*x/r + tangent*vx), f*((radial-1)*z/r + tangent*vz)];
}

function integrate(s, mu, eta) {
  const acceleration = q => derivative(q, mu, eta, s.mode === "1PN");
  const advance = (k, h) => s.q.map((v,i) => v + k[i]*h);
  const a = acceleration(s.q);
  const b = acceleration(advance(a, step/2));
  const c = acceleration(advance(b, step/2));
  const d = acceleration(advance(c, step));
  return s.q.map((v,i) => v + step*(a[i]+2*b[i]+2*c[i]+d[i])/6);
}

// Circular quadrupole decay, dr/dt = -64 η (GM)^3 / (5 c^5 r^3).
// Compress the decay time by 10 for viewing, keeping the local orbital rate.
function inspiral(s, mu, eta) {
  const r = Math.hypot(s.q[0],s.q[1]);
  const next = Math.pow(Math.max(1,r**4 - 10*step*256*eta*mu**3/(5*C**5)),0.25);
  const speed = Math.sqrt(mu/next);
  s.phase += step*speed/next;
  const x = Math.cos(s.phase), z = Math.sin(s.phase);
  return [next*x, next*z, -speed*z, speed*x];
}

export function positions(s) {
  const [x,z] = s.q;
  const k = s.orbitingMass/(s.orbitingMass + s.centralMass);
  return [[-k*x,-k*z],[(1-k)*x,(1-k)*z]];
}

export function tick(s, seconds) {
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > 1) throw new RangeError("Invalid frame duration");
  if (!s.playing) return;
  const total = s.centralMass+s.orbitingMass;
  const mu = G*total, eta = s.centralMass*s.orbitingMass/total**2;
  s.remainder += seconds*s.timeScale;
  while (s.remainder >= step && s.playing) {
    s.q = s.mode === "Waves" ? inspiral(s,mu,eta) : integrate(s,mu,eta);
    s.elapsed += step;
    s.remainder -= step;
    const r = Math.hypot(s.q[0],s.q[1]);
    if (Math.round(s.elapsed/step) % 6 === 0) s.trail.push(positions(s));
    if (s.trail.length > 800) s.trail.shift();
    if (r < (s.mode === "Newtonian" ? 5 : Math.max(5,6*mu/C**2))) s.status = "Close encounter";
    if (r > 105) s.status = "Outside grid";
    if (s.status) s.playing = false;
  }
}

export function launch(s, angle = 0) {
  if (!Number.isFinite(angle)) throw new RangeError("Invalid launch angle");
  const a = Math.cos(angle), b = Math.sin(angle);
  s.q = [s.orbitRadius*a,s.orbitRadius*b,-s.orbitSpeed*b,s.orbitSpeed*a];
  s.phase = angle;
  s.elapsed = s.remainder = 0;
  s.status = "";
  s.trail = [];
}

export function change(s, key, value) {
  if (key === "mode") {
    if (!["Newtonian","1PN","Waves"].includes(value)) throw new RangeError("Unknown dynamics");
    if (value === "Waves") return choose(s,"Inspiral");
    s.mode = value;
    s.name = "Custom";
    return launch(s);
  }
  if (!Object.hasOwn(limits,key) || !Number.isFinite(value) ||
      value < limits[key][0] || value > limits[key][1]) throw new RangeError("Invalid " + key);
  if (s.mode === "Waves" && key === "orbitSpeed") throw new Error("Inspiral sets its circular speed");
  s[key] = value;
  if (key === "timeScale" || key === "falloff") return;
  s.name = "Custom";
  if (s.mode === "Waves") s.orbitSpeed = Math.sqrt(G*(s.centralMass+s.orbitingMass)/s.orbitRadius);
  if (key === "orbitSpeed" || key === "orbitRadius" || s.mode === "Waves") launch(s);
}

export function choose(s, name) {
  const { playing, hud, grid, surface, trails, timeScale, falloff } = s;
  Object.assign(s, initial(name), { playing, hud, grid, surface, trails, timeScale, falloff });
}

export function toggle(s, key) {
  if (!["playing","surface","grid","trails","hud"].includes(key)) throw new RangeError("Unknown toggle");
  if (key === "playing" && s.status) launch(s);
  s[key] = !s[key];
}

export function place(s, which, x, z) {
  if (![0,1].includes(which) || !Number.isFinite(x+z)) throw new RangeError("Invalid placement");
  const weight = (which ? s.centralMass : -s.orbitingMass)/(s.centralMass+s.orbitingMass);
  s.orbitRadius = Math.max(16,Math.min(54,Math.hypot(x,z)/Math.abs(weight)));
  if (s.mode === "Waves") s.orbitSpeed = Math.sqrt(G*(s.centralMass+s.orbitingMass)/s.orbitRadius);
  s.name = "Custom";
  launch(s, Math.atan2(z/weight,x/weight));
}

// The live orbit resumes from phase space. Historical trail samples are omitted
// from links to keep their size independent of the duration of a run.
export function restoreOrbit(s, orbit) {
  const radius = Math.hypot(orbit.q[0],orbit.q[1]);
  if (radius < 1 || radius > 110 || (!orbit.status && radius < 5)) throw new RangeError("Invalid separation");
  Object.assign(s,orbit,{ playing:false, remainder:0, trail:[] });
}
