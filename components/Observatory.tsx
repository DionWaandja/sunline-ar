"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { formatClock, formatSignedDegrees, getSunDetails, minutesOfDay, observerElevation, type GeoPoint } from "@/lib/astro";
import { DEFAULT_LOCATION, STORAGE_KEYS, TIME_MAX, TIME_MIN, isGeoPoint, type LocationSource } from "@/lib/config";
import { getSiderealDegrees, getSublunarPoint, getSubsolarPoint } from "@/lib/observatory";
import { nowSharedTime, resolveSelectedDate, scrubSharedTime, useSharedTime } from "@/lib/sharedTime";
import type { SceneStatus, ViewAction } from "./observatory/EarthScene";

/* three.js (and the whole 3D scene) loads only when this screen is opened. */
const EarthScene = dynamic(() => import("./observatory/EarthScene"), { ssr: false });

const LONG_DATE = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const LOW_QUALITY_KEY = "sunline.observatory.lowQuality.v1";
const HINT_KEY = "sunline.observatory.hint.v1";

type LocationState = { point: GeoPoint; source: LocationSource; accuracy: number | null };

const SOURCE_LABEL: Record<LocationSource, string> = { gps: "GPS", cached: "Saved", manual: "Manual", default: "Default" };

function coordinateLabel(point: GeoPoint): string {
  const lat = `${Math.abs(point.latitude).toFixed(2)}°${point.latitude >= 0 ? "N" : "S"}`;
  const lon = `${Math.abs(point.longitude).toFixed(2)}°${point.longitude >= 0 ? "E" : "W"}`;
  return `${lat}, ${lon}`;
}

function isLocationSource(value: unknown): value is LocationSource {
  return value === "gps" || value === "cached" || value === "manual" || value === "default";
}

function readStoredLocation(): LocationState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.location);
    if (!raw) return null;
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

/**
 * Observatory — a calculated 3D Earth for the selected instant and place.
 *
 * The day and night sides, the subsolar point, the Moon direction and the star
 * rotation come from `astronomy-engine` (lib/observatory.ts). The scene is a
 * visualization of those numbers, not a photograph or a live satellite feed.
 */
