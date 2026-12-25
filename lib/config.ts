import type { GeoPoint } from "./astro";

/** Where the current coordinates came from. */
export type LocationSource = "gps" | "cached" | "manual" | "default";

/** Used only when GPS fails and no coordinates were cached or entered. */
export const DEFAULT_LOCATION: GeoPoint = { latitude: 35.0, longitude: 33.0, elevation: 0 };

export const STORAGE_KEYS = {
  // v2: the calibration slider now sits on top of true north (declination is
  // applied separately), so an old v1 calibration value must not be reused.
  settings: "sunline.settings.v2",
  location: "sunline.location.v1",
} as const;

export const FOV_MIN = 30;
export const FOV_MAX = 100;
export const FOV_DEFAULT = 60;
export const CALIBRATION_MIN = -30;
export const CALIBRATION_MAX = 30;
export const TIME_MIN = 0;
export const TIME_MAX = 1439;

/** Allowed range for a manually entered altitude above sea level, metres. */
export const ELEVATION_MIN = -500;
export const ELEVATION_MAX = 9000;

/** GPS fixes worse than this (metres) are marked as low accuracy. */
export const LOW_ACCURACY_METERS = 50;

export type FovPreset = {
  id: string;
  label: string;
  hint: string;
  hfov: number;
};

/** Lens presets: hfov is horizontal degrees (vertical is 0.75 × horizontal). */
export const FOV_PRESETS: readonly FovPreset[] = [
  { id: "0.5x", label: "0.5×", hint: "Wide", hfov: 100 },
  { id: "1x", label: "1×", hint: "Main", hfov: 60 },
  { id: "2x", label: "2×", hint: "Tele", hfov: 30 },
];

export function isValidElevation(value: number): boolean {
  return Number.isFinite(value) && value >= ELEVATION_MIN && value <= ELEVATION_MAX;
}

/** GPS accuracy in metres → text: "±8 m", "±3.5 m", "low accuracy (120 m)". */
export function formatAccuracy(accuracy: number | null): string {
  if (accuracy === null || !Number.isFinite(accuracy)) return "—";
  const metres = accuracy < 10 ? accuracy.toFixed(1) : String(Math.round(accuracy));
  if (accuracy > LOW_ACCURACY_METERS) return `±${metres} m — low accuracy (over ${LOW_ACCURACY_METERS} m)`;
  return `±${metres} m`;
}

export function isGeoPoint(value: unknown): value is GeoPoint {
  if (!value || typeof value !== "object") return false;
  const point = value as Record<string, unknown>;
  if (
    typeof point.latitude !== "number" ||
    typeof point.longitude !== "number" ||
    !Number.isFinite(point.latitude) ||
    !Number.isFinite(point.longitude) ||
    point.latitude < -90 ||
    point.latitude > 90 ||
    point.longitude < -180 ||
    point.longitude > 180
  ) {
    return false;
  }
  if (point.elevation !== undefined && point.elevation !== null) {
    if (typeof point.elevation !== "number" || !isValidElevation(point.elevation)) return false;
  }
  return true;
}
