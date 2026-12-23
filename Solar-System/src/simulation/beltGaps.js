/** Width of one bar of the belt graph, in AU: narrow enough to show the gaps. */
export const BAR_AU = 0.01;

/** Laps an asteroid makes for each number of Jupiter's laps, from the inside out. */
export const RESONANCES = [[4, 1], [3, 1], [5, 2], [7, 3], [2, 1], [3, 2]];

/** Average distance from the Sun at which an asteroid keeps that rhythm (Kepler's third law). */
export const resonanceAU = ([laps, jupiterLaps], jupiterAU) => jupiterAU * (jupiterLaps / laps) ** (2 / 3);

const barOf = (a) => Math.floor(a / BAR_AU);

/** Piles the asteroids into bars by average distance: each one's place in its bar, from 0. */
export function stackAsteroids(asteroids) {
  const counts = new Map();
  const places = asteroids.map(({ a }) => {
    const place = counts.get(barOf(a)) ?? 0;
    counts.set(barOf(a), place + 1);
    return place;
  });
  return { places, tallest: Math.max(...counts.values()), countAt: (a) => counts.get(barOf(a)) ?? 0 };
}
