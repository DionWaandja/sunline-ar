/**
 * Sunline AR — astronomy, smoothing and projection helpers.
 *
 * All astronomy comes from `suncalc` (v1 API) and runs locally: no network calls.
 * SunCalc reports azimuth in radians, measured westward from South. Everything
 * exported from this file uses compass degrees instead: 0° = North, 90° = East,
 * 180° = South, 270° = West. Altitude is always degrees above the horizon.
 */

import SunCalc from "suncalc";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type GeoPoint = { latitude: number; longitude: number };

/** A direction in the sky. */
export type HorizontalPosition = {
  /** Compass degrees: 0 = N, 90 = E, 180 = S, 270 = W. */
  azimuth: number;
  /** Degrees above the horizon. Negative = below the horizon. */
  altitude: number;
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
/* Sun & Moon positions                                                */
/* ------------------------------------------------------------------ */

export function getSunPosition(date: Date, location: GeoPoint): HorizontalPosition {
  const raw = SunCalc.getPosition(date, location.latitude, location.longitude);
  return {
    azimuth: suncalcAzimuthToCompass(raw.azimuth),
    altitude: raw.altitude * DEG,
  };
}

export function getMoonPosition(date: Date, location: GeoPoint): HorizontalPosition {
  const raw = SunCalc.getMoonPosition(date, location.latitude, location.longitude);
  return {
    azimuth: suncalcAzimuthToCompass(raw.azimuth),
    altitude: raw.altitude * DEG,
  };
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
  const position = getMoonPosition(date, location);
  const raw = SunCalc.getMoonIllumination(date);
  const phase = ((raw.phase % 1) + 1) % 1;
  return {
    ...position,
    illumination: clamp(raw.fraction, 0, 1),
    phase,
    waxing: phase < 0.5,
    name: moonPhaseName(phase),
  };
}

/* ------------------------------------------------------------------ */
/* Rise & set times                                                    */
/* ------------------------------------------------------------------ */

function validDate(value: unknown): Date | null {
  return value instanceof Date && !Number.isNaN(value.getTime()) ? value : null;
}

function dayAnchor(date: Date, offsetDays: number): Date {
  // Local noon of the chosen day, shifted by whole days. Noon avoids DST edges.
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offsetDays, 12, 0, 0, 0);
}

function pickNext(after: Date, candidates: Array<Date | null>): Date | null {
  const afterMs = after.getTime();
  let best: Date | null = null;
  for (const candidate of candidates) {
    if (!candidate) continue;
    const t = candidate.getTime();
    if (t > afterMs && (best === null || t < best.getTime())) best = candidate;
  }
  return best;
}

/**
 * The next sunrise and the next sunset after `after`.
 * SunCalc returns times for the solar day containing the anchor date, so we scan
 * a few nearby days and keep the earliest event that is still in the future.
 */
export function getNextSunEvents(after: Date, location: GeoPoint): RiseSet {
  const rises: Array<Date | null> = [];
  const sets: Array<Date | null> = [];
  for (let offset = -1; offset <= 3; offset += 1) {
    const times = SunCalc.getTimes(dayAnchor(after, offset), location.latitude, location.longitude);
    rises.push(validDate(times.sunrise));
    sets.push(validDate(times.sunset));
  }
  return { rise: pickNext(after, rises), set: pickNext(after, sets) };
}

/** The next moonrise and the next moonset after `after`. */
export function getNextMoonEvents(after: Date, location: GeoPoint): RiseSet {
  const rises: Array<Date | null> = [];
  const sets: Array<Date | null> = [];
  for (let offset = -1; offset <= 4; offset += 1) {
    const times = SunCalc.getMoonTimes(dayAnchor(after, offset), location.latitude, location.longitude, false);
    rises.push(validDate(times.rise));
    sets.push(validDate(times.set));
  }
  return { rise: pickNext(after, rises), set: pickNext(after, sets) };
}

/* ------------------------------------------------------------------ */
/* Daily trajectory sampling                                           */
/* ------------------------------------------------------------------ */

/** Sample Sun and Moon positions across one local day, every `stepMinutes`. */
export function sampleDayTrajectory(dayStart: Date, location: GeoPoint, stepMinutes = 15): TrajectorySample[] {
  const samples: TrajectorySample[] = [];
  const step = Math.max(1, stepMinutes);
  for (let minutes = 0; minutes <= 1440; minutes += step) {
    const time = addMinutes(dayStart, minutes);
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
  const cy = view.height / 2;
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
  const cy = view.height / 2;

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
 * (compass degrees clockwise from North of the device top).
 */
export function alphaFromCompassHeading(compassHeadingDeg: number): number {
  return wrap360(360 - compassHeadingDeg);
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
