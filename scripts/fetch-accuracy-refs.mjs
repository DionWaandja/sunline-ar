#!/usr/bin/env node
/**
 * Sunline AR — fetch the independent reference values used by the accuracy
 * suite (tests/accuracy.test.ts) and write them to lib/accuracyRefs.json.
 *
 * The app never calls the network. This script is a developer tool: run it to
 * refresh the references and record the exact sources, queries and date.
 *
 *   node scripts/fetch-accuracy-refs.mjs
 *
 * Sources:
 *   - U.S. Naval Observatory (USNO) Astronomical Applications API:
 *       /api/celnav   — almanac declination, GHA, computed altitude, azimuth,
 *                       parallax in altitude and refraction for the Sun and Moon.
 *       /api/rstt/oneday — sunrise, sunset, upper transit, moonrise, moonset,
 *                       moon transit and illuminated fraction for one day.
 *   - NASA/JPL Horizons (DE441 ephemeris): heliocentric and geocentric vectors,
 *     apparent RA/Dec, illuminated fraction and angular diameter.
 *   - NOAA/NCEI World Magnetic Model 2025 official test values file.
 */

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "lib", "accuracyRefs.json");

const USNO = "https://aa.usno.navy.mil/api";
const HORIZONS = "https://ssd.jpl.nasa.gov/api/horizons.api";
const WMM_TEST_VALUES = "https://www.ncei.noaa.gov/sites/default/files/2024-12/WMM2025_TestValues.txt";

const PLACES = {
  london: { label: "London, UK", latitude: 51.5074, longitude: -0.1278 },
  sydney: { label: "Sydney, Australia", latitude: -33.8688, longitude: 151.2093 },
  newyork: { label: "New York, USA", latitude: 40.7128, longitude: -74.006 },
  windhoek: { label: "Windhoek, Namibia", latitude: -22.5609, longitude: 17.0658 },
  tromso: { label: "Tromso, Norway", latitude: 69.6492, longitude: 18.9553 },
};

/** Instants (UTC) for the Sun/Moon almanac comparison. Date and time are UTC in the USNO API. */
const CELNAV_CASES = [
  { id: "london-june-noon", place: "london", date: "2026-06-21", time: "12:00" },
  { id: "london-december-noon", place: "london", date: "2026-12-25", time: "12:00" },
  { id: "london-december-morning", place: "london", date: "2026-12-25", time: "09:00" },
  { id: "sydney-january-morning", place: "sydney", date: "2026-01-14", time: "22:00" },
  { id: "newyork-march-morning", place: "newyork", date: "2026-03-20", time: "13:00" },
  { id: "windhoek-june-afternoon", place: "windhoek", date: "2026-06-21", time: "12:00" },
  { id: "windhoek-december-morning", place: "windhoek", date: "2026-12-25", time: "10:00" },
  { id: "windhoek-january-noon", place: "windhoek", date: "2026-01-15", time: "10:00" },
];

/** Days for the rise/set/transit/illumination comparison. tz=0 → all times in UT. */
const RISESET_CASES = [
  { id: "london-june", place: "london", date: "2026-06-21" },
  { id: "london-december", place: "london", date: "2026-12-25" },
  { id: "sydney-january", place: "sydney", date: "2026-01-15" },
  { id: "newyork-march", place: "newyork", date: "2026-03-20" },
  { id: "windhoek-june", place: "windhoek", date: "2026-06-21" },
  { id: "windhoek-december", place: "windhoek", date: "2026-12-25" },
  { id: "tromso-june", place: "tromso", date: "2026-06-21" },
  { id: "tromso-december", place: "tromso", date: "2026-12-25" },
];

/**
 * UTC instants for the JPL Horizons comparison.
 * Vector queries take TDB Julian dates (TDB = UTC + 69.184 s in 2026);
 * observer queries take the UT Julian date of the same instant.
 */
