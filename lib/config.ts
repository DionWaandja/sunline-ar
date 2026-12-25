import type { GeoPoint } from "./astro";

/** Where the current coordinates came from. */
export type LocationSource = "gps" | "cached" | "manual" | "default";

/** Used only when GPS fails and no coordinates were cached or entered. */
export const DEFAULT_LOCATION: GeoPoint = { latitude: 35.0, longitude: 33.0 };

export const STORAGE_KEYS = {
  settings: "sunline.settings.v1",
  location: "sunline.location.v1",
} as const;

export const FOV_MIN = 30;
export const FOV_MAX = 100;
export const FOV_DEFAULT = 60;
export const CALIBRATION_MIN = -30;
export const CALIBRATION_MAX = 30;
export const TIME_MIN = 0;
export const TIME_MAX = 1439;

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

export const FOV_PRESET_MIN = 30;
export const FOV_PRESET_MAX = 100;

export function isGeoPoint(value: unknown): value is GeoPoint {
  if (!value || typeof value !== "object") return false;
  const point = value as Record<string, unknown>;
  return (
    typeof point.latitude === "number" &&
    typeof point.longitude === "number" &&
    Number.isFinite(point.latitude) &&
    Number.isFinite(point.longitude) &&
    point.latitude >= -90 &&
    point.latitude <= 90 &&
    point.longitude >= -180 &&
    point.longitude <= 180
  );
}
