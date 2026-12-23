"""Write Pluto and Charon into data/solar-system.json from JPL Horizons.

Run from the repository root:
    uv run --with numpy,scipy Solar-System/scripts/build_pluto.py
It copies the dates of Neptune's samples, so every planet covers the same interval, and
prints Pluto's row for MEAN_ELEMENTS in src/simulation/meanElements.js.
"""

import json
import math
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
from scipy.optimize import least_squares

DATA = Path(__file__).resolve().parents[1] / "data" / "solar-system.json"
J2000 = 2451545.0
AU_KM, EARTH_RADIUS_KM, EARTH_GM = 149597870.7, 6378.1366, 398600.435436
RADIUS_KM, GM = 1188.3, 869.326  # Horizons physical data for Pluto
CHARON_RADIUS_KM = 606.0
PERIOD_DAYS = 153.29335198 / 24  # Pluto's spin, and so Charon's orbit and spin
POLE_RA, POLE_DEC = 132.993, -6.163  # IAU: the pole Pluto turns counterclockwise around
OBLIQUITY = math.radians(23.4392911)


def horizons(command: str, center: str, **times: str) -> np.ndarray:
    """Rows of [jd, x, y, z, vx, vy, vz] in AU and days on the J2000 ecliptic."""
    query = {"format": "text", "COMMAND": f"'{command}'", "OBJ_DATA": "'NO'", "MAKE_EPHEM": "'YES'",
             "EPHEM_TYPE": "'VECTORS'", "CENTER": f"'{center}'", "REF_PLANE": "'ECLIPTIC'", "OUT_UNITS": "'AU-D'",
             "VEC_TABLE": "'2'", "CSV_FORMAT": "'YES'", **{key: f"'{value}'" for key, value in times.items()}}
    url = "https://ssd.jpl.nasa.gov/api/horizons.api?" + urllib.parse.urlencode(query)
    with urllib.request.urlopen(url, timeout=120) as response:
        text = response.read().decode()
    if "$$SOE" not in text:
        raise RuntimeError(text[-800:])
    lines = text.split("$$SOE")[1].split("$$EOE")[0].strip().splitlines()
    return np.array([[float(v) for i, v in enumerate(line.split(",")[:8]) if i != 1] for line in lines])


def mean_position(row: np.ndarray, jd: np.ndarray) -> np.ndarray:
    """The app's meanElementPositionAU for many dates."""
    a, e, i, longitude, perihelion, node = (row[k] + row[k + 6] * (jd - J2000) / 36525 for k in range(6))
    anomaly = np.radians((longitude - perihelion + 180) % 360 - 180)
    E = anomaly
    for _ in range(12):
        E = E - (E - e * np.sin(E) - anomaly) / (1 - e * np.cos(E))
    x, y = a * (np.cos(E) - e), a * np.sqrt(1 - e * e) * np.sin(E)
    w, i, node = np.radians(perihelion - node), np.radians(i), np.radians(node)
    x, y = x * np.cos(w) - y * np.sin(w), x * np.sin(w) + y * np.cos(w)
    return np.stack([x * np.cos(node) - y * np.sin(node) * np.cos(i),
                     x * np.sin(node) + y * np.cos(node) * np.cos(i), y * np.sin(i)], axis=-1)


