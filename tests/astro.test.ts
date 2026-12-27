/**
 * Sunline AR — Sun, Moon, projection, time and heading tests.
 *
 * Reference values for azimuth, altitude, parallax and refraction come from the
 * U.S. Naval Observatory "Celestial Navigation" API (aa.usno.navy.mil/api/celnav):
 *   hc   = geometric altitude of the centre (geocentric), degrees
 *   zn   = azimuth clockwise from true north, degrees
 *   pa   = parallax in altitude, degrees
 *   refr = refraction, degrees
 * Apparent altitude of the centre = hc - pa + refr.
 *
 * Rise/set times come from timeanddate.com (London and Sydney pages for the
 * given months) and are compared in UTC after converting the local times.
 *
 * Run with TZ=UTC (the npm test script does this) so local-time expectations
 * are deterministic.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import SunCalc from "suncalc";
import {
  DEG,
  atmosphericRefraction,
  alphaFromCompassHeading,
  formatEventTime,
  getDeclination,
  getMoonDetails,
  getMoonInfo,
  getMoonPosition,
  getNextMoonEvents,
  getNextSunEvents,
  getRawMoonPosition,
  getRawSunPosition,
  getScreenMarker,
  getSunDetails,
  getSunPosition,
  instantFromLocalDay,
  magneticToTrueHeading,
  manualViewAfterSwipe,
  sensorViewHeading,
  orientationToView,
  projectToScreen,
  sampleDayTrajectory,
  standardPressure,
  suncalcAzimuthToCompass,
  type CameraView,
  type GeoPoint,
} from "../lib/astro.ts";

const LONDON: GeoPoint = { latitude: 51.5074, longitude: -0.1278, elevation: 0 };
const SYDNEY: GeoPoint = { latitude: -33.8688, longitude: 151.2093, elevation: 0 };
const NEW_YORK: GeoPoint = { latitude: 40.7128, longitude: -74.006, elevation: 0 };

function assertNear(actual: number, expected: number, tolerance: number, label: string) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: got ${actual.toFixed(4)}, expected ${expected.toFixed(4)} ± ${tolerance}`,
  );
}

/* ------------------------------------------------------------------ */
/* 1. Azimuth                                                          */
/* ------------------------------------------------------------------ */

test("azimuth conversion: SunCalc radians from South → compass degrees from North", () => {
  assert.equal(suncalcAzimuthToCompass(0), 180); // South
  assert.equal(suncalcAzimuthToCompass(Math.PI / 2), 270); // West (positive = westward)
  assert.equal(suncalcAzimuthToCompass(-Math.PI / 2), 90); // East
  assert.ok(Math.abs(suncalcAzimuthToCompass(Math.PI) - 0) < 1e-9); // North
  assert.ok(Math.abs(suncalcAzimuthToCompass(-Math.PI) - 0) < 1e-9); // North
  assert.ok(Math.abs(suncalcAzimuthToCompass((3 * Math.PI) / 2) - 90) < 1e-9); // East
  assert.ok(Math.abs(suncalcAzimuthToCompass(-Math.PI / 4) - 135) < 1e-9); // South-East
});

test("mid-morning Sun in the southern hemisphere reads 90°–135° (E to SE)", () => {
  // Sydney, 15 Jan 2026, 09:00 AEDT (2026-01-14 22:00 UTC).
  // USNO: zn = 93.4137°, hc = 35.1447°, pa = 0.0020°, refr = 0.0237° → apparent 35.1663°.
  const date = new Date("2026-01-14T22:00:00Z");
  const sun = getSunPosition(date, SYDNEY);
  assert.ok(sun.azimuth >= 90 && sun.azimuth <= 135, `Sydney 09:00 Sun azimuth ${sun.azimuth}`);
  assertNear(sun.azimuth, 93.414, 0.05, "Sydney Sun azimuth (USNO zn)");
  assertNear(sun.altitude, 35.166, 0.05, "Sydney Sun apparent altitude (USNO)");
});