export default function Observatory() {
  const sharedTime = useSharedTime();
  const live = sharedTime.live;
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [locationState, setLocationState] = useState<LocationState>({ point: DEFAULT_LOCATION, source: "default", accuracy: null });
  const [status, setStatus] = useState<SceneStatus>({ phase: "loading" });
  const [lowQuality, setLowQuality] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [sceneKey, setSceneKey] = useState(0);
  const [command, setCommand] = useState<{ id: number; action: ViewAction } | null>(null);
  const [showHint, setShowHint] = useState(false);

  /* ---------- Live clock while in live mode ---------- */
  useEffect(() => {
    if (!live) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [live]);

  /* ---------- Saved place, saved preferences, first-time hint ---------- */
  useEffect(() => {
    const stored = readStoredLocation();
    if (stored) setLocationState(stored);
    try {
      setLowQuality(window.localStorage.getItem(LOW_QUALITY_KEY) === "1");
      setShowHint(window.localStorage.getItem(HINT_KEY) !== "1");
    } catch {
      setShowHint(true);
    }
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReducedMotion(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  /* The hint fades by itself after a few seconds. */
  useEffect(() => {
    if (!showHint) return;
    const id = window.setTimeout(() => dismissHint(), 6500);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showHint]);

  const dismissHint = useCallback(() => {
    setShowHint(false);
    try {
      window.localStorage.setItem(HINT_KEY, "1");
    } catch {
      /* storage can be blocked */
    }
  }, []);

  const toggleLowQuality = useCallback(() => {
    setLowQuality((value) => {
      const next = !value;
      try {
        window.localStorage.setItem(LOW_QUALITY_KEY, next ? "1" : "0");
      } catch {
        /* storage can be blocked */
      }
      return next;
    });
  }, []);

  /* ---------- Shared time: the same instant as Home ---------- */
  const selectedDate = useMemo(() => resolveSelectedDate(sharedTime, nowMs), [sharedTime, nowMs]);
  const instantMs = selectedDate.getTime();
  const sliderMinutes = Math.min(TIME_MAX, Math.max(TIME_MIN, minutesOfDay(selectedDate)));

  const handleScrub = useCallback(
    (value: number) => {
      scrubSharedTime(value, selectedDate);
    },
    [selectedDate],
  );

  const handleNow = useCallback(() => {
    setNowMs(Date.now());
    nowSharedTime();
  }, []);

  /* ---------- Real directions from the engine ---------- */
  const sun = useMemo(() => getSubsolarPoint(selectedDate), [selectedDate]);
  const moon = useMemo(() => getSublunarPoint(selectedDate), [selectedDate]);
  const gastDeg = useMemo(() => getSiderealDegrees(selectedDate), [selectedDate]);
  const sunAtPlace = useMemo(() => getSunDetails(selectedDate, locationState.point), [selectedDate, locationState.point]);

  const sunSub = useMemo(() => ({ latitude: sun.latitude, longitude: sun.longitude }), [sun.latitude, sun.longitude]);
  const moonSub = useMemo(() => ({ latitude: moon.latitude, longitude: moon.longitude }), [moon.latitude, moon.longitude]);
  const observerPoint = useMemo(
    () => ({ latitude: locationState.point.latitude, longitude: locationState.point.longitude, label: coordinateLabel(locationState.point) }),
    [locationState.point.latitude, locationState.point.longitude],
  );

  const runCommand = useCallback((action: ViewAction) => {
    setCommand((prev) => ({ id: (prev?.id ?? 0) + 1, action }));
  }, []);

  const retry = useCallback(() => {
    setStatus({ phase: "loading" });
    setSceneKey((value) => value + 1);
  }, []);

  const dayAtPlace = sunAtPlace.altitude > -0.833;
  const detailText = status.phase === "ready" ? status.detail : "";
  const loading = status.phase === "loading";

  return (
    <section className="obs" aria-label="Observatory — 3D Earth">
      <div className="obs-scene">
        <EarthScene
          key={sceneKey}
          instantMs={instantMs}
          sunSub={sunSub}
          moonSub={moonSub}
          gastDeg={gastDeg}
          observer={observerPoint}
          lowQuality={lowQuality}
          reducedMotion={reducedMotion}
          command={command}
          onStatus={setStatus}
          onInteract={dismissHint}
        />
        <div className="obs-shade" aria-hidden="true" />

        <header className="obs-top">
          <div className="obs-heading">
            <p className="obs-kicker">Observatory</p>
            <span className="obs-badge" title="A calculated picture from real ephemerides. It is not a photograph or a live satellite image.">
              Calculated view · real ephemerides
            </span>
          </div>
          <div className="obs-quality-chip" role="status" aria-live="polite">
            {loading ? "Loading Earth…" : status.phase === "error" ? "3D view off" : detailText}
          </div>
        </header>

        {loading ? (
          <div className="obs-loading" role="status" aria-live="polite">
            <span className="obs-spinner" aria-hidden="true" />
            <span>Loading the Earth…</span>
          </div>
        ) : null}

        {status.phase === "error" ? (
          <div className="obs-error" role="alert">
            <p>{status.message}</p>
            <button type="button" className="obs-btn" onClick={retry}>
              Try again
            </button>
          </div>
        ) : null}

        {showHint && !loading && status.phase === "ready" ? (
          <div className="obs-hint" role="note">
            <span>Drag to turn</span>
            <i aria-hidden="true" />
            <span>Pinch or scroll to zoom</span>
            <i aria-hidden="true" />
            <span>Double-tap a place to focus</span>
          </div>
        ) : null}

        <div className="obs-actions">
          <button type="button" className="obs-btn obs-btn-gold" onClick={() => runCommand("observer")} aria-label="Return the camera to my location">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3.2" />
              <path d="M12 2.8v3.6M12 17.6v3.6M2.8 12h3.6M17.6 12h3.6" />
            </svg>
            <span>My location</span>
          </button>
          <button type="button" className="obs-btn" onClick={() => runCommand("reset")} aria-label="Reset the camera view">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4.6 12a7.4 7.4 0 1 0 2.3-5.4" />
              <path d="M4.4 4.4v3.8h3.8" />
            </svg>
            <span>Reset view</span>
          </button>
        </div>
      </div>

      <div className="obs-panel">
        <div className="obs-now">
          <div className="obs-clock-wrap">
            <span className="obs-clock">{formatClock(selectedDate)}</span>
            <span className="obs-date">{LONG_DATE.format(selectedDate)}</span>
          </div>
          <span className={live ? "live-pill is-live" : "live-pill is-plan"}>
            <i className="live-dot" aria-hidden="true" />
            {live ? "Live" : "Planning"}
          </span>
        </div>

        <div className="obs-facts">
          <span className="obs-fact">
            <i className="obs-fact-dot is-gold" aria-hidden="true" />
            Your place <b>{coordinateLabel(locationState.point)}</b> · Sun {formatSignedDegrees(sunAtPlace.altitude)}{" "}
            <span>{dayAtPlace ? "day" : "night"}</span>
          </span>
          <span className="obs-fact">
            <i className="obs-fact-dot is-gold" aria-hidden="true" />
            Sun overhead <b>{coordinateLabel({ latitude: sun.latitude, longitude: sun.longitude })}</b>
          </span>
          <span className="obs-fact">
            <i className="obs-fact-dot is-silver" aria-hidden="true" />
            Moon overhead <b>{coordinateLabel({ latitude: moon.latitude, longitude: moon.longitude })}</b>
          </span>
        </div>

        <div className="obs-scrub">
          <label htmlFor="obs-time" className="obs-scrub-label">
            Time of day
          </label>
          <input
            id="obs-time"
            type="range"
            className="obs-range"
            min={TIME_MIN}
            max={TIME_MAX}
            step={1}
            value={sliderMinutes}
            onChange={(event) => handleScrub(Number(event.target.value))}
            aria-valuetext={`${formatClock(selectedDate)}, ${live ? "live" : "planning"}`}
            style={{ ["--fill" as string]: `${(sliderMinutes / TIME_MAX) * 100}%` }}
          />
          <button type="button" className={live ? "obs-now-btn is-live" : "obs-now-btn"} onClick={handleNow}>
            {live ? <i className="live-dot" aria-hidden="true" /> : null}
            Now
          </button>
        </div>

        <div className="obs-foot">
          <span className="obs-note">
            Calculated visualization from astronomy-engine ephemerides — not a photograph. Sun and Moon distances are not to scale.
          </span>
          <button type="button" className={lowQuality ? "obs-toggle is-on" : "obs-toggle"} aria-pressed={lowQuality} onClick={toggleLowQuality}>
            {lowQuality ? "Low quality: on" : "Low quality: off"}
          </button>
        </div>
      </div>
    </section>
  );
}
