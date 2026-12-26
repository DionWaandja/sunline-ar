/**
 * Sunline — Solar System positions (Stage 4).
 *
 * Pure functions over astronomy-engine (no DOM, no React), so they can be
 * tested in Node and shared with the 3D scene.
 *
 * Coordinates
 *  - Internally everything is UTC. A `Date` or an epoch in milliseconds is
 *    passed straight to the engine; local time is used for display only.
 *  - All vectors are in the J2000 ecliptic frame (x toward the J2000 vernal
 *    equinox, z toward the north ecliptic pole), in astronomical units (AU).
 *    The engine returns J2000 equatorial vectors (EQJ); `Rotation_EQJ_ECL`
 *    turns them into the ecliptic frame. A fixed frame means the orbit paths
 *    stay in one plane when the date changes; the positions on them move.
 *  - Apparent places (RA/Dec) are geocentric, equator of date, with
 *    aberration and light-time applied — the usual "where it appears now".
 */

import {
  Body,
  EquatorFromVector,
  GeoVector,
  HelioVector,
  MakeTime,
  RotateVector,
  Rotation_EQJ_ECL,
  Rotation_EQJ_EQD,
  type AstroTime,
  type Vector,
} from "astronomy-engine";
import {
  EARTH_RADIUS_KM,
  READABLE_DIST_BASE,
  READABLE_DIST_EXPONENT,
  READABLE_MOON_DISTANCE,
  READABLE_RADIUS_BASE,
  READABLE_SUN_RADIUS,
  SOLAR_FACTS,
  SOLAR_ORDER,
  TRUE_UNITS_PER_AU,
  type SolarBodyId,
} from "./solarFacts.ts";

export const AU_KM = 149597870.7;
const DEG = Math.PI / 180;

export type Vec3 = { x: number; y: number; z: number };

export interface BodyState {
  id: SolarBodyId;
  /** Heliocentric position in AU, J2000 ecliptic (the Sun is the origin). */
  helioAu: Vec3;
  /** Geocentric position in AU, J2000 ecliptic. */
  geoAu: Vec3;
  /** Position relative to the parent body: the Sun for the Sun and planets, Earth for the Moon. */
  relAu: Vec3;
  distanceFromSunKm: number;
  distanceFromEarthKm: number;
  /** Apparent geocentric right ascension, hours 0…24 (equator of date). */
  raHours: number;
  /** Apparent geocentric declination, degrees −90…+90 (equator of date). */
  decDeg: number;
  /** Angular distance from the Sun in Earth's sky, degrees 0…180. */
  elongationDeg: number;
}

export interface SolarSnapshot {
  /** UTC epoch in milliseconds of the instant computed. */
  timeMs: number;
  bodies: Record<SolarBodyId, BodyState>;
}

const ENGINE_BODY: Record<SolarBodyId, Body> = {
  sun: Body.Sun,
  mercury: Body.Mercury,
  venus: Body.Venus,
  earth: Body.Earth,
  moon: Body.Moon,
  mars: Body.Mars,
  jupiter: Body.Jupiter,
  saturn: Body.Saturn,
  uranus: Body.Uranus,
  neptune: Body.Neptune,
  pluto: Body.Pluto,
};

const ZERO: Vec3 = { x: 0, y: 0, z: 0 };
const ROT_EQJ_ECL = Rotation_EQJ_ECL();

/** Apparent geocentric place, equator of date (aberration and light-time applied). */
function apparentPlace(id: SolarBodyId, time: AstroTime): { raHours: number; decDeg: number } {
  if (id === "earth") {
    // Seen from Earth's own centre the Earth is straight down: opposite the Sun in the sky.
    const sun = apparentPlace("sun", time);
    return { raHours: (sun.raHours + 12) % 24, decDeg: -sun.decDeg };
  }
  const eqj = GeoVector(ENGINE_BODY[id], time, true);
  const eqd = RotateVector(Rotation_EQJ_EQD(time), eqj);
  const eq = EquatorFromVector(eqd);
  return { raHours: eq.ra, decDeg: eq.dec };
}

/** Elongation from the Sun in Earth's sky (angle between the geocentric vectors), degrees. */
function elongationOf(id: SolarBodyId, geo: Vec3, sunGeo: Vec3): number {
  if (id === "sun" || id === "earth") return 0;
  const denominator = len(geo) * len(sunGeo);
  if (denominator <= 0) return 0;
  const cosElong = Math.min(1, Math.max(-1, dot(geo, sunGeo) / denominator));
  return Math.acos(cosElong) / DEG;
}

