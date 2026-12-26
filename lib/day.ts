/**
 * Sunline — one-day timeline for the home dashboard.
 *
 * For a local calendar day and a place, this gives the moments a photographer
 * plans around: sunrise, solar noon, sunset, moonrise, moonset, and the
 * golden and blue hour windows. Everything comes from the same corrected
 * functions as the rest of the app (`getSunPosition`, `getNextSunEvents`, …).
 *
 * Golden hour: Sun apparent altitude from −4° up to +6°.
 * Blue hour:   Sun apparent altitude from −6° up to −4°.
 */

import * as Astronomy from "astronomy-engine";
import {
  getNextMoonEvents,
  getNextSunEvents,
  getSunPosition,
  instantFromLocalDay,
  observerElevation,
  startOfLocalDay,
  type GeoPoint,
} from "./astro.ts";

export type TimeRange = { start: Date; end: Date };

export type DayTimeline = {
  /** Local midnight that starts the day. */
  dayStart: Date;
  /** Local midnight that ends the day (the next calendar day). */
  dayEnd: Date;
  sunrise: Date | null;
  solarNoon: Date | null;
  sunset: Date | null;
  moonrise: Date | null;
  moonset: Date | null;
  goldenMorning: TimeRange | null;
  goldenEvening: TimeRange | null;
  blueMorning: TimeRange | null;
  blueEvening: TimeRange | null;
};

/** Sun apparent altitude limits, degrees. */
export const BLUE_HOUR_LOW = -6;
export const BLUE_HOUR_HIGH = -4;
export const GOLDEN_HOUR_LOW = -4;
export const GOLDEN_HOUR_HIGH = 6;

const SCAN_STEP_MINUTES = 10;
const DAY_MINUTES = 1440;

function wallMinutes(date: Date): number {
  return date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60;
}

function withinDay(time: Date | null, start: Date, end: Date): Date | null {
  if (!time) return null;
  return time.getTime() >= start.getTime() && time.getTime() < end.getTime() ? time : null;
}

function sunAltitudeAt(dayStart: Date, location: GeoPoint, minutes: number): number {
  return getSunPosition(instantFromLocalDay(dayStart, minutes), location).altitude;
}

/**
 * Solar noon for the local calendar day starting at `dayStart`: the instant the
 * Sun crosses the observer's meridian (upper transit, hour angle 0), from the
 * same ephemeris as the positions. Null only when no transit falls inside the day.
 */
function solarNoonOf(dayStart: Date, location: GeoPoint): Date | null {
  const dayEnd = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate() + 1, 0, 0, 0, 0);
  // Start the search a little before local midnight so the transit of this day is the next one found.
  const from = new Date(dayStart.getTime() - 30 * 60_000);
  try {
    const observer = new Astronomy.Observer(location.latitude, location.longitude, observerElevation(location));
    const event = Astronomy.SearchHourAngle(Astronomy.Body.Sun, observer, 0, Astronomy.MakeTime(from), 1);
    const time = event ? event.time.date : null;
    if (!time || time.getTime() < dayStart.getTime() || time.getTime() >= dayEnd.getTime()) return null;
    return time;
  } catch {
    return null;
  }
}

/** Wall-clock minutes where the Sun's apparent altitude crosses `threshold`. */
function sunCrossings(dayStart: Date, location: GeoPoint, threshold: number): number[] {
  const crossings: number[] = [];
  let previousMinute = 0;
  let previousValue = sunAltitudeAt(dayStart, location, 0) - threshold;
  for (let minute = SCAN_STEP_MINUTES; minute <= DAY_MINUTES; minute += SCAN_STEP_MINUTES) {
    const value = sunAltitudeAt(dayStart, location, minute) - threshold;
    if ((previousValue < 0 && value >= 0) || (previousValue > 0 && value <= 0)) {
      // Bisection inside the 10-minute bracket (about one second of precision).
      let low = previousMinute;
      let high = minute;
      let lowValue = previousValue;
      for (let step = 0; step < 16; step += 1) {
        const middle = (low + high) / 2;
        const middleValue = sunAltitudeAt(dayStart, location, middle) - threshold;
        if ((lowValue < 0) === (middleValue < 0)) {
          low = middle;
          lowValue = middleValue;
        } else {
          high = middle;
        }
      }
      crossings.push((low + high) / 2);
    }
    previousMinute = minute;
    previousValue = value;
  }
  return crossings;
}

