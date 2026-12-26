import { test } from "node:test";
import assert from "node:assert/strict";
import { getSiderealDegrees, getSublunarPoint, getSubsolarPoint } from "../lib/observatory.ts";

/*
 * Observatory ephemeris checks.
 * Reference facts: the Sun stands overhead on the equator at the March equinox,
 * at +23.44° at the June solstice and at −23.44° at the December solstice;
 * solar noon at Greenwich is close to 12:00 UTC (equation of time is small in
 * late December and about −2 minutes in late June).
 */

test("subsolar point: March equinox 2026 is on the equator", () => {
  const p = getSubsolarPoint(new Date("2026-03-20T14:46:00Z"));
  assert.ok(Math.abs(p.latitude) < 0.05, `latitude ${p.latitude}`);
  // At the equinox the Sun's right ascension is ~0h, so the subsolar longitude is −GAST.
  const gast = getSiderealDegrees(new Date("2026-03-20T14:46:00Z"));
  const expected = ((((-gast + 180) % 360) + 360) % 360) - 180;
  assert.ok(Math.abs(p.longitude - expected) < 0.1, `longitude ${p.longitude} vs ${expected}`);
});

test("subsolar point: solstices and the Greenwich noon longitude", () => {
  const june = getSubsolarPoint(new Date("2026-06-21T12:00:00Z"));
  assert.ok(Math.abs(june.latitude - 23.44) < 0.05, `June latitude ${june.latitude}`);
  // Equation of time about −1.9 min on 21 June → subsolar point about +0.47° east at 12:00 UTC.
  assert.ok(Math.abs(june.longitude - 0.47) < 0.2, `June longitude ${june.longitude}`);

  const dec = getSubsolarPoint(new Date("2026-12-25T12:00:00Z"));
  assert.ok(Math.abs(dec.latitude + 23.44) < 0.06, `December latitude ${dec.latitude}`);
  // Equation of time is almost zero on 25 December.
  assert.ok(Math.abs(dec.longitude) < 0.2, `December longitude ${dec.longitude}`);
});

test("subsolar point: midnight at Greenwich puts the Sun overhead near the antimeridian", () => {
  const p = getSubsolarPoint(new Date("2026-01-01T00:00:00Z"));
  assert.ok(Math.abs(Math.abs(p.longitude) - 180) < 1.5, `longitude ${p.longitude}`);
  assert.ok(p.distanceKm > 145_000_000 && p.distanceKm < 155_000_000, `distance ${p.distanceKm}`);
});

test("subsolar and sublunar points: Moon overhead longitude follows its right ascension", () => {
  const date = new Date("2026-12-25T12:00:00Z");
  const moon = getSublunarPoint(date);
  assert.ok(moon.latitude >= -28.7 && moon.latitude <= 28.7, `Moon latitude ${moon.latitude}`);
  assert.ok(moon.distanceKm > 356_000 && moon.distanceKm < 407_000, `Moon distance ${moon.distanceKm}`);
  const gast = getSiderealDegrees(date);
  const raw = moon.rightAscension * 15 - gast;
  const expected = ((((raw + 180) % 360) + 360) % 360) - 180;
  assert.ok(Math.abs(moon.longitude - expected) < 1e-6, `longitude ${moon.longitude} vs ${expected}`);
  assert.ok(Math.abs(moon.latitude - moon.declination) < 1e-9);
});

test("sidereal time: advances about 15.04° per hour and stays in [0, 360)", () => {
  const a = getSiderealDegrees(new Date("2026-06-21T12:00:00Z"));
  const b = getSiderealDegrees(new Date("2026-06-21T13:00:00Z"));
  const delta = (((b - a) % 360) + 360) % 360;
  assert.ok(Math.abs(delta - 15.041) < 0.02, `delta ${delta}`);
  assert.ok(a >= 0 && a < 360);
});