const HORIZONS_INSTANTS = [
  { utc: "2026-01-15T00:00:00Z", utJd: "2461055.5", tdbJd: "2461055.500800741" },
  { utc: "2026-07-01T00:00:00Z", utJd: "2461222.5", tdbJd: "2461222.500800741" },
];

/** JPL Horizons target ids. */
const HORIZONS_TARGETS = [
  { id: "sun", command: "10" },
  { id: "mercury", command: "199" },
  { id: "venus", command: "299" },
  { id: "earth", command: "399" },
  { id: "mars", command: "499" },
  { id: "jupiter", command: "599" },
  { id: "saturn", command: "699" },
  { id: "uranus", command: "799" },
  { id: "neptune", command: "899" },
  { id: "pluto", command: "999" },
];
const PLANET_BARYCENTERS = [
  { id: "jupiter", command: "5" },
  { id: "saturn", command: "6" },
  { id: "uranus", command: "7" },
  { id: "neptune", command: "8" },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function getText(url, { tries = 4, label = "" } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= tries; attempt += 1) {
    try {
      const response = await fetch(url, { headers: { "User-Agent": "sunline-ar-accuracy-refs/1.0" } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.text();
    } catch (error) {
      lastError = error;
      await sleep(800 * attempt);
    }
  }
  throw new Error(`GET failed (${label}): ${lastError?.message}`);
}

async function getJson(url, label) {
  const text = await getText(url, { label });
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Not JSON (${label}): ${text.slice(0, 200)}`);
  }
}

/* ------------------------------------------------------------------ */
/* USNO                                                                */
/* ------------------------------------------------------------------ */

function num(value) {
  if (value === "---" || value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

async function fetchCelnav() {
  const out = [];
  for (const c of CELNAV_CASES) {
    const place = PLACES[c.place];
    const url = `${USNO}/celnav?date=${c.date}&time=${c.time}&coords=${place.latitude},${place.longitude}&label=${c.place}&reps=1&interv=1&body=10`;
    const json = await getJson(url, `celnav ${c.id}`);
    const pick = (name) => {
      const entry = (json.properties?.data || []).find((d) => d.object === name);
      // The API leaves out bodies that are well below the horizon.
      if (!entry) return null;
      const a = entry.almanac_data || {};
      const k = entry.altitude_corrections || {};
      return {
        dec: num(a.dec),
        gha: num(a.gha),
        hc: num(a.hc),
        zn: num(a.zn),
        parallax: num(k.pa),
        // The API reports refraction with a negative sign; the magnitude is the lift.
        refraction: k.refr === "---" || k.refr === undefined ? null : Math.abs(num(k.refr) ?? 0),
      };
    };
    out.push({ ...c, utc: `${c.date}T${c.time}:00Z`, sun: pick("Sun"), moon: pick("Moon") });
    await sleep(150);
  }
  return out;
}

function rsttTime(day) {
  // Entry has day, month, year? For one-day requests only "time" is given (plus phen).
  return day.time ?? null;
}

async function fetchRiseSet() {
  const out = [];
  for (const c of RISESET_CASES) {
    const place = PLACES[c.place];
    const url = `${USNO}/rstt/oneday?date=${c.date}&coords=${place.latitude},${place.longitude}&tz=0`;
    const json = await getJson(url, `rstt ${c.id}`);
    const data = json.properties?.data || {};
    const pick = (list, phen) => {
      const hit = (list || []).find((d) => d.phen === phen);
      const t = hit ? rsttTime(hit) : null;
      return t && /^\d{1,2}:\d{2}$/.test(t) ? t.padStart(5, "0") : null;
    };
    out.push({
      ...c,
      fracillum: data.fracillum ?? null,
      curphase: data.curphase ?? null,
      sun: {
        rise: pick(data.sundata, "Rise"),
        set: pick(data.sundata, "Set"),
        transit: pick(data.sundata, "Upper Transit"),
      },
      moon: {
        rise: pick(data.moondata, "Rise"),
        set: pick(data.moondata, "Set"),
        transit: pick(data.moondata, "Upper Transit"),
      },
    });
    await sleep(150);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* JPL Horizons                                                        */
/* ------------------------------------------------------------------ */

/** Run a Horizons batch request for one target and return the rows between $$SOE / $$EOE. */
async function horizonsRows(params, label) {
  const query = new URLSearchParams({ format: "text", OBJ_DATA: "'NO'", MAKE_EPHEM: "'YES'", ...params });
  const text = await getText(`${HORIZONS}?${query.toString()}`, { label });
  if (text.includes("Cannot interpret") || text.includes("ERROR")) {
    const errorLine = text.split("\n").find((line) => /error|cannot/i.test(line));
    throw new Error(`Horizons ${label}: ${errorLine || text.slice(0, 200)}`);
  }
  const match = /\$\$SOE([\s\S]*?)\$\$EOE/.exec(text);
  if (!match) throw new Error(`Horizons ${label}: no data block`);
  return match[1]
    .trim()
    .split("\n")
    .map((line) => line.split(",").map((cell) => cell.trim()))
    .filter((row) => row.length > 0 && row[0] !== "");
}

async function fetchHorizonsVectors(center, targets, label) {
  const tlist = HORIZONS_INSTANTS.map((i) => i.tdbJd).join(",");
  const result = {};
  for (const target of targets) {
    const rows = await horizonsRows(
      {
        COMMAND: `'${target.command}'`,
        EPHEM_TYPE: "'VECTORS'",
        CENTER: `'${center}'`,
        TLIST: `'${tlist}'`,
        REF_PLANE: "'ECLIPTIC'",
        REF_SYSTEM: "'ICRF'",
        OUT_UNITS: "'AU-D'",
        VEC_TABLE: "'1'",
        CSV_FORMAT: "'YES'",
      },
      `${label} ${target.id}`,
    );
    // CSV vector rows: JDTDB, Calendar Date, X, Y, Z
    result[target.id] = rows.map((row) => ({ jd: row[0], x: Number(row[2]), y: Number(row[3]), z: Number(row[4]) }));
    await sleep(200);
  }
  return result;
}

async function fetchHorizonsObserver() {
  const tlist = HORIZONS_INSTANTS.map((i) => i.utJd).join(",");
  const targets = [...HORIZONS_TARGETS.filter((t) => t.id !== "earth"), { id: "moon", command: "301" }];
  const bodies = {};
  for (const target of targets) {
    const rows = await horizonsRows(
      {
        COMMAND: `'${target.command}'`,
        EPHEM_TYPE: "'OBSERVER'",
        CENTER: "'500@399'",
        TLIST: `'${tlist}'`,
        QUANTITIES: "'2,10,13,20'",
        ANG_FORMAT: "'DEG'",
        EXTRA_PREC: "'YES'",
        CSV_FORMAT: "'YES'",
      },
      `observer ${target.id}`,
    );
    // CSV observer row: Date, , , RA, DEC, Illu%, Ang-diam, delta, deldot
    bodies[target.id] = rows.map((row) => ({
      raDeg: Number(row[3]),
      decDeg: Number(row[4]),
      illumPct: Number(row[5]),
      angDiamArcsec: Number(row[6]),
      deltaAu: Number(row[7]),
    }));
    await sleep(200);
  }
  return bodies;
}

/* ------------------------------------------------------------------ */
/* WMM2025 official test values                                        */
/* ------------------------------------------------------------------ */

async function fetchWmm() {
  const text = await getText(WMM_TEST_VALUES, { label: "WMM test values" });
  const rows = [];
  for (const line of text.split("\n")) {
    const clean = line.trim();
    if (!clean || clean.startsWith("#")) continue;
    const cells = clean.split(/\s+/).map(Number);
    if (cells.length < 7 || cells.some((v) => !Number.isFinite(v))) continue;
    const [year, altKm, lat, lon, dec, inclination, h] = cells;
    rows.push({ year, altKm, lat, lon, dec, inclination, h });
  }
  return rows;
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

async function main() {
  console.log("Fetching USNO celnav…");
  const celnav = await fetchCelnav();
  console.log("Fetching USNO rise/set/transit…");
  const riseset = await fetchRiseSet();
  console.log("Fetching JPL Horizons heliocentric vectors…");
  const helio = await fetchHorizonsVectors("500@10", HORIZONS_TARGETS.filter((t) => t.id !== "sun"), "helio");
  console.log("Fetching JPL Horizons barycentre vectors…");
  const helioBary = await fetchHorizonsVectors("500@10", PLANET_BARYCENTERS, "bary");
  console.log("Fetching JPL Horizons Moon geocentric vectors…");
  const moonGeo = await fetchHorizonsVectors("500@399", [{ id: "moon", command: "301" }], "moon");
  console.log("Fetching JPL Horizons observer tables…");
  const observer = await fetchHorizonsObserver();
  console.log("Fetching NOAA/NCEI WMM2025 test values…");
  const wmm = await fetchWmm();

  const data = {
    generatedAt: new Date().toISOString(),
    sources: {
      usnoCelnav: {
        name: "U.S. Naval Observatory, Astronomical Applications Dept. — Celestial Navigation API",
        url: `${USNO}/celnav`,
        query:
          "date=YYYY-MM-DD&time=HH:MM (UTC)&coords=lat,lon&label=place&reps=1&interv=1&body=10 — fields dec, gha, hc, zn (almanac_data) and pa, refr (altitude_corrections; refraction magnitude)",
      },
      usnoRiseSet: {
        name: "U.S. Naval Observatory, Astronomical Applications Dept. — Complete Sun and Moon Data for One Day (API)",
        url: `${USNO}/rstt/oneday`,
        query: "date=YYYY-MM-DD&coords=lat,lon&tz=0 — fields sundata/moondata Rise, Set, Upper Transit; fracillum; curphase (times in UT)",
      },
      horizons: {
        name: "NASA/JPL Solar System Dynamics — Horizons API, DE441 ephemeris",
        url: HORIZONS,
        queryVectors:
          "format=text&OBJ_DATA='NO'&MAKE_EPHEM='YES'&EPHEM_TYPE='VECTORS'&CENTER='500@10' (planets, Pluto; '500@399' for the Moon)&TLIST='2461055.500800741,2461222.500800741' (TDB JD = 2026-01-15 00:00 UTC and 2026-07-01 00:00 UTC + 69.184 s)&REF_PLANE='ECLIPTIC'&REF_SYSTEM='ICRF'&OUT_UNITS='AU-D'&VEC_TABLE='1'&CSV_FORMAT='YES'",
        queryObserver:
          "…&EPHEM_TYPE='OBSERVER'&CENTER='500@399'&TLIST='2461055.5,2461222.5' (UT JD)&QUANTITIES='2,10,13,20'&ANG_FORMAT='DEG'&EXTRA_PREC='YES'&CSV_FORMAT='YES' — RA/Dec airless apparent (equator of date), illuminated fraction %, angular diameter arcsec, observer-target distance AU",
      },
      wmm: {
        name: "NOAA/NCEI — World Magnetic Model 2025 official test values (WMM2025_TestValues.txt)",
        url: WMM_TEST_VALUES,
      },
    },
    places: PLACES,
    celnav,
    riseset,
    horizons: {
      instants: HORIZONS_INSTANTS,
      helioJ2000EclipticAu: helio,
      helioBarycentreJ2000EclipticAu: helioBary,
      moonGeoJ2000EclipticAu: moonGeo.moon,
      observer,
    },
    wmm,
  };

  writeFileSync(OUT, JSON.stringify(data, null, 1) + "\n");
  console.log(`Wrote ${OUT}`);
  console.log(`  celnav cases: ${celnav.length}, rise/set cases: ${riseset.length}, WMM rows: ${wmm.length}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