test("a view that faces North never shows the Sun from the South (180°)", () => {
  const northView: CameraView = { heading: 0, pitch: 0, hfov: 60, vfov: 45, width: 390, height: 844 };

  // The Sun due South, 30° up: behind the camera. It must not be drawn in the view.
  const south = projectToScreen(180, 30, northView);
  assert.equal(south.inFront, false);
  assert.equal(south.visible, false);
  const marker = getScreenMarker(180, 30, northView);
  assert.equal(marker.point.inFront, false);
  assert.notEqual(marker.arrow, null, "a body behind the camera gets an edge arrow");
  // The arrow sits on the left or right edge, never in the middle of the screen.
  assert.ok(marker.arrow && (marker.arrow.x < 40 || marker.arrow.x > 350), `arrow x ${marker.arrow?.x}`);
  assert.ok(Math.abs(marker.arrow!.x - northView.width / 2) > 20);

  // A little east of South (azimuth 170°) is still behind the north-facing camera.
  assert.equal(projectToScreen(170, 30, northView).inFront, false);
  assert.equal(projectToScreen(190, 30, northView).inFront, false);

  // But South in a view that faces South is dead centre.
  const southView: CameraView = { ...northView, heading: 180 };
  const centred = projectToScreen(180, 30, southView);
  assert.equal(centred.inFront, true);
  assertNear(centred.x, 195, 1e-6, "South azimuth in a south-facing view, x");

  // North in a north-facing view is dead centre too.
  const north = projectToScreen(0, 30, northView);
  assert.equal(north.inFront, true);
  assertNear(north.x, 195, 1e-6, "North azimuth in a north-facing view, x");

  // East of North (30°) shows to the RIGHT of centre; West of North (330°) to the left.
  assert.ok(projectToScreen(30, 30, northView).x > 195);
  assert.ok(projectToScreen(330, 30, northView).x < 195);
});

test("a change of view, heading, pitch or swipe never changes stored Sun or Moon azimuth or altitude", () => {
  const date = new Date("2026-06-21T12:00:00Z");
  const sun = getSunPosition(date, LONDON);
  const moon = getMoonInfo(date, LONDON);
  const sunStored = { azimuth: sun.azimuth, altitude: sun.altitude };
  const moonStored = { azimuth: moon.azimuth, altitude: moon.altitude };

  const fixedView: CameraView = { heading: 0, pitch: 0, hfov: 60, vfov: 45, width: 390, height: 844 };
  const baselineSun = getScreenMarker(sun.azimuth, sun.altitude, fixedView);
  const baselineMoon = getScreenMarker(moon.azimuth, moon.altitude, fixedView);

  // Same instant and place: sweep the view through many headings, pitches and fields of view.
  for (const heading of [0, 45, 90, 180, 270, 359]) {
    for (const pitch of [-45, 0, 30, 88]) {
      for (const hfov of [35, 60, 90]) {
        const view: CameraView = { heading, pitch, hfov, vfov: hfov * 0.75, width: 390, height: 844, centerY: 380 };
        const sunMarker = getScreenMarker(sun.azimuth, sun.altitude, view);
        const moonMarker = getScreenMarker(moon.azimuth, moon.altitude, view);
        // Screen marker positions come only from the stored position and the view.
        assert.deepEqual(sunMarker.point, projectToScreen(sun.azimuth, sun.altitude, view));
        assert.deepEqual(moonMarker.point, projectToScreen(moon.azimuth, moon.altitude, view));
        assert.ok(Number.isFinite(sunMarker.point.x) && Number.isFinite(sunMarker.point.y));
        assert.ok(Number.isFinite(moonMarker.point.x) && Number.isFinite(moonMarker.point.y));
        assert.deepEqual({ azimuth: sun.azimuth, altitude: sun.altitude }, sunStored);
        assert.deepEqual({ azimuth: moon.azimuth, altitude: moon.altitude }, moonStored);
      }
    }
  }

  // A swipe in manual mode changes only the view heading and pitch.
  let heading = 123;
  let pitch = 12;
  for (const [dx, dy] of [[80, 0], [-200, 90], [0, -400], [25, 25]]) {
    const next = manualViewAfterSwipe(heading, pitch, dx, dy, 60, 45, 390, 844);
    heading = next.heading;
    pitch = next.pitch;
    assert.ok(heading >= 0 && heading < 360);
    assert.ok(pitch >= -85 && pitch <= 85);
    assert.deepEqual({ azimuth: sun.azimuth, altitude: sun.altitude }, sunStored);
    assert.deepEqual({ azimuth: moon.azimuth, altitude: moon.altitude }, moonStored);
  }
  // Swipes leave the bodies untouched, so the same view gives the same markers.
  assert.deepEqual(getScreenMarker(sun.azimuth, sun.altitude, fixedView), baselineSun);
  assert.deepEqual(getScreenMarker(moon.azimuth, moon.altitude, fixedView), baselineMoon);

  // Live compass heading has no swipe offset: it depends only on magnetic heading,
  // declination and calibration, so turning the phone moves the view and never the bodies.
  assert.equal(sensorViewHeading(350, 2.5, 0), 352.5);
  assert.equal(sensorViewHeading(350, 2.5, 1.5), 354);
  assert.equal(sensorViewHeading(10, -3, 0), 7);
});

