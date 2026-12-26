import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COMPASS_SETTLE_MS,
  COMPASS_STALE_MS,
  COMPASS_TRAVEL_TARGET,
  createCompassCheck,
  gradeSpread,
  headingSpread,
} from "../lib/compass.ts";

test("headingSpread: steady headings give zero, a ±1° wobble gives about 1°", () => {
  assert.equal(headingSpread([120, 120, 120]), 0);
  const wobble = headingSpread([120, 121, 119, 120]);
  assert.ok(wobble > 0.5 && wobble < 1.1, `spread ${wobble}`);
  // Wraps across north: 359° and 1° are 2° apart, not 358°.
  const acrossNorth = headingSpread([359, 1, 359, 1]);
  assert.ok(acrossNorth > 0.9 && acrossNorth < 1.1, `spread ${acrossNorth}`);
});

test("gradeSpread: limits at 1° and 3°", () => {
  assert.equal(gradeSpread(0.4), "good");
  assert.equal(gradeSpread(1.0), "good");
  assert.equal(gradeSpread(1.6), "fair");
  assert.equal(gradeSpread(3.0), "fair");
  assert.equal(gradeSpread(4.2), "poor");
});

test("figure of eight: moves to settling after enough travel, then measures a steady hold", () => {
  const check = createCompassCheck();
  let t = 0;
  // 40 samples turning right 12° each: 480° of travel, more than the 360° target.
  for (let i = 0; i < 40; i += 1) {
    check.push((i * 12) % 360, t);
    if (i * 12 < 360) assert.equal(check.state(t).phase, "moving");
    t += 50;
  }
  let state = check.state(t);
  assert.equal(state.phase, "settling");
  assert.equal(state.progress, 1);

  // Hold still for the settle window with ±0.3° noise around the last heading (108°).
  const wobble = [0.2, -0.3, 0.1, -0.2, 0.3, 0.0];
  let i = 0;
  let guard = 0;
  while (check.state(t).phase !== "done" && guard < 60) {
    check.push(108 + wobble[i % wobble.length], t);
    i += 1;
    guard += 1;
    t += 100;
  }
  state = check.state(t);
  assert.equal(state.phase, "done");
  assert.ok(state.result);
  assert.equal(state.result?.grade, "good");
  assert.ok((state.result?.spread ?? 1) < 1.0, `spread ${state.result?.spread}`);
});

test("a shaking hold is graded poor, not good", () => {
  const check = createCompassCheck();
  let t = 0;
  for (let i = 0; i <= 40; i += 1) {
    check.push((i * 15) % 360, t);
    t += 40;
  }
  assert.equal(check.state(t).phase, "settling");
  const t0 = t;
  let k = 0;
  let guard = 0;
  while (check.state(t).phase !== "done" && guard < 80) {
    check.push(240 + (k % 2 === 0 ? 4 : -4), t);
    k += 1;
    guard += 1;
    t += 80;
  }
  assert.ok(guard < 80, "the shake check should finish");
  const state = check.state(t);
  assert.equal(state.phase, "done");
  assert.equal(state.result?.grade, "poor");
  assert.ok((state.result?.spread ?? 0) > 3, `spread ${state.result?.spread}`);
});

test("result stays fixed once done, until reset", () => {
  const check = createCompassCheck();
  let t = 0;
  for (let i = 0; i <= 40; i += 1) {
    check.push((i * 10) % 360, t);
    t += 40;
  }
  const t0 = t;
  while (t - t0 <= COMPASS_SETTLE_MS + 100) {
    check.push(90, t);
    t += 100;
  }
  assert.equal(check.state(t).phase, "done");
  const first = check.state(t);
  for (let i = 0; i < 20; i += 1) {
    check.push(300 + i, t);
    t += 100;
  }
  assert.deepEqual(check.state(t).result, first.result);
  check.reset();
  const fresh = check.state(t);
  assert.equal(fresh.phase, "idle");
  assert.equal(fresh.result, null);
  assert.equal(fresh.samples, 0);
});

test("stale: a long gap is reported and starts the check again", () => {
  const check = createCompassCheck();
  let t = 0;
  for (let i = 0; i < 5; i += 1) {
    check.push(i * 10, t);
    t += 100;
  }
  assert.equal(check.state(t).stale, false);
  assert.equal(check.state(t + COMPASS_STALE_MS + 1).stale, true);
  // A new sample after the gap restarts the turn count.
  t += COMPASS_STALE_MS + 500;
  check.push(10, t);
  const state = check.state(t);
  assert.equal(state.phase, "moving");
  assert.equal(state.progress, 0);
  assert.equal(state.stale, false);
});

test("no samples: stays idle and never reports a result; target is 360°", () => {
  const check = createCompassCheck();
  const state = check.state(1000);
  assert.equal(state.phase, "idle");
  assert.equal(state.progress, 0);
  assert.equal(state.result, null);
  assert.equal(state.stale, false);
  assert.equal(COMPASS_TRAVEL_TARGET, 360);
  // Ignoring non-numeric samples keeps it idle.
  check.push(Number.NaN, 1200);
  assert.equal(check.state(1200).phase, "idle");
});
