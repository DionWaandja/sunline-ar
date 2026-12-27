/**
 * Sunline AR — astronomy, smoothing and projection helpers.
 *
 * The overlay needs positions that match what the eye sees. The pipeline for
 * every body is:
 *
 *   1. Raw SunCalc value (`getRawSunPosition` / `getRawMoonPosition`).
 *      SunCalc's own series is short: measured against the USNO almanac it is
 *      off by up to ~0.2° for the Sun and ~1° for the Moon, so it is kept only
 *      for the verification panel.
 *   2. Accurate ephemeris (`astronomy-engine`, runs offline): topocentric
 *      geometric direction and the geocentric geometric direction.
 *      Accuracy is a few arcseconds.
 *   3. Parallax: geocentric altitude − topocentric altitude. Up to ~1° for the
 *      Moon, ~9″ for the Sun.
 *   4. Refraction: added to the topocentric altitude. About 0.5° at the
 *      horizon, scaled for the air pressure at the observer's altitude.
 *
 * `azimuth` and `altitude` in every exported result are compass degrees
 * (0° = North, 90° = East, 180° = South, 270° = West) and apparent altitude
 * (what the eye sees), so the arcs, the icons and the readout always agree.
 *
 * SunCalc reports azimuth in radians, measured westward from South.
 */

import * as Astronomy from "astronomy-engine";
import SunCalc from "suncalc";
import { magneticDeclination } from "./geomag.ts";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type GeoPoint = {
  latitude: number;
  longitude: number;
  /** Metres above sea level. Optional; 0 is used when it is unknown. */
  elevation?: number | null;
};

/** A direction in the sky. */
export type HorizontalPosition = {
  /** Compass degrees: 0 = N, 90 = E, 180 = S, 270 = W. */
  azimuth: number;
  /** Degrees above the horizon. Negative = below the horizon. */
  altitude: number;
};

/** Raw SunCalc values and the steps that turn them into the apparent position. */
export type PositionCorrections = {
  /** Raw SunCalc azimuth at the same instant, compass degrees. */
  suncalcAzimuth: number;
  /** Raw SunCalc altitude at the same instant, degrees as SunCalc returns it. */
  suncalcAltitude: number;
  /** Ephemeris change of azimuth: accurate geometric azimuth − raw SunCalc, degrees. */
  ephemerisDeltaAzimuth: number;
  /** Ephemeris change of altitude: accurate geometric altitude − raw SunCalc, degrees. */
  ephemerisDeltaAltitude: number;
  /** Geocentric geometric altitude from the accurate ephemeris, degrees. */
  geometricAltitude: number;
  /** Horizontal parallax at the body's distance, degrees. */
  horizontalParallax: number;
  /** Parallax in altitude, degrees (geometric − topocentric). Subtracted. */
  parallax: number;
  /** Topocentric altitude at the observer, before refraction, degrees. */
  topocentricAltitude: number;
  /** Atmospheric refraction, degrees. Added. */
  refraction: number;
};

/** An apparent position with its correction terms. */
export type CorrectedPosition = HorizontalPosition & {
  corrections: PositionCorrections;
};

export type MoonPhaseInfo = {
  /** Illuminated fraction of the disc, 0 (new) → 1 (full). */
  illumination: number;
  /** Phase, 0 → 1: 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter. */
  phase: number;
  /** True while the Moon grows from new to full. */
  waxing: boolean;
  /** Human readable phase name. */
  name: string;
};

export type MoonInfo = HorizontalPosition & MoonPhaseInfo;

export type MoonDetails = CorrectedPosition &
  MoonPhaseInfo & {
    /** Distance from the observer, km. */
    distance: number;
    /** Apparent diameter of the lunar disc, degrees. */
    angularDiameter: number;
  };

export type RiseSet = {
  rise: Date | null;
  set: Date | null;
};

export type TrajectorySample = {
  /** Minutes after local midnight of the sampled day. */
  minutes: number;
  time: Date;
  sun: HorizontalPosition;
  moon: HorizontalPosition;
};

export type TiltReading = {
  heading: number;
  pitch: number;
};

/** Heading numbers reported by the live compass (magnetic → true north). */
export type HeadingReading = {
  /** Compass heading, degrees clockwise from magnetic north. */
  magnetic: number;
  /** Magnetic declination used, degrees east positive. */
  declination: number;
  /** True heading = magnetic + declination, degrees clockwise from true north. */
  trueHeading: number;
  /** Device tilt, degrees. Positive looks up. */
  pitch: number;
};

export type CameraView = {
  /** Compass heading of the camera boresight, degrees. */
  heading: number;
  /** Camera tilt, degrees. Positive looks up. */
  pitch: number;
  /** Horizontal field of view, degrees. */
  hfov: number;
  /** Vertical field of view, degrees. */
  vfov: number;
  /** Viewport size in CSS pixels. */
  width: number;
  height: number;
  /**
   * Vertical centre of the projection in CSS pixels. Defaults to height / 2.
   * The camera screen sets this to the middle of the sky area that is not
   * covered by the HUD, so pitch 0 puts the horizon where the user can see it.
   */
  centerY?: number;
};

export type ProjectedPoint = {
  x: number;
  y: number;
  /** True when the target is in front of the camera. */
  inFront: boolean;
  /** True when the point is in front of the camera and inside the viewport. */
  visible: boolean;
  /** Distance along the camera axis (positive = in front). */
  depth: number;
};