test("a marker inside the view sits at the exact projected point, with no edge clamp", () => {
  const date = new Date("2026-06-21T12:00:00Z");
  const sun = getSunPosition(date, LONDON);
  const insets = { top: 52, right: 0, bottom: 230, left: 0 };
  const view: CameraView = { heading: sun.azimuth, pitch: sun.altitude, hfov: 60, vfov: 45, width: 390, height: 844, centerY: 400 };
  const marker = getScreenMarker(sun.azimuth, sun.altitude, view, insets, 30);
  assert.equal(marker.arrow, null);
  assertNear(marker.point.x, 195, 1e-9, "Sun at its own azimuth sits at the viewport centre, x");
  assertNear(marker.point.y, 400, 1e-9, "Sun at its own altitude sits at the viewport centre, y");

  // Off the safe rectangle the Sun gets an edge arrow; its true projection is unchanged.
  const away: CameraView = { ...view, heading: sun.azimuth + 120, pitch: sun.altitude };
  const off = getScreenMarker(sun.azimuth, sun.altitude, away, insets, 30);
  assert.notEqual(off.arrow, null);
  assert.deepEqual(off.point, projectToScreen(sun.azimuth, sun.altitude, away));
});

/* ------------------------------------------------------------------ */
/* 2. Sun and Moon positions against the USNO almanac                  */
/* ------------------------------------------------------------------ */

type UsnoCase = {
  name: string;
  date: string;
  location: GeoPoint;
  sun: { hc: number; zn: number; pa: number; refr: number };
  moon: { hc: number; zn: number; pa: number; refr: number; illum: number };
};

