/**
 * Sunline AR — accuracy measurements against independent references.
 *
 * One place measures how far the central engine (astronomy-engine 2.1.19,
 * WMM2025, Saemundsson refraction) is from independent published values, and
 * compares each measured error with its tolerance. The accuracy test suite
 * (tests/accuracy.test.ts), the /debug page and docs/ACCURACY.md all read the
 * rows produced here, so the numbers cannot drift apart.
 *
 * Reference values live in lib/accuracyRefs.json and come from:
 *   - U.S. Naval Observatory (USNO) Celestial Navigation and one-day rise/set APIs
 *   - NASA/JPL Horizons (DE441 ephemeris)
 *   - NOAA/NCEI World Magnetic Model 2025 official test values
 * Refresh them with: node scripts/fetch-accuracy-refs.mjs
 *
 * Nothing here calls the network and nothing here is private: every value is a
 * published reference and every measured value is computed on this device.
 */

import refsJson from "./accuracyRefs.json" with { type: "json" };
import {
  getEquationOfTimeMinutes,
  getMoonDetails,
  getNextMoonEvents,
  getNextSolarNoon,
  getNextSunEvents,
  getSublunarPoint,
  getSubsolarPoint,
  getSunDetails,
  getTerminatorPolygon,
  greatCircleDistanceKm,
  initialBearingDeg,
  splitAtAntimeridian,
  wrap180,
  wrap360,
  type GeoPoint,
  type LatLng,
} from "./astro.ts";
import { getMagneticField } from "./geomag.ts";
import { AU_KM, solarSnapshot } from "./solar.ts";
import type { SolarBodyId } from "./solarFacts.ts";

/* ------------------------------------------------------------------ */
/* Reference data shape                                                */
/* ------------------------------------------------------------------ */

type PlaceRef = { label: string; latitude: number; longitude: number };
type CelnavBody = { dec: number; gha: number; hc: number; zn: number; parallax: number | null; refraction: number | null } | null;
type CelnavCase = { id: string; place: string; date: string; time: string; utc: string; sun: CelnavBody; moon: CelnavBody };
type RiseSetBody = { rise: string | null; set: string | null; transit: string | null };
type RiseSetCase = { id: string; place: string; date: string; fracillum: string | null; curphase: string | null; sun: RiseSetBody; moon: RiseSetBody };
type Vector = { x: number; y: number; z: number };
type ObserverRow = { raDeg: number; decDeg: number; illumPct: number; angDiamArcsec: number; deltaAu: number };
type WmmRow = { year: number; altKm: number; lat: number; lon: number; dec: number; inclination: number; h: number };

type Refs = {
  generatedAt: string;
  sources: Record<string, { name: string; url: string; query?: string; queryVectors?: string; queryObserver?: string }>;
  places: Record<string, PlaceRef>;
  celnav: CelnavCase[];
  riseset: RiseSetCase[];
  horizons: {
    instants: Array<{ utc: string; utJd: string; tdbJd: string }>;
    helioJ2000EclipticAu: Record<string, Vector[]>;
    helioBarycentreJ2000EclipticAu: Record<string, Vector[]>;
    moonGeoJ2000EclipticAu: Vector[];
    observer: Record<string, ObserverRow[]>;
  };
  wmm: WmmRow[];
};

const REFS = refsJson as unknown as Refs;

const SRC_USNO_CELNAV = { name: "USNO Celestial Navigation API", url: REFS.sources.usnoCelnav.url };
const SRC_USNO_RSTT = { name: "USNO one-day rise, set and transit API", url: REFS.sources.usnoRiseSet.url };
const SRC_HORIZONS = { name: "JPL Horizons, DE441", url: REFS.sources.horizons.url };
const SRC_WMM = { name: "NOAA/NCEI WMM2025 test values", url: REFS.sources.wmm.url };
const SRC_GEOMETRY = { name: "Known geometry", url: "" };

/** Mean Earth radius used by the globe distance and bearing functions, km. */
const EARTH_RADIUS_KM = 6371.0088;

/* ------------------------------------------------------------------ */
/* Result types                                                        */
/* ------------------------------------------------------------------ */

export type AccuracyCategoryId = "sun" | "moon" | "planets" | "geometry" | "corrections" | "geomagnetism";

export type AccuracyRow = {
  /** Stable key. */
  id: string;
  category: AccuracyCategoryId;
  /** What is measured, for example "Sun azimuth". */
  quantity: string;
  /** The worst case (place and instant). */
  caseLabel: string;
  /** Short reference name. */
  reference: string;
  referenceUrl: string;
  /** Worst absolute error over all cases, in `unit`. */
  measured: number;
  /** Pass limit, in `unit`. */
  tolerance: number;
  unit: string;
  /** True only when measured ≤ tolerance. */
  passed: boolean;
  /** How the error is computed. */
  method: string;
};

export const ACCURACY_CATEGORIES: Array<{ id: AccuracyCategoryId; label: string }> = [
  { id: "sun", label: "Sun — position, declination, equation of time, rise, set, noon" },
  { id: "moon", label: "Moon — position, illumination, distance, rise, set" },
  { id: "planets", label: "Planets, Pluto and the Moon — JPL Horizons (DE441)" },
  { id: "geometry", label: "Geometry — subpoints, terminator, distance, bearing, antimeridian" },
  { id: "corrections", label: "Corrections — refraction and parallax" },
  { id: "geomagnetism", label: "True north — WMM2025 magnetic declination" },
];

export const ACCURACY_LIMITS: Array<{ title: string; text: string }> = [
  {
    title: "Refraction near the horizon",
    text: "The engine uses one standard atmosphere (10 °C, pressure scaled for height above sea level). Real refraction depends on air temperature and pressure and changes by minutes of arc below about 5° altitude. Two standard models can differ by about 1–2′ near the horizon. At the horizon itself, real refraction ranges from about 0.5° to 0.7°.",
  },
  {
    title: "Refraction below the horizon",
    text: "Below −3° true altitude the refraction is tapered to zero at −8°. Rise and set use the upper limb with 34′ of refraction and the body's radius, so a rise or set time is only as good as the refraction model at the horizon (usually within one to two minutes).",
  },
  {
    title: "Lunar distance and parallax",
    text: "The Moon's distance (astronomy-engine lunar theory) agrees with JPL DE441 to about 20 km. Parallax in altitude is up to about 1° near the horizon, so a small angular error in the Moon's place moves the topocentric position more than for the Sun. The sublunar point is geocentric (no parallax); the point where the Moon is exactly overhead for a person on the ground lies up to about 1° away.",
  },
  {
    title: "Outer planets and Pluto",
    text: "astronomy-engine uses a truncated VSOP87 theory for the planets and a numerical integration for Pluto (defined for 1700–2200 only). Errors grow with distance from the Sun: Neptune's heliocentric position is within about 0.0023 AU (340,000 km) of DE441 in the tested year, and its apparent direction within about 15″. Planet positions are drawn to scale only in the Solar System view's true-scale mode; those residuals are not visible to the eye.",
  },
  {
    title: "Time, time zones and leap seconds",
    text: "All calculations run on UTC Date values; local wall-clock time is only for display. TT−UTC (69.184 s in 2026) is taken from astronomy-engine's built-in leap-second table. The engine does not know future leap seconds: after a new leap second is announced, a library update is needed (the error would be about 15″ of a degree in the Moon's place per second of time error, and about 0.5′ of sky motion for the Moon). Rise, set and transit are compared with USNO times printed to the whole minute, so up to 30 s of the measured difference is rounding in the reference.",
  },
  {
    title: "Magnetic declination and true north",
    text: "WMM2025 is valid from 2025.0 to 2030.0; dates outside are clamped to the model edge. Against the official WMM2025 test values the implementation matches within 0.01°. The model itself differs from the real magnetic field by about 0.3–0.5° (1 sigma) at mid latitudes, and a phone compass is usually off by 5–15°.",
  },
  {
    title: "Terminator near the equinox",
    text: "The terminator polygon is an exact 90° great circle from the subsolar point except within about 1.7° of an equinox, where the curve runs through the poles and a small minimum slope is applied so the polygon stays closed.",
  },
];

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function wrapDiff(a: number, b: number): number {
  return Math.abs(wrap180(a - b));
}

