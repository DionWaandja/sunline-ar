/**
 * Sunline — Observatory ephemeris helpers.
 *
 * Directions for the 3D Earth come from the same `astronomy-engine` that drives
 * the rest of the app. Nothing here draws or estimates: the subsolar and
 * sublunar points are where the Sun and Moon stand overhead at the selected
 * instant, and the sidereal angle turns the star field with the real rotation
 * of the Earth.
 *
 * No three.js in this file: it stays plain data so the engine is testable
 * without a renderer.
 */

import * as Astronomy from "astronomy-engine";

const AU_KM = 149_597_870.7;

export type GeoPoint = { latitude: number; longitude: number };

export type SubPoint = {
  /** Latitude where the body is at the zenith, degrees (geocentric). */
  latitude: number;
  /** Longitude where the body is at the zenith, degrees east (0…±180). */
  longitude: number;
  /** Distance from the centre of the Earth, km. */
  distanceKm: number;
  rightAscension: number;
  declination: number;
};

function wrap180(deg: number): number {
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

/** Greenwich apparent sidereal time in degrees (0…360). */
export function getSiderealDegrees(date: Date): number {
  const theta = Astronomy.SiderealTime(Astronomy.MakeTime(date)) * 15;
  return ((theta % 360) + 360) % 360;
}

/**
 * The point on Earth where `body` is at the zenith at `date`.
 * Geocentric of-date direction (light time and aberration included) from
 * `astronomy-engine`; longitude = right ascension − Greenwich sidereal time.
 */
function subPoint(body: Astronomy.Body, date: Date): SubPoint {
  const time = Astronomy.MakeTime(date);
  const eqj = Astronomy.GeoVector(body, time, true);
  const eqd = Astronomy.RotateVector(Astronomy.Rotation_EQJ_EQD(time), eqj);
  const eq = Astronomy.EquatorFromVector(eqd);
  const gastDeg = Astronomy.SiderealTime(time) * 15;
  return {
    latitude: eq.dec,
    longitude: wrap180(eq.ra * 15 - gastDeg),
    distanceKm: eq.dist * AU_KM,
    rightAscension: eq.ra,
    declination: eq.dec,
  };
}

/** Where the Sun is overhead at `date` (the centre of the day side). */
export function getSubsolarPoint(date: Date): SubPoint {
  return subPoint(Astronomy.Body.Sun, date);
}

/** Where the Moon is overhead at `date` (the centre of the lit lunar side). */
export function getSublunarPoint(date: Date): SubPoint {
  return subPoint(Astronomy.Body.Moon, date);
}
