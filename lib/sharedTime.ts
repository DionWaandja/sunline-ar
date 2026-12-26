"use client";

/**
 * Sunline — one shared time state for the screens that read the sky.
 *
 * Home and the Observatory both read this store, so a time chosen on one
 * screen is the time the other screen shows. The camera keeps its own
 * planning time (it is a separate tool with its own date and minute slider).
 *
 * State: live (follow the clock) or planning (a local day + minute of day).
 * Saved in localStorage so a planning time survives a reload.
 */

import { useSyncExternalStore } from "react";
import { dayKey, instantFromLocalDay, minutesOfDay, parseDayKey, startOfLocalDay } from "./astro";
import { TIME_MAX, TIME_MIN } from "./config";

export type SharedTime = {
  live: boolean;
  /** Local calendar day of the planning instant ("2026-12-25"); "" means today. */
  dayKey: string;
  /** Minutes after local midnight, 0…1439. */
  minutes: number;
};

export const SHARED_TIME_KEY = "sunline.time.v1";

const DEFAULT_TIME: SharedTime = { live: true, dayKey: "", minutes: 720 };

let state: SharedTime = DEFAULT_TIME;
let loaded = false;
const listeners = new Set<() => void>();

function clampMinutes(value: number): number {
  if (!Number.isFinite(value)) return 720;
  return Math.min(TIME_MAX, Math.max(TIME_MIN, Math.round(value)));
}

function emit(): void {
  for (const listener of listeners) listener();
}

function persist(): void {
  try {
    window.localStorage.setItem(SHARED_TIME_KEY, JSON.stringify(state));
  } catch {
    /* storage can be blocked (private mode) — time still works for this session */
  }
}

function load(): void {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const raw = window.localStorage.getItem(SHARED_TIME_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        const record = parsed as Record<string, unknown>;
        const live = record.live !== false;
        const minutes = typeof record.minutes === "number" ? clampMinutes(record.minutes) : 720;
        const day = typeof record.dayKey === "string" && /^\d{4}-\d{2}-\d{2}$/.test(record.dayKey) ? record.dayKey : "";
        state = { live, dayKey: day, minutes };
      }
    }
  } catch {
    /* ignore unreadable storage */
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  load();
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): SharedTime {
  return state;
}

const SERVER_SNAPSHOT: SharedTime = DEFAULT_TIME;

function getServerSnapshot(): SharedTime {
  return SERVER_SNAPSHOT;
}

/** React hook: the shared time state. */
export function useSharedTime(): SharedTime {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** Set a planning instant: local day of `from` plus minutes after local midnight. */
export function scrubSharedTime(minutes: number, from: Date): void {
  state = { live: false, dayKey: dayKey(from), minutes: clampMinutes(minutes) };
  persist();
  emit();
}

/** Set an exact instant (a Date in UTC instant terms): stops following the clock and stores its local day and minute. */
export function setSharedTimeInstant(instant: Date): void {
  if (!Number.isFinite(instant.getTime())) return;
  state = { live: false, dayKey: dayKey(instant), minutes: clampMinutes(minutesOfDay(instant)) };
  persist();
  emit();
}

/** Return to live time (now). */
export function nowSharedTime(): void {
  const now = new Date();
  state = { live: true, dayKey: dayKey(now), minutes: minutesOfDay(now) };
  persist();
  emit();
}

/** The instant shown for a shared time value and the current clock reading. */
export function resolveSelectedDate(time: SharedTime, nowMs: number): Date {
  if (time.live) return new Date(nowMs);
  const today = parseDayKey(time.dayKey) ?? startOfLocalDay(new Date(nowMs));
  return instantFromLocalDay(today, clampMinutes(time.minutes));
}

/** Minutes after local midnight of an instant (for the time slider). */
export function selectedMinutes(time: SharedTime, nowMs: number): number {
  return minutesOfDay(resolveSelectedDate(time, nowMs));
}
