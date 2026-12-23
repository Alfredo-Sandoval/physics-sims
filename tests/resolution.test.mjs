import assert from "node:assert/strict";
import { createResolutionScaler } from "../gargantua/resolution.mjs";

// Frames land on display refreshes. Tracing cost follows the pixel count.
function play({ fullCostMs, refreshMs, seconds, scaler = createResolutionScaler(), start = 0 }) {
    let now = start, scale = 0.75, frame = 0;
    while (now < start + seconds * 1000) {
        frame = Math.max(1, Math.ceil(fullCostMs * scale ** 2 / refreshMs)) * refreshMs;
        now += frame;
        scale = scaler(frame, now);
    }
    return { scale, frame, now, scaler };
}
const HZ60 = 1000 / 60, FPS30 = 1000 / 30;

assert.equal(play({ fullCostMs:5, refreshMs:HZ60, seconds:10 }).scale, 1);

const capped = play({ fullCostMs:5, refreshMs:FPS30, seconds:15 });
assert.equal(capped.scale, 1, "a display capped at 30 fps keeps full resolution");
const uncapped = play({ fullCostMs:5, refreshMs:HZ60, seconds:10, scaler:capped.scaler, start:capped.now });
assert.equal(uncapped.scale, 1);

const crawling = play({ fullCostMs:1900, refreshMs:HZ60, seconds:20 });
assert.equal(crawling.scale, 0.35, "frames far over 100 ms lower the resolution");

const heavy = play({ fullCostMs:60, refreshMs:HZ60, seconds:20 });
assert.ok(heavy.scale < 0.8 && heavy.scale > 0.35, String(heavy.scale));

const steady = play({ fullCostMs:5, refreshMs:HZ60, seconds:10 });
assert.equal(steady.scaler(300, steady.now + 300), 1, "one hitch changes nothing");

console.log("Resolution scaling at 60 fps, a 30 fps cap, slow devices and hitches passed");
