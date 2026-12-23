"""Write data/comets.js: Halley's next visit, from JPL Horizons.

Run from the repository root: python3 Solar-System/scripts/build_comet.py
Rows are Julian day (TDB), then geometric position (AU) and velocity (AU/day) relative to
the Sun in the J2000 ecliptic frame. The path runs from one far point to the next.
"""

import json
import math
import urllib.parse
import urllib.request
from pathlib import Path

NAME = "Halley's Comet"
START, STOP = "2023-12-09", "2097-11-22"  # the far points on either side of 2061
OUTPUT = Path(__file__).resolve().parents[1] / "data" / "comets.js"


def horizons(center: str, start: str, stop: str) -> list[list[float]]:
    """Daily rows of [jd, x, y, z, vx, vy, vz] for the comet."""
    query = {
        "format": "text",
        "COMMAND": "'DES=1P;CAP'",
        "OBJ_DATA": "'NO'",
        "MAKE_EPHEM": "'YES'",
        "EPHEM_TYPE": "'VECTORS'",
        "CENTER": f"'{center}'",
        "REF_PLANE": "'ECLIPTIC'",
        "OUT_UNITS": "'AU-D'",
        "VEC_TABLE": "'2'",
        "CSV_FORMAT": "'YES'",
        "START_TIME": f"'{start}'",
        "STOP_TIME": f"'{stop}'",
        "STEP_SIZE": "'1 d'",
    }
    url = "https://ssd.jpl.nasa.gov/api/horizons.api?" + urllib.parse.urlencode(query)
    with urllib.request.urlopen(url, timeout=120) as response:
        text = response.read().decode()
    if "$$SOE" not in text:
        raise RuntimeError(text[-800:])
    lines = text.split("$$SOE")[1].split("$$EOE")[0].strip().splitlines()
    return [[float(v) for i, v in enumerate(line.split(",")[:8]) if i != 1] for line in lines]


def distance(row: list[float]) -> float:
    return math.hypot(*row[1:4])


def between(a: list[float], b: list[float], jd: float) -> list[float]:
    """The cubic the app draws between two rows."""
    h = b[0] - a[0]
    t = (jd - a[0]) / h
    return [
        (2 * t**3 - 3 * t**2 + 1) * a[k]
        + (t**3 - 2 * t**2 + t) * h * a[k + 3]
        + (3 * t**2 - 2 * t**3) * b[k]
        + (t**3 - t**2) * h * b[k + 3]
        for k in (1, 2, 3)
    ]


def main() -> None:
    daily = horizons("500@10", START, STOP)
    rows, i = [], 0
    while i < len(daily) - 1:
        rows.append(daily[i])
        # Equal turns near the Sun, long strides far from it.
        i += max(1, min(300, round(2.5 * distance(daily[i]) ** 1.5)))
    rows.append(daily[-1])

    index, worst = 0, 0.0
    for row in daily:
        while index < len(rows) - 2 and rows[index + 1][0] <= row[0]:
            index += 1
        worst = max(worst, math.dist(between(rows[index], rows[index + 1], row[0]), row[1:4]))
    nearest = min(daily, key=distance)
    print(f"{len(rows)} rows, at most {worst:.6f} AU from the daily positions between them")
    print(f"nearest the Sun: JD {nearest[0]}, {distance(nearest):.4f} AU")
    passes = {}
    for planet, code in (("Venus", 299), ("Earth", 399), ("Jupiter", 599)):
        close = min(horizons(f"500@{code}", "2060-01-01", "2062-06-01"), key=distance)
        passes[planet] = close
        print(f"nearest {planet}: JD {close[0]}, {distance(close):.4f} AU")

    points = ",\n".join(json.dumps([row[0], *(round(v, 8) for v in row[1:])], separators=(",", ":")) for row in rows)
    OUTPUT.write_text(
        "// Written by scripts/build_comet.py from JPL Horizons (1P/Halley, solution JPL#75).\n"
        "// Rows are JD (TDB), x, y, z (AU) and vx, vy, vz (AU/day), J2000 ecliptic, relative to the Sun.\n"
        f"export const comets = {{{json.dumps(NAME)}:{{\"points\":[{points}]}}}};\n"
        "// Dates of the moments the ride can jump to.\n"
        f"export const cometStops = {{{json.dumps(NAME)}: [\n"
        '  ["Neptune\'s orbit", "2041-08-18"], ["Past Jupiter", "2060-09-10"],\n'
        '  ["Rounds the Sun", "2061-07-28"], ["Skims Venus", "2061-08-20"],\n'
        "]};\n"
    )


if __name__ == "__main__":
    main()