export type ScreenInsets = { top: number; right: number; bottom: number; left: number };

export type EdgeArrow = { x: number; y: number; angle: number };

export type ScreenMarker = {
  point: ProjectedPoint;
  /** Present when the target sits outside the safe screen rectangle. */
  arrow: EdgeArrow | null;
};

/* ------------------------------------------------------------------ */
/* Basic math                                                          */
/* ------------------------------------------------------------------ */

export const DEG = 180 / Math.PI;
export const RAD = Math.PI / 180;
export const TAU = Math.PI * 2;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Normalise any angle to [0, 360). */
export function wrap360(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Normalise any angle to (-180, 180]. */
export function wrap180(deg: number): number {
  const d = wrap360(deg);
  return d > 180 ? d - 360 : d;
}

export function isValidLatitude(value: number): boolean {
  return Number.isFinite(value) && value >= -90 && value <= 90;
}

export function isValidLongitude(value: number): boolean {
  return Number.isFinite(value) && value >= -180 && value <= 180;
}

/** Metres above sea level; 0 when unknown. */
export function observerElevation(location: GeoPoint): number {
  const value = location.elevation;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/* ------------------------------------------------------------------ */
/* Smoothing (low-pass filters)                                        */
/* ------------------------------------------------------------------ */

/** Linear low-pass filter. `alpha` 0 = ignore new sample, 1 = follow it fully. */
export function lowPass(previous: number, next: number, alpha: number): number {
  return previous + (next - previous) * clamp(alpha, 0, 1);
}

/** Circular low-pass filter for angles in degrees (takes the short way round). */
export function lowPassAngle(previous: number, next: number, alpha: number): number {
  return wrap360(previous + wrap180(next - previous) * clamp(alpha, 0, 1));
}

/**
 * Frame-rate independent smoothing factor.
 * `tauMs` is the time constant: smaller = snappier, larger = steadier.
 */
export function timeBasedAlpha(dtMs: number, tauMs: number): number {
  return 1 - Math.exp(-Math.max(0, dtMs) / Math.max(1, tauMs));
}

/* ------------------------------------------------------------------ */
/* SunCalc conversions                                                 */
/* ------------------------------------------------------------------ */

/**
 * SunCalc azimuth (radians, measured westward from South) → compass degrees.
 * South (0) → 180°, West (+π/2) → 270°, East (-π/2) → 90°, North (π) → 0°.
 */
export function suncalcAzimuthToCompass(azimuthRad: number): number {
  return wrap360(azimuthRad * DEG + 180);
}

/* ------------------------------------------------------------------ */
/* Atmosphere corrections                                              */
/* ------------------------------------------------------------------ */

/** Mean Earth radius used for the horizontal parallax, km. */
const EARTH_RADIUS_KM = 6371.0;
const AU_KM = 149_597_870.7;
const MOON_RADIUS_KM = 1737.4;

/**
 * Standard atmosphere pressure in hPa for a height above sea level.
 * Used to scale refraction (the air is thinner high up).
 */
export function standardPressure(elevationMeters: number): number {
  const e = clamp(elevationMeters, -500, 9000);
  return 1013.25 * Math.pow(1 - 2.25577e-5 * e, 5.25588);
}

/**
 * Atmospheric refraction in degrees: the angle added to the true (topocentric)
 * altitude to get the apparent altitude.
 *
 * Uses Saemundsson's formula (Meeus, Astronomical Algorithms, eq. 16.4):
 *   R = 1.02 / tan(h + 10.3 / (h + 5.11)) arcminutes, h = true altitude in degrees.
 * It gives about 34.5′ (0.575°) at the horizon and 0.5′ at 60°. It is scaled for
 * the standard air pressure at the observer's altitude (10 °C assumed).
 * Below −3° refraction is tapered to zero at −8° (the body is not visible there).
 */
export function atmosphericRefraction(altitudeDeg: number, elevationMeters = 0): number {
  if (!Number.isFinite(altitudeDeg) || altitudeDeg <= -8) return 0;
  const scale = standardPressure(elevationMeters) / 1010;
  const refractionAt = (h: number) => {
    const arcMin = 1.02 / Math.tan((h + 10.3 / (h + 5.11)) * RAD);
    return (arcMin / 60) * scale;
  };
  if (altitudeDeg < -3) {
    // Taper from the value at −3° down to 0 at −8° so the curve stays smooth.
    const fade = (altitudeDeg + 8) / 5;
    return refractionAt(-3) * clamp(fade, 0, 1);
  }
  return refractionAt(altitudeDeg);
}

/* ------------------------------------------------------------------ */
/* Sun & Moon positions                                                */
/* ------------------------------------------------------------------ */

/** Raw SunCalc values, only converted to compass degrees. No correction. */
export function getRawSunPosition(date: Date, location: GeoPoint): HorizontalPosition {
  const raw = SunCalc.getPosition(date, location.latitude, location.longitude);
  return {
    azimuth: suncalcAzimuthToCompass(raw.azimuth),
    altitude: raw.altitude * DEG,
  };
}

/**
 * Raw SunCalc Moon values, only converted to compass degrees.
 * Note: SunCalc v1 adds its own refraction to the Moon altitude, so this
 * "raw" altitude is neither purely geometric nor topocentric.
 */
export function getRawMoonPosition(date: Date, location: GeoPoint): HorizontalPosition {
  const raw = SunCalc.getMoonPosition(date, location.latitude, location.longitude);
  return {
    azimuth: suncalcAzimuthToCompass(raw.azimuth),
    altitude: raw.altitude * DEG,
  };
}

function toObserver(location: GeoPoint): Astronomy.Observer {
  return new Astronomy.Observer(location.latitude, location.longitude, observerElevation(location));
}

type AccurateGeometry = {
  /** Topocentric geometric direction (no refraction). */
  topocentric: HorizontalPosition;
  /** Geocentric geometric altitude, degrees. */
  geometricAltitude: number;
  /** Geocentric geometric azimuth, compass degrees. */
  geometricAzimuth: number;
  /** Distance from the observer, km. */
  distanceKm: number;
};

/** High-precision geometry for a body, before refraction. */
function accurateGeometry(date: Date, location: GeoPoint, body: Astronomy.Body): AccurateGeometry {
  const time = Astronomy.MakeTime(date);
  const observer = toObserver(location);

  // Topocentric of-date position (light-time, aberration, parallax included).
  const topoEq = Astronomy.Equator(body, time, observer, true, true);
  // `undefined` for refraction → geometric altitude (we add our own refraction later).
  const hor = Astronomy.Horizon(time, observer, topoEq.ra, topoEq.dec, undefined);
  const topocentric = { azimuth: wrap360(hor.azimuth), altitude: hor.altitude };

  // Geocentric of-date position: J2000 GeoVector rotated to the equator of date.
  const geoVec = Astronomy.RotateVector(Astronomy.Rotation_EQJ_EQD(time), Astronomy.GeoVector(body, time, true));
  const geoEq = Astronomy.EquatorFromVector(geoVec);

  // Geocentric horizontal direction from hour angle and declination.
  const hourAngle = wrap180(Astronomy.SiderealTime(time) * 15 + location.longitude - geoEq.ra * 15) * RAD;
  const phi = location.latitude * RAD;
  const dec = geoEq.dec * RAD;
  const geometricAltitude =
    Math.asin(clamp(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(hourAngle), -1, 1)) * DEG;
  const geometricAzimuth = wrap360(
    Math.atan2(Math.sin(hourAngle), Math.cos(hourAngle) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi)) * DEG + 180,
  );

  return {
    topocentric,
    geometricAltitude,
    geometricAzimuth,
    distanceKm: geoEq.dist * AU_KM,
  };
}

/**
 * Sun position as the eye sees it:
 * raw SunCalc → accurate ephemeris → parallax → refraction.
 */
export function getSunDetails(date: Date, location: GeoPoint): CorrectedPosition {
  const raw = getRawSunPosition(date, location);
  const elevation = observerElevation(location);
  const acc = accurateGeometry(date, location, Astronomy.Body.Sun);
  const parallax = acc.geometricAltitude - acc.topocentric.altitude;
  const refraction = atmosphericRefraction(acc.topocentric.altitude, elevation);
  return {
    azimuth: acc.topocentric.azimuth,
    altitude: acc.topocentric.altitude + refraction,
    corrections: {
      suncalcAzimuth: raw.azimuth,
      suncalcAltitude: raw.altitude,
      ephemerisDeltaAzimuth: wrap180(acc.geometricAzimuth - raw.azimuth),
      ephemerisDeltaAltitude: acc.geometricAltitude - raw.altitude,
      geometricAltitude: acc.geometricAltitude,
      horizontalParallax: Math.asin(clamp(EARTH_RADIUS_KM / acc.distanceKm, -1, 1)) * DEG,
      parallax,
      topocentricAltitude: acc.topocentric.altitude,
      refraction,
    },
  };
}

/** Apparent Sun position (refraction + parallax applied). */
export function getSunPosition(date: Date, location: GeoPoint): HorizontalPosition {
  const details = getSunDetails(date, location);
  return { azimuth: details.azimuth, altitude: details.altitude };
}

/**
 * Moon position as the eye sees it:
 * raw SunCalc → accurate ephemeris → parallax (up to ~1°) → refraction.
 */
export function getMoonDetails(date: Date, location: GeoPoint): MoonDetails {
  const raw = getRawMoonPosition(date, location);
  const elevation = observerElevation(location);
  const acc = accurateGeometry(date, location, Astronomy.Body.Moon);
  const parallax = acc.geometricAltitude - acc.topocentric.altitude;
  const refraction = atmosphericRefraction(acc.topocentric.altitude, elevation);

  const time = Astronomy.MakeTime(date);
  const illuminationRaw = Astronomy.Illumination(Astronomy.Body.Moon, time);
  const phaseDeg = wrap360(Astronomy.MoonPhase(time));
  const phase = phaseDeg / 360;

  return {
    azimuth: acc.topocentric.azimuth,
    altitude: acc.topocentric.altitude + refraction,
    corrections: {
      suncalcAzimuth: raw.azimuth,
      suncalcAltitude: raw.altitude,
      ephemerisDeltaAzimuth: wrap180(acc.geometricAzimuth - raw.azimuth),
      ephemerisDeltaAltitude: acc.geometricAltitude - raw.altitude,
      geometricAltitude: acc.geometricAltitude,
      horizontalParallax: Math.asin(clamp(EARTH_RADIUS_KM / acc.distanceKm, -1, 1)) * DEG,
      parallax,
      topocentricAltitude: acc.topocentric.altitude,
      refraction,
    },
    distance: acc.distanceKm,
    angularDiameter: 2 * Math.asin(MOON_RADIUS_KM / acc.distanceKm) * DEG,
    illumination: clamp(illuminationRaw.phase_fraction, 0, 1),
    phase,
    waxing: phase < 0.5,
    name: moonPhaseName(phase),
  };
}

/** Apparent Moon position (parallax + refraction applied). */
export function getMoonPosition(date: Date, location: GeoPoint): HorizontalPosition {
  const details = getMoonDetails(date, location);
  return { azimuth: details.azimuth, altitude: details.altitude };
}

export function moonPhaseName(phase: number): string {
  const p = wrap360(phase * 360);
  if (p < 6 || p >= 354) return "New moon";
  if (p < 84) return "Waxing crescent";
  if (p < 96) return "First quarter";
  if (p < 174) return "Waxing gibbous";
  if (p < 186) return "Full moon";
  if (p < 264) return "Waning gibbous";
  if (p < 276) return "Last quarter";
  return "Waning crescent";
}

export function getMoonInfo(date: Date, location: GeoPoint): MoonInfo {
  const details = getMoonDetails(date, location);
  return {
    azimuth: details.azimuth,
    altitude: details.altitude,
    illumination: details.illumination,
    phase: details.phase,
    waxing: details.waxing,
    name: details.name,
  };
}

/* ------------------------------------------------------------------ */
/* Magnetic declination                                                */
/* ------------------------------------------------------------------ */

/** Magnetic declination (degrees, east positive) at the observer and instant. */
export function getDeclination(date: Date, location: GeoPoint): number {
  return magneticDeclination(location.latitude, location.longitude, observerElevation(location), date);
}

/** "1.2° E" / "12.5° W" / "0.0°" */
export function formatDeclination(deg: number, digits = 1): string {
  const rounded = Number(deg.toFixed(digits));
  if (rounded === 0) return `${(0).toFixed(digits)}°`;
  return `${Math.abs(rounded).toFixed(digits)}° ${rounded > 0 ? "E" : "W"}`;
}

/* ------------------------------------------------------------------ */
/* Rise & set times                                                    */
/* ------------------------------------------------------------------ */

export type CelestialBody = "sun" | "moon";

function astronomyBody(body: CelestialBody): Astronomy.Body {
  return body === "sun" ? Astronomy.Body.Sun : Astronomy.Body.Moon;
}

/**
 * The next rise and the next set after `after`, in the observer's local time
 * zone (Date objects are absolute instants).
 *
 * Uses the same accurate ephemeris as the icons and arcs. The horizon test is
 * the standard one: the upper limb touches the apparent horizon, with 34′ of
 * refraction and the body's radius included; for a high observer the dip of
 * the horizon from the observer's altitude above sea level is included too.
 * Returns null when the event does not happen within the search window
 * (polar day or night).
 */
export function getNextEvents(after: Date, location: GeoPoint, body: CelestialBody): RiseSet {
  const observer = toObserver(location);
  const limitDays = body === "sun" ? 2 : 3;
  const rise = Astronomy.SearchRiseSet(astronomyBody(body), observer, 1, after, limitDays);
  const set = Astronomy.SearchRiseSet(astronomyBody(body), observer, -1, after, limitDays);
  return {
    rise: rise ? rise.date : null,
    set: set ? set.date : null,
  };
}

/** The next sunrise and the next sunset after `after`. */
export function getNextSunEvents(after: Date, location: GeoPoint): RiseSet {
  return getNextEvents(after, location, "sun");
}

/** The next moonrise and the next moonset after `after`. */
export function getNextMoonEvents(after: Date, location: GeoPoint): RiseSet {
  return getNextEvents(after, location, "moon");
}

/**
 * The next upper transit of the Sun (local apparent noon: the Sun crosses the
 * observer's meridian) after `after`. Uses the same ephemeris as the positions.
 * Returns null when no transit is found within the search window.
 */
export function getNextSolarNoon(after: Date, location: GeoPoint): Date | null {
  try {
    const observer = toObserver(location);
    const event = Astronomy.SearchHourAngle(Astronomy.Body.Sun, observer, 0, Astronomy.MakeTime(after), 1);
    return event ? event.time.date : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Daily trajectory sampling                                           */
/* ------------------------------------------------------------------ */

/**
 * Sample Sun and Moon positions across one local day, every `stepMinutes`.
 * Each sample calls the same `getSunPosition` / `getMoonPosition` functions as
 * the icons, so the arcs and the icons always agree.
 */
export function sampleDayTrajectory(dayStart: Date, location: GeoPoint, stepMinutes = 15): TrajectorySample[] {
  const samples: TrajectorySample[] = [];
  const step = Math.max(1, stepMinutes);
  for (let minutes = 0; minutes <= 1440; minutes += step) {
    // Wall-clock minutes of the local day → real instant (handles DST correctly).
    const time = instantFromLocalDay(dayStart, minutes);
    samples.push({
      minutes,
      time,
      sun: getSunPosition(time, location),
      moon: getMoonPosition(time, location),
    });
  }
  return samples;
}

/* ------------------------------------------------------------------ */
/* Projection                                                          */
/* ------------------------------------------------------------------ */

/** Default vertical/horizontal field-of-view ratio (60° × 45° at 1×). */
export const VERTICAL_FOV_RATIO = 0.75;

export function verticalFovFor(hfov: number): number {
  return hfov * VERTICAL_FOV_RATIO;
}

/**
 * View heading for the live compass: magnetic heading + declination + fine
 * correction. There is no pan or swipe offset, so the view always follows the
 * real device heading and the Sun and Moon stay at their calculated positions.
 */
export function sensorViewHeading(magneticHeading: number, declination: number, calibration: number): number {
  return wrap360(magneticHeading + declination + calibration);
}

/**
 * View after a swipe in manual (no-compass) mode. Only the view heading and
 * pitch change; a body's stored azimuth and altitude are never inputs or outputs.
 */
export function manualViewAfterSwipe(
  heading: number,
  pitch: number,
  dxPixels: number,
  dyPixels: number,
  hfov: number,
  vfov: number,
  width: number,
  height: number,
): TiltReading {
  const deltaHeading = -dxPixels * (hfov / Math.max(1, width));
  const deltaPitch = dyPixels * (vfov / Math.max(1, height));
  return {
    heading: wrap360(heading + deltaHeading),
    pitch: clamp(pitch + deltaPitch, -85, 85),
  };
}

/** Unit direction vector in the local horizon frame: East, North, Up. */
export function directionVector(azimuthDeg: number, altitudeDeg: number): { e: number; n: number; u: number } {
  const az = azimuthDeg * RAD;
  const alt = altitudeDeg * RAD;
  const horizontal = Math.cos(alt);
  return { e: horizontal * Math.sin(az), n: horizontal * Math.cos(az), u: Math.sin(alt) };
}

/**
 * Pinhole projection of a sky direction onto the screen.
 * The camera sits at the origin; +x is screen right, +y is screen down.
 */
export function projectToScreen(azimuthDeg: number, altitudeDeg: number, view: CameraView): ProjectedPoint {
  const h = view.heading * RAD;
  const p = view.pitch * RAD;
  const sinH = Math.sin(h);
  const cosH = Math.cos(h);
  const sinP = Math.sin(p);
  const cosP = Math.cos(p);

  const d = directionVector(azimuthDeg, altitudeDeg);

  // Camera basis in (East, North, Up):
  //   right   = ( cosH, -sinH, 0)
  //   forward = ( sinH·cosP, cosH·cosP, sinP )
  //   up      = right × forward = ( -sinH·sinP, -cosH·sinP, cosP )
  const xc = d.e * cosH - d.n * sinH;
  const yc = -d.e * sinH * sinP - d.n * cosH * sinP + d.u * cosP;
  const zc = d.e * sinH * cosP + d.n * cosH * cosP + d.u * sinP;

  const cx = view.width / 2;
  const cy = view.centerY ?? view.height / 2;
  const scaleX = cx / Math.tan((view.hfov * RAD) / 2);
  const scaleY = cy / Math.tan((view.vfov * RAD) / 2);
  const inFront = zc > 1e-4;

  if (!inFront) {
    // Behind the camera: still give a bounded direction hint, but never "visible".
    const safeDepth = Math.min(zc, -1e-4);
    return {
      x: cx + (xc / -safeDepth) * scaleX,
      y: cy - (yc / -safeDepth) * scaleY,
      inFront: false,
      visible: false,
      depth: zc,
    };
  }

  const x = cx + (xc / zc) * scaleX;
  const y = cy - (yc / zc) * scaleY;
  return {
    x,
    y,
    inFront: true,
    visible: x >= 0 && x <= view.width && y >= 0 && y <= view.height,
    depth: zc,
  };
}

export const NO_INSETS: ScreenInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * Where to draw a sky marker and, when it falls outside the safe rectangle
 * (screen minus HUD insets and a margin), the edge arrow that points to it.
 */
export function getScreenMarker(
  azimuthDeg: number,
  altitudeDeg: number,
  view: CameraView,
  insets: ScreenInsets = NO_INSETS,
  margin = 30,
): ScreenMarker {
  const point = projectToScreen(azimuthDeg, altitudeDeg, view);
  const cx = view.width / 2;
  const cy = view.centerY ?? view.height / 2;

  let left = Math.max(margin, insets.left + margin);
  let right = view.width - Math.max(margin, insets.right + margin);
  let top = Math.max(margin, insets.top + margin);
  let bottom = view.height - Math.max(margin, insets.bottom + margin);

  if (right - left < 84) {
    left = margin;
    right = Math.max(left + 84, view.width - margin);
  }
  if (bottom - top < 84) {
    top = margin;
    bottom = Math.max(top + 84, view.height - margin);
  }

  const inside = point.inFront && point.x >= left && point.x <= right && point.y >= top && point.y <= bottom;
  if (inside) return { point, arrow: null };

  let dx: number;
  let dy: number;
  if (point.inFront) {
    dx = point.x - cx;
    dy = point.y - cy;
  } else {
    // Behind the camera: use compass offset and elevation offset as the hint.
    dx = wrap180(azimuthDeg - view.heading);
    dy = -(altitudeDeg - view.pitch);
    if (Math.abs(dx) < 1e-3 && Math.abs(dy) < 1e-3) dx = 1;
  }

  const length = Math.hypot(dx, dy);
  if (length < 1e-6) return { point, arrow: { x: cx, y: Math.max(top, cy), angle: -Math.PI / 2 } };

  const ux = dx / length;
  const uy = dy / length;
  const tx = ux > 0 ? (right - cx) / ux : ux < 0 ? (left - cx) / ux : Number.POSITIVE_INFINITY;
  const ty = uy > 0 ? (bottom - cy) / uy : uy < 0 ? (top - cy) / uy : Number.POSITIVE_INFINITY;
  const t = Math.max(0, Math.min(tx, ty));

  return {
    point,
    arrow: { x: cx + ux * t, y: cy + uy * t, angle: Math.atan2(uy, ux) },
  };
}

/* ------------------------------------------------------------------ */
/* Device orientation → camera view                                    */
/* ------------------------------------------------------------------ */

/**
 * Convert DeviceOrientation angles (alpha, beta, gamma; degrees) to the
 * pointing direction (heading, pitch) of the rear camera.
 *
 * Uses the W3C rotation matrix R = Rz(alpha) · Rx(beta) · Ry(gamma), which maps
 * device coordinates (x right, y top, z out of screen) to world coordinates
 * (x East, y North, z Up). The rear camera looks along device −Z, i.e. the
 * negated third column of R. Works for any phone attitude; the screen rotation
 * does not change where the camera boresight points.
 *
 * The heading is measured from MAGNETIC north, because that is what the device
 * compass reports: Android `deviceorientationabsolute` alpha and iOS
 * `webkitCompassHeading` are both referenced to magnetic north (Apple
 * documents webkitCompassHeading as "relative to magnetic north"). Add the
 * local declination to get true north.
 */
export function orientationToView(alphaDeg: number, betaDeg: number, gammaDeg: number): TiltReading {
  const a = alphaDeg * RAD;
  const b = betaDeg * RAD;
  const g = gammaDeg * RAD;
  const cA = Math.cos(a);
  const sA = Math.sin(a);
  const cB = Math.cos(b);
  const sB = Math.sin(b);
  const cC = Math.cos(g);
  const sC = Math.sin(g);

  const east = -(cA * sC + cC * sA * sB);
  const north = -(sA * sC - cA * cC * sB);
  const up = -(cB * cC);

  return {
    heading: wrap360(Math.atan2(east, north) * DEG),
    pitch: Math.asin(clamp(up, -1, 1)) * DEG,
  };
}

/**
 * DeviceOrientation alpha equivalent from an iOS `webkitCompassHeading`
 * (compass degrees clockwise from magnetic north of the device top).
 */
export function alphaFromCompassHeading(compassHeadingDeg: number): number {
  return wrap360(360 - compassHeadingDeg);
}

/**
 * Magnetic heading → true heading with the local declination (east positive).
 * Works for both iOS `webkitCompassHeading` and Android compass headings.
 */
export function magneticToTrueHeading(magneticHeadingDeg: number, declinationDeg: number): number {
  return wrap360(magneticHeadingDeg + declinationDeg);
}

/* ------------------------------------------------------------------ */
/* Time & text helpers                                                 */
/* ------------------------------------------------------------------ */

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}

/**
 * The real instant for a local wall-clock time: the calendar day of `day` plus
 * `minutes` after local midnight. This is the single source of truth for
 * "date picker + slider" so every calculation and the trajectory arcs use the
 * same Date. It also handles DST correctly (the Date constructor resolves the
 * local time with the offset that is in force on that day).
 */
export function instantFromLocalDay(day: Date, minutes: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutes, 0, 0);
}

export function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

/** Local calendar key, "YYYY-MM-DD". */
export function dayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Parse "YYYY-MM-DD" as a local date at midnight. Returns null for bad input. */
export function parseDayKey(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
}

/** UTC offset of the device's time zone at that instant, in minutes (east positive). */
export function utcOffsetMinutes(date: Date): number {
  return -date.getTimezoneOffset();
}

/** "UTC+02:00" / "UTC−05:00" / "UTC+00:00" */
export function formatUtcOffset(date: Date): string {
  const total = utcOffsetMinutes(date);
  const sign = total >= 0 ? "+" : "−";
  const abs = Math.abs(total);
  return `UTC${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

/** "2026-12-25 16:09 UTC+02:00" (local time, with the offset of that instant). */
export function formatLocalDateTime(date: Date, withSeconds = false): string {
  const seconds = withSeconds ? `:${String(date.getSeconds()).padStart(2, "0")}` : "";
  return `${dayKey(date)} ${formatClock(date)}${seconds} ${formatUtcOffset(date)}`;
}

/** "2026-12-25 14:09 UTC" / "2026-12-25 14:09:30 UTC" */
export function formatUtcDateTime(date: Date, withSeconds = false): string {
  const iso = date.toISOString(); // 2026-12-25T14:09:30.000Z
  const base = iso.slice(0, withSeconds ? 19 : 16).replace("T", " ");
  return `${base} UTC`;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function weekdayShort(date: Date): string {
  return WEEKDAYS[date.getDay()];
}

/** "Fri 25 Dec" */
export function formatDayLabel(date: Date): string {
  return `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

/** "06:52" (24-hour clock). */
export function formatClock(date: Date): string {
  return formatMinutes(minutesOfDay(date));
}

/** Minutes after midnight → "06:52". 1440 → "24:00". */
export function formatMinutes(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(safe / 60);
  const minutes = safe % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/** "+21.6°" / "−3.2°" */
export function formatSignedDegrees(value: number, digits = 1): string {
  const rounded = Number(value.toFixed(digits));
  const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "";
  return `${sign}${Math.abs(rounded).toFixed(digits)}°`;
}

/** "233.4°" */
export function formatDegrees(value: number, digits = 1): string {
  return `${wrap360(value).toFixed(digits)}°`;
}

const CARDINALS_16 = [
  "N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
  "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW",
];

/** 16-point compass name for a compass azimuth: "SW". */
export function cardinal16(azimuthDeg: number): string {
  const index = Math.round(wrap360(azimuthDeg) / 22.5) % 16;
  return CARDINALS_16[index];
}

/** Clock time of the next event, with a weekday when it is on another day. */
export function formatEventTime(event: Date | null, relativeTo: Date): string {
  if (!event) return "—";
  const time = formatClock(event);
  if (dayKey(event) === dayKey(relativeTo)) return time;
  return `${weekdayShort(event)} ${time}`;
}

/* ------------------------------------------------------------------ */
/* Globe: subpoints, ground tracks, terminator, bearings               */
/* ------------------------------------------------------------------ */

/** A place on the Earth, no elevation. */
export type LatLng = { latitude: number; longitude: number };

export type GroundTrackPoint = LatLng & { time: Date };

/** Ground track of the Sun or Moon from 12 hours before to 12 hours after an instant. */
export type GroundTrack = {
  /** Points up to and including the selected instant, oldest first. */
  past: LatLng[];
  /** Points from the selected instant onwards, oldest first. */
  future: LatLng[];
  /** Every sampled point with its time, oldest first. */
  points: GroundTrackPoint[];
};

export type TrackArrow = { latitude: number; longitude: number; bearing: number };

const EARTH_MEAN_RADIUS_KM = 6371.0088;

/** Geocentric point where a body is straight overhead (apparent place, ephemeris). */
function subpoint(body: CelestialBody, date: Date): LatLng {
  const time = Astronomy.MakeTime(date);
  // Geocentric apparent place: J2000 GeoVector (light-time and aberration) turned into the equator of date.
  // Do NOT use Equator() with Observer(0, 0, 0) here: that is a site on the Earth's surface at 0°N 0°E,
  // so the Moon would be shifted by its parallax (up to ~1°).
  const geoVec = Astronomy.RotateVector(Astronomy.Rotation_EQJ_EQD(time), Astronomy.GeoVector(astronomyBody(body), time, true));
  const eq = Astronomy.EquatorFromVector(geoVec);
  const gast = Astronomy.SiderealTime(time); // Greenwich apparent sidereal time, hours
  return { latitude: clamp(eq.dec, -90, 90), longitude: wrap180(eq.ra * 15 - gast * 15) };
}

/** The point where the Sun is straight overhead at this instant (subsolar point). */
export function getSubsolarPoint(date: Date): LatLng {
  return subpoint("sun", date);
}

/** The point where the Moon is straight overhead at this instant (sublunar point). */
export function getSublunarPoint(date: Date): LatLng {
  return subpoint("moon", date);
}

/**
 * Equation of time in minutes at an instant: apparent solar time at Greenwich
 * minus mean solar time (UTC). Positive = a sundial is ahead of the clock.
 * Uses the apparent Sun (right ascension) and Greenwich apparent sidereal time
 * from the engine; values are within ±17 minutes through the year.
 */
export function getEquationOfTimeMinutes(date: Date): number {
  const time = Astronomy.MakeTime(date);
  // Geocentric apparent Sun: J2000 GeoVector turned into the equator of date.
  const geoVec = Astronomy.RotateVector(Astronomy.Rotation_EQJ_EQD(time), Astronomy.GeoVector(Astronomy.Body.Sun, time, true));
  const sun = Astronomy.EquatorFromVector(geoVec);
  const gastDeg = Astronomy.SiderealTime(time) * 15;
  // Greenwich hour angle of the Sun, wrapped to (−180, 180]: 0 when the Sun is on the Greenwich meridian.
  const gha = wrap180(gastDeg - sun.ra * 15);
  const utcMinutes = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  // Apparent solar time at Greenwich = 12:00 + GHA/15 h; subtract the mean solar time (UTC).
  let eot = 720 + gha * 4 - utcMinutes;
  eot = ((((eot + 720) % 1440) + 1440) % 1440) - 720;
  return eot;
}

/**
 * Ground track of the Sun or Moon from 12 hours before to 12 hours after
 * `selected`, sampled every `stepMinutes` (default 12 minutes).
 */
export function sampleGroundTrack(body: CelestialBody, selected: Date, stepMinutes = 12): GroundTrack {
  const step = Math.max(1, Math.min(60, stepMinutes));
  const centre = selected.getTime();
  const past: LatLng[] = [];
  const future: LatLng[] = [];
  const points: GroundTrackPoint[] = [];
  const add = (minutes: number) => {
    const time = new Date(centre + minutes * 60_000);
    const point = subpoint(body, time);
    points.push({ ...point, time });
    if (minutes <= 0) past.push(point);
    if (minutes >= 0) future.push(point);
  };
  let last = -720;
  for (let minutes = -720; minutes <= 720; minutes += step) {
    add(minutes);
    last = minutes;
  }
  if (last < 720) add(720);
  return { past, future, points };
}

/** Initial compass bearing (0 = N, 90 = E) of the great circle from `from` to `to`. */
export function initialBearingDeg(from: LatLng, to: LatLng): number {
  const phi1 = from.latitude * RAD;
  const phi2 = to.latitude * RAD;
  const dLon = (to.longitude - from.longitude) * RAD;
  const y = Math.sin(dLon) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  return wrap360(Math.atan2(y, x) * DEG);
}

/** Great-circle distance between two places, kilometres. */
export function greatCircleDistanceKm(from: LatLng, to: LatLng): number {
  const phi1 = from.latitude * RAD;
  const phi2 = to.latitude * RAD;
  const dPhi = phi2 - phi1;
  const dLon = (to.longitude - from.longitude) * RAD;
  const a = Math.sin(dPhi / 2) ** 2 + Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_MEAN_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Split a latitude/longitude line where it crosses the antimeridian (±180°),
 * so a line drawn on a world map never streaks across the whole map.
 * Each crossing gets an interpolated point on ±180°; one segment ends on one
 * side and the next segment starts on the other side.
 */
export function splitAtAntimeridian(points: LatLng[]): LatLng[][] {
  const segments: LatLng[][] = [];
  let current: LatLng[] = [];
  for (const point of points) {
    const previous = current.length > 0 ? current[current.length - 1] : null;
    if (previous) {
      const dLon = point.longitude - previous.longitude;
      if (dLon > 180 || dLon < -180) {
        // Westward jump (for example −170 → +170) crosses at −180; eastward crosses at +180.
        const target = dLon > 180 ? -180 : 180;
        const pLon = point.longitude + (dLon > 180 ? -360 : 360);
        const ratio = clamp((target - previous.longitude) / (pLon - previous.longitude), 0, 1);
        const lat = previous.latitude + ratio * (point.latitude - previous.latitude);
        current.push({ latitude: lat, longitude: dLon > 180 ? -180 : 180 });
        segments.push(current);
        current = [{ latitude: lat, longitude: dLon > 180 ? 180 : -180 }, point];
        continue;
      }
    }
    current.push(point);
  }
  if (current.length > 0) segments.push(current);
  return segments.filter((segment) => segment.length > 0);
}

/**
 * The night side of the Earth as one closed ring of places: the terminator
 * line from −180° to +180° longitude, closed over the pole that is in night.
 * `stepDeg` is the longitude step, degrees.
 */
export function getTerminatorPolygon(date: Date, stepDeg = 2): LatLng[] {
  const sub = getSubsolarPoint(date);
  const lon0 = sub.longitude;
  let tanLat = Math.tan(clamp(sub.latitude, -89.5, 89.5) * RAD);
  // Near the equinox the terminator runs almost through the poles. A small
  // minimum keeps the curve continuous through the pole area.
  const MIN_TAN = 0.03;
  if (Math.abs(tanLat) < MIN_TAN) tanLat = (tanLat < 0 ? -1 : 1) * MIN_TAN;
  const ring: LatLng[] = [];
  for (let lon = -180; lon <= 180; lon += stepDeg) {
    const lat = Math.atan(-Math.cos((lon - lon0) * RAD) / tanLat) * DEG;
    ring.push({ latitude: lat, longitude: lon });
  }
  const nightPole = sub.latitude > 0 ? -90 : 90;
  ring.push({ latitude: nightPole, longitude: 180 }, { latitude: nightPole, longitude: -180 });
  return ring;
}

/**
 * Arrow positions along a sampled track: every `every` points, starting two
 * points in, with the compass bearing of the path at that point.
 */
export function sampleTrackArrows(points: LatLng[], every = 12): TrackArrow[] {
  const arrows: TrackArrow[] = [];
  const step = Math.max(2, every);
  for (let i = 2; i < points.length - 2; i += step) {
    arrows.push({ latitude: points[i].latitude, longitude: points[i].longitude, bearing: initialBearingDeg(points[i - 1], points[i + 2]) });
  }
  return arrows;
}

export type GlobeBodyInfo = {
  /** Point where the body is straight overhead. */
  subpoint: LatLng;
  /** Altitude and azimuth at the observer (apparent, compass degrees). */
  altitude: number;
  azimuth: number;
  /** Great-circle distance and initial bearing from the observer to the subpoint. */
  distanceKm: number;
  bearing: number;
  track: GroundTrack;
  /** Track segments split at the antimeridian, ready to draw. */
  pastSegments: LatLng[][];
  futureSegments: LatLng[][];
  arrows: TrackArrow[];
};

export type GlobeSnapshot = {
  sun: GlobeBodyInfo;
  moon: GlobeBodyInfo & { illumination: number; phaseName: string; waxing: boolean };
  /** Night-side polygon (closed ring, split nowhere: it spans −180°…180°). */
  terminator: LatLng[];
};

/**
 * Everything the 3D globe draws for one instant and one observer. All values
 * come from the same astronomy engine as the rest of the app.
 */
export function getGlobeSnapshot(date: Date, location: GeoPoint, stepMinutes = 12): GlobeSnapshot {
  const sunPosition = getSunPosition(date, location);
  const moonInfo = getMoonInfo(date, location);

  const build = (body: CelestialBody, position: { altitude: number; azimuth: number }): GlobeBodyInfo => {
    const sub = subpoint(body, date);
    const track = sampleGroundTrack(body, date, stepMinutes);
    return {
      subpoint: sub,
      altitude: position.altitude,
      azimuth: position.azimuth,
      distanceKm: greatCircleDistanceKm(location, sub),
      bearing: initialBearingDeg(location, sub),
      track,
      pastSegments: splitAtAntimeridian(track.past),
      futureSegments: splitAtAntimeridian(track.future),
      arrows: sampleTrackArrows(track.points, Math.max(2, Math.round(144 / Math.max(1, stepMinutes)))),
    };
  };

  return {
    sun: build("sun", sunPosition),
    moon: {
      ...build("moon", moonInfo),
      illumination: moonInfo.illumination,
      phaseName: moonInfo.name,
      waxing: moonInfo.waxing,
    },
    terminator: getTerminatorPolygon(date),
  };
}
