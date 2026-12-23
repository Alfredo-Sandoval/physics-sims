"""Download the main-belt asteroids that the app draws and write data/asteroids.bin.

Source: NASA/JPL Small-Body Database, every asteroid in the inner, main and outer belt
classes brighter than absolute magnitude 13.5, most of them over 6 km across. JPL gives
each a measured orbit, and most a measured diameter and albedo.

The file holds eight columns of little-endian uint16, largest asteroid first:
a, e, inclination, ascending node, argument of perihelion, mean anomaly, diameter,
albedo. src/simulation/asteroids.js decodes them, so keep the scales there equal.
Rounding moves an asteroid by less than 0.0005 AU, a twentieth of a scene unit.

Run from the repository root, then set ASTEROID_EPOCH_JD to the epoch it prints:
    uv run --python 3.12 Solar-System/scripts/build_asteroids.py
"""

from array import array
from collections import Counter
import json
from pathlib import Path
import sys
from urllib.parse import urlencode
from urllib.request import urlopen

OUTPUT = Path(__file__).resolve().parents[1] / "data" / "asteroids.bin"
FAINTEST_H = 13.5
FIELDS = ("epoch", "a", "e", "i", "om", "w", "ma", "H", "diameter", "albedo")
TYPICAL_ALBEDO = 0.1  # sizes an asteroid from its brightness when JPL lists no diameter
MAX = 65535


def fetch() -> list[dict[str, float | None]]:
    query = urlencode({
        "fields": ",".join(FIELDS),
        "sb-class": "IMB,MBA,OMB",
        "sb-cdata": json.dumps({"AND": [f"H|LT|{FAINTEST_H}"]}),
        "full-prec": "true",
    })
    with urlopen(f"https://ssd-api.jpl.nasa.gov/sbdb_query.api?{query}", timeout=120) as response:
        rows = json.load(response)["data"]
    return [{k: None if v is None else float(v) for k, v in zip(FIELDS, row)} for row in rows]


def diameter_km(row: dict[str, float | None]) -> float:
    return row["diameter"] or 1329 / TYPICAL_ALBEDO**0.5 * 10 ** (-row["H"] / 5)


def encode(rows: list[dict[str, float | None]]) -> array:
    def angle(name: str) -> list[int]:
        return [round(row[name] / 360 * 65536) % 65536 for row in rows]

    columns = [
        [round(row["a"] / 5 * MAX) for row in rows],
        [round(row["e"] * MAX) for row in rows],
        angle("i"), angle("om"), angle("w"), angle("ma"),
        [round(diameter_km(row) * 64) for row in rows],
        [round(min(row["albedo"] or 0, 1) * MAX) for row in rows],  # 0 means not measured
    ]
    data = array("H", [value for column in columns for value in column])
    if sys.byteorder == "big":
        data.byteswap()
    return data


def main() -> None:
    rows = fetch()
    # A few lost asteroids keep decades-old elements, which no longer give a position.
    epoch = Counter(row["epoch"] for row in rows).most_common(1)[0][0]
    current = sorted((row for row in rows if row["epoch"] == epoch), key=diameter_km, reverse=True)
    OUTPUT.write_bytes(encode(current).tobytes())
    print(f"{OUTPUT.name}: {len(current)} asteroids, {OUTPUT.stat().st_size / 1024:.0f} KB, "
          f"epoch JD {epoch} ({len(rows) - len(current)} without current elements left out)")


if __name__ == "__main__":
    main()
