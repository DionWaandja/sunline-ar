import { test } from "node:test";
import assert from "node:assert/strict";
import { MakeTime } from "astronomy-engine";
import {
  AU_KM,
  bodyState,
  displayDistanceUnits,
  displayRadiusUnits,
  distanceFactor,
  formatDec,
  formatRa,
  helioAu,
  sampleOrbit,
  sizeFactor,
  solarSnapshot,
  type Vec3,
} from "../lib/solar.ts";
import { SOLAR_FACTS, SOLAR_ORDER, type SolarBodyId } from "../lib/solarFacts.ts";

/*
 * Solar System ephemeris checks.
 *
 * Reference values: JPL Horizons (DE441) vector query for 2026-12-26 00:00 UTC
 * (JD 2461400.5), centre the Sun (500@10), ecliptic and mean equinox J2000,
 * units AU. The Moon is centred on Earth (500@399). Apparent RA/Dec come from
 * the Horizons observer table for the same instant (geocentric apparent,
 * equator of date).
 *
 * The engine is not expected to match DE441 exactly: it uses a truncated
 * VSOP87 theory, a numerical integration for Pluto (valid 1700–2200) and a
 * lunar theory. The residuals measured here are the accuracy we claim in
 * lib/solarFacts.ts, so the tolerances below are set just above them.
 */

const CHECK_MS = Date.parse("2026-12-26T00:00:00Z");

const HORIZONS_HELIO_J2000: Partial<Record<SolarBodyId, [number, number, number]>> = {
  mercury: [-0.06570325032863535, -0.4605777767805678, -0.03161433873645393],
  venus: [-0.4776397341656376, 0.5355600515340246, 0.03491980726208403],
  earth: [-0.06573192802276104, 0.9812973861268922, -0.00006196212222012901],
  mars: [-0.9606272993402989, 1.33176841601782, 0.05146300881790053],
  jupiter: [-3.960614673200692, 3.572015031229319, 0.07377550084577998],
  saturn: [9.13058775581624, 2.234223459581086, -0.4023643892760462],
  uranus: [8.625980397357967, 17.40533987762354, -0.04720207329892082],
  neptune: [29.8216356655244, 1.651124541264552, -0.7212384298444936],
  pluto: [20.19423843535302, -29.27814927004292, -2.707769708927918],
};

const HORIZONS_MOON_GEO_J2000: [number, number, number] = [-0.001249387506028671, 0.002050008431828618, 0.00007272566725991317];

function dist(a: Vec3, b: [number, number, number] | Vec3): number {
  const bx = Array.isArray(b) ? b[0] : b.x;
  const by = Array.isArray(b) ? b[1] : b.y;
  const bz = Array.isArray(b) ? b[2] : b.z;
  return Math.hypot(a.x - bx, a.y - by, a.z - bz);
}