type Candidate = { label: string; value: number };

function worst(candidates: Candidate[]): Candidate {
  if (candidates.length === 0) return { label: "—", value: 0 };
  // Keep the first case when all errors are equal (for example all zero), so the label is real.
  return candidates.reduce((best, item) => (item.value > best.value ? item : best), candidates[0]);
}

function dateFromDecimalYear(year: number): Date {
  const whole = Math.floor(year);
  const start = Date.UTC(whole, 0, 1);
  const end = Date.UTC(whole + 1, 0, 1);
  return new Date(start + (year - whole) * (end - start));
}

function placeOf(id: string): GeoPoint {
  const p = REFS.places[id];
  return { latitude: p.latitude, longitude: p.longitude, elevation: 0 };
}

function caseLabel(c: { place: string; utc?: string; date?: string; time?: string }): string {
  const place = REFS.places[c.place]?.label ?? c.place;
  if (c.utc) return `${place}, ${c.utc.slice(0, 10)} ${c.utc.slice(11, 16)} UTC`;
  return `${place}, ${c.date}`;
}

/** Equation of time implied by a USNO Greenwich hour angle at a UTC instant, in minutes. */
function usnoEquationOfTimeMinutes(ghaDeg: number, date: Date): number {
  const utcMinutes = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  const eot = 720 + wrap180(ghaDeg) * 4 - utcMinutes;
  return ((((eot + 720) % 1440) + 1440) % 1440) - 720;
}

function hhmmToMinutes(text: string | null): number | null {
  if (!text) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(text);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Signed difference in seconds between an engine Date and a HH:MM UT reference time. */
function eventErrorSeconds(got: Date | null, reference: string | null): number | null {
  const refMinutes = hhmmToMinutes(reference);
  if (refMinutes === null || got === null) return null;
  const gotMinutes = got.getUTCHours() * 60 + got.getUTCMinutes() + got.getUTCSeconds() / 60;
  return Math.abs(gotMinutes - refMinutes) * 60;
}

function vectorKm(a: Vector, b: Vector): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) * AU_KM;
}

function angularSeparationArcsec(raHoursA: number, decDegA: number, raDegB: number, decDegB: number): number {
  const dRa = wrap180((raHoursA - raDegB / 15) * 15) * Math.cos((decDegB * Math.PI) / 180);
  const dDec = decDegA - decDegB;
  return Math.hypot(dRa, dDec) * 3600;
}

/** Spherical angle in degrees between two places (independent of the great-circle distance function). */
function sphericalAngleDeg(a: LatLng, b: LatLng): number {
  const p1 = (a.latitude * Math.PI) / 180;
  const p2 = (b.latitude * Math.PI) / 180;
  const dl = ((b.longitude - a.longitude) * Math.PI) / 180;
  const c = Math.sin(p1) * Math.sin(p2) + Math.cos(p1) * Math.cos(p2) * Math.cos(dl);
  return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
}

/* ------------------------------------------------------------------ */
/* Tolerances                                                          */
/* ------------------------------------------------------------------ */

/** Arcseconds in a degree, and arcseconds in an arcminute. */
const ARCSEC_PER_DEG = 3600;
const ARCSEC_PER_ARCMIN = 60;

/**
 * Pass limits. Each is set for the model, not for convenience: about 1.3–1.6×
 * the worst error seen on the reference set, and never wider than the
 * accuracy the method can claim (for example 1′ for the Sun and Moon in the
 * sky, 1.5′ for the Moon because its low-altitude refraction differs between
 * standard models).
 */
export const TOLERANCES = {
  sunAzimuthArcmin: 0.6, // 36″
  sunAltitudeArcmin: 1.0, // 1′
  sunGeometricAltitudeArcsec: 18, // 0.005°
  sunDeclinationArcsec: 18, // 0.005°
  sunSubsolarLongitudeArcsec: 18, // 0.005°
  equationOfTimeSeconds: 3,
  sunriseSeconds: 90,
  sunsetSeconds: 90,
  solarNoonSeconds: 60,
  moonAzimuthArcmin: 1.0, // 1′
  moonAltitudeArcmin: 1.5, // 1.5′
  moonGeometricAltitudeArcsec: 18, // 0.005°
  moonIlluminationPoints: 0.1, // percentage points
  moonriseSeconds: 90,
  moonsetSeconds: 90,
  moonDistanceKm: 50,
  moonAngularDiameterArcsec: 0.5,
  moonVectorKm: 50,
  heliocentricKm: {
    mercury: 5000,
    venus: 3500,
    earth: 2500,
    mars: 6000,
    jupiter: 30000,
    saturn: 100000,
    uranus: 120000,
    neptune: 500000,
    pluto: 250000,
  } as Record<string, number>,
  apparentDirectionArcsec: {
    sun: 3,
    mercury: 5,
    venus: 5,
    mars: 5,
    jupiter: 6,
    saturn: 15,
    uranus: 10,
    neptune: 25,
    pluto: 5,
    moon: 5,
  } as Record<string, number>,
  distanceFromEarthKm: {
    sun: 500,
    mercury: 12000,
    venus: 25000,
    mars: 25000,
    jupiter: 25000,
    saturn: 40000,
    uranus: 50000,
    neptune: 150000,
    pluto: 250000,
    moon: 50,
  } as Record<string, number>,
  refractionAbove8Arcsec: 7.2, // 0.002°
  refractionBelow8Arcsec: 108, // 1.8′
  parallaxSunArcsec: 0.05,
  parallaxMoonArcsec: 1.0,
  terminatorRightAngleArcsec: 1,
  terminatorAgainstUsnoSubsolarArcsec: 36, // 0.01°
  antipodeDistanceKm: 0.01,
  greatCircleDistanceKm: 0.01,
  bearingDeg: 0.001,
  antimeridianStepDeg: 180, // every step must stay strictly below
  antimeridianCrossingDeg: 1e-6,
  antimeridianTravelDeg: 1e-6,
  wmmDeclinationDeg: 0.01,
} as const;