function toEclJ2000(v: Vector): Vec3 {
  const r = RotateVector(ROT_EQJ_ECL, v);
  return { x: r.x, y: r.y, z: r.z };
}

function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function len(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

/** Heliocentric J2000-ecliptic position of a planet, Pluto or the Sun in AU. */
export function helioAu(id: SolarBodyId, time: AstroTime): Vec3 {
  if (id === "sun") return ZERO;
  if (id === "moon") return add(helioAu("earth", time), geoMoonAu(time));
  return toEclJ2000(HelioVector(ENGINE_BODY[id], time));
}

/** Geocentric J2000-ecliptic position of any body in AU (for the Sun: the Sun as seen from Earth). */
export function geoAu(id: SolarBodyId, time: AstroTime): Vec3 {
  if (id === "sun") return { x: -earthHelio(time).x, y: -earthHelio(time).y, z: -earthHelio(time).z };
  if (id === "moon") return geoMoonAu(time);
  return toEclJ2000(GeoVector(ENGINE_BODY[id], time, true));
}

function earthHelio(time: AstroTime): Vec3 {
  return toEclJ2000(HelioVector(Body.Earth, time));
}

/** Geocentric position of the Moon in AU, J2000 ecliptic (aberration applied). */
function geoMoonAu(time: AstroTime): Vec3 {
  return toEclJ2000(GeoVector(Body.Moon, time, true));
}

/** State of one body at an instant: positions, distances and apparent place. */
export function bodyState(id: SolarBodyId, time: AstroTime): BodyState {
  const earth = earthHelio(time);
  const geoMoon = id === "moon" ? geoMoonAu(time) : null;

  let helio = ZERO;
  let geo = ZERO;
  if (id === "sun") {
    geo = { x: -earth.x, y: -earth.y, z: -earth.z };
  } else if (id === "moon") {
    geo = geoMoon as Vec3;
    helio = add(earth, geo);
  } else {
    helio = toEclJ2000(HelioVector(ENGINE_BODY[id], time));
    geo = sub(helio, earth);
  }

  const rel = id === "moon" ? geo : id === "sun" ? ZERO : helio;

  const eq = apparentPlace(id, time);
  const sunDir = { x: -earth.x, y: -earth.y, z: -earth.z };
  const elongation = elongationOf(id, geo, sunDir);

  return {
    id,
    helioAu: helio,
    geoAu: geo,
    relAu: rel,
    distanceFromSunKm: len(id === "sun" ? ZERO : helio) * AU_KM,
    distanceFromEarthKm: len(id === "sun" ? earth : id === "earth" ? ZERO : geo) * AU_KM,
    raHours: eq.raHours,
    decDeg: eq.decDeg,
    elongationDeg: elongation,
  };
}

/** Positions of every body at one instant (UTC milliseconds). */
export function solarSnapshot(timeMs: number): SolarSnapshot {
  const time = MakeTime(new Date(timeMs));
  const earth = earthHelio(time);
  const geoMoon = geoMoonAu(time);
  const sunGeo = { x: -earth.x, y: -earth.y, z: -earth.z };
  const sunLen = len(sunGeo);

  const bodies = {} as Record<SolarBodyId, BodyState>;
  for (const id of SOLAR_ORDER) {
    const eq = apparentPlace(id, time);

    let helio = ZERO;
    let geo = ZERO;
    let rel = ZERO;
    let fromSunAu = 0;
    let fromEarthAu = 0;

    if (id === "sun") {
      geo = sunGeo;
      fromEarthAu = sunLen;
    } else if (id === "moon") {
      geo = geoMoon;
      helio = add(earth, geoMoon);
      rel = geoMoon;
      fromSunAu = len(helio);
      fromEarthAu = len(geoMoon);
    } else if (id === "earth") {
      helio = earth;
      geo = ZERO;
      rel = earth;
      fromSunAu = len(earth);
      fromEarthAu = 0;
    } else {
      helio = toEclJ2000(HelioVector(ENGINE_BODY[id], time));
      geo = sub(helio, earth);
      rel = helio;
      fromSunAu = len(helio);
      fromEarthAu = len(geo);
    }

    const elongation = elongationOf(id, id === "sun" ? sunGeo : geo, sunGeo);

    bodies[id] = {
      id,
      helioAu: helio,
      geoAu: geo,
      relAu: rel,
      distanceFromSunKm: fromSunAu * AU_KM,
      distanceFromEarthKm: fromEarthAu * AU_KM,
      raHours: eq.raHours,
      decDeg: eq.decDeg,
      elongationDeg: elongation,
    };
  }

  return { timeMs, bodies };
}

/**
 * Sample one orbital path from the same ephemeris as the positions.
 *
 * Planets and Pluto: the heliocentric `HelioVector` over one orbital period
 * starting at `timeMs` (first point = the body's position at `timeMs`).
 * Moon: `GeoVector(Moon)` over 27.321661 days, relative to Earth.
 * The Sun has no path. Units: AU, J2000 ecliptic; the Moon's path is relative
 * to the Earth (add the Earth's heliocentric position to draw it in the system).
 */
export function sampleOrbit(id: SolarBodyId, timeMs: number, segments = 96): Vec3[] {
  if (id === "sun") return [];
  const start = MakeTime(new Date(timeMs));
  const periodDays = id === "moon" ? 27.321661 : (SOLAR_FACTS[id].orbitalPeriodDays as number);
  const count = Math.max(8, Math.round(segments));
  const points: Vec3[] = [];
  for (let k = 0; k <= count; k += 1) {
    const t = start.AddDays((periodDays * k) / count);
    if (id === "moon") {
      // Geometric (no aberration) for a clean closed path.
      points.push(toEclJ2000(GeoVector(Body.Moon, t, false)));
    } else {
      points.push(toEclJ2000(HelioVector(ENGINE_BODY[id], t)));
    }
  }
  return points;
}

/** Wrap a right ascension in hours to 0…24. */
export function wrapHours(hours: number): number {
  const h = hours % 24;
  return h < 0 ? h + 24 : h;
}

/** Format right ascension as "10h 47m". */
export function formatRa(raHours: number): string {
  const totalMinutes = Math.round(wrapHours(raHours) * 60);
  const h = Math.floor(totalMinutes / 60) % 24;
  const m = totalMinutes % 60;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

/** Format declination as "+11.04°" with a true minus sign. */
export function formatDec(decDeg: number, digits = 2): string {
  const sign = decDeg < 0 ? "−" : "+";
  return `${sign}${Math.abs(decDeg).toFixed(digits)}°`;
}

/** "1.47 AU" / "220.0 million km" style distance labels from kilometres. */
export function formatDistance(km: number): { au: string; km: string } {
  return {
    au: `${(km / AU_KM).toFixed(km / AU_KM < 10 ? 3 : 2)} AU`,
    km: `${Math.round(km).toLocaleString("en-US")} km`,
  };
}

/* ------------------------------------------------------------------ */
/* Display scale helpers (pure)                                         */
/* ------------------------------------------------------------------ */

export type ScaleMode = "true" | "readable";

/** Radius of a body in world units under the chosen scale. */
export function displayRadiusUnits(id: SolarBodyId, mode: ScaleMode): number {
  const facts = SOLAR_FACTS[id];
  if (mode === "true") return (TRUE_UNITS_PER_AU * facts.radiusKm) / AU_KM;
  if (id === "sun") return READABLE_SUN_RADIUS;
  if (id === "moon") return READABLE_RADIUS_BASE * Math.sqrt(facts.radiusKm / EARTH_RADIUS_KM);
  return READABLE_RADIUS_BASE * Math.sqrt(facts.radiusKm / EARTH_RADIUS_KM);
}

/**
 * Distance from the parent body in world units under the chosen scale.
 * `distAu` is the body's distance from its parent in AU (the Earth–Moon
 * distance for the Moon, the distance from the Sun for everything else).
 */
export function displayDistanceUnits(id: SolarBodyId, distAu: number, mode: ScaleMode): number {
  if (id === "sun") return 0;
  if (id === "moon") return mode === "true" ? distAu * TRUE_UNITS_PER_AU : READABLE_MOON_DISTANCE;
  if (mode === "true") return distAu * TRUE_UNITS_PER_AU;
  return READABLE_DIST_BASE * Math.pow(Math.max(0, distAu), READABLE_DIST_EXPONENT);
}

/** How many times bigger the drawn radius is than the true radius at the same scale (1 = true). */
export function sizeFactor(id: SolarBodyId, mode: ScaleMode): number {
  const trueRadius = (TRUE_UNITS_PER_AU * SOLAR_FACTS[id].radiusKm) / AU_KM;
  return displayRadiusUnits(id, mode) / trueRadius;
}

/** How many times farther the drawn distance is than the true distance at the same scale (1 = true). */
export function distanceFactor(id: SolarBodyId, distAu: number, mode: ScaleMode): number {
  if (id === "sun") return 1;
  const trueDist = distAu * TRUE_UNITS_PER_AU;
  if (trueDist <= 0) return 1;
  return displayDistanceUnits(id, distAu, mode) / trueDist;
}
