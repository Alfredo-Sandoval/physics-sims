import { eccentricAnomaly } from "./kepler.js";

const RAD = Math.PI / 180;
const J2000_JD = 2451545;
const DAYS_PER_CENTURY = 36525;

// JPL "Approximate Positions of the Planets", Table 1: mean elements on the J2000
// ecliptic and their rates per century, fitted to 1800–2050.
// https://ssd.jpl.nasa.gov/planets/approx_pos.html
// a (AU), e, inclination, mean longitude, longitude of perihelion, node (degrees).
// Earth's row is the Earth–Moon barycenter. JPL's table no longer lists Pluto, so
// scripts/build_pluto.py fits one fixed ellipse to Horizons, closest around 2015 and 2026.
const MEAN_ELEMENTS = {
  Mercury: [[0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593],
    [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081]],
  Venus: [[0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255],
    [0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418]],
  Earth: [[1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0],
    [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0]],
  Mars: [[1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891],
    [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343]],
  Jupiter: [[5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909],
    [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106]],
  Saturn: [[9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448],
    [-0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794]],
  Uranus: [[19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503],
    [-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589]],
  Neptune: [[30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574],
    [0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664]],
  Pluto: [[39.48063476, 0.24889426, 17.14086111, 238.93488456, 224.0726367, 110.30753326],
    [0, 0, 0, 145.20076759, 0, 0]],
};

/** Elements at a Julian date (angles in radians), or null for bodies outside the table. */
export function meanElementsAt(name, jd) {
  if (!Object.hasOwn(MEAN_ELEMENTS, name) || !Number.isFinite(jd)) return null;
  const [base, rate] = MEAN_ELEMENTS[name];
  const centuries = (jd - J2000_JD) / DAYS_PER_CENTURY;
  const [a, e, i, meanLongitude, perihelion, node] = base.map((value, k) => value + rate[k] * centuries);
  return { a, e, i: i * RAD, Ω: node * RAD, ω: (perihelion - node) * RAD, M: (meanLongitude - perihelion) * RAD };
}

/** Heliocentric J2000 ecliptic position in AU on an orbit at eccentric anomaly E. */
export function orbitPoint({ a, e, i, Ω, ω }, E) {
  const px = a * (Math.cos(E) - e);
  const py = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const x = px * Math.cos(ω) - py * Math.sin(ω);
  const y = px * Math.sin(ω) + py * Math.cos(ω);
  return {
    x: x * Math.cos(Ω) - y * Math.sin(Ω) * Math.cos(i),
    y: x * Math.sin(Ω) + y * Math.cos(Ω) * Math.cos(i),
    z: y * Math.sin(i),
  };
}

export function meanElementPositionAU(name, jd) {
  const elements = meanElementsAt(name, jd);
  if (!elements) return null;
  // Reduce first: mean anomalies reach thousands of radians for the inner planets.
  const M = elements.M - 2 * Math.PI * Math.round(elements.M / (2 * Math.PI));
  return orbitPoint(elements, eccentricAnomaly(M, elements.e, 1e-10));
}