const USNO_CASES: UsnoCase[] = [
  {
    name: "Sydney 2026-01-15 09:00 AEDT (2026-01-14 22:00 UTC)",
    date: "2026-01-14T22:00:00Z",
    location: SYDNEY,
    sun: { hc: 35.144654, zn: 93.413722, pa: 0.002029, refr: 0.023714 },
    moon: { hc: 76.858153, zn: 62.923869, pa: 0.206964, refr: 0.004, illum: 14 },
  },
  {
    name: "London 2026-06-21 12:00 UTC",
    date: "2026-06-21T12:00:00Z",
    location: LONDON,
    sun: { hc: 61.926861, zn: 178.864796, pa: 0.001122, refr: 0.008937 },
    moon: { hc: 2.999676, zn: 93.700263, pa: 0.944065, refr: 0.296103, illum: 46 },
  },
  {
    name: "London 2026-12-25 12:00 UTC",
    date: "2026-12-25T12:00:00Z",
    location: LONDON,
    sun: { hc: 15.106718, zn: 179.867635, pa: 0.002391, refr: 0.060994 },
    moon: { hc: -12.304, zn: 338.815, pa: 0.991, refr: 0, illum: 97 },
  },
  {
    name: "New York 2026-03-20 09:00 EDT (13:00 UTC)",
    date: "2026-03-20T13:00:00Z",
    location: NEW_YORK,
    sun: { hc: 21.6382, zn: 110.004083, pa: 0.002276, refr: 0.041867 },
    moon: { hc: 16.38262, zn: 89.770774, pa: 0.953586, refr: 0.059692, illum: 3 },
  },
];

for (const c of USNO_CASES) {
  test(`Sun matches USNO at ${c.name}`, () => {
    const date = new Date(c.date);
    const sun = getSunDetails(date, c.location);
    const apparent = c.sun.hc - c.sun.pa + c.sun.refr;

    assertNear(sun.azimuth, c.sun.zn, 0.05, "azimuth (USNO zn)");
    assertNear(sun.corrections.geometricAltitude, c.sun.hc, 0.05, "geometric altitude (USNO hc)");
    assertNear(sun.altitude, apparent, 0.03, "apparent altitude (USNO hc − pa + refr)");
    assertNear(sun.corrections.parallax, c.sun.pa, 0.005, "Sun parallax (USNO pa)");
    // The correction chain closes exactly: apparent = geometric − parallax + refraction.
    assertNear(
      sun.corrections.geometricAltitude - sun.corrections.parallax + sun.corrections.refraction,
      sun.altitude,
      1e-9,
      "correction chain",
    );
  });

  test(`Moon matches USNO at ${c.name}`, () => {
    const date = new Date(c.date);
    const moon = getMoonDetails(date, c.location);
    const apparent = c.moon.hc - c.moon.pa + c.moon.refr;

    assertNear(moon.azimuth, c.moon.zn, 0.05, "azimuth (USNO zn)");
    assertNear(moon.corrections.geometricAltitude, c.moon.hc, 0.05, "geometric altitude (USNO hc)");
    assertNear(moon.corrections.parallax, c.moon.pa, 0.02, "Moon parallax (USNO pa)");
    assertNear(moon.altitude, apparent, 0.05, "apparent altitude (USNO hc − pa + refr)");
    assert.ok(
      Math.abs(Math.round(moon.illumination * 100) - c.moon.illum) <= 1,
      `illumination ${(moon.illumination * 100).toFixed(2)}% vs USNO ${c.moon.illum}%`,
    );
    assertNear(
      moon.corrections.geometricAltitude - moon.corrections.parallax + moon.corrections.refraction,
      moon.altitude,
      1e-9,
      "correction chain",
    );
  });
}

test("Moon parallax in altitude is up to ~1° and falls to zero near the zenith", () => {
  // London 2026-06-21 12:00 UTC: Moon low (3°), parallax 0.944°.
  const low = getMoonDetails(new Date("2026-06-21T12:00:00Z"), LONDON);
  assert.ok(low.corrections.parallax > 0.9 && low.corrections.parallax < 1.05);
  assert.ok(low.corrections.horizontalParallax > 0.9 && low.corrections.horizontalParallax < 1.06);

  // Sydney 2026-01-15 09:00 AEDT: Moon high (76.9°), parallax 0.207°.
  const high = getMoonDetails(new Date("2026-01-14T22:00:00Z"), SYDNEY);
  assert.ok(high.corrections.parallax > 0.15 && high.corrections.parallax < 0.3);
  assert.ok(high.corrections.topocentricAltitude < high.corrections.geometricAltitude);
  // First-order rule: parallax ≈ horizontal parallax · cos(altitude) (good to ~0.005°).
  assertNear(
    high.corrections.parallax,
    high.corrections.horizontalParallax * Math.cos(high.corrections.geometricAltitude * (Math.PI / 180)),
    0.01,
    "parallax ≈ π·cos(h)",
  );
});

