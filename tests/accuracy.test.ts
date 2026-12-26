/**
 * Sunline AR — engine accuracy suite.
 *
 * Compares the one central astronomy engine (astronomy-engine 2.1.19,
 * WMM2025 declination, Saemundsson refraction) with independent references:
 *   - U.S. Naval Observatory (USNO) Celestial Navigation and one-day APIs
 *   - NASA/JPL Horizons, DE441 ephemeris
 *   - NOAA/NCEI World Magnetic Model 2025 official test values
 *   - known spherical geometry
 *
 * The reference values are real values fetched from those services on
 * 2026-12-26 by scripts/fetch-accuracy-refs.mjs and stored, with the exact
 * source URLs and queries, in lib/accuracyRefs.json.
 *
 * Every test prints the measured worst error next to the tolerance and fails
 * when the error is outside the tolerance. The tolerances live in
 * lib/accuracy.ts (TOLERANCES); docs/ACCURACY.md explains them.
 *
 * Run with TZ=UTC (the npm test script does this) so local-time helpers are
 * deterministic. The accuracy measurements themselves do not depend on the
 * device time zone.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ACCURACY_CATEGORIES,
  ACCURACY_LIMITS,
  computeAccuracy,
  formatAccuracyNumber,
  formatAccuracyTable,
  type AccuracyRow,
} from "../lib/accuracy.ts";

const rows: AccuracyRow[] = computeAccuracy();

for (const category of ACCURACY_CATEGORIES) {
  test(`accuracy: ${category.label}`, () => {
    const group = rows.filter((row) => row.category === category.id);
    assert.ok(group.length > 0, `no accuracy rows for ${category.id}`);
    for (const row of group) {
      const measured = formatAccuracyNumber(row.measured, row.unit);
      const tolerance = formatAccuracyNumber(row.tolerance, row.unit);
      console.log(
        `  ${row.passed ? "PASS" : "FAIL"}  ${row.quantity}: worst ${measured} ${row.unit} (tolerance ${tolerance} ${row.unit}) — ${row.caseLabel} [${row.reference}]`,
      );
      assert.ok(
        row.measured <= row.tolerance,
        `${row.quantity} at ${row.caseLabel}: measured ${measured} ${row.unit} exceeds tolerance ${tolerance} ${row.unit} against ${row.reference}`,
      );
      assert.equal(row.passed, true, `${row.id} must be marked passed`);
    }
  });
}

test("accuracy: every check names its reference, method and unit", () => {
  assert.ok(rows.length >= 60, `expected at least 60 checks, got ${rows.length}`);
  assert.equal(new Set(rows.map((row) => row.id)).size, rows.length, "row ids must be unique");
  for (const row of rows) {
    assert.ok(row.reference.length > 2, `${row.id} reference`);
    assert.ok(row.referenceUrl.startsWith("https://") || row.reference === "Known geometry", `${row.id} reference URL`);
    assert.ok(row.method.length > 10, `${row.id} method`);
    assert.ok(row.unit.length > 0, `${row.id} unit`);
    assert.ok(Number.isFinite(row.measured) && row.measured >= 0, `${row.id} measured`);
    assert.ok(Number.isFinite(row.tolerance) && row.tolerance >= 0, `${row.id} tolerance`);
    assert.ok(row.caseLabel.length > 2, `${row.id} case label`);
  }
});

test("accuracy: tolerance report lists the known limits", () => {
  assert.ok(ACCURACY_LIMITS.length >= 5);
  for (const limit of ACCURACY_LIMITS) {
    assert.ok(limit.title.length > 3 && limit.text.length > 40, `limit "${limit.title}"`);
  }
});

test("accuracy: summary — every measured error is inside its tolerance", () => {
  console.log("");
  console.log(formatAccuracyTable(rows));
  const failed = rows.filter((row) => !row.passed);
  assert.deepEqual(
    failed.map((row) => row.id),
    [],
    `checks outside tolerance: ${failed.map((row) => `${row.id} (${row.measured} > ${row.tolerance} ${row.unit})`).join(", ")}`,
  );
});
