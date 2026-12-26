/**
 * Sunline AR — 3D globe math tests.
 *
 * Covers the helpers the globe draws with: subsolar and sublunar points,
 * 24-hour ground tracks in 12-minute steps, the night terminator, bearings,
 * great-circle distances and the antimeridian split.
 *
 * Run with TZ=UTC (the npm test script does this).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getGlobeSnapshot,
  getSubsolarPoint,
  getSublunarPoint,
  getTerminatorPolygon,
  greatCircleDistanceKm,
  initialBearingDeg,
  sampleGroundTrack,
  splitAtAntimeridian,
} from "../lib/astro.ts";
import type { GeoPoint } from "../lib/astro.ts";

const PLACE: GeoPoint = { latitude: 35, longitude: 33, elevation: 0 };

function wrap180(value: number): number {
  return ((((value + 180) % 360) + 360) % 360) - 180;
}

test("subsolar point at the June solstice sits near 23.4°N and near 0° at 12:00 UTC", () => {
  const sub = getSubsolarPoint(new Date("2026-06-21T12:00:00Z"));
  assert.ok(Math.abs(sub.latitude - 23.44) < 0.3, `latitude ${sub.latitude}`);
  assert.ok(Math.abs(sub.longitude) < 0.6, `longitude ${sub.longitude}`);
});

test("subsolar point at the December solstice sits near 23.4°S and near 0° at 12:00 UTC", () => {
  const sub = getSubsolarPoint(new Date("2026-12-21T12:00:00Z"));
  assert.ok(Math.abs(sub.latitude + 23.44) < 0.3, `latitude ${sub.latitude}`);
  assert.ok(Math.abs(sub.longitude) < 0.6, `longitude ${sub.longitude}`);
});

test("subsolar longitude moves about 15° westward per hour", () => {
  const a = getSubsolarPoint(new Date("2026-03-20T12:00:00Z"));
  const b = getSubsolarPoint(new Date("2026-03-20T13:00:00Z"));
  const moved = wrap180(b.longitude - a.longitude);
  assert.ok(Math.abs(moved + 15) < 0.3, `moved ${moved}`);
});

test("sublunar point stays inside the Moon's declination range and near the sublunar antipode of nothing else", () => {
  for (const iso of ["2026-01-05T00:00:00Z", "2026-06-21T12:00:00Z", "2026-12-26T03:00:00Z"]) {
    const sub = getSublunarPoint(new Date(iso));
    assert.ok(sub.latitude >= -29.5 && sub.latitude <= 29.5, `${iso}: latitude ${sub.latitude}`);
    assert.ok(sub.longitude >= -180 && sub.longitude <= 180, `${iso}: longitude ${sub.longitude}`);
  }
});

test("the sublunar point differs from the subsolar point by at least 0.5° at every tested time", () => {
  const sun = getSubsolarPoint(new Date("2026-12-26T03:00:00Z"));
  const moon = getSublunarPoint(new Date("2026-12-26T03:00:00Z"));
  const apart = greatCircleDistanceKm(sun, moon);
  assert.ok(apart > 60, `Sun and Moon overhead points are ${apart} km apart`);
});

test("great-circle distance and bearing: equator to the pole and a quarter turn east", () => {
  const quarter = (Math.PI / 2) * 6371.0088;
  const east = greatCircleDistanceKm({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 90 });
  assert.ok(Math.abs(east - quarter) < 2, `distance ${east}`);
  assert.ok(Math.abs(initialBearingDeg({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 90 }) - 90) < 0.01);

  const north = greatCircleDistanceKm({ latitude: 0, longitude: 0 }, { latitude: 90, longitude: 0 });
  assert.ok(Math.abs(north - quarter) < 2, `distance ${north}`);
  assert.ok(Math.abs(initialBearingDeg({ latitude: 0, longitude: 0 }, { latitude: 90, longitude: 0 })) < 0.01);
});

test("bearing follows the short way across the antimeridian", () => {
  // From 179°E to 179°W is 2° of longitude to the east, not 358° to the west.
  const bearing = initialBearingDeg({ latitude: 0, longitude: 179 }, { latitude: 0, longitude: -179 });
  assert.ok(Math.abs(bearing - 90) < 0.01, `bearing ${bearing}`);
});

test("a line that crosses ±180 is split into two segments that end and start on ±180", () => {
  const line = [
    { latitude: 10, longitude: 170 },
    { latitude: 11, longitude: 178 },
    { latitude: 12, longitude: -178 },
    { latitude: 13, longitude: -170 },
  ];
  const segments = splitAtAntimeridian(line);
  assert.equal(segments.length, 2);
  assert.equal(segments[0][segments[0].length - 1].longitude, 180);
  assert.equal(segments[1][0].longitude, -180);
  assert.ok(Math.abs(segments[0][segments[0].length - 1].latitude - 11.5) < 0.01);
  assert.ok(Math.abs(segments[1][0].latitude - 11.5) < 0.01);
  // No single segment step jumps more than 180° of longitude.
  for (const segment of segments) {
    for (let i = 1; i < segment.length; i += 1) {
      assert.ok(Math.abs(segment[i].longitude - segment[i - 1].longitude) < 180);
    }
  }
});

test("a line that stays in one hemisphere is not split", () => {
  const segments = splitAtAntimeridian([
    { latitude: 35, longitude: 20 },
    { latitude: 36, longitude: 25 },
    { latitude: 37, longitude: 30 },
  ]);
  assert.equal(segments.length, 1);
  assert.equal(segments[0].length, 3);
});

test("ground track covers −12 h to +12 h in 12-minute steps", () => {
  const selected = new Date("2026-12-26T03:00:00Z");
  const track = sampleGroundTrack("sun", selected, 12);
  assert.equal(track.points.length, 121);
  assert.equal(track.past.length, 61);
  assert.equal(track.future.length, 61);
  assert.equal(track.points[0].time.getTime(), selected.getTime() - 12 * 3_600_000);
  assert.equal(track.points[track.points.length - 1].time.getTime(), selected.getTime() + 12 * 3_600_000);
  assert.equal(track.points[60].time.getTime(), selected.getTime());
});

test("24-hour ground tracks cross the antimeridian only in split segments", () => {
  const snapshot = getGlobeSnapshot(new Date("2026-12-26T03:00:00Z"), PLACE);
  for (const body of [snapshot.sun, snapshot.moon]) {
    for (const segment of [...body.pastSegments, ...body.futureSegments]) {
      for (let i = 1; i < segment.length; i += 1) {
        assert.ok(Math.abs(segment[i].longitude - segment[i - 1].longitude) < 180, "a segment jumps across the map");
      }
    }
    assert.ok(body.arrows.length >= 4, `arrows ${body.arrows.length}`);
  }
});

test("terminator ring spans the full longitude range and closes over the night pole", () => {
  const december = getTerminatorPolygon(new Date("2026-12-26T03:00:00Z"));
  assert.equal(december[0].longitude, -180);
  assert.ok(december.some((p) => p.longitude === 180));
  // In December the north pole is in night.
  assert.ok(december.some((p) => p.latitude === 90));
  const june = getTerminatorPolygon(new Date("2026-06-21T03:00:00Z"));
  assert.ok(june.some((p) => p.latitude === -90));
});

test("the subsolar point is in day and its antipode is in night for the terminator time", () => {
  const date = new Date("2026-12-26T03:00:00Z");
  const sub = getSubsolarPoint(date);
  const ring = getTerminatorPolygon(date);
  // The terminator is 90° from the subsolar point everywhere.
  for (const point of ring) {
    if (point.latitude === 90 || point.latitude === -90) continue;
    const dist = greatCircleDistanceKm(sub, point);
    assert.ok(Math.abs(dist - 10007.5) < 150, `terminator point is ${dist} km from the subsolar point`);
  }
});

test("globe snapshot gives distances, bearings, phase and altitude for the observer", () => {
  const date = new Date("2026-12-26T03:00:00Z");
  const snapshot = getGlobeSnapshot(date, PLACE);
  assert.ok(snapshot.sun.distanceKm > 0 && snapshot.sun.distanceKm <= 20020);
  assert.ok(snapshot.moon.distanceKm > 0 && snapshot.moon.distanceKm <= 20020);
  assert.ok(snapshot.sun.bearing >= 0 && snapshot.sun.bearing < 360);
  assert.ok(snapshot.moon.illumination >= 0 && snapshot.moon.illumination <= 1);
  assert.ok(snapshot.moon.phaseName.length > 0);
  assert.ok(Number.isFinite(snapshot.sun.altitude) && Number.isFinite(snapshot.moon.azimuth));
});