test("SunCalc's own series is kept as raw data and the difference is exposed", () => {
  const date = new Date("2026-03-20T13:00:00Z");
  const raw = getRawSunPosition(date, NEW_YORK);
  const sun = getSunDetails(date, NEW_YORK);

  // Raw values are exactly SunCalc for that instant (radians → compass degrees).
  const pure = SunCalc.getPosition(date, NEW_YORK.latitude, NEW_YORK.longitude);
  assertNear(raw.azimuth, suncalcAzimuthToCompass(pure.azimuth), 1e-9, "raw azimuth vs pure SunCalc");
  assertNear(raw.altitude, pure.altitude * DEG, 1e-9, "raw altitude vs pure SunCalc");

  // The accurate Sun rises 0.2° above SunCalc's value at this place and time.
  assertNear(sun.corrections.ephemerisDeltaAltitude, 0.213, 0.05, "ephemeris change of altitude");
  assertNear(sun.corrections.ephemerisDeltaAzimuth, -0.038, 0.05, "ephemeris change of azimuth");
  assert.equal(sun.corrections.suncalcAzimuth, raw.azimuth);
  assert.equal(sun.corrections.suncalcAltitude, raw.altitude);

  // Same check for the Moon: SunCalc's raw altitude at this instant is what getRawMoonPosition returns.
  const rawMoon = getRawMoonPosition(date, NEW_YORK);
  const pureMoon = SunCalc.getMoonPosition(date, NEW_YORK.latitude, NEW_YORK.longitude);
  assertNear(rawMoon.altitude, pureMoon.altitude * DEG, 1e-9, "raw Moon altitude vs pure SunCalc");
  const moon = getMoonDetails(date, NEW_YORK);
  assert.equal(moon.corrections.suncalcAltitude, rawMoon.altitude);
  // Moon parallax pushes the topocentric altitude down by ~0.95° here.
  assertNear(moon.corrections.geometricAltitude - moon.corrections.parallax, moon.corrections.topocentricAltitude, 1e-9, "topocentric");
});

/* ------------------------------------------------------------------ */
/* 3. Refraction                                                       */
/* ------------------------------------------------------------------ */

test("atmospheric refraction lifts the horizon by about 0.5° and vanishes overhead", () => {
  // A body whose true (topocentric) altitude is 0° is lifted by about 0.5°.
  const horizon = atmosphericRefraction(0, 0);
  assert.ok(horizon > 0.45 && horizon < 0.6, `refraction at 0° = ${horizon}`);
  assertNear(horizon, 0.485, 0.03, "refraction at true altitude 0°");

  // A body whose true altitude is −0.57° appears exactly on the apparent horizon (0°).
  assertNear(-0.57 + atmosphericRefraction(-0.57, 0), 0, 0.02, "apparent altitude at true −0.57°");

  const at45 = atmosphericRefraction(45, 0);
  assert.ok(at45 > 0.014 && at45 < 0.02, `refraction at 45° = ${at45}`);

  assert.ok(atmosphericRefraction(89.9, 0) < 0.001);
  assert.equal(atmosphericRefraction(-8, 0), 0);
  assert.ok(atmosphericRefraction(-2, 0) > 0.3, "still lifted just below the horizon");
});

test("refraction is smaller high above sea level", () => {
  const sea = atmosphericRefraction(2, 0);
  const mountain = atmosphericRefraction(2, 4000);
  assert.ok(mountain < sea, "thinner air on a mountain bends less");
  assert.ok(mountain > sea * 0.5);
  assert.ok(Math.abs(standardPressure(0) - 1013.25) < 0.01);
  assert.ok(standardPressure(4000) < 650);
});

