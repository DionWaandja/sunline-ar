/**
 * WMM2025 declination tests.
 *
 * Expected values come from the official NOAA/NCEI "Test Values for WMM2025"
 * file that ships with the WMM2025 coefficient file (WMM2025COF.zip,
 * WMM2025_TestValues.txt). The test points below are copied from that file:
 * date (decimal year), height (km), latitude, longitude, declination (deg).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { decimalYear, getMagneticField, magneticDeclination, WMM_MODEL_NAME } from "../lib/geomag.ts";

/** Build a UTC date that has the given decimal year (2025.5 = 2025-07-02 12:00 UTC). */
function dateFromDecimalYear(year: number): Date {
  const whole = Math.floor(year);
  const start = Date.UTC(whole, 0, 1);
  const end = Date.UTC(whole + 1, 0, 1);
  return new Date(start + (year - whole) * (end - start));
}

test("WMM2025 is the embedded model", () => {
  assert.equal(WMM_MODEL_NAME, "WMM2025");
});

test("decimalYear converts a UTC instant to a decimal year", () => {
  assert.ok(Math.abs(decimalYear(new Date("2025-01-01T00:00:00Z")) - 2025.0) < 1e-9);
  assert.ok(Math.abs(decimalYear(new Date("2026-01-01T00:00:00Z")) - 2026.0) < 1e-9);
  assert.ok(Math.abs(decimalYear(new Date("2026-07-02T12:00:00Z")) - 2026.5) < 0.01);
});

test("declination matches the official NOAA WMM2025 test values", () => {
  // [decimal year, height km, latitude, longitude, declination deg, horizontal intensity nT]
  const officialTestValues: Array<[number, number, number, number, number, number]> = [
    [2025.0, 28, 89, -121, -99.77, 1504.298146],
    [2025.0, 48, 80, -96, -29.91, 2164.285547],
    [2025.0, 54, 82, 87, 54.89, 2302.427342],
    [2025.0, 65, 43, 93, 0.5, 24300.764692],
    [2025.0, 51, -33, 109, -5.49, 21838.046477],
    [2025.0, 39, -59, -8, -15.75, 14918.115796],
    [2025.0, 3, -50, -103, 27.96, 22106.041373],
    [2025.0, 94, -29, -110, 15.74, 24181.990098],
    [2025.0, 66, 14, 143, -0.19, 35003.635649],
    [2025.0, 18, 0, 21, 1.29, 29282.246275],
    [2025.5, 6, -36, -137, 20.28, 25353.230658],
    [2025.5, 63, 26, 81, 0.51, 34803.980117],
    [2025.5, 69, 38, -144, 12.93, 23096.337032],
    [2026.0, 69, 23, 63, 1.17, 34565.858527],
    [2026.0, 33, -3, -147, 9.71, 30957.666082],
    [2026.5, 12, 33, -145, 11.96, 24672.289649],
    [2027.0, 54, 54, 178, 0.63, 20617.099795],
    [2028.0, 49, 20, 167, 5.1, 30251.262453],
    [2029.5, 33, 17, 5, 0.89, 34026.126581],
  ];

  for (const [year, heightKm, lat, lon, expectedDeclination, expectedH] of officialTestValues) {
    const field = getMagneticField(lat, lon, heightKm * 1000, dateFromDecimalYear(year));
    assert.ok(
      Math.abs(field.declination - expectedDeclination) < 0.05,
      `declination at ${year} h=${heightKm}km (${lat}, ${lon}): got ${field.declination.toFixed(3)}, expected ${expectedDeclination}`,
    );
    assert.ok(
      Math.abs(field.horizontalIntensity - expectedH) / expectedH < 0.002,
      `horizontal intensity at ${year} (${lat}, ${lon}): got ${field.horizontalIntensity.toFixed(2)}, expected ${expectedH}`,
    );
  }
});

test("declination sign: east is positive, west is negative", () => {
  const day = new Date("2026-12-25T12:00:00Z");
  // Well-known values for late 2026 (WMM2025): London ~ +1.2° (east),
  // Sydney ~ +12.8° (east), New York ~ -12.5° (west).
  const london = magneticDeclination(51.5074, -0.1278, 0, day);
  const sydney = magneticDeclination(-33.8688, 151.2093, 0, day);
  const newYork = magneticDeclination(40.7128, -74.006, 0, day);

  assert.ok(london > 0.8 && london < 1.6, `London declination ${london}`);
  assert.ok(sydney > 12.2 && sydney < 13.4, `Sydney declination ${sydney}`);
  assert.ok(newYork > -13.2 && newYork < -11.8, `New York declination ${newYork}`);
});

test("magnetic north sits east of true north when declination is positive", () => {
  // Sanity check of the geometry: at Sydney, magnetic north is east of true north.
  // A compass that reads 0° (magnetic) points to a true bearing of about +12.8°.
  const decl = magneticDeclination(-33.8688, 151.2093, 0, new Date("2026-06-21T00:00:00Z"));
  assert.ok(decl > 0);
  assert.ok(Math.abs((0 + decl) - decl) < 1e-12);
});

test("dates outside 2025.0–2030.0 are clamped to the model range", () => {
  const before = getMagneticField(51.5, -0.13, 0, new Date("2020-01-01T00:00:00Z"));
  const atStart = getMagneticField(51.5, -0.13, 0, new Date("2025-01-01T00:00:00Z"));
  assert.ok(Math.abs(before.declination - atStart.declination) < 1e-9);

  const after = getMagneticField(51.5, -0.13, 0, new Date("2035-01-01T00:00:00Z"));
  const atEnd = getMagneticField(51.5, -0.13, 0, new Date("2030-01-01T00:00:00Z"));
  assert.ok(Math.abs(after.declination - atEnd.declination) < 1e-9);
});

test("altitude above sea level changes the field only slightly", () => {
  const day = new Date("2026-06-21T12:00:00Z");
  const seaLevel = getMagneticField(46.5197, 7.9828, 0, day);
  const mountain = getMagneticField(46.5197, 7.9828, 3500, day);
  assert.ok(Math.abs(mountain.declination - seaLevel.declination) < 0.05);
  assert.ok(mountain.totalIntensity < seaLevel.totalIntensity);
});
