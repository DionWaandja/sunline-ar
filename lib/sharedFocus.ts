"use client";

/**
 * Sunline — one shared "picked body" for every screen.
 *
 * Home, the Observatory, the Camera and the Solar System read this store.
 * When a body is picked on one screen, the other screens show it too:
 *  - the Solar System selects that body and turns the camera to it;
 *  - the Camera turns its view to the Sun or the Moon when one of those was
 *    picked (it shows those two bodies only);
 *  - Home and the Observatory mark the Sun or Moon card that was picked.
 *
 * `seq` counts picks, so picking the same body again also counts as a new pick.
 * Nothing here is saved: it is session state carried across tab changes.
 */

import { useSyncExternalStore } from "react";
import type { SolarBodyId } from "./solarFacts";

export type SharedFocus = {
  body: SolarBodyId | null;
  seq: number;
};

const DEFAULT_FOCUS: SharedFocus = { body: null, seq: 0 };

let state: SharedFocus = DEFAULT_FOCUS;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): SharedFocus {
  return state;
}

function getServerSnapshot(): SharedFocus {
  return DEFAULT_FOCUS;
}

/** React hook: the shared picked body. */
export function useSharedFocus(): SharedFocus {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** Pick a body. Every screen that can show it follows. */
export function pickSharedBody(body: SolarBodyId): void {
  state = { body, seq: state.seq + 1 };
  for (const listener of listeners) listener();
}