/* ------------------------------------------------------------------ */
/* 4. Exact instant (date picker + minute slider)                      */
/* ------------------------------------------------------------------ */

test("instantFromLocalDay maps a local wall-clock minute to the exact Date (TZ=UTC here)", () => {
  const day = new Date(2026, 5, 21); // 21 June 2026, local midnight
  const instant = instantFromLocalDay(day, 13 * 60);
  assert.equal(instant.getFullYear(), 2026);
  assert.equal(instant.getMonth(), 5);
  assert.equal(instant.getDate(), 21);
  assert.equal(instant.getHours(), 13);
  assert.equal(instant.getMinutes(), 0);
  assert.equal(instant.toISOString(), "2026-06-21T13:00:00.000Z");
});

test("a scrubbed minute uses the pure SunCalc instant and agrees with the detailed pipeline", () => {
  // Scrub to 13:00 local on 21 June 2026 in London (12:00 UTC in the test zone).
  const day = new Date(2026, 5, 21);
  const instant = instantFromLocalDay(day, 13 * 60);
  assert.equal(instant.toISOString(), "2026-06-21T13:00:00.000Z");

  const sun = getSunPosition(instant, LONDON);
  const details = getSunDetails(instant, LONDON);
  assert.equal(sun.azimuth, details.azimuth);
  assert.equal(sun.altitude, details.altitude);

  // Raw SunCalc for the same Date object (what SunCalc returns for this exact instant).
  const pure = SunCalc.getPosition(instant, LONDON.latitude, LONDON.longitude);
  assertNear(details.corrections.suncalcAzimuth, suncalcAzimuthToCompass(pure.azimuth), 1e-12, "raw azimuth at the scrubbed instant");
  assertNear(details.corrections.suncalcAltitude, pure.altitude * DEG, 1e-12, "raw altitude at the scrubbed instant");

  // Moving the slider by one minute changes the answer in a small, continuous way.
  const nextMinute = getSunPosition(instantFromLocalDay(day, 13 * 60 + 1), LONDON);
  assert.ok(Math.abs(nextMinute.azimuth - sun.azimuth) < 1 && Math.abs(nextMinute.altitude - sun.altitude) < 1);
  assert.ok(Math.abs(nextMinute.azimuth - sun.azimuth) > 0.001);
});

test("the trajectory arcs use the same functions as the icons for every sample", () => {
  const day = new Date(2026, 5, 21);
  const samples = sampleDayTrajectory(day, LONDON, 15);
  assert.equal(samples.length, 97); // 00:00 → 24:00 every 15 minutes

  for (const sample of samples) {
    assert.equal(sample.time.getHours() * 60 + sample.time.getMinutes(), sample.minutes % 1440);
    assert.deepEqual(sample.sun, getSunPosition(sample.time, LONDON));
    assert.deepEqual(sample.moon, getMoonPosition(sample.time, LONDON));
  }

  // The 13:00 sample is identical to the icon position at 13:00.
  const at13 = samples.find((s) => s.minutes === 13 * 60)!;
  const icon = getSunPosition(instantFromLocalDay(day, 13 * 60), LONDON);
  assert.deepEqual(at13.sun, icon);
});

/* ------------------------------------------------------------------ */
/* 5. Rise and set vs timeanddate.com                                  */
/* ------------------------------------------------------------------ */

function minutesBetween(a: Date, b: Date): number {
  return Math.abs(a.getTime() - b.getTime()) / 60_000;
}

