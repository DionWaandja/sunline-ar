"use client";

/**
 * Sunline — one shared observer location for every screen.
 *
 * Home, the Observatory and the Camera all read this store and write it when
 * the place changes (manual coordinates, GPS or a saved fix), so the place
 * chosen on one screen is the place the other screens use at once.
 * Saved in localStorage so the place survives a reload.
 */

import { useSyncExternalStore } from "react";
import { observerElevation, type GeoPoint } from "./astro";
import { DEFAULT_LOCATION, STORAGE_KEYS, isGeoPoint, type LocationSource } from "./config";

export type SharedLocation = {
  point: GeoPoint;
  source: LocationSource;
  /** GPS accuracy in metres, when the position came from GPS. */
  accuracy: number | null;
};

const DEFAULT_LOCATION_STATE: SharedLocation = { point: DEFAULT_LOCATION, source: "default", accuracy: null };

let state: SharedLocation = DEFAULT_LOCATION_STATE;
let loaded = false;
const listeners = new Set<() => void>();

function isLocationSource(value: unknown): value is LocationSource {
  return value === "gps" || value === "cached" || value === "manual" || value === "default";
}

function emit(): void {
  for (const listener of listeners) listener();
}

function parseStored(raw: string | null): SharedLocation | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isGeoPoint(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    const accuracy =
      typeof record.accuracy === "number" && Number.isFinite(record.accuracy) && record.accuracy > 0 ? record.accuracy : null;
    const point: GeoPoint = { latitude: parsed.latitude, longitude: parsed.longitude, elevation: observerElevation(parsed) };
    const source: LocationSource = isLocationSource(record.source) ? record.source : accuracy !== null ? "gps" : "manual";
    return { point, source, accuracy };
  } catch {
    return null;
  }
}

/** Read the saved place from storage without touching the store. */
export function readStoredSharedLocation(): SharedLocation | null {
  try {
    return parseStored(window.localStorage.getItem(STORAGE_KEYS.location));
  } catch {
    return null;
  }
}

function load(): void {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  const stored = readStoredSharedLocation();
  if (stored) state = stored;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  load();
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): SharedLocation {
  return state;
}

const SERVER_SNAPSHOT: SharedLocation = DEFAULT_LOCATION_STATE;

function getServerSnapshot(): SharedLocation {
  return SERVER_SNAPSHOT;
}

/** React hook: the shared observer location. */
export function useSharedLocation(): SharedLocation {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/**
 * Set the observer location for every screen. A "default" place is used for
 * this session only and does not replace a saved place in storage.
 */
export function setSharedLocation(point: GeoPoint, source: LocationSource, accuracy: number | null = null): void {
  const next: SharedLocation = {
    point: { latitude: point.latitude, longitude: point.longitude, elevation: observerElevation(point) },
    source,
    accuracy,
  };
  state = next;
  if (source !== "default") {
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.location,
        JSON.stringify({
          latitude: next.point.latitude,
          longitude: next.point.longitude,
          elevation: observerElevation(next.point),
          accuracy,
          source,
        }),
      );
    } catch {
      /* storage can be blocked (private mode) — the place still works for this session */
    }
  }
  emit();
}
