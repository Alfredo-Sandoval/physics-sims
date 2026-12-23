// The four largest asteroids, in the order data/asteroids.bin lists them (largest first).
// That file supplies their orbits, diameters and albedos. The axes, spin poles, rotation
// periods, densities and discoveries here are from the JPL Small-Body Database.
export const namedAsteroids = [
  {
    name: "Ceres", classification: "Dwarf planet", axesKm: [964.4, 964.2, 891.8], densityGcm3: 2.162,
    rotationHours: 9.07417, pole: { raDeg: 291.421, decDeg: 66.758 },
    composition: "Carbon-rich rock and ice",
    coolFacts: [
      "Ceres is the largest object between Mars and Jupiter, and the only dwarf planet inside Neptune's orbit.",
      "NASA's Dawn orbited it from 2015 to 2018 and studied the bright salt deposits in Occator crater.",
      "Giuseppe Piazzi found it on 1 January 1801. It was the first asteroid discovered.",
    ],
  },
  {
    name: "Vesta", classification: "Asteroid", axesKm: [569.24, 554.48, 452.66], densityGcm3: 3.46,
    rotationHours: 5.34213, pole: { raDeg: 309.0611, decDeg: 42.2324 },
    composition: "Basalt over an iron core",
    coolFacts: [
      "Vesta is the brightest asteroid. At its best it can be seen without a telescope.",
      "An impact near its south pole left a basin about 500 km across, and some of the debris reached Earth as meteorites.",
      "NASA's Dawn orbited it in 2011 and 2012. Heinrich Olbers discovered it on 29 March 1807.",
    ],
  },
  {
    name: "Pallas", classification: "Asteroid", axesKm: [568, 532, 448], densityGcm3: 2.89,
    rotationHours: 7.81322, pole: { raDeg: 33, decDeg: -3 },
    composition: "Carbon-rich rock altered by water",
    coolFacts: [
      "Pallas's orbit is tilted 35° to Earth's, so it swings far above and below the rest of the belt.",
      "Heinrich Olbers discovered it on 28 March 1802. It was the second asteroid found.",
    ],
  },
  {
    // JPL lists no axes, pole or density, so it is drawn round and upright.
    name: "Hygiea", classification: "Asteroid", rotationHours: 13.828,
    composition: "Carbon-rich rock",
    coolFacts: [
      "Telescope images published in 2019 showed that Hygiea is nearly round, so it may qualify as a dwarf planet.",
      "Annibale de Gasparis discovered it on 12 April 1849.",
    ],
  },
];