test("rise and set times match timeanddate.com (London, June 2026)", () => {
  // timeanddate.com: 21 June 2026, London: sunrise 4:43 am BST (03:43 UTC), sunset 9:21 pm BST (20:21 UTC).
  const events = getNextSunEvents(new Date("2026-06-21T12:00:00Z"), LONDON);
  assert.ok(events.rise && events.set);
  assert.ok(minutesBetween(events.rise!, new Date("2026-06-22T03:43:00Z")) <= 2, `sunrise ${events.rise!.toISOString()}`);
  assert.ok(minutesBetween(events.set!, new Date("2026-06-21T20:21:00Z")) <= 2, `sunset ${events.set!.toISOString()}`);
  // Local time display: the sunrise is on the next local day.
  assert.equal(formatEventTime(events.rise, new Date("2026-06-21T12:00:00Z")), "Mon 03:43");
  assert.equal(formatEventTime(events.set, new Date("2026-06-21T12:00:00Z")), "20:21");
});

test("rise and set times match timeanddate.com (London, December 2026)", () => {
  // timeanddate.com: 25 December 2026, London: sunrise 8:05 am, sunset 3:55 pm (GMT = UTC).
  const noon = new Date("2026-12-25T12:00:00Z");
  const sun = getNextSunEvents(noon, LONDON);
  assert.ok(sun.rise && sun.set);
  assert.ok(minutesBetween(sun.set!, new Date("2026-12-25T15:55:00Z")) <= 2, `sunset ${sun.set!.toISOString()}`);
  assert.ok(minutesBetween(sun.rise!, new Date("2026-12-26T08:05:00Z")) <= 2, `sunrise ${sun.rise!.toISOString()}`);

  // timeanddate.com moon page: 25 December 2026, London: moonset 9:39 am, moonrise 5:39 pm;
  // next moonset on 26 December 10:07 am.
  const moonStart = getNextMoonEvents(new Date("2026-12-25T00:00:00Z"), LONDON);
  assert.ok(moonStart.rise && moonStart.set);
  assert.ok(minutesBetween(moonStart.set!, new Date("2026-12-25T09:39:00Z")) <= 2, `moonset ${moonStart.set!.toISOString()}`);
  assert.ok(minutesBetween(moonStart.rise!, new Date("2026-12-25T17:39:00Z")) <= 2, `moonrise ${moonStart.rise!.toISOString()}`);

  const moonNoon = getNextMoonEvents(noon, LONDON);
  assert.ok(moonNoon.rise && moonNoon.set);
  assert.ok(minutesBetween(moonNoon.rise!, new Date("2026-12-25T17:39:00Z")) <= 2, `moonrise ${moonNoon.rise!.toISOString()}`);
  assert.ok(minutesBetween(moonNoon.set!, new Date("2026-12-26T10:07:00Z")) <= 3, `moonset ${moonNoon.set!.toISOString()}`);
});

test("rise and set times match timeanddate.com (Sydney, January 2026)", () => {
  // timeanddate.com: 15 January 2026, Sydney: sunrise 5:59 am AEDT (2026-01-14 18:59 UTC),
  // sunset 8:08 pm AEDT (2026-01-15 09:08 UTC).
  const events = getNextSunEvents(new Date("2026-01-14T12:00:00Z"), SYDNEY);
  assert.ok(events.rise && events.set);
  assert.ok(minutesBetween(events.rise!, new Date("2026-01-14T18:59:00Z")) <= 2, `sunrise ${events.rise!.toISOString()}`);
  assert.ok(minutesBetween(events.set!, new Date("2026-01-15T09:08:00Z")) <= 2, `sunset ${events.set!.toISOString()}`);
});

