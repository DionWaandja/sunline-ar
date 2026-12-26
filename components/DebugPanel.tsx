"use client";

import { useEffect, useMemo, useState } from "react";
import {
  cardinal16,
  dayKey,
  formatClock,
  formatDeclination,
  formatDegrees,
  formatLocalDateTime,
  formatSignedDegrees,
  formatUtcDateTime,
  formatUtcOffset,
  getDeclination,
  getMoonDetails,
  getNextMoonEvents,
  getNextSunEvents,
  getRawMoonPosition,
  getRawSunPosition,
  getSunDetails,
  getScreenMarker,
  instantFromLocalDay,
  isValidLatitude,
  isValidLongitude,
  minutesOfDay,
  observerElevation,
  parseDayKey,
  standardPressure,
  verticalFovFor,
  type GeoPoint,
} from "@/lib/astro";
import {
  DEFAULT_LOCATION,
  ELEVATION_MAX,
  ELEVATION_MIN,
  LOW_ACCURACY_METERS,
  STORAGE_KEYS,
  isGeoPoint,
  isValidElevation,
} from "@/lib/config";
import { WMM_MODEL_NAME } from "@/lib/geomag";
import { ACCURACY_CATEGORIES, computeAccuracy, formatAccuracyNumber } from "@/lib/accuracy";

const FIXED_FOV = 60;
const PREVIEW_WIDTH = 390;
const PREVIEW_HEIGHT = 844;