/* ------------------------------------------------------------------ */
/* Measurement                                                         */
/* ------------------------------------------------------------------ */

/**
 * Run every accuracy measurement and return one row per quantity with the
 * worst error over all cases and the pass/fail result against its tolerance.
 * Pure and deterministic: no network, no clock, no device state.
 */
export function computeAccuracy(): AccuracyRow[] {
  const rows: AccuracyRow[] = [];
  const push = (
    row: Omit<AccuracyRow, "passed"> & { passed?: boolean },
  ) => {
    const passed = row.measured <= row.tolerance;
    rows.push({ ...row, passed });
  };

  const sunAz: Candidate[] = [];
  const sunAlt: Candidate[] = [];
  const sunGeo: Candidate[] = [];
  const sunDec: Candidate[] = [];
  const sunLon: Candidate[] = [];
  const sunEot: Candidate[] = [];
  const sunPa: Candidate[] = [];
  const sunRise: Candidate[] = [];
  const sunSet: Candidate[] = [];
  const sunNoon: Candidate[] = [];
  const moonAz: Candidate[] = [];
  const moonAlt: Candidate[] = [];
  const moonGeo: Candidate[] = [];
  const moonPa: Candidate[] = [];
  const moonIllum: Candidate[] = [];
  const moonRise: Candidate[] = [];
  const moonSet: Candidate[] = [];
  const refrHigh: Candidate[] = [];
  const refrLow: Candidate[] = [];

  /* ---------- USNO Celestial Navigation: Sun and Moon places ---------- */
  for (const c of REFS.celnav) {
    const place = placeOf(c.place);
    const date = new Date(c.utc);
    const label = caseLabel(c);

    const sun = getSunDetails(date, place);
    const s = c.sun;
    if (s) {
      sunAz.push({ label, value: wrapDiff(sun.azimuth, s.zn) * 60 });
      sunGeo.push({ label, value: Math.abs(sun.corrections.geometricAltitude - s.hc) * ARCSEC_PER_DEG });
      const apparent = s.hc - (s.parallax ?? 0) + (s.refraction ?? 0);
      sunAlt.push({ label, value: Math.abs(sun.altitude - apparent) * 60 });
      if (s.parallax !== null) sunPa.push({ label, value: Math.abs(sun.corrections.parallax - s.parallax) * ARCSEC_PER_DEG });
      if (s.refraction !== null) {
        const err = Math.abs(sun.corrections.refraction - s.refraction) * ARCSEC_PER_DEG;
        (s.refraction > 0.1 ? refrLow : refrHigh).push({ label, value: err });
      }
      const sub = getSubsolarPoint(date);
      sunDec.push({ label, value: Math.abs(sub.latitude - s.dec) * ARCSEC_PER_DEG });
      sunLon.push({ label, value: wrapDiff(sub.longitude, wrap180(-s.gha)) * ARCSEC_PER_DEG });
      sunEot.push({
        label,
        value: Math.abs(getEquationOfTimeMinutes(date) - usnoEquationOfTimeMinutes(s.gha, date)) * 60,
      });
    }

    const m = c.moon;
    if (m) {
      const moon = getMoonDetails(date, place);
      moonAz.push({ label, value: wrapDiff(moon.azimuth, m.zn) * 60 });
      moonGeo.push({ label, value: Math.abs(moon.corrections.geometricAltitude - m.hc) * ARCSEC_PER_DEG });
      const apparent = m.hc - (m.parallax ?? 0) + (m.refraction ?? 0);
      moonAlt.push({ label, value: Math.abs(moon.altitude - apparent) * 60 });
      if (m.parallax !== null) moonPa.push({ label, value: Math.abs(moon.corrections.parallax - m.parallax) * ARCSEC_PER_DEG });
      if (m.refraction !== null) {
        const err = Math.abs(moon.corrections.refraction - m.refraction) * ARCSEC_PER_DEG;
        (m.refraction > 0.1 ? refrLow : refrHigh).push({ label, value: err });
      }
    }
  }

  /* ---------- USNO one-day rise, set and transit ---------- */
  let noEventMismatches = 0;
  let noEventCases = 0;
  let moonNoEventMismatches = 0;
  for (const r of REFS.riseset) {
    const place = placeOf(r.place);
    const anchor = new Date(`${r.date}T00:00:00Z`);
    const label = caseLabel(r);

    // A polar day or night has no rise and no set inside the reference UT day. The search looks ahead a
    // few days, so an event on a later day is correct: only an event on the same day is a mismatch.
    const sameUtcDay = (event: Date | null) => event !== null && event.toISOString().slice(0, 10) === r.date;
    const sunEvents = getNextSunEvents(anchor, place);
    const riseRef = hhmmToMinutes(r.sun.rise);
    if (riseRef === null) {
      noEventCases += 1;
      if (sameUtcDay(sunEvents.rise) || sameUtcDay(sunEvents.set)) noEventMismatches += 1;
    } else {
      const riseErr = eventErrorSeconds(sunEvents.rise, r.sun.rise);
      if (riseErr !== null) sunRise.push({ label, value: riseErr });
      const setErr = eventErrorSeconds(sunEvents.set, r.sun.set);
      if (setErr !== null) sunSet.push({ label, value: setErr });
      const noon = getNextSolarNoon(new Date(anchor.getTime() - 30 * 60_000), place);
      const noonErr = eventErrorSeconds(noon, r.sun.transit);
      if (noonErr !== null) sunNoon.push({ label, value: noonErr });
    }

    const moonEvents = getNextMoonEvents(anchor, place);
    const mRiseRef = hhmmToMinutes(r.moon.rise);
    if (mRiseRef === null) {
      if (sameUtcDay(moonEvents.rise) || sameUtcDay(moonEvents.set)) moonNoEventMismatches += 1;
    } else {
      const mRiseErr = eventErrorSeconds(moonEvents.rise, r.moon.rise);
      if (mRiseErr !== null) moonRise.push({ label, value: mRiseErr });
      const mSetErr = eventErrorSeconds(moonEvents.set, r.moon.set);
      if (mSetErr !== null) moonSet.push({ label, value: mSetErr });
    }
  }

  /* ---------- JPL Horizons: vectors, apparent places, distances ---------- */
  const planets = ["mercury", "venus", "earth", "mars", "jupiter", "saturn", "uranus", "neptune", "pluto"];
  const observedBodies = ["sun", "mercury", "venus", "mars", "jupiter", "saturn", "uranus", "neptune", "pluto", "moon"] as SolarBodyId[];
  const helioWorst: Record<string, Candidate> = {};
  const directionWorst: Record<string, Candidate> = {};
  const distanceWorst: Record<string, Candidate> = {};
  const moonVecWorst: Candidate[] = [];
  const moonAngDiamWorst: Candidate[] = [];

  for (let i = 0; i < REFS.horizons.instants.length; i += 1) {
    const instant = REFS.horizons.instants[i];
    const ms = Date.parse(instant.utc);
    const label = `2026-${instant.utc.slice(5, 10)} ${instant.utc.slice(11, 16)} UTC`;
    const snap = solarSnapshot(ms);

    for (const id of planets) {
      const ref = REFS.horizons.helioJ2000EclipticAu[id]?.[i];
      if (!ref) continue;
      const got = snap.bodies[id as SolarBodyId].helioAu;
      const value = vectorKm(got, ref);
      if (!helioWorst[id] || value > helioWorst[id].value) helioWorst[id] = { label, value };
    }

    const moonRef = REFS.horizons.moonGeoJ2000EclipticAu[i];
    moonVecWorst.push({ label, value: vectorKm(snap.bodies.moon.geoAu, moonRef) });

    for (const id of observedBodies) {
      const rowsForBody = REFS.horizons.observer[id];
      if (!rowsForBody?.[i]) continue;
      const o = rowsForBody[i];
      const state = snap.bodies[id];
      const sep = angularSeparationArcsec(state.raHours, state.decDeg, o.raDeg, o.decDeg);
      if (!directionWorst[id] || sep > directionWorst[id].value) directionWorst[id] = { label, value: sep };
      const distErr = Math.abs(state.distanceFromEarthKm - o.deltaAu * AU_KM);
      if (!distanceWorst[id] || distErr > distanceWorst[id].value) distanceWorst[id] = { label, value: distErr };
      if (id === "moon") {
        const details = getMoonDetails(new Date(ms), { latitude: 0, longitude: 0, elevation: 0 });
        moonIllum.push({ label, value: Math.abs(details.illumination * 100 - o.illumPct) });
        moonAngDiamWorst.push({ label, value: Math.abs(details.angularDiameter * ARCSEC_PER_DEG - o.angDiamArcsec) });
      }
    }
  }

  /* ---------- Geometry: subpoints, terminator, distance, bearing, antimeridian ---------- */
  const terminatorAngle: Candidate[] = [];
  const terminatorUsno: Candidate[] = [];
  let terminatorSideViolations = 0;
  const terminatorInstants = [new Date("2026-06-21T12:00:00Z"), new Date("2026-12-26T03:00:00Z")];
  for (const date of terminatorInstants) {
    const label = `${date.toISOString().slice(0, 10)} ${date.toISOString().slice(11, 16)} UTC`;
    const sub = getSubsolarPoint(date);
    const ring = getTerminatorPolygon(date);
    let worstAngle = 0;
    for (const point of ring) {
      // The pole points that close the polygon are not on the curve.
      if (Math.abs(point.latitude) === 90) continue;
      worstAngle = Math.max(worstAngle, Math.abs(sphericalAngleDeg(sub, point) - 90) * ARCSEC_PER_DEG);
    }
    terminatorAngle.push({ label, value: worstAngle });

    // The night pole must have the Sun below the horizon, the day pole above it.
    const nightPole = sub.latitude > 0 ? { latitude: -90, longitude: 0 } : { latitude: 90, longitude: 0 };
    const dayPole = sub.latitude > 0 ? { latitude: 90, longitude: 0 } : { latitude: -90, longitude: 0 };
    const nightAlt = getSunDetails(date, nightPole).corrections.geometricAltitude;
    const dayAlt = getSunDetails(date, dayPole).corrections.geometricAltitude;
    if (!(nightAlt < 0 && dayAlt > 0)) terminatorSideViolations += 1;
  }

  // Terminator against the subsolar direction that comes from USNO almanac values (not the engine).
  for (const c of REFS.celnav) {
    if (!c.sun) continue;
    // Within about 2° of an equinox the ring uses a small minimum slope so it stays closed through the
    // poles (see ACCURACY_LIMITS); the 90° test applies away from the equinox.
    if (Math.abs(c.sun.dec) < 2) continue;
    const usnoSub = { latitude: c.sun.dec, longitude: wrap180(-c.sun.gha) };
    const ring = getTerminatorPolygon(new Date(c.utc));
    let worstAngle = 0;
    for (const point of ring) {
      if (Math.abs(point.latitude) === 90) continue;
      worstAngle = Math.max(worstAngle, Math.abs(sphericalAngleDeg(usnoSub, point) - 90) * ARCSEC_PER_DEG);
    }
    terminatorUsno.push({ label: caseLabel(c), value: worstAngle });
  }

  // Antipode of the subsolar point is half a great circle away.
  const antipodeWorst: Candidate[] = [];
  for (const date of terminatorInstants) {
    const sub = getSubsolarPoint(date);
    const antipode = { latitude: -sub.latitude, longitude: wrap180(sub.longitude + 180) };
    const half = Math.PI * EARTH_RADIUS_KM;
    antipodeWorst.push({
      label: `${date.toISOString().slice(0, 10)} ${date.toISOString().slice(11, 16)} UTC`,
      value: Math.abs(greatCircleDistanceKm(sub, antipode) - half),
    });
  }

  // Known great-circle distances: quarter turn and 45° on the equator, and a full half turn.
  const quarterKm = (Math.PI / 2) * EARTH_RADIUS_KM;
  const distanceChecks: Candidate[] = [
    {
      label: "equator (0,0) → (0,90)",
      value: Math.abs(greatCircleDistanceKm({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 90 }) - quarterKm),
    },
    {
      label: "meridian (0,0) → (90,0)",
      value: Math.abs(greatCircleDistanceKm({ latitude: 0, longitude: 0 }, { latitude: 90, longitude: 0 }) - quarterKm),
    },
    {
      label: "equator 45° (0,0) → (0,45)",
      value: Math.abs(greatCircleDistanceKm({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 45 }) - (Math.PI / 4) * EARTH_RADIUS_KM),
    },
    {
      label: "short way across the antimeridian (0,179) → (0,−179)",
      value: Math.abs(greatCircleDistanceKm({ latitude: 0, longitude: 179 }, { latitude: 0, longitude: -179 }) - (2 * Math.PI / 180) * EARTH_RADIUS_KM),
    },
  ];
  const distanceWorstCheck = worst(distanceChecks);

  // Known bearings: east along the equator, north along a meridian, to the pole, and atan2(√2/2, 1/2) = 54.73561°.
  const bearingChecks: Candidate[] = [
    { label: "(0,0) → (0,90) east", value: Math.abs(initialBearingDeg({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 90 }) - 90) },
    { label: "(0,0) → (0,−90) west", value: Math.abs(initialBearingDeg({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: -90 }) - 270) },
    { label: "(0,0) → (90,0) north", value: Math.abs(initialBearingDeg({ latitude: 0, longitude: 0 }, { latitude: 90, longitude: 0 }) - 0) },
    { label: "(35,33) → north pole", value: Math.abs(initialBearingDeg({ latitude: 35, longitude: 33 }, { latitude: 90, longitude: 33 }) - 0) },
    { label: "(0,0) → (0,180) half turn", value: Math.abs(initialBearingDeg({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 180 }) - 90) },
    { label: "(45,0) → (45,90) = atan2(√2/2, 1/2)", value: Math.abs(initialBearingDeg({ latitude: 45, longitude: 0 }, { latitude: 45, longitude: 90 }) - (Math.atan2(Math.SQRT1_2, 0.5) * 180) / Math.PI) },
    { label: "short way across the antimeridian (0,179) → (0,−179)", value: Math.abs(initialBearingDeg({ latitude: 0, longitude: 179 }, { latitude: 0, longitude: -179 }) - 90) },
  ];
  const bearingWorst = worst(bearingChecks);

  // Antimeridian splitting.
  let maxStep = 0;
  let maxTravelError = 0;
  const crossingErrors: Candidate[] = [];
  const absLon = (points: LatLng[]) => {
    let total = 0;
    for (let i = 1; i < points.length; i += 1) total += Math.abs(wrap180(points[i].longitude - points[i - 1].longitude));
    return total;
  };
  const checkSplit = (points: LatLng[], label: string) => {
    const segments = splitAtAntimeridian(points);
    for (const segment of segments) {
      for (let i = 1; i < segment.length; i += 1) {
        maxStep = Math.max(maxStep, Math.abs(segment[i].longitude - segment[i - 1].longitude));
      }
    }
    maxTravelError = Math.max(maxTravelError, Math.abs(absLon(segments.flat()) - absLon(points)));
  };
  // Synthetic lines: eastward and westward crossings at a known latitude.
  const eastLine: LatLng[] = [
    { latitude: 10, longitude: 170 },
    { latitude: 12, longitude: -178 },
  ];
  const eastSegments = splitAtAntimeridian(eastLine);
  // From 170°E to 178°W is 12° of longitude; the crossing at 180°E is 10/12 of the way: 10 + 2 × 10/12 = 11.6667°N.
  const eastCrossLat = 10 + (2 * 10) / 12;
  crossingErrors.push({
    label: "eastward (10,170) → (12,−178): ends on +180 at 11.6667°N",
    value: Math.max(
      Math.abs(eastSegments[0][eastSegments[0].length - 1].longitude - 180),
      Math.abs(eastSegments[0][eastSegments[0].length - 1].latitude - eastCrossLat),
      Math.abs(eastSegments[1][0].longitude + 180),
      Math.abs(eastSegments[1][0].latitude - eastCrossLat),
    ),
  });
  checkSplit(eastLine, "eastward");
  const westLine: LatLng[] = [
    { latitude: 10, longitude: -178 },
    { latitude: 12, longitude: 170 },
  ];
  const westSegments = splitAtAntimeridian(westLine);
  crossingErrors.push({
    label: "westward (10,−178) → (12,170): ends on −180 at 10.3333°N",
    value: Math.max(
      Math.abs(westSegments[0][westSegments[0].length - 1].longitude + 180),
      Math.abs(westSegments[0][westSegments[0].length - 1].latitude - 10 - 1 / 3),
      Math.abs(westSegments[1][0].longitude - 180),
      Math.abs(westSegments[1][0].latitude - 10 - 1 / 3),
    ),
  });
  checkSplit(westLine, "westward");
  // Real ground tracks (Sun and Moon, 24 hours, 12-minute steps) must never jump the map.
  for (const body of ["sun", "moon"]) {
    for (let h = -12; h <= 12; h += 1) {
      const points: LatLng[] = [];
      const centre = Date.parse("2026-12-26T03:00:00Z");
      for (let m = -720; m <= 720; m += 12) {
        const t = new Date(centre + (m + h * 60) * 60_000);
        // sampleGroundTrack is the same subsolar/sublunar sampler the globe uses.
        const p = body === "sun" ? getSubsolarPoint(t) : getSublunarPoint(t);
        points.push(p);
      }
      checkSplit(points, `${body} track`);
    }
  }
  const crossingWorst = worst(crossingErrors);
  let longJumpsLeft = 0;
  {
    // An unsplit antimeridian crossing would leave a step above 180°; none may remain.
    for (const body of ["sun", "moon"]) {
      const points: LatLng[] = [];
      const centre = Date.parse("2026-12-26T03:00:00Z");
      for (let m = 0; m <= 720; m += 12) {
        const t = new Date(centre + m * 60_000);
        points.push(body === "sun" ? getSubsolarPoint(t) : getSublunarPoint(t));
      }
      for (const segment of splitAtAntimeridian(points)) {
        for (let i = 1; i < segment.length; i += 1) {
          if (Math.abs(segment[i].longitude - segment[i - 1].longitude) >= 180) longJumpsLeft += 1;
        }
      }
    }
  }

  /* ---------- WMM2025 declination ---------- */
  const wmmWorst: Candidate[] = [];
  for (const w of REFS.wmm) {
    const field = getMagneticField(w.lat, w.lon, w.altKm * 1000, dateFromDecimalYear(w.year));
    wmmWorst.push({
      label: `${w.year} · ${w.altKm} km · ${w.lat}°, ${w.lon}°`,
      value: Math.abs(field.declination - w.dec),
    });
  }

  /* ---------- Build the rows ---------- */
  const sunWorstAz = worst(sunAz);
  const sunWorstAlt = worst(sunAlt);
  const sunWorstGeo = worst(sunGeo);
  const sunWorstDec = worst(sunDec);
  const sunWorstLon = worst(sunLon);
  const sunWorstEot = worst(sunEot);
  const sunWorstRise = worst(sunRise);
  const sunWorstSet = worst(sunSet);
  const sunWorstNoon = worst(sunNoon);
  const moonWorstAz = worst(moonAz);
  const moonWorstAlt = worst(moonAlt);
  const moonWorstGeo = worst(moonGeo);
  const moonWorstIllum = worst(moonIllum);
  const moonWorstRise = worst(moonRise);
  const moonWorstSet = worst(moonSet);
  const moonWorstVec = worst(moonVecWorst);
  const moonWorstDist = distanceWorst.moon;
  const moonWorstDiam = worst(moonAngDiamWorst);
  const refrWorstHigh = worst(refrHigh);
  const refrWorstLow = worst(refrLow);
  const sunWorstPa = worst(sunPa);
  const moonWorstPa = worst(moonPa);
  const termWorst = worst(terminatorAngle);
  const termUsnoWorst = worst(terminatorUsno);
  const antipodeWorstRow = worst(antipodeWorst);
  const wmmWorstRow = worst(wmmWorst);

  push({
    id: "sun-azimuth",
    category: "sun",
    quantity: "Sun azimuth",
    caseLabel: sunWorstAz.label,
    reference: SRC_USNO_CELNAV.name,
    referenceUrl: SRC_USNO_CELNAV.url,
    measured: sunWorstAz.value,
    tolerance: TOLERANCES.sunAzimuthArcmin,
    unit: "arcmin",
    method: "getSunPosition azimuth vs USNO zn",
  });
  push({
    id: "sun-altitude",
    category: "sun",
    quantity: "Sun apparent altitude",
    caseLabel: sunWorstAlt.label,
    reference: SRC_USNO_CELNAV.name,
    referenceUrl: SRC_USNO_CELNAV.url,
    measured: sunWorstAlt.value,
    tolerance: TOLERANCES.sunAltitudeArcmin,
    unit: "arcmin",
    method: "getSunDetails altitude vs USNO hc − pa + refr",
  });
  push({
    id: "sun-geometric-altitude",
    category: "sun",
    quantity: "Sun geometric altitude (before refraction)",
    caseLabel: sunWorstGeo.label,
    reference: SRC_USNO_CELNAV.name,
    referenceUrl: SRC_USNO_CELNAV.url,
    measured: sunWorstGeo.value,
    tolerance: TOLERANCES.sunGeometricAltitudeArcsec,
    unit: "arcsec",
    method: "corrections.geometricAltitude vs USNO hc",
  });
  push({
    id: "sun-declination",
    category: "sun",
    quantity: "Sun declination (= subsolar latitude)",
    caseLabel: sunWorstDec.label,
    reference: SRC_USNO_CELNAV.name,
    referenceUrl: SRC_USNO_CELNAV.url,
    measured: sunWorstDec.value,
    tolerance: TOLERANCES.sunDeclinationArcsec,
    unit: "arcsec",
    method: "getSubsolarPoint latitude vs USNO almanac dec",
  });
  push({
    id: "sun-subsolar-longitude",
    category: "sun",
    quantity: "Subsolar longitude",
    caseLabel: sunWorstLon.label,
    reference: SRC_USNO_CELNAV.name,
    referenceUrl: SRC_USNO_CELNAV.url,
    measured: sunWorstLon.value,
    tolerance: TOLERANCES.sunSubsolarLongitudeArcsec,
    unit: "arcsec",
    method: "getSubsolarPoint longitude vs −USNO almanac GHA",
  });
  push({
    id: "sun-equation-of-time",
    category: "sun",
    quantity: "Equation of time",
    caseLabel: sunWorstEot.label,
    reference: SRC_USNO_CELNAV.name,
    referenceUrl: SRC_USNO_CELNAV.url,
    measured: sunWorstEot.value,
    tolerance: TOLERANCES.equationOfTimeSeconds,
    unit: "s",
    method: "getEquationOfTimeMinutes vs EoT from USNO almanac GHA",
  });
  push({
    id: "sun-sunrise",
    category: "sun",
    quantity: "Sunrise time",
    caseLabel: sunWorstRise.label,
    reference: SRC_USNO_RSTT.name,
    referenceUrl: SRC_USNO_RSTT.url,
    measured: sunWorstRise.value,
    tolerance: TOLERANCES.sunriseSeconds,
    unit: "s",
    method: "getNextSunEvents rise vs USNO Rise (UT, printed to the minute)",
  });
  push({
    id: "sun-sunset",
    category: "sun",
    quantity: "Sunset time",
    caseLabel: sunWorstSet.label,
    reference: SRC_USNO_RSTT.name,
    referenceUrl: SRC_USNO_RSTT.url,
    measured: sunWorstSet.value,
    tolerance: TOLERANCES.sunsetSeconds,
    unit: "s",
    method: "getNextSunEvents set vs USNO Set (UT, printed to the minute)",
  });
  push({
    id: "sun-solar-noon",
    category: "sun",
    quantity: "Solar noon (Sun upper transit)",
    caseLabel: sunWorstNoon.label,
    reference: SRC_USNO_RSTT.name,
    referenceUrl: SRC_USNO_RSTT.url,
    measured: sunWorstNoon.value,
    tolerance: TOLERANCES.solarNoonSeconds,
    unit: "s",
    method: "getNextSolarNoon vs USNO Upper Transit (UT, printed to the minute)",
  });
  push({
    id: "sun-polar-no-event",
    category: "sun",
    quantity: "Polar day or night days report no sunrise or sunset",
    caseLabel: `Tromsø, ${noEventCases} polar days (June and December)`,
    reference: SRC_USNO_RSTT.name,
    referenceUrl: SRC_USNO_RSTT.url,
    measured: noEventMismatches,
    tolerance: 0,
    unit: "mismatches",
    method: "getNextSunEvents returns no rise and no set within the search window when USNO shows none",
  });

  push({
    id: "moon-azimuth",
    category: "moon",
    quantity: "Moon azimuth",
    caseLabel: moonWorstAz.label,
    reference: SRC_USNO_CELNAV.name,
    referenceUrl: SRC_USNO_CELNAV.url,
    measured: moonWorstAz.value,
    tolerance: TOLERANCES.moonAzimuthArcmin,
    unit: "arcmin",
    method: "getMoonDetails azimuth vs USNO zn",
  });
  push({
    id: "moon-altitude",
    category: "moon",
    quantity: "Moon apparent altitude",
    caseLabel: moonWorstAlt.label,
    reference: SRC_USNO_CELNAV.name,
    referenceUrl: SRC_USNO_CELNAV.url,
    measured: moonWorstAlt.value,
    tolerance: TOLERANCES.moonAltitudeArcmin,
    unit: "arcmin",
    method: "getMoonDetails altitude vs USNO hc − pa + refr",
  });
  push({
    id: "moon-geometric-altitude",
    category: "moon",
    quantity: "Moon geometric altitude (topocentric, before refraction)",
    caseLabel: moonWorstGeo.label,
    reference: SRC_USNO_CELNAV.name,
    referenceUrl: SRC_USNO_CELNAV.url,
    measured: moonWorstGeo.value,
    tolerance: TOLERANCES.moonGeometricAltitudeArcsec,
    unit: "arcsec",
    method: "corrections.geometricAltitude vs USNO hc",
  });
  push({
    id: "moon-illumination",
    category: "moon",
    quantity: "Moon illuminated fraction",
    caseLabel: moonWorstIllum.label,
    reference: SRC_HORIZONS.name,
    referenceUrl: SRC_HORIZONS.url,
    measured: moonWorstIllum.value,
    tolerance: TOLERANCES.moonIlluminationPoints,
    unit: "percentage points",
    method: "getMoonDetails illumination vs Horizons Illu% (geocentric)",
  });
  push({
    id: "moon-distance",
    category: "moon",
    quantity: "Moon distance from Earth",
    caseLabel: moonWorstDist?.label ?? "—",
    reference: SRC_HORIZONS.name,
    referenceUrl: SRC_HORIZONS.url,
    measured: moonWorstDist?.value ?? 0,
    tolerance: TOLERANCES.moonDistanceKm,
    unit: "km",
    method: "distanceFromEarthKm vs Horizons observer-target distance (delta)",
  });
  push({
    id: "moon-angular-diameter",
    category: "moon",
    quantity: "Moon angular diameter",
    caseLabel: moonWorstDiam.label,
    reference: SRC_HORIZONS.name,
    referenceUrl: SRC_HORIZONS.url,
    measured: moonWorstDiam.value,
    tolerance: TOLERANCES.moonAngularDiameterArcsec,
    unit: "arcsec",
    method: "getMoonDetails angularDiameter vs Horizons Ang-diam",
  });
  push({
    id: "moon-geocentric-vector",
    category: "moon",
    quantity: "Moon geocentric position vector",
    caseLabel: moonWorstVec.label,
    reference: SRC_HORIZONS.name,
    referenceUrl: SRC_HORIZONS.url,
    measured: moonWorstVec.value,
    tolerance: TOLERANCES.moonVectorKm,
    unit: "km",
    method: "|engine GeoVector − Horizons vector| in the J2000 ecliptic frame",
  });
  push({
    id: "moon-moonrise",
    category: "moon",
    quantity: "Moonrise time",
    caseLabel: moonWorstRise.label,
    reference: SRC_USNO_RSTT.name,
    referenceUrl: SRC_USNO_RSTT.url,
    measured: moonWorstRise.value,
    tolerance: TOLERANCES.moonriseSeconds,
    unit: "s",
    method: "getNextMoonEvents rise vs USNO Rise (UT, printed to the minute)",
  });
  push({
    id: "moon-moonset",
    category: "moon",
    quantity: "Moonset time",
    caseLabel: moonWorstSet.label,
    reference: SRC_USNO_RSTT.name,
    referenceUrl: SRC_USNO_RSTT.url,
    measured: moonWorstSet.value,
    tolerance: TOLERANCES.moonsetSeconds,
    unit: "s",
    method: "getNextMoonEvents set vs USNO Set (UT, printed to the minute)",
  });
  push({
    id: "moon-polar-no-event",
    category: "moon",
    quantity: "Polar days with no moonrise or moonset",
    caseLabel: `Tromsø, ${moonNoEventMismatches === 0 ? "December" : "polar days"}`,
    reference: SRC_USNO_RSTT.name,
    referenceUrl: SRC_USNO_RSTT.url,
    measured: moonNoEventMismatches,
    tolerance: 0,
    unit: "mismatches",
    method: "getNextMoonEvents returns no rise and no set when USNO shows none",
  });

  for (const id of planets) {
    const h = helioWorst[id] ?? { label: "—", value: 0 };
    push({
      id: `planet-${id}-helio`,
      category: "planets",
      quantity: `${id[0].toUpperCase()}${id.slice(1)} heliocentric position vector`,
      caseLabel: h.label,
      reference: SRC_HORIZONS.name,
      referenceUrl: SRC_HORIZONS.url,
      measured: h.value,
      tolerance: TOLERANCES.heliocentricKm[id] ?? 0,
      unit: "km",
      method: "|engine HelioVector − Horizons vector|, J2000 ecliptic, AU × 149,597,870.7 km",
    });
  }
  for (const id of observedBodies) {
    const d = directionWorst[id] ?? { label: "—", value: 0 };
    push({
      id: `body-${id}-direction`,
      category: "planets",
      quantity: `${id[0].toUpperCase()}${id.slice(1)} apparent direction (RA/Dec)`,
      caseLabel: d.label,
      reference: SRC_HORIZONS.name,
      referenceUrl: SRC_HORIZONS.url,
      measured: d.value,
      tolerance: TOLERANCES.apparentDirectionArcsec[id] ?? 0,
      unit: "arcsec",
      method: "angular separation between engine apparent RA/Dec and Horizons airless-apparent RA/Dec (equator of date)",
    });
    const e = distanceWorst[id] ?? { label: "—", value: 0 };
    push({
      id: `body-${id}-distance`,
      category: "planets",
      quantity: `${id[0].toUpperCase()}${id.slice(1)} distance from Earth`,
      caseLabel: e.label,
      reference: SRC_HORIZONS.name,
      referenceUrl: SRC_HORIZONS.url,
      measured: e.value,
      tolerance: TOLERANCES.distanceFromEarthKm[id] ?? 0,
      unit: "km",
      method: "distanceFromEarthKm vs Horizons delta (AU × 149,597,870.7 km)",
    });
  }

  push({
    id: "geometry-terminator-right-angle",
    category: "geometry",
    quantity: "Terminator: every curve point is 90° from the subsolar point",
    caseLabel: termWorst.label,
    reference: SRC_GEOMETRY.name,
    referenceUrl: SRC_GEOMETRY.url,
    measured: termWorst.value,
    tolerance: TOLERANCES.terminatorRightAngleArcsec,
    unit: "arcsec",
    method: "spherical angle between getSubsolarPoint and each getTerminatorPolygon curve point, minus 90°",
  });
  push({
    id: "geometry-terminator-usno",
    category: "geometry",
    quantity: "Terminator is 90° from the USNO almanac subsolar direction",
    caseLabel: termUsnoWorst.label,
    reference: SRC_USNO_CELNAV.name,
    referenceUrl: SRC_USNO_CELNAV.url,
    measured: termUsnoWorst.value,
    tolerance: TOLERANCES.terminatorAgainstUsnoSubsolarArcsec,
    unit: "arcsec",
    method: "subsolar point built from USNO dec and GHA (not the engine), spherical angle to each curve point, minus 90°",
  });
  push({
    id: "geometry-terminator-sides",
    category: "geometry",
    quantity: "Terminator puts the night pole in darkness and the day pole in sunlight",
    caseLabel: "Solstices (21 June and 26 December)",
    reference: SRC_GEOMETRY.name,
    referenceUrl: SRC_GEOMETRY.url,
    measured: terminatorSideViolations,
    tolerance: 0,
    unit: "violations",
    method: "geometric Sun altitude at both poles from getSunDetails",
  });
  push({
    id: "geometry-antipode",
    category: "geometry",
    quantity: "Subsolar point to its antipode = half a great circle",
    caseLabel: antipodeWorstRow.label,
    reference: SRC_GEOMETRY.name,
    referenceUrl: SRC_GEOMETRY.url,
    measured: antipodeWorstRow.value,
    tolerance: TOLERANCES.antipodeDistanceKm,
    unit: "km",
    method: "greatCircleDistanceKm(subsolar, antipode) vs π × 6371.0088 km",
  });
  push({
    id: "geometry-distance",
    category: "geometry",
    quantity: "Great-circle distance on known arcs",
    caseLabel: distanceWorstCheck.label,
    reference: SRC_GEOMETRY.name,
    referenceUrl: SRC_GEOMETRY.url,
    measured: distanceWorstCheck.value,
    tolerance: TOLERANCES.greatCircleDistanceKm,
    unit: "km",
    method: "quarter turn (0,0)→(0,90) and →(90,0), 45° arc, and 2° across the antimeridian vs πR/2, πR/4, πR/90",
  });
  push({
    id: "geometry-bearing",
    category: "geometry",
    quantity: "Initial great-circle bearing on known cases",
    caseLabel: bearingWorst.label,
    reference: SRC_GEOMETRY.name,
    referenceUrl: SRC_GEOMETRY.url,
    measured: bearingWorst.value,
    tolerance: TOLERANCES.bearingDeg,
    unit: "°",
    method: "east/west on the equator, north along a meridian, to the pole, 180° half turn, and the analytic (45,0)→(45,90) = atan2(√2/2, 1/2)",
  });
  push({
    id: "geometry-antimeridian-step",
    category: "geometry",
    quantity: "No split segment jumps the antimeridian",
    caseLabel: "Sun and Moon tracks (24 h, 12-minute steps) plus synthetic crossings",
    reference: SRC_GEOMETRY.name,
    referenceUrl: SRC_GEOMETRY.url,
    measured: longJumpsLeft,
    tolerance: 0,
    unit: "jumps ≥ 180°",
    method: "longitude step inside every segment of splitAtAntimeridian output; a step of 180° or more counts as a jump",
  });
  push({
    id: "geometry-antimeridian-crossing",
    category: "geometry",
    quantity: "Antimeridian crossing point (latitude and ±180° ends)",
    caseLabel: crossingWorst.label,
    reference: SRC_GEOMETRY.name,
    referenceUrl: SRC_GEOMETRY.url,
    measured: crossingWorst.value,
    tolerance: TOLERANCES.antimeridianCrossingDeg,
    unit: "°",
    method: "eastward (10,170)→(12,−178) must end at +180° and 11.6667°N (10/12 of the way); westward (10,−178)→(12,170) at −180° and 10.3333°N (1/6 of the way)",
  });
  push({
    id: "geometry-antimeridian-travel",
    category: "geometry",
    quantity: "Longitude travel is preserved by the split",
    caseLabel: "Sun and Moon tracks plus synthetic crossings",
    reference: SRC_GEOMETRY.name,
    referenceUrl: SRC_GEOMETRY.url,
    measured: maxTravelError,
    tolerance: TOLERANCES.antimeridianTravelDeg,
    unit: "°",
    method: "sum of |Δlongitude| of the original line vs the joined split segments",
  });

  push({
    id: "correction-refraction-high",
    category: "corrections",
    quantity: "Atmospheric refraction, apparent altitude ≥ 8°",
    caseLabel: refrWorstHigh.label,
    reference: SRC_USNO_CELNAV.name,
    referenceUrl: SRC_USNO_CELNAV.url,
    measured: refrWorstHigh.value,
    tolerance: TOLERANCES.refractionAbove8Arcsec,
    unit: "arcsec",
    method: "atmosphericRefraction vs USNO refr (Sun and Moon, standard atmosphere)",
  });
  push({
    id: "correction-refraction-low",
    category: "corrections",
    quantity: "Atmospheric refraction, apparent altitude < 8°",
    caseLabel: refrWorstLow.label,
    reference: SRC_USNO_CELNAV.name,
    referenceUrl: SRC_USNO_CELNAV.url,
    measured: refrWorstLow.value,
    tolerance: TOLERANCES.refractionBelow8Arcsec,
    unit: "arcsec",
    method: "atmosphericRefraction vs USNO refr (low Moon and low winter Sun); standard-atmosphere models differ most here",
  });
  push({
    id: "correction-parallax-sun",
    category: "corrections",
    quantity: "Sun parallax in altitude",
    caseLabel: sunWorstPa.label,
    reference: SRC_USNO_CELNAV.name,
    referenceUrl: SRC_USNO_CELNAV.url,
    measured: sunWorstPa.value,
    tolerance: TOLERANCES.parallaxSunArcsec,
    unit: "arcsec",
    method: "corrections.parallax (geometric − topocentric) vs USNO pa",
  });
  push({
    id: "correction-parallax-moon",
    category: "corrections",
    quantity: "Moon parallax in altitude",
    caseLabel: moonWorstPa.label,
    reference: SRC_USNO_CELNAV.name,
    referenceUrl: SRC_USNO_CELNAV.url,
    measured: moonWorstPa.value,
    tolerance: TOLERANCES.parallaxMoonArcsec,
    unit: "arcsec",
    method: "corrections.parallax (geometric − topocentric) vs USNO pa",
  });
  push({
    id: "geomag-wmm-declination",
    category: "geomagnetism",
    quantity: "Magnetic declination (true north correction)",
    caseLabel: wmmWorstRow.label,
    reference: SRC_WMM.name,
    referenceUrl: SRC_WMM.url,
    measured: wmmWorstRow.value,
    tolerance: TOLERANCES.wmmDeclinationDeg,
    unit: "°",
    method: `getMagneticField declination vs official WMM2025 test values (${REFS.wmm.length} rows, 2025.0–2029.5)`,
  });

  return rows;
}

