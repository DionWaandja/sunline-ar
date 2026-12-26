"use client";

/**
 * Sunline — one shared time state for every screen that reads the sky.
 *
 * Home, the Observatory, the Camera and the Solar System all read this store,
 * so a time chosen on one screen is the time the other screens show. The
 * playing state (time moving forwards or backwards) also lives here, so a
 * screen that is left does not stop time from moving.
 *
 * State: live (follow the clock) or planning (a local day + minute of day),
 * plus play: 0 (stopped), 1 (forwards) or -1 (backwards).
 * Saved in localStorage so a planning time survives a reload.
 */

import { useSyncExternalStore } from "react";
import { dayKey, instantFromLocalDay, minutesOfDay, parseDayKey, startOfLocalDay } from "./astro";
import { TIME_MAX, TIME_MIN } from "./config";

export type PlayDir = 0 | 1 | -1;

export type SharedTime = {
  live: boolean;
  /** Local calendar day of the planning instant ("2026-12-25"); "" means today. */
  dayKey: string;
  /** Minutes after local midnight, 0…1439. */
  minutes: number;
  /** Time playing: 0 stopped, 1 forwards, -1 backwards. Not saved. */
  play: PlayDir;
};

export const SHARED_TIME_KEY = "sunline.time.v1";

/** Length of one play tick, in milliseconds. One tick moves time by one day. */
export const PLAY_TICK_MS = 600;
export const PLAY_DAY_MS = 86_400_000;

const DEFAULT_TIME: SharedTime = { live: true, dayKey: "", minutes: 720, play: 0 };

let state: SharedTime = DEFAULT_TIME;
let loaded = false;
let ticker: ReturnType<typeof setInterval> | null = null;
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
    window.localStorage.setItem(SHARED_TIME_KEY, JSON.stringify({ live: state.live, dayKey: state.dayKey, minutes: state.minutes }));
  } catch {
    /* storage can be blocked (private mode) — time still works for this session */
  }
}

function stopTicker(): void {
  if (ticker !== null) {
    clearInterval(ticker);
    ticker = null;
  }
}

function startTicker(): void {
  if (ticker !== null || typeof window === "undefined") return;
  ticker = setInterval(() => {
    if (state.play === 0) {
      stopTicker();
      return;
    }
    const current = resolveSelectedDate(state, Date.now());
    setPlanningInstant(new Date(current.getTime() + state.play * PLAY_DAY_MS), state.play);
  }, PLAY_TICK_MS);
}

/** Stop playing (if it was) and show a new exact instant. */
function setPlanningInstant(instant: Date, play: PlayDir): void {
  if (!Number.isFinite(instant.getTime())) return;
  state = { live: false, dayKey: dayKey(instant), minutes: clampMinutes(minutesOfDay(instant)), play };
  if (play === 0) stopTicker();
  persist();
  emit();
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
        state = { live, dayKey: day, minutes, play: 0 };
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

/** Set a planning instant: local day of `from` plus minutes after local midnight. Stops playing. */
export function scrubSharedTime(minutes: number, from: Date): void {
  stopTicker();
  state = { live: false, dayKey: dayKey(from), minutes: clampMinutes(minutes), play: 0 };
  persist();
  emit();
}

/** Set an exact instant (a Date in UTC instant terms): stops following the clock and stops playing. */
export function setSharedTimeInstant(instant: Date): void {
  setPlanningInstant(instant, 0);
}

/** Set the planning day, keeping the minute of day. Stops playing. */
export function setSharedTimeDay(day: string, minutes: number): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !parseDayKey(day)) return;
  stopTicker();
  state = { live: false, dayKey: day, minutes: clampMinutes(minutes), play: 0 };
  persist();
  emit();
}

/** Return to live time (now). Stops playing. */
export function nowSharedTime(): void {
  const now = new Date();
  stopTicker();
  state = { live: true, dayKey: dayKey(now), minutes: minutesOfDay(now), play: 0 };
  persist();
  emit();
}

/**
 * Start playing time forwards (dir = 1) or backwards (dir = -1), or stop if
 * already playing in that direction. The ticker moves the shared instant by
 * one day per tick, so every screen follows it.
 */
export function toggleSharedPlay(dir: 1 | -1): void {
  const next: PlayDir = state.play === dir ? 0 : dir;
  if (next === 0) {
    stopTicker();
    state = { ...state, play: 0 };
    emit();
    return;
  }
  const current = resolveSelectedDate(state, Date.now());
  state = { live: false, dayKey: dayKey(current), minutes: clampMinutes(minutesOfDay(current)), play: next };
  persist();
  emit();
  startTicker();
}

/** Stop playing time, if it is playing. */
export function stopSharedPlay(): void {
  stopTicker();
  if (state.play === 0) return;
  state = { ...state, play: 0 };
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