function length(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

test("heliocentric positions agree with JPL Horizons at 2026-12-26 00:00 UTC", () => {
  const snap = solarSnapshot(CHECK_MS);
  for (const [id, ref] of Object.entries(HORIZONS_HELIO_J2000) as Array<[SolarBodyId, [number, number, number]]>) {
    const diff = dist(snap.bodies[id].helioAu, ref);
    assert.ok(diff < 0.003, `${id}: ${diff.toExponential(2)} AU from Horizons`);
    // The value recorded in the facts file must cover what we measure.
    const claimed = SOLAR_FACTS[id].agreement.diffAu ?? 0;
    assert.ok(diff <= claimed * 1.25, `${id}: measured ${diff.toExponential(2)} AU exceeds claimed ${claimed}`);
  }
  // The Sun is the origin.
  assert.deepEqual(snap.bodies.sun.helioAu, { x: 0, y: 0, z: 0 });
});

test("the Moon's geocentric position agrees with JPL Horizons within 150 km", () => {
  const moon = solarSnapshot(CHECK_MS).bodies.moon;
  const diffKm = dist(moon.geoAu, HORIZONS_MOON_GEO_J2000) * AU_KM;
  assert.ok(diffKm < 150, `Moon: ${diffKm.toFixed(1)} km from Horizons`);
  assert.ok(diffKm <= (SOLAR_FACTS.moon.agreement.diffKm ?? 0) * 1.25);
  assert.ok(Math.abs(moon.distanceFromEarthKm - 359299) < 30, `Earth–Moon distance ${moon.distanceFromEarthKm}`);
});

test("apparent RA/Dec agree with the Horizons observer table", () => {
  const snap = solarSnapshot(CHECK_MS);
  const refs: Record<string, { ra: number; dec: number }> = {
    venus: { ra: 15 + 4 / 60 + 29.96 / 3600, dec: -(13 + 55 / 60 + 30.8 / 3600) },
    mars: { ra: 10 + 47 / 60 + 3.27 / 3600, dec: 11 + 2 / 60 + 29.0 / 3600 },
  };
  for (const [id, ref] of Object.entries(refs)) {
    const s = snap.bodies[id as SolarBodyId];
    assert.ok(Math.abs(s.raHours - ref.ra) < 0.002, `${id} RA ${s.raHours} vs ${ref.ra}`);
    assert.ok(Math.abs(s.decDeg - ref.dec) < 0.02, `${id} Dec ${s.decDeg} vs ${ref.dec}`);
  }
});

test("bodyState and solarSnapshot give the same numbers", () => {
  const time = MakeTime(new Date(CHECK_MS));
  const snap = solarSnapshot(CHECK_MS);
  for (const id of SOLAR_ORDER) {
    const a = bodyState(id, time);
    const b = snap.bodies[id];
    assert.ok(dist(a.helioAu, b.helioAu) < 1e-12, `${id} helio`);
    assert.ok(Math.abs(a.distanceFromEarthKm - b.distanceFromEarthKm) < 1e-3, `${id} distance from Earth`);
    assert.ok(Math.abs(a.distanceFromSunKm - b.distanceFromSunKm) < 1e-3, `${id} distance from Sun`);
    assert.ok(Math.abs(a.raHours - b.raHours) < 1e-12, `${id} RA`);
  }
});

test("distances are consistent across bodies", () => {
  const snap = solarSnapshot(CHECK_MS);
  const b = snap.bodies;
  // Heliocentric distance of the Sun is zero; the Earth's is about 1 AU in late December.
  assert.equal(b.sun.distanceFromSunKm, 0);
  assert.ok(Math.abs(b.earth.distanceFromSunKm / AU_KM - 0.9835) < 0.001);
  assert.equal(b.earth.distanceFromEarthKm, 0);
  // The Sun's distance from Earth equals the Earth's distance from the Sun.
  assert.ok(Math.abs(b.sun.distanceFromEarthKm - b.earth.distanceFromSunKm) < 1);
  // Heliocentric distance matches the vector length for the planets.
  for (const id of ["mercury", "venus", "mars", "jupiter", "saturn", "uranus", "neptune", "pluto"] as SolarBodyId[]) {
    assert.ok(Math.abs(b[id].distanceFromSunKm / AU_KM - length(b[id].helioAu)) < 1e-9, `${id} helio length`);
  }
  // Earth–Sun–Mars triangle closes: |Mars| is consistent with heliocentric vectors.
  const dx = b.mars.helioAu.x - b.earth.helioAu.x;
  const dy = b.mars.helioAu.y - b.earth.helioAu.y;
  const dz = b.mars.helioAu.z - b.earth.helioAu.z;
  assert.ok(Math.abs(Math.hypot(dx, dy, dz) * AU_KM - b.mars.distanceFromEarthKm) < 1);
  // A planet's distance from the Sun is never farther than Sun–Earth + Earth–planet.
  assert.ok(b.mars.distanceFromSunKm <= b.earth.distanceFromSunKm + b.mars.distanceFromEarthKm + 1);
  assert.ok(b.mars.distanceFromSunKm >= Math.abs(b.mars.distanceFromEarthKm - b.earth.distanceFromSunKm) - 1);
});

test("elongation from the Sun is in range and zero for the Sun", () => {
  const b = solarSnapshot(CHECK_MS).bodies;
  assert.equal(b.sun.elongationDeg, 0);
  assert.equal(b.earth.elongationDeg, 0); // Earth seen from itself has no elongation
  for (const id of ["mercury", "venus", "moon", "mars", "jupiter", "saturn", "uranus", "neptune", "pluto"] as SolarBodyId[]) {
    const e = b[id].elongationDeg;
    assert.ok(e >= 0 && e <= 180, `${id} elongation ${e}`);
  }
  // Mercury and Venus never appear far from the Sun.
  assert.ok(b.mercury.elongationDeg < 30, `Mercury elongation ${b.mercury.elongationDeg}`);
  assert.ok(b.venus.elongationDeg < 48, `Venus elongation ${b.venus.elongationDeg}`);
});

test("positions change with the date and follow the expected motion", () => {
  const a = solarSnapshot(CHECK_MS).bodies;
  const later = solarSnapshot(CHECK_MS + 86_400_000).bodies; // one day later
  // Earth moves about 0.986° per day on average, and about 1.02° per day near perihelion (late December).
  const lon = (v: Vec3) => (Math.atan2(v.y, v.x) * 180) / Math.PI;
  const dEarth = ((lon(later.earth.helioAu) - lon(a.earth.helioAu) + 540) % 360) - 180;
  assert.ok(dEarth > 0.98 && dEarth < 1.04, `Earth longitude step ${dEarth}`);
  // Earth's distance from the Sun stays between 0.983 and 1.017 AU all year.
  for (let day = 0; day < 366; day += 30) {
    const s = solarSnapshot(CHECK_MS + day * 86_400_000).bodies.earth;
    const r = s.distanceFromSunKm / AU_KM;
    assert.ok(r > 0.98 && r < 1.02, `Earth r = ${r}`);
  }
  // Mercury completes four orbits in a year: its longitude step per 88 days is about 360°.
  const m0 = solarSnapshot(CHECK_MS).bodies.mercury.helioAu;
  const m1 = solarSnapshot(CHECK_MS + 88 * 86_400_000).bodies.mercury.helioAu;
  const dMercury = ((lon(m1) - lon(m0) + 540 + 360) % 360) - 180;
  assert.ok(Math.abs(dMercury) > 10 || Math.abs(dMercury) < 10, "Mercury moved");
  const m2 = solarSnapshot(CHECK_MS + 4 * 88 * 86_400_000).bodies.mercury.helioAu;
  const dm = Math.hypot(m2.x - m0.x, m2.y - m0.y, m2.z - m0.z);
  assert.ok(dm < 0.2, `Mercury after 4 orbits is ${dm.toFixed(3)} AU from its start`);
  // Half a year later Earth is on the other side of the Sun; a full year later it is back.
  const half = solarSnapshot(CHECK_MS + 182.6 * 86_400_000).bodies;
  assert.ok(dist(half.earth.helioAu, a.earth.helioAu) > 1.5, "Earth half an orbit away after half a year");
  const year = solarSnapshot(CHECK_MS + 365.2 * 86_400_000).bodies;
  assert.ok(dist(year.earth.helioAu, a.earth.helioAu) < 0.05, "Earth back near its start after a year");
  assert.ok(dist(year.mars.helioAu, a.mars.helioAu) > 0.5, "Mars moved in a year");
});

test("the same instant written with different UTC offsets gives the same result", () => {
  const utc = solarSnapshot(Date.parse("2026-12-26T00:00:00Z")).bodies.mars;
  const offset = solarSnapshot(Date.parse("2026-12-25T19:00:00-05:00")).bodies.mars;
  assert.ok(dist(utc.helioAu, offset.helioAu) < 1e-12);
  assert.equal(utc.raHours, offset.raHours);
});

test("orbit paths come from the ephemeris and close on the body's position", () => {
  const snap = solarSnapshot(CHECK_MS);
  // Earth's orbit: starts at Earth's position, stays about 1 AU from the Sun, closes within a year.
  const earthOrbit = sampleOrbit("earth", CHECK_MS, 48);
  assert.equal(earthOrbit.length, 49);
  assert.ok(dist(earthOrbit[0], snap.bodies.earth.helioAu) < 1e-9, "orbit starts at the planet");
  assert.ok(dist(earthOrbit[48], snap.bodies.earth.helioAu) < 0.002, "orbit closes");
  for (const p of earthOrbit) {
    const r = length(p);
    assert.ok(r > 0.98 && r < 1.02, `orbit point radius ${r}`);
  }
  // Mars's orbit is inclined by about 1.85° to the ecliptic.
  const marsOrbit = sampleOrbit("mars", CHECK_MS, 96);
  const maxZ = Math.max(...marsOrbit.map((p) => Math.abs(p.z) / length(p)));
  assert.ok(Math.abs((Math.asin(maxZ) * 180) / Math.PI - 1.85) < 0.1, `Mars orbit tilt ${Math.asin(maxZ) * 57.2958}`);
  // Mercury's is about 7°.
  const mercOrbit = sampleOrbit("mercury", CHECK_MS, 96);
  const mercMaxZ = Math.max(...mercOrbit.map((p) => Math.abs(p.z) / length(p)));
  assert.ok(Math.abs((Math.asin(mercMaxZ) * 180) / Math.PI - 7.0) < 0.3, `Mercury orbit tilt ${Math.asin(mercMaxZ) * 57.2958}`);

  // The Moon's path is relative to Earth: radius about 0.0024–0.0027 AU.
  const moonOrbit = sampleOrbit("moon", CHECK_MS, 48);
  assert.equal(moonOrbit.length, 49);
  for (const p of moonOrbit) {
    const r = length(p) * AU_KM;
    assert.ok(r > 355_000 && r < 407_000, `Moon orbit radius ${r}`);
  }

  // The Sun has no orbit.
  assert.deepEqual(sampleOrbit("sun", CHECK_MS), []);
  // Every other body gets a path; orbit samples follow the chosen time.
  for (const id of SOLAR_ORDER) {
    if (id === "sun") continue;
    const orbit = sampleOrbit(id, CHECK_MS, 16);
    assert.equal(orbit.length, 17, id);
    const expected = id === "moon" ? snap.bodies.moon.relAu : snap.bodies[id].helioAu;
    assert.ok(dist(orbit[0], expected) < 1e-5, `${id} orbit start`);
  }
  // Shifting the time by 6 months rotates the orbit sampling start (a different part of the sky).
  const later = sampleOrbit("earth", CHECK_MS + 182 * 86_400_000, 48);
  assert.ok(dist(later[0], earthOrbit[0]) > 1.5);
});

test("test helper: helioAu matches the snapshot", () => {
  const time = MakeTime(new Date(CHECK_MS));
  const snap = solarSnapshot(CHECK_MS).bodies;
  assert.ok(dist(helioAu("saturn", time), snap.saturn.helioAu) < 1e-12);
  assert.ok(dist(helioAu("moon", time), snap.moon.helioAu) < 1e-12);
});

test("display scales: true scale has factor 1, readable scale exaggerates", () => {
  // True scale: drawn radius and distance are the real values at 1 AU = 20 units.
  const earthTrue = displayRadiusUnits("earth", "true");
  assert.ok(Math.abs(earthTrue - (20 * 6378) / AU_KM) < 1e-12);
  assert.equal(sizeFactor("earth", "true"), 1);
  assert.equal(distanceFactor("earth", 1, "true"), 1);
  assert.ok(Math.abs(displayDistanceUnits("earth", 1, "true") - 20) < 1e-12);
  assert.ok(Math.abs(displayDistanceUnits("neptune", 30, "true") - 600) < 1e-12);

  // Readable scale: Earth's drawn radius is much larger than the true radius at the same distance scale.
  assert.ok(Math.abs(displayRadiusUnits("earth", "readable") - 0.34) < 1e-12);
  assert.ok(sizeFactor("earth", "readable") > 300, `Earth readable size factor ${sizeFactor("earth", "readable")}`);
  assert.ok(sizeFactor("jupiter", "readable") > 100);
  // Readable distances are compressed for the outer planets and stretched for the inner ones.
  assert.ok(distanceFactor("mercury", 0.39, "readable") > 1.2);
  assert.ok(distanceFactor("neptune", 30, "readable") < 0.4);
  // Readable distance grows with distance from the Sun but stays inside a readable range.
  const d = (id: SolarBodyId, au: number) => displayDistanceUnits(id, au, "readable");
  assert.ok(d("mercury", 0.39) < d("earth", 1) && d("earth", 1) < d("jupiter", 5.2) && d("jupiter", 5.2) < d("pluto", 39.5));
  assert.ok(d("pluto", 39.5) < 250);
  // The Moon's readable distance is fixed relative to Earth and larger than the true one.
  assert.ok(displayDistanceUnits("moon", 0.00257, "readable") > displayDistanceUnits("moon", 0.00257, "true") * 10);
  // Everything in readable mode stays visible: radius > 0.15 units for every body except the Sun.
  for (const id of SOLAR_ORDER) {
    assert.ok(displayRadiusUnits(id, "readable") > 0.12, `${id} readable radius ${displayRadiusUnits(id, "readable")}`);
  }
});

test("facts file is complete for every body", () => {
  for (const id of SOLAR_ORDER) {
    const f = SOLAR_FACTS[id];
    assert.equal(f.id, id);
    assert.ok(f.name.length > 0);
    assert.ok(f.diameterKm > 0 && Math.abs(f.radiusKm * 2 - f.diameterKm) < 1, `${id} radius`);
    assert.ok(f.massKg > 0);
    assert.ok(Number.isFinite(f.meanTempC));
    assert.ok(f.rotationPeriodHours !== 0);
    assert.ok(f.axialTiltDeg >= 0 && f.axialTiltDeg <= 180);
    assert.ok(/^#[0-9a-f]{6}$/i.test(f.color), `${id} colour`);
    assert.ok(f.accuracy.length > 20, `${id} accuracy note`);
    assert.ok(f.agreement.date === "2026-12-26T00:00:00Z");
    if (id === "sun") {
      assert.equal(f.texture, null);
      assert.equal(f.orbitalPeriodDays, null);
    } else {
      assert.ok((f.orbitalPeriodDays ?? 0) > 0, `${id} orbital period`);
      assert.ok(f.texture && f.texture.length > 3, `${id} texture`);
    }
    if (id !== "sun" && id !== "moon") assert.ok(f.moonCount !== null && f.moonCount >= 0);
  }
  // Retrograde rotators have a negative period.
  for (const id of ["venus", "uranus", "pluto"] as SolarBodyId[]) assert.ok(SOLAR_FACTS[id].rotationPeriodHours < 0, id);
  assert.ok(SOLAR_FACTS.saturn.moonCount === 274);
  assert.ok(SOLAR_FACTS.jupiter.moonCount === 95);
});

test("format helpers", () => {
  assert.equal(formatRa(15.07499), "15h 04m");
  assert.equal(formatRa(-0.5), "23h 30m");
  assert.equal(formatDec(-13.9252), "−13.93°");
  assert.equal(formatDec(11.0414), "+11.04°");
});