def fit_mean_elements(samples: np.ndarray) -> np.ndarray:
    """Elements and rates per century. JPL's table no longer lists Pluto.

    Only the mean longitude changes, so Pluto stays on its drawn orbit line at any date.
    The planets pull the Sun around by up to 0.01 AU, which no fixed ellipse can follow;
    the weights keep the sampled dates and the 2015 flyby closest.
    """
    path = horizons("9", "@10", START_TIME="1800-01-05", STOP_TIME="2110-01-01", STEP_SIZE="100 d")
    path = np.vstack([path, samples[::30]])
    jd, year = path[:, 0], 2000 + (path[:, 0] - J2000) / 365.25
    weight = 1 + 40 * (abs(year - 2026.2) < 1.2) + 6 * (abs(year - 2015.5) < 1)
    row = lambda free: np.array([*free[:6], 0, 0, 0, free[6], 0, 0])
    guess = np.array([39.4843, 0.24886, 17.1402, 238.9258, 224.0593, 110.3066, 145.2])
    free = least_squares(lambda free: ((mean_position(row(free), jd) - path[:, 1:4]) * weight[:, None]).ravel(),
                         guess, x_scale=np.maximum(1e-4, abs(guess))).x
    fit = np.round(row(free), 8)
    miss = np.linalg.norm(mean_position(fit, jd) - path[:, 1:4], axis=1)
    for start, stop in ((1800, 1900), (1900, 2000), (2000, 2025), (2025, 2027.3), (2027.3, 2110)):
        print(f"  {start}-{stop}: at most {miss[(year >= start) & (year < stop)].max():.4f} AU off")
    return fit


def charon_angle(vector: np.ndarray) -> float:
    """Degrees along Pluto's equator from its local +X axis, as in src/simulation/frames.js."""
    ra, dec = math.radians(POLE_RA), math.radians(POLE_DEC)
    x, y, z = math.cos(dec) * math.cos(ra), math.cos(dec) * math.sin(ra), math.sin(dec)
    pole = np.array([x, y * math.cos(OBLIQUITY) + z * math.sin(OBLIQUITY), z * math.cos(OBLIQUITY) - y * math.sin(OBLIQUITY)])
    axis = np.cross(pole, [0, 0, 1])
    axis /= np.linalg.norm(axis)
    return math.degrees(math.atan2(vector @ np.cross(pole, axis), vector @ axis)) % 360


