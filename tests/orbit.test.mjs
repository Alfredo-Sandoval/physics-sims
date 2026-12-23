import assert from "node:assert/strict";
import { change, choose, initial, place, positions, tick, toggle } from "../general-relativity/orbit.mjs";

function observe(name, seconds) {
  const s = initial(name);
  let min = Infinity, max = 0, prior = Infinity, descending = true;
  const periapses = [];
  for (let i=0; i<seconds*60; i++) {
    tick(s,1/60);
    const [x,z] = s.q;
    const r = Math.hypot(x,z);
    if (r > prior && descending) periapses.push(Math.atan2(z,x));
    descending = r < prior;
    prior = r;
    min = Math.min(min,r);
    max = Math.max(max,r);
    assert.ok(s.q.every(Number.isFinite));
  }
  return { s,min,max,periapses };
}

const circle = observe("Circular",80);
assert.ok(circle.max-circle.min < 1e-8);
assert.equal(circle.s.trail.length,800);
const ellipse = observe("Ellipse",70);
assert.ok(ellipse.min < 16 && ellipse.max > 37);
assert.equal(observe("Escape",20).s.status,"Outside grid");
const binary = observe("Binary",40);
const [[ax,az],[bx,bz]] = positions(binary.s);
assert.ok(Math.hypot(ax+bx,az+bz)<1e-10);
const pn = observe("Precession",70).periapses;
assert.ok(pn.length > 2);
const advance = angles => Math.sin(angles[1]-angles[0]);
assert.ok(advance(pn)>0.15 && Math.abs(advance(ellipse.periapses)) < 0.03);
const wave = observe("Inspiral",28);
assert.equal(wave.s.status,"Close encounter");
assert.ok(wave.max > 23 && wave.min < 8);
const s = initial();
change(s,"centralMass",260);
tick(s,1);
assert.ok(Math.hypot(s.q[0],s.q[1]) < 31);
toggle(s,"playing");
const saved = s.q.slice();
tick(s,1);
assert.deepEqual(s.q,saved);
choose(s,"Binary");
place(s,1,0,10);
assert.ok(Math.abs(s.q[1]-20)<1e-10 && !s.playing);
assert.throws(() => change(s,"centralMass",NaN),RangeError);
console.log("Two-body dynamics, precession, inspiral, launch and pause passed");