function signed(value: number, digits = 2): string {
  const rounded = Number(value.toFixed(digits));
  const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "";
  return `${sign}${Math.abs(rounded).toFixed(digits)}°`;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** "HH:MM" → minutes after midnight, or null. */
function parseTimeText(text: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export default function DebugPanel() {
  const [latText, setLatText] = useState(DEFAULT_LOCATION.latitude.toFixed(4));
  const [lonText, setLonText] = useState(DEFAULT_LOCATION.longitude.toFixed(4));
  const [altText, setAltText] = useState("0");
  const [dateStr, setDateStr] = useState(() => dayKey(new Date()));
  const [timeText, setTimeText] = useState(() => formatClock(new Date()));
  const [savedAccuracy, setSavedAccuracy] = useState<number | null>(null);
  const [testMagnetic, setTestMagnetic] = useState("0");
  const [viewHeading, setViewHeading] = useState("0");

  // Start from the coordinates the tracker saved on this device, if any.
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        /* offline support is optional */
      });
    }
    try {
      const raw = window.localStorage.getItem(STORAGE_KEYS.location);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (!isGeoPoint(parsed)) return;
      const record = parsed as Record<string, unknown>;
      setLatText(parsed.latitude.toFixed(4));
      setLonText(parsed.longitude.toFixed(4));
      setAltText(String(Math.round(observerElevation(parsed))));
      setSavedAccuracy(
        typeof record.accuracy === "number" && Number.isFinite(record.accuracy) && record.accuracy > 0 ? record.accuracy : null,
      );
    } catch {
      /* ignore unreadable storage */
    }
  }, []);

  const parsed = useMemo(() => {
    const latitude = Number(latText.trim().replace(",", "."));
    const longitude = Number(lonText.trim().replace(",", "."));
    const altitude = altText.trim() ? Number(altText.trim().replace(",", ".")) : 0;
    if (!isValidLatitude(latitude) || !isValidLongitude(longitude)) {
      return { error: "Latitude must be −90…90 and longitude must be −180…180.", location: null as GeoPoint | null, instant: null as Date | null };
    }
    if (!isValidElevation(altitude)) {
      return { error: `Altitude must be between ${ELEVATION_MIN} and ${ELEVATION_MAX} m.`, location: null, instant: null };
    }
    const day = parseDayKey(dateStr);
    if (!day) return { error: "Enter a date as YYYY-MM-DD.", location: null, instant: null };
    const minutes = parseTimeText(timeText);
    if (minutes === null) return { error: "Enter a time as HH:MM (24-hour clock).", location: null, instant: null };
    return {
      error: null,
      location: { latitude, longitude, elevation: altitude } as GeoPoint,
      instant: instantFromLocalDay(day, minutes),
    };
  }, [latText, lonText, altText, dateStr, timeText]);

  /* Engine accuracy against the published references (same numbers as tests/accuracy.test.ts and docs/ACCURACY.md). */
  const accuracy = useMemo(() => computeAccuracy(), []);
  const accuracyFailed = accuracy.filter((row) => !row.passed).length;

  const results = useMemo(() => {
    const { location, instant } = parsed;
    if (!location || !instant) return null;

    const sunRaw = getRawSunPosition(instant, location);
    const sun = getSunDetails(instant, location);
    const moonRaw = getRawMoonPosition(instant, location);
    const moon = getMoonDetails(instant, location);
    const declination = getDeclination(instant, location);
    const sunEvents = getNextSunEvents(instant, location);
    const moonEvents = getNextMoonEvents(instant, location);

    const magnetic = Number(testMagnetic.trim().replace(",", "."));
    const trueHeading = Number.isFinite(magnetic) ? (((magnetic + declination) % 360) + 360) % 360 : null;

    const heading = Number(viewHeading.trim().replace(",", "."));
    const viewHeadingValue = Number.isFinite(heading) ? ((heading % 360) + 360) % 360 : 0;
    const view = {
      heading: viewHeadingValue,
      pitch: 0,
      hfov: FIXED_FOV,
      vfov: verticalFovFor(FIXED_FOV),
      width: PREVIEW_WIDTH,
      height: PREVIEW_HEIGHT,
    };
    const sunMarker = getScreenMarker(sun.azimuth, sun.altitude, view);
    const moonMarker = getScreenMarker(moon.azimuth, moon.altitude, view);

    return {
      sunRaw,
      sun,
      moonRaw,
      moon,
      declination,
      sunEvents,
      moonEvents,
      magnetic,
      trueHeading,
      viewHeadingValue,
      view,
      sunMarker,
      moonMarker,
    };
  }, [parsed, testMagnetic, viewHeading]);

  const setNow = () => {
    const now = new Date();
    setDateStr(dayKey(now));
    setTimeText(formatClock(now));
  };

  const { location, instant } = parsed;

  return (
    <main className="debug">
      <div className="debug-wrap">
        <header className="debug-head">
          <div>
            <p className="debug-kicker">Sunline AR · verification page</p>
            <h1>Check the numbers</h1>
            <p className="debug-lede">
              For one place and one instant, this page shows the Sun and Moon numbers the overlay uses, next to the raw SunCalc
              values before any correction. Edit any field. The values update at once. Everything is calculated on this device.
            </p>
          </div>
          <a className="debug-back" href="/">
            ← Back to AR view
          </a>
        </header>

        <section className="debug-card" aria-label="Place and time">
          <h2>Place and time</h2>
          <div className="debug-inputs">
            <label>
              <span>Latitude</span>
              <input id="debug-lat" type="text" inputMode="decimal" value={latText} onChange={(event) => setLatText(event.target.value)} />
            </label>
            <label>
              <span>Longitude</span>
              <input id="debug-lon" type="text" inputMode="decimal" value={lonText} onChange={(event) => setLonText(event.target.value)} />
            </label>
            <label>
              <span>Altitude (m)</span>
              <input id="debug-alt" type="text" inputMode="decimal" value={altText} onChange={(event) => setAltText(event.target.value)} />
            </label>
            <label>
              <span>Date (local)</span>
              <input id="debug-date" type="date" value={dateStr} onChange={(event) => setDateStr(event.target.value)} />
            </label>
            <label>
              <span>Time (local, HH:MM)</span>
              <input
                id="debug-time"
                type="text"
                inputMode="numeric"
                placeholder="14:30"
                value={timeText}
                onChange={(event) => setTimeText(event.target.value)}
              />
            </label>
            <button type="button" className="btn-small debug-now" onClick={setNow}>
              Now
            </button>
          </div>
          {parsed.error ? (
            <p className="form-error" role="alert">
              {parsed.error}
            </p>
          ) : null}
          {savedAccuracy !== null ? (
            <p className="debug-note">
              Saved GPS accuracy on this device: ±{savedAccuracy.toFixed(1)} m
              {savedAccuracy > LOW_ACCURACY_METERS ? ` — low accuracy (over ${LOW_ACCURACY_METERS} m)` : ""}.
            </p>
          ) : null}
        </section>

        {location && instant && results ? (
          <>
            <section className="debug-card" aria-label="The exact instant and place">
              <h2>Instant and place</h2>
              <dl className="debug-grid">
                <dt>Selected instant (local)</dt>
                <dd id="debug-local">{formatLocalDateTime(instant, true)}</dd>
                <dt>Same instant in UTC</dt>
                <dd id="debug-utc">{formatUtcDateTime(instant, true)}</dd>
                <dt>Device time zone</dt>
                <dd>{formatUtcOffset(instant)} (times are shown in this zone)</dd>
                <dt>Observer</dt>
                <dd>
                  {location.latitude.toFixed(4)}°, {location.longitude.toFixed(4)}° · altitude {Math.round(observerElevation(location))} m
                </dd>
                <dt>Air pressure used for refraction</dt>
                <dd id="debug-pressure">{standardPressure(observerElevation(location)).toFixed(1)} hPa (standard atmosphere at this altitude)</dd>
                <dt>Magnetic declination ({WMM_MODEL_NAME})</dt>
                <dd id="debug-decl">
                  {signed(results.declination)} east → <b>{formatDeclination(results.declination, 2)}</b>
                </dd>
              </dl>
            </section>

            <section className="debug-card" aria-label="Sun">
              <h2>
                <i className="dot sun" aria-hidden="true" /> Sun
              </h2>
              <dl className="debug-grid">
                <dt>Azimuth (shown)</dt>
                <dd id="debug-sun-az">
                  <b>{formatDegrees(results.sun.azimuth, 2)}</b> {cardinal16(results.sun.azimuth)}
                </dd>
                <dt>Altitude (shown, apparent)</dt>
                <dd id="debug-sun-alt">
                  <b>{formatSignedDegrees(results.sun.altitude, 2)}</b>
                </dd>
                <dt>Raw SunCalc azimuth</dt>
                <dd>
                  {formatDegrees(results.sunRaw.azimuth, 2)} (difference {signed(results.sun.corrections.ephemerisDeltaAzimuth, 2)})
                </dd>
                <dt>Raw SunCalc altitude</dt>
                <dd>
                  {formatSignedDegrees(results.sunRaw.altitude, 2)} (difference {signed(results.sun.corrections.ephemerisDeltaAltitude, 2)})
                </dd>
                <dt>Geometric altitude (geocentric)</dt>
                <dd id="debug-sun-geo">{formatSignedDegrees(results.sun.corrections.geometricAltitude, 3)}</dd>
                <dt>Parallax (−)</dt>
                <dd>
                  {results.sun.corrections.parallax.toFixed(4)}° (horizontal parallax {results.sun.corrections.horizontalParallax.toFixed(4)}°)
                </dd>
                <dt>Topocentric altitude</dt>
                <dd>{formatSignedDegrees(results.sun.corrections.topocentricAltitude, 3)}</dd>
                <dt>Refraction (+)</dt>
                <dd id="debug-sun-refr">
                  {signed(results.sun.corrections.refraction, 4)} → apparent {formatSignedDegrees(results.sun.altitude, 3)}
                </dd>
              </dl>
            </section>

            <section className="debug-card" aria-label="Moon">
              <h2>
                <i className="dot moon" aria-hidden="true" /> Moon
              </h2>
              <dl className="debug-grid">
                <dt>Azimuth (shown)</dt>
                <dd id="debug-moon-az">
                  <b>{formatDegrees(results.moon.azimuth, 2)}</b> {cardinal16(results.moon.azimuth)}
                </dd>
                <dt>Altitude (shown, apparent)</dt>
                <dd id="debug-moon-alt">
                  <b>{formatSignedDegrees(results.moon.altitude, 2)}</b>
                </dd>
                <dt>Illumination</dt>
                <dd id="debug-moon-illum">
                  <b>{Math.round(results.moon.illumination * 100)}%</b> ({results.moon.name}, {(results.moon.illumination * 100).toFixed(2)}% lit)
                </dd>
                <dt>Raw SunCalc azimuth</dt>
                <dd>
                  {formatDegrees(results.moonRaw.azimuth, 2)} (difference {signed(results.moon.corrections.ephemerisDeltaAzimuth, 2)})
                </dd>
                <dt>Raw SunCalc altitude</dt>
                <dd>
                  {formatSignedDegrees(results.moonRaw.altitude, 2)} (difference {signed(results.moon.corrections.ephemerisDeltaAltitude, 2)})
                </dd>
                <dt>Geometric altitude (geocentric)</dt>
                <dd id="debug-moon-geo">{formatSignedDegrees(results.moon.corrections.geometricAltitude, 3)}</dd>
                <dt>Parallax (−)</dt>
                <dd id="debug-moon-par">
                  {results.moon.corrections.parallax.toFixed(4)}° (horizontal parallax {results.moon.corrections.horizontalParallax.toFixed(4)}°)
                </dd>
                <dt>Topocentric altitude</dt>
                <dd>{formatSignedDegrees(results.moon.corrections.topocentricAltitude, 3)}</dd>
                <dt>Refraction (+)</dt>
                <dd id="debug-moon-refr">
                  {signed(results.moon.corrections.refraction, 4)} → apparent {formatSignedDegrees(results.moon.altitude, 3)}
                </dd>
                <dt>Distance / apparent size</dt>
                <dd>
                  {Math.round(results.moon.distance).toLocaleString("en-US")} km · {results.moon.angularDiameter.toFixed(3)}°
                </dd>
              </dl>
            </section>

            <section className="debug-card" aria-label="Next rise and set in local time">
              <h2>Next rise and set (observer's local time)</h2>
              <dl className="debug-grid">
                <dt>Sunrise</dt>
                <dd id="debug-rise-sun">
                  {results.sunEvents.rise ? `${formatLocalDateTime(results.sunEvents.rise)} · ${formatUtcDateTime(results.sunEvents.rise)}` : "— (none in the next 2 days)"}
                </dd>
                <dt>Sunset</dt>
                <dd id="debug-set-sun">
                  {results.sunEvents.set ? `${formatLocalDateTime(results.sunEvents.set)} · ${formatUtcDateTime(results.sunEvents.set)}` : "— (none in the next 2 days)"}
                </dd>
                <dt>Moonrise</dt>
                <dd id="debug-rise-moon">
                  {results.moonEvents.rise ? `${formatLocalDateTime(results.moonEvents.rise)} · ${formatUtcDateTime(results.moonEvents.rise)}` : "— (none in the next 3 days)"}
                </dd>
                <dt>Moonset</dt>
                <dd id="debug-set-moon">
                  {results.moonEvents.set ? `${formatLocalDateTime(results.moonEvents.set)} · ${formatUtcDateTime(results.moonEvents.set)}` : "— (none in the next 3 days)"}
                </dd>
              </dl>
            </section>

            <section className="debug-card" aria-label="Heading and projection check">
              <h2>Heading and view check</h2>
              <div className="debug-inputs">
                <label>
                  <span>Test magnetic heading (°)</span>
                  <input
                    id="debug-mag"
                    type="text"
                    inputMode="decimal"
                    value={testMagnetic}
                    onChange={(event) => setTestMagnetic(event.target.value)}
                  />
                </label>
                <label>
                  <span>Test view heading (°)</span>
                  <input
                    id="debug-view-heading"
                    type="text"
                    inputMode="decimal"
                    value={viewHeading}
                    onChange={(event) => setViewHeading(event.target.value)}
                  />
                </label>
              </div>
              <dl className="debug-grid">
                <dt>Magnetic heading</dt>
                <dd>{Number.isFinite(results.magnetic) ? formatDegrees(results.magnetic, 1) : "—"}</dd>
                <dt>Declination used</dt>
                <dd>{formatDeclination(results.declination, 2)}</dd>
                <dt>True heading = magnetic + declination</dt>
                <dd id="debug-true-heading">
                  <b>{results.trueHeading === null ? "—" : formatDegrees(results.trueHeading, 1)}</b>
                </dd>
                <dt>Calibrate slider</dt>
                <dd>Added on top of the true heading as a fine offset (0° by default).</dd>
                <dt>
                  View heading {formatDegrees(results.viewHeadingValue, 0)} (north), FOV {FIXED_FOV}°×{Math.round(results.view.vfov)}°, screen {PREVIEW_WIDTH}×{PREVIEW_HEIGHT}
                </dt>
                <dd id="debug-projection">
                  Sun:{" "}
                  {results.sunMarker.point.inFront
                    ? `in front, screen x ${Math.round(results.sunMarker.point.x)}, y ${Math.round(results.sunMarker.point.y)}${
                        results.sunMarker.arrow ? " (off screen → edge arrow)" : " (inside the view)"
                      }`
                    : "behind the camera → edge arrow only, never drawn in the view"}
                  <br />
                  Moon:{" "}
                  {results.moonMarker.point.inFront
                    ? `in front, screen x ${Math.round(results.moonMarker.point.x)}, y ${Math.round(results.moonMarker.point.y)}${
                        results.moonMarker.arrow ? " (off screen → edge arrow)" : " (inside the view)"
                      }`
                    : "behind the camera → edge arrow only, never drawn in the view"}
                </dd>
              </dl>
              <p className="debug-note">
                Azimuth is clockwise from true north: 0° = N, 90° = E, 180° = S, 270° = W. A body at 180° is behind a view that
                faces north (0°), so the overlay shows only an edge arrow, never a marker in the middle of the screen.
              </p>
            </section>

            <section className="debug-card" aria-label="Engine accuracy">
              <h2>Engine accuracy (tolerance report)</h2>
              <p className="debug-note" id="debug-accuracy-summary">
                {accuracy.length - accuracyFailed} of {accuracy.length} checks pass. Each check compares the one central engine with an
                independent published reference: USNO almanac values, NASA/JPL Horizons (DE441) and the official NOAA/NCEI WMM2025 test
                values. The table shows the worst error over all test cases and the pass limit (tolerance). The full report, with the
                sources, queries and known limits, is in docs/ACCURACY.md.
              </p>
              <table className="debug-accuracy">
                <thead>
                  <tr>
                    <th scope="col">Quantity</th>
                    <th scope="col">Worst error</th>
                    <th scope="col">Tolerance</th>
                    <th scope="col">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {ACCURACY_CATEGORIES.map((category) => {
                    const group = accuracy.filter((row) => row.category === category.id);
                    if (group.length === 0) return null;
                    return [
                      <tr key={category.id} className="debug-accuracy-group">
                        <th scope="colgroup" colSpan={4}>
                          {category.label}
                        </th>
                      </tr>,
                      ...group.map((row) => (
                        <tr key={row.id} title={`${row.caseLabel} — ${row.reference}${row.referenceUrl ? ` (${row.referenceUrl})` : ""}`}>
                          <td>{row.quantity}</td>
                          <td className="debug-accuracy-num">{formatAccuracyNumber(row.measured, row.unit)} {row.unit}</td>
                          <td className="debug-accuracy-num">{formatAccuracyNumber(row.tolerance, row.unit)} {row.unit}</td>
                          <td className={row.passed ? "debug-accuracy-pass" : "debug-accuracy-fail"}>{row.passed ? "Pass" : "Fail"}</td>
                        </tr>
                      )),
                    ];
                  })}
                </tbody>
              </table>
              <p className="debug-note">
                Known limits: refraction near the horizon depends on the weather (standard models differ by 1–2′ below about 5°); the
                Moon's distance agrees with DE441 to about 20 km and its parallax reaches about 1° near the horizon; outer-planet
                residuals grow with distance (Neptune ≤ 0.0023 AU, about 15″); TT−UTC comes from the engine's leap-second table and does
                not know future leap seconds; WMM2025 is valid for 2025–2030 and matches real compass bearings only to about 0.5°; the
                terminator uses a small minimum slope within about 2° of an equinox.
              </p>
            </section>

            <section className="debug-card" aria-label="How the numbers are made">
              <h2>How the numbers are made</h2>
              <ol className="debug-list">
                <li>
                  <b>Raw SunCalc:</b> SunCalc 1.9 gives azimuth in radians from South; the page converts it with azimuth × 180/π +
                  180, wrapped to 0–360°.
                </li>
                <li>
                  <b>Accurate ephemeris:</b> the shown position uses a high-precision series (the same one the overlay draws). SunCalc's
                  short series is kept beside it to show the difference: up to ~0.2° for the Sun and ~1° for the Moon.
                </li>
                <li>
                  <b>Parallax:</b> the Moon is close enough that its direction differs by up to ~1° between the Earth's centre and
                  the observer. The difference (geometric − topocentric) is subtracted.
                </li>
                <li>
                  <b>Refraction:</b> the air bends light up by about 0.5° at the horizon (Saemundsson's formula, scaled by the
                  standard pressure at the observer's altitude). Added to the topocentric altitude.
                </li>
                <li>
                  <b>Heading:</b> the phone compass gives magnetic north. {WMM_MODEL_NAME} gives the declination for this place and
                  date; true heading = magnetic heading + declination. The Calibrate slider is a fine offset on top of that.
                </li>
                <li>
                  <b>Instant:</b> the date and minute you pick are turned into one absolute Date (local wall-clock time for the
                  device's time zone). Icons, arcs and this page all use that same Date.
                </li>
              </ol>
            </section>
          </>
        ) : null}
      </div>
    </main>
  );
}