/** Windows where the Sun's apparent altitude stays in [low, high), split at noon. */
function altitudeWindows(
  dayStart: Date,
  location: GeoPoint,
  low: number,
  high: number,
  noonMinutes: number,
): { morning: TimeRange | null; evening: TimeRange | null } {
  const bounds = [0, ...sunCrossings(dayStart, location, low), ...sunCrossings(dayStart, location, high), DAY_MINUTES].sort(
    (a, b) => a - b,
  );
  let morning: TimeRange | null = null;
  let evening: TimeRange | null = null;
  for (let i = 0; i < bounds.length - 1; i += 1) {
    const from = bounds[i];
    const to = bounds[i + 1];
    if (to - from < 0.05) continue;
    const middle = (from + to) / 2;
    const altitude = sunAltitudeAt(dayStart, location, middle);
    if (altitude < low || altitude >= high) continue;
    const range: TimeRange = {
      start: instantFromLocalDay(dayStart, from),
      end: instantFromLocalDay(dayStart, to),
    };
    if (middle < noonMinutes) {
      if (!morning) morning = range;
    } else if (!evening) {
      evening = range;
    }
  }
  return { morning, evening };
}

/**
 * Timeline of the local calendar day that contains `day`.
 * All returned times are real instants (local wall-clock time for the device's
 * time zone, DST handled by `instantFromLocalDay`).
 */
export function getDayTimeline(day: Date, location: GeoPoint): DayTimeline {
  const dayStart = startOfLocalDay(day);
  const dayEnd = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate() + 1, 0, 0, 0, 0);

  const sunEvents = getNextSunEvents(dayStart, location);
  const moonEvents = getNextMoonEvents(dayStart, location);
  const solarNoon = solarNoonOf(dayStart, location);
  const noonMinutes = solarNoon ? wallMinutes(solarNoon) : 720;

  const golden = altitudeWindows(dayStart, location, GOLDEN_HOUR_LOW, GOLDEN_HOUR_HIGH, noonMinutes);
  const blue = altitudeWindows(dayStart, location, BLUE_HOUR_LOW, BLUE_HOUR_HIGH, noonMinutes);

  return {
    dayStart,
    dayEnd,
    sunrise: withinDay(sunEvents.rise, dayStart, dayEnd),
    solarNoon,
    sunset: withinDay(sunEvents.set, dayStart, dayEnd),
    moonrise: withinDay(moonEvents.rise, dayStart, dayEnd),
    moonset: withinDay(moonEvents.set, dayStart, dayEnd),
    goldenMorning: golden.morning,
    goldenEvening: golden.evening,
    blueMorning: blue.morning,
    blueEvening: blue.evening,
  };
}

/** Position of an instant on the day track: 0 = local midnight, 1 = next local midnight. */
export function dayFraction(time: Date, dayStart: Date, dayEnd: Date): number {
  const total = dayEnd.getTime() - dayStart.getTime();
  if (total <= 0) return 0;
  return Math.min(1, Math.max(0, (time.getTime() - dayStart.getTime()) / total));
}

/** "03:05" for a time on that day, or "—" when the event does not happen. */
export function timelineClock(time: Date | null): string {
  if (!time) return "—";
  return `${String(time.getHours()).padStart(2, "0")}:${String(time.getMinutes()).padStart(2, "0")}`;
}

/** "06:04 – 06:52" for a window, or "—". */
export function timelineRange(range: TimeRange | null): string {
  if (!range) return "—";
  return `${timelineClock(range.start)} – ${timelineClock(range.end)}`;
}