test("rise and set use the same corrected positions (the Moon is on the horizon at its rise)", () => {
  const before = new Date("2026-12-25T17:35:00Z");
  const events = getNextMoonEvents(before, LONDON);
  assert.ok(events.rise);
  const atRise = getMoonDetails(events.rise!, LONDON);
  // At moonrise the upper limb touches the horizon: true centre ≈ −(34′ refraction + 15.5′ radius) ≈ −0.83°,
  // and after refraction the apparent centre is about one lunar radius below 0°.
  assert.ok(atRise.corrections.topocentricAltitude > -1.0 && atRise.corrections.topocentricAltitude < -0.65, `topocentric at rise: ${atRise.corrections.topocentricAltitude}`);
  assert.ok(atRise.altitude > -0.5 && atRise.altitude < 0, `Moon apparent altitude at rise: ${atRise.altitude}`);
  assertNear(-atRise.angularDiameter / 2, atRise.altitude, 0.2, "apparent centre at rise ≈ −radius");
});

/* ------------------------------------------------------------------ */
/* 6. Heading: magnetic → true north                                   */
/* ------------------------------------------------------------------ */

test("true heading = magnetic heading + declination, wrapped to 0–360°", () => {
  assertNear(magneticToTrueHeading(355, 7), 2, 1e-9, "355° magnetic + 7° east");
  assertNear(magneticToTrueHeading(350, -12), 338, 1e-9, "350° magnetic − 12° west");
  assertNear(magneticToTrueHeading(0, 12.8), 12.8, 1e-9, "0° magnetic + 12.8° east");
  assertNear(magneticToTrueHeading(100, 0), 100, 1e-9, "100° magnetic, no declination");

  // London in June 2026: declination is about +1.16° east (WMM2025).
  const declination = getDeclination(new Date("2026-06-21T12:00:00Z"), LONDON);
  assertNear(declination, 1.16, 0.1, "London declination 2026");
  assertNear(magneticToTrueHeading(180, declination), 181.16, 0.1, "London true bearing of magnetic south");
});

test("the compass reading is treated as magnetic for both Android and iOS inputs", () => {
  // Android: deviceorientationabsolute alpha → heading (magnetic).
  // Phone held upright, top of the screen pointing East: alpha = 360 − 90 = 270 → heading 90.
  const android = orientationToView(270, 90, 0);
  assertNear(android.heading, 90, 1e-9, "Android alpha 270 (upright) → heading 90°");
  assertNear(android.pitch, 0, 1e-9, "upright phone pitch");
  // iOS: webkitCompassHeading 90 (magnetic east) → alpha 270 gives the same heading.
  const ios = orientationToView(alphaFromCompassHeading(90), 90, 0);
  assertNear(ios.heading, 90, 1e-9, "iOS compass heading 90 → heading 90°");
  // Holding the phone upright facing the horizon: the camera looks forward, pitch 0.
  const upright = orientationToView(alphaFromCompassHeading(135), 90, 0);
  assertNear(upright.heading, 135, 0.5, "upright phone heading");
  assertNear(upright.pitch, 0, 0.5, "upright phone pitch");
});

/* ------------------------------------------------------------------ */
/* 7. Location helpers                                                 */
/* ------------------------------------------------------------------ */

test("elevation feeds refraction and the Moon parallax", () => {
  const date = new Date("2026-06-21T12:00:00Z");
  const sea = getMoonDetails(date, { ...LONDON, elevation: 0 });
  const mountain = getMoonDetails(date, { ...LONDON, elevation: 3000 });
  assert.ok(mountain.corrections.refraction < sea.corrections.refraction, "less refraction on the mountain");
  assert.ok(
    mountain.corrections.horizontalParallax >= sea.corrections.horizontalParallax,
    "the observer is farther from the Earth's centre, so the horizontal parallax grows a little",
  );
  // The parallax in altitude barely changes with height (less than 0.01°).
  assert.ok(Math.abs(mountain.corrections.parallax - sea.corrections.parallax) < 0.01);
  const sunSea = getSunDetails(date, { ...LONDON, elevation: 0 });
  const sunHigh = getSunDetails(date, { ...LONDON, elevation: 3000 });
  assert.ok(Math.abs(sunHigh.altitude - sunSea.altitude) < 0.01);
  assert.ok(sunHigh.corrections.refraction < sunSea.corrections.refraction);
});