def main() -> None:
    text = DATA.read_text()
    planets = [planet for planet in json.loads(text) if planet["name"] != "Pluto"]
    neptune = planets[-1]
    epoch, dates = neptune["kepler"]["epochJD"], neptune["ephemeris"]["samples"]
    samples = horizons("999", "@10", START_TIME=f"JD{dates[0]['jd']!r}", STOP_TIME=f"JD{dates[-1]['jd']!r}", STEP_SIZE=str(len(dates) - 1))
    if len(samples) != len(dates) or max(abs(row[0] - date["jd"]) for row, date in zip(samples, dates)) > 1e-6:
        raise RuntimeError("Horizons returned different dates")
    row = fit_mean_elements(samples)
    print("  Pluto: [" + ", ".join(f"[{', '.join(f'{v:.8f}'.rstrip('0') for v in part)}]" for part in (row[:6], row[6:])) + "],")
    a, e, incline, longitude, perihelion, node = (float(row[k] + row[k + 6] * (epoch - J2000) / 36525) for k in range(6))
    charon = horizons("901", "@999", TLIST=repr(epoch))[0, 1:4]
    normal = np.array([math.sin(math.radians(incline)) * math.sin(math.radians(node)),
                       -math.sin(math.radians(incline)) * math.cos(math.radians(node)), math.cos(math.radians(incline))])
    ra, dec = math.radians(POLE_RA), math.radians(POLE_DEC)
    y, z = math.cos(dec) * math.sin(ra), math.sin(dec)
    pole = np.array([math.cos(dec) * math.cos(ra), y * math.cos(OBLIQUITY) + z * math.sin(OBLIQUITY), z * math.cos(OBLIQUITY) - y * math.sin(OBLIQUITY)])
    period = 360 / float(row[9]) * 36525
    pluto = {
        "name": "Pluto", "classification": "Dwarf planet",
        "actualRadius": round(RADIUS_KM / EARTH_RADIUS_KM, 6), "scaledRadius": 1.7, "orbitRadiusAU": a,
        "baseOrbitSpeedFactor": round(365.25636 / period, 6), "gravityStrength": 0.0628, "initialAngle": 0,
        "rotationPeriod": round(PERIOD_DAYS, 6), "retrograde": True,
        "axialTilt": round(math.degrees(math.acos(float(normal @ pole))), 1),
        "pole": {"raDeg": POLE_RA, "decDeg": POLE_DEC, "frame": "ICRF J2000 positive pole", "source": "IAU WGCCRE"},
        "facesMoon": "Charon",
        "textureUrl": "pluto_newhorizons.webp",
        "mapNote": "The far south was dark during the 2015 flyby and has never been seen, so it is drawn as a plain tone.",
        "surfaceMaps": {"normal": "detail/pluto_normal.webp"},
        "atmosphere": {"exists": True, "color": "#8fb4e0", "density": 0.02},
        "moons": [{
            "name": "Charon", "actualRadius": round(CHARON_RADIUS_KM / EARTH_RADIUS_KM, 6),
            "scaledRadius": round(1.7 * CHARON_RADIUS_KM / RADIUS_KM, 3),
            "orbitRadiusKm": round(float(np.linalg.norm(charon)) * AU_KM), "orbitalPeriod": round(PERIOD_DAYS, 6),
            "rotationPeriod": round(PERIOD_DAYS, 6), "retrograde": False, "orbitalEccentricity": 0, "orbitalInclinationDeg": 0,
            "meanAnomalyDeg": round(charon_angle(charon), 4), "orbitReference": "equatorial",
            "textureUrl": "Moon_JPG_Collection/charon_newhorizons.webp",
            "mapNote": "The far south was dark during the 2015 flyby and has never been seen, so it is drawn as a plain tone.",
            "surfaceMaps": {"normal": "detail/charon_normal.webp"},
        }],
        "rings": None,
        "kepler": {**neptune["kepler"], "inclinationDeg": incline, "longAscNodeDeg": node % 360,
                   "argPeriapsisDeg": (perihelion - node) % 360, "meanAnomalyDeg": (longitude - perihelion) % 360},
        "coolFacts": [
            "Pluto and Charon always show each other the same face. From Pluto, Charon hangs still in the sky.",
            "Pluto's bright heart holds a plain of frozen nitrogen about 1,000 km across that slowly churns and renews its surface.",
            "Charon is half as wide as Pluto, so the two circle a point in the empty space between them.",
            "Pluto was closer to the Sun than Neptune from 1979 to 1999. They never collide: Pluto laps the Sun twice for every three laps of Neptune.",
        ],
        "info": {"massEarths": round(GM / EARTH_GM, 6), "densityGcm3": 1.854, "surfaceGravityG": round(GM / RADIUS_KM**2 * 1000 / 9.80665, 4),
                 "escapeVelocityKms": 1.21, "composition": "Rock and water ice under frozen nitrogen, methane and carbon monoxide",
                 "surfaceTempMinC": -240, "surfaceTempMaxC": -226, "rotationPeriodDays": round(PERIOD_DAYS, 6),
                 "orbitalPeriod": round(period, 2), "orbitalEccentricity": e, "orbitalInclinationDeg": incline,
                 "meanOrbitalSpeedKms": 4.67, "distanceAU": round(a, 6), "moonCount": 5, "ringCount": 0, "albedoGeometric": 0.52},
        "ephemeris": {**{k: v for k, v in neptune["ephemeris"].items() if k != "samples"},
                      "samples": [dict(zip(("jd", "x", "y", "z", "vx", "vy", "vz"), [date["jd"], *map(float, row[1:])])) for date, row in zip(dates, samples)]},
    }
    start = text.find('\n  {\n    "name": "Pluto"')
    kept = text[:start].rstrip().rstrip(",") if start >= 0 else text.rstrip()[:-1].rstrip()
    block = "\n".join("  " + line for line in json.dumps(pluto, indent=2, ensure_ascii=False).splitlines())
    DATA.write_text(f"{kept},\n{block}\n]\n")
    print({k: v for k, v in pluto.items() if k not in ("ephemeris", "kepler", "coolFacts", "info")})


if __name__ == "__main__":
    main()