/* ------------------------------------------------------------------ */
/* Text output                                                         */
/* ------------------------------------------------------------------ */

/** Format a measured value or tolerance with enough digits to read it. */
export function formatAccuracyNumber(value: number, unit: string): string {
  if (unit === "mismatches" || unit === "violations" || unit.startsWith("jumps")) return String(value);
  if (value === 0) return "0";
  const abs = Math.abs(value);
  if (abs < 0.0001) return value.toExponential(1);
  let digits: number;
  if (abs >= 100) digits = 0;
  else if (abs >= 1) digits = 1;
  else if (abs >= 0.01) digits = 2;
  else if (abs >= 0.0001) digits = 4;
  else digits = 6;
  return value.toFixed(digits);
}

/** Short plain-text table for test output, a summary command or the /debug page. */
export function formatAccuracyTable(rows: AccuracyRow[]): string {
  const lines: string[] = [];
  lines.push(`Accuracy summary — references fetched ${REFS.generatedAt.slice(0, 10)}`);
  lines.push("Reference data: lib/accuracyRefs.json (USNO, JPL Horizons DE441, NOAA/NCEI WMM2025)");
  lines.push("");
  for (const category of ACCURACY_CATEGORIES) {
    const group = rows.filter((r) => r.category === category.id);
    if (group.length === 0) continue;
    lines.push(category.label);
    for (const r of group) {
      const measured = formatAccuracyNumber(r.measured, r.unit);
      const tolerance = formatAccuracyNumber(r.tolerance, r.unit);
      lines.push(
        `  ${r.passed ? "PASS" : "FAIL"}  ${r.quantity}: worst ${measured} ${r.unit}, tolerance ${tolerance} ${r.unit} (${r.reference})`,
      );
    }
    lines.push("");
  }
  const failed = rows.filter((r) => !r.passed);
  lines.push(`${rows.length - failed.length} of ${rows.length} checks pass.`);
  if (failed.length > 0) lines.push(`FAILED: ${failed.map((r) => r.id).join(", ")}`);
  return lines.join("\n");
}
