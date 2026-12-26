/**
 * Sunline — compass check.
 *
 * A short figure-of-eight exercise helps a phone compass settle. This module
 * keeps the logic only (no React, no sensors): it takes heading samples, waits
 * until the phone has turned enough, then measures how steady the heading is
 * while the phone is held still. The spread is reported in plain degrees; it
 * is a measured stability, not a laboratory accuracy figure.
 *
 * Grades: good ≤ 1.0°, fair ≤ 3.0°, poor above that.
 */

import { DEG, RAD, wrap180 } from "./astro.ts";

/** Total heading travel (degrees) that counts as "moved the phone". */
export const COMPASS_TRAVEL_TARGET = 360;
/** How long the heading must be still before it is measured, milliseconds. */
export const COMPASS_SETTLE_MS = 1200;
/** A pause longer than this between samples means the compass stopped, milliseconds. */
export const COMPASS_STALE_MS = 2500;
/** A single step larger than this (degrees, between samples) still counts as moving. */
export const COMPASS_STILL_LIMIT = 8;

export const COMPASS_GOOD_LIMIT = 1.0;
export const COMPASS_FAIR_LIMIT = 3.0;

export type CompassGrade = "good" | "fair" | "poor";
export type CompassCheckPhase = "idle" | "moving" | "settling" | "done";

export type CompassCheckResult = {
  grade: CompassGrade;
  /** Heading spread during the still window, degrees (0 = perfectly steady). */
  spread: number;
};

export type CompassCheckState = {
  phase: CompassCheckPhase;
  /** 0…1 progress of the figure-of-eight turn. */
  progress: number;
  result: CompassCheckResult | null;
  samples: number;
  /** True when no sample arrived for COMPASS_STALE_MS while the check was running. */
  stale: boolean;
};

export type CompassCheck = {
  push: (heading: number, t?: number) => void;
  reset: () => void;
  state: (now?: number) => CompassCheckState;
};

function clockNow(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/**
 * Spread of headings around their circular mean, in degrees (root mean square
 * of the wrapped deviations). Values near 180° mean the heading jumped around.
 */
export function headingSpread(headings: number[]): number {
  if (headings.length < 2) return 0;
  let sumSin = 0;
  let sumCos = 0;
  for (const heading of headings) {
    const r = heading * RAD;
    sumSin += Math.sin(r);
    sumCos += Math.cos(r);
  }
  const mean = Math.atan2(sumSin, sumCos) * DEG;
  let acc = 0;
  for (const heading of headings) {
    const d = wrap180(heading - mean);
    acc += d * d;
  }
  return Math.sqrt(acc / headings.length);
}

export function gradeSpread(spread: number): CompassGrade {
  if (spread <= COMPASS_GOOD_LIMIT) return "good";
  if (spread <= COMPASS_FAIR_LIMIT) return "fair";
  return "poor";
}

export function createCompassCheck(): CompassCheck {
  let phase: CompassCheckPhase = "idle";
  let prev = 0;
  let unwrapped = 0;
  let travel = 0;
  let lastT: number | null = null;
  let settleStart = 0;
  const settle: number[] = [];
  let result: CompassCheckResult | null = null;
  let count = 0;

  const reset = () => {
    phase = "idle";
    prev = 0;
    unwrapped = 0;
    travel = 0;
    lastT = null;
    settleStart = 0;
    settle.length = 0;
    result = null;
    count = 0;
  };

  const push = (heading: number, t: number = clockNow()) => {
    if (phase === "done") return;
    if (!Number.isFinite(heading)) return;
    // A long gap (sensor lost, app in the background) starts the check again.
    if (lastT !== null && t - lastT > COMPASS_STALE_MS) reset();
    count += 1;
    if (phase === "idle") {
      prev = heading;
      unwrapped = heading;
      travel = 0;
      lastT = t;
      phase = "moving";
      return;
    }
    const delta = wrap180(heading - prev);
    prev = heading;
    unwrapped += delta;
    travel += Math.abs(delta);
    lastT = t;

    if (phase === "moving") {
      if (travel >= COMPASS_TRAVEL_TARGET) {
        // Enough turning: now wait for the phone to stop moving.
        phase = "settling";
        settleStart = t;
        settle.length = 0;
      }
      return;
    }
    if (phase === "settling") {
      if (Math.abs(delta) > COMPASS_STILL_LIMIT) {
        // Still moving: the still window starts again.
        settleStart = t;
        settle.length = 0;
        return;
      }
      settle.push(heading);
      if (t - settleStart >= COMPASS_SETTLE_MS) {
        const spread = headingSpread(settle);
        result = { grade: gradeSpread(spread), spread };
        phase = "done";
      }
    }
  };

  const state = (now: number = clockNow()): CompassCheckState => {
    const stale = lastT !== null && phase !== "done" && now - lastT > COMPASS_STALE_MS;
    const progress = phase === "idle" ? 0 : phase === "moving" ? Math.min(1, travel / COMPASS_TRAVEL_TARGET) : 1;
    return {
      phase,
      progress,
      result,
      samples: count,
      stale,
    };
  };

  return { push, reset, state };
}
