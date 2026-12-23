"""Check URL round trips and the boundary between untrusted view data and scene actions."""

import json
from pathlib import Path
import subprocess

from hypothesis import given, settings, strategies as st

ROOT = Path(__file__).resolve().parents[1]
CHECK = """
import assert from "node:assert/strict";
import { cameraFields, range, flag, readView } from "./shared/view.mjs";
const fields = { ...cameraFields, speed:range(-5,5), grid:flag };
const [value, valid] = JSON.parse(process.argv[1]);
const url = new URL("http://localhost/");
url.searchParams.set("view",JSON.stringify(value));
const raw = new URL(url.href).searchParams.get("view");
if (valid) {
    // JSON encodes both signed zeros as 0.
    const normalized = { ...value, speed:value.speed || 0, eye:value.eye.map(v => v || 0) };
    assert.deepEqual(readView(raw,fields),normalized);
    const extended = {...fields,labels:flag};
    assert.deepEqual(readView(raw,extended,{labels:true}),{...normalized,labels:true});
    const supplied = JSON.stringify({...value,labels:false});
    assert.equal(readView(supplied,extended,{labels:true}).labels,false);
    const invalid = JSON.stringify({...value,labels:0});
    assert.throws(() => readView(invalid,extended,{labels:true}),RangeError);
    assert.throws(() => readView(raw.slice(0,-1),fields),SyntaxError);
    assert.throws(() => readView(JSON.stringify({...value,aim:value.eye}),fields),RangeError);
    assert.throws(() => readView(JSON.stringify({...value,["__proto__"]:1}),fields),RangeError);
} else {
    assert.throws(() => readView(raw,fields),RangeError);
}
"""


def verify(value: dict[str, object], valid: bool) -> None:
    subprocess.run(
        ["node", "--input-type=module", "-e", CHECK, json.dumps([value, valid])],
        cwd=ROOT, check=True, timeout=5,
    )


@settings(max_examples=40, derandomize=True, database=None, deadline=None)
@given(eye=st.lists(st.floats(-1000, 1000), min_size=3, max_size=3),
       speed=st.floats(-5, 5), grid=st.booleans())
def test_round_trip(eye: list[float], speed: float, grid: bool) -> None:
    verify({"eye": eye, "aim": [0, 0, 1001], "speed": speed, "grid": grid}, True)


@settings(max_examples=40, derandomize=True, database=None, deadline=None)
@given(key=st.sampled_from(["eye", "aim", "speed", "grid"]),
       bad=st.sampled_from([None, "1", {}, [], [0, 0], [0, 0, "1"], 6, 1e8]))
def test_invalid_fields(key: str, bad: object) -> None:
    view: dict[str, object] = {"eye": [1, 0, 0], "aim": [0, 0, 0], "speed": 1, "grid": True}
    view[key] = bad
    verify(view, False)


if __name__ == "__main__":
    test_round_trip()
    test_invalid_fields()
    print("Shared view round trips, malformed JSON and invalid fields passed")
