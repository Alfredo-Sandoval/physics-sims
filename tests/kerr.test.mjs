import assert from "node:assert/strict";
import { screenSlope, traceRay } from "../gargantua/kerr.mjs";
import { observer, boundaryRays } from "./kerr-boundaries.mjs";

for (const {view,x,expected} of boundaryRays()) {
    const result = traceRay(view,x,0);
    assert.equal(result.outcome,expected,JSON.stringify({spin:view.spin,x,expected,result:result.outcome}));
    assert.ok(result.residual < 1e-6, String(result.residual));
}
for (const spin of [0,0.6,0.998]) {
    const view = { ...observer, spin };
    for (const cameraAngle of [3,86.56,90,177]) {
        const central = traceRay({ ...view,cameraAngle },0,0);
        assert.equal(central.outcome,"Captured");
        assert.ok(central.path.every(point=>point.every(Number.isFinite)));
        assert.equal(traceRay({ ...view,cameraAngle },0,0.3).outcome,"Escaped");
    }
}
const hits = traceRay({ ...observer,cameraAngle:12 },0.17,0).hits;
assert.ok(hits.length > 0 && hits.every(r=>r>=3 && r<=13.5));
assert.throws(()=>traceRay(observer,NaN,0),RangeError);
const shot = { fieldOfView:90, cameraRoll:90, frameX:0.25, frameY:-0.1 };
const near = (actual,expected) => actual.forEach((v,i) => assert.ok(Math.abs(v-expected[i]) < 1e-12,String(actual)));
near(screenSlope(shot,100,-20,400,200),[0,0]);
near(screenSlope(shot,100,80,400,200),[1,0]);
console.log("Kerr capture and escape boundaries, radial invariant, poles and disk crossings passed");
