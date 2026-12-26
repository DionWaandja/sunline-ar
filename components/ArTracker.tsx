"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ArCanvas, { type PathMarker, type SensorHealth, type SensorMode } from "./ArCanvas";
import BottomDock from "./BottomDock";
import CameraHelp from "./CameraHelp";
import CompassCheck from "./CompassCheck";
import LaunchOverlay from "./LaunchOverlay";
import {
  clamp,
  dayKey,
  formatClock,
  formatDayLabel,
  formatDeclination,
  getDeclination,
  getMoonInfo,
  getMoonPosition,
  getNextMoonEvents,
  getNextSunEvents,
  getSunPosition,
  instantFromLocalDay,
  minutesOfDay,
  observerElevation,
  parseDayKey,
  sampleDayTrajectory,
  startOfLocalDay,
  verticalFovFor,
  type GeoPoint,
  type HeadingReading,
  type ScreenInsets,
} from "@/lib/astro";
import { createCompassCheck, type CompassCheck as CompassCheckModel, type CompassCheckState } from "@/lib/compass";
import {
  CALIBRATION_MAX,
  CALIBRATION_MIN,
  DEFAULT_LOCATION,
  FOV_DEFAULT,
  FOV_MAX,
  FOV_MIN,
  LOW_ACCURACY_METERS,
  STORAGE_KEYS,
  TIME_MAX,
  TIME_MIN,
  isGeoPoint,
  type LocationSource,
} from "@/lib/config";
import { getDayTimeline } from "@/lib/day";

type Phase = "idle" | "starting" | "need-location" | "active";

/** What happened when the camera was requested. */
type CameraState = "idle" | "live" | "denied" | "notfound" | "unsupported" | "error";

/* ------------------------------------------------------------------ */
/* Browser helpers (called only from event handlers / effects)         */
/* ------------------------------------------------------------------ */

type PositionResult = { point: GeoPoint; accuracy: number | null };

function readCachedLocation(): PositionResult | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.location);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isGeoPoint(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    const accuracy =
      typeof record.accuracy === "number" && Number.isFinite(record.accuracy) && record.accuracy > 0 ? record.accuracy : null;
    return {
      point: { latitude: parsed.latitude, longitude: parsed.longitude, elevation: observerElevation(parsed) },
      accuracy,
    };
  } catch {
    return null;
  }
}

function writeCachedLocation(point: GeoPoint, accuracy: number | null): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEYS.location,
      JSON.stringify({
        latitude: point.latitude,
        longitude: point.longitude,
        elevation: observerElevation(point),
        accuracy,
      }),
    );
  } catch {
    /* storage can be blocked (private mode) — the app still works */
  }
}

function stopStream(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      /* track may already be stopped */
    }
  }
}

function getCurrentPositionOnce(timeoutMs = 9000): Promise<PositionResult | null> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      resolve(null);
      return;
    }
    let settled = false;
    let timer = 0;
    const finish = (result: PositionResult | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(result);
    };
    // Safety net in case the browser never calls either callback.
    timer = window.setTimeout(() => finish(null), timeoutMs + 1500);
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const { latitude, longitude, altitude, accuracy } = position.coords;
          finish({
            point: {
              latitude,
              longitude,
              elevation: typeof altitude === "number" && Number.isFinite(altitude) ? altitude : 0,
            },
            accuracy: typeof accuracy === "number" && Number.isFinite(accuracy) ? accuracy : null,
          });
        },
        () => finish(null),
        { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 30_000 },
      );
    } catch {
      finish(null);
    }
  });
}

type CameraResult =
  | { ok: true; stream: MediaStream }
  | { ok: false; code: Exclude<CameraState, "idle" | "live">; reason: string };

async function startCamera(): Promise<CameraResult> {
  try {
    const media = navigator.mediaDevices;
    if (!media || typeof media.getUserMedia !== "function") {
      return { ok: false, code: "unsupported", reason: "Camera access is not available in this browser." };
    }
    // Rear camera, exactly as requested; audio is not needed.
    const stream = await media.getUserMedia({ video: { facingMode: "environment" } });
    return { ok: true, stream };
  } catch (error) {
    const name = error instanceof DOMException ? error.name : "";
    if (name === "NotAllowedError" || name === "SecurityError") {
      return { ok: false, code: "denied", reason: "Camera permission was denied." };
    }
    if (name === "NotFoundError" || name === "OverconstrainedError") {
      return { ok: false, code: "notfound", reason: "No rear camera was found." };
    }
    return { ok: false, code: "error", reason: "The camera could not be started." };
  }
}

type OrientationPermission = "granted" | "denied" | "not-required";

type DeviceOrientationEventStatic = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<"granted" | "denied"> | "granted" | "denied";
};

/**
 * Must be called synchronously inside the tap handler: iOS Safari only shows the
 * motion permission prompt during a user gesture.
 */
function requestOrientationPermission(): Promise<OrientationPermission> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: OrientationPermission) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(value);
    };
    const timer = window.setTimeout(() => finish("denied"), 8000);
    try {
      const api = (window as unknown as { DeviceOrientationEvent?: DeviceOrientationEventStatic }).DeviceOrientationEvent;
      if (!api || typeof api.requestPermission !== "function") {
        finish("not-required");
        return;
      }
      const result = api.requestPermission();
      if (result && typeof (result as Promise<"granted" | "denied">).then === "function") {
        (result as Promise<"granted" | "denied">)
          .then((value) => finish(value === "granted" ? "granted" : "denied"))
          .catch(() => finish("denied"));
      } else {
        finish(result === "denied" ? "denied" : "granted");
      }
    } catch {
      finish("denied");
    }
  });
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function ArTracker() {
  /* ---------- Start / session state ---------- */
  const [phase, setPhase] = useState<Phase>("idle");
  const [startNote, setStartNote] = useState("");
  const [location, setLocation] = useState<GeoPoint>(DEFAULT_LOCATION);
  const [locationSource, setLocationSource] = useState<LocationSource>("default");
  const [locationAccuracy, setLocationAccuracy] = useState<number | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [sensorMode, setSensorMode] = useState<SensorMode>("pending");
  const [heading, setHeading] = useState<HeadingReading | null>(null);
  const [cameraState, setCameraState] = useState<CameraState>("idle");
  const [sensorHealth, setSensorHealth] = useState<SensorHealth | null>(null);

  /* ---------- Sheets: compass check and help ---------- */
  const [compassOpen, setCompassOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [checkState, setCheckState] = useState<CompassCheckState | null>(null);
  const checkRef = useRef<CompassCheckModel | null>(null);
  if (!checkRef.current) checkRef.current = createCompassCheck();

  /* ---------- Settings ---------- */
  const [nightMode, setNightMode] = useState(false);
  const [hfov, setHfovState] = useState(FOV_DEFAULT);
  const [calibration, setCalibrationState] = useState(0);
  const [settingsReady, setSettingsReady] = useState(false);

  /* ---------- Time ---------- */
  const [live, setLive] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [dateStr, setDateStr] = useState(() => dayKey(new Date()));
  const [minutes, setMinutes] = useState(() => minutesOfDay(new Date()));

  /* ---------- Refs ---------- */
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const startingRef = useRef(false);
  const aliveRef = useRef(true);
  const dockRef = useRef<HTMLElement | null>(null);
  const topRef = useRef<HTMLDivElement | null>(null);
  const [dockHeight, setDockHeight] = useState(230);
  const [topHeight, setTopHeight] = useState(52);
  const [hintVisible, setHintVisible] = useState(false);

  /* ---------- Load persisted settings once ---------- */
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEYS.settings);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          const saved = parsed as Record<string, unknown>;
          if (typeof saved.nightMode === "boolean") setNightMode(saved.nightMode);
          if (typeof saved.hfov === "number" && Number.isFinite(saved.hfov)) {
            setHfovState(clamp(saved.hfov, FOV_MIN, FOV_MAX));
          }
          if (typeof saved.calibration === "number" && Number.isFinite(saved.calibration)) {
            setCalibrationState(clamp(saved.calibration, CALIBRATION_MIN, CALIBRATION_MAX));
          }
        }
      }
    } catch {
      /* ignore unreadable storage */
    }
    setSettingsReady(true);
  }, []);

  /* ---------- Persist settings on change ---------- */
  useEffect(() => {
    if (!settingsReady) return;
    try {
      window.localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify({ nightMode, hfov, calibration }));
    } catch {
      /* storage can be blocked */
    }
  }, [settingsReady, nightMode, hfov, calibration]);

  /* ---------- Service worker (production only) ---------- */
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const register = () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        /* offline support is optional */
      });
    };
    if (document.readyState === "complete") {
      register();
      return;
    }
    window.addEventListener("load", register, { once: true });
    return () => window.removeEventListener("load", register);
  }, []);

  /* ---------- Camera stream lifecycle ---------- */
  useEffect(() => {
    const video = videoRef.current;
    if (phase !== "active" || !video || !stream) return;
    video.srcObject = stream;
    const playing = video.play();
    if (playing && typeof playing.catch === "function") playing.catch(() => undefined);
    return () => {
      video.srcObject = null;
    };
  }, [phase, stream]);

  useEffect(() => {
    aliveRef.current = true;
    const stop = () => {
      stopStream(streamRef.current);
      streamRef.current = null;
    };
    window.addEventListener("pagehide", stop);
    window.addEventListener("beforeunload", stop);
    return () => {
      aliveRef.current = false;
      window.removeEventListener("pagehide", stop);
      window.removeEventListener("beforeunload", stop);
      stop();
      setStream(null);
      setCameraOn(false);
    };
  }, []);

  /* ---------- Live clock tick ---------- */
  useEffect(() => {
    if (!live || phase !== "active") return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [live, phase]);

  /* ---------- Dock / top strip height measurement ---------- */
  useEffect(() => {
    if (phase !== "active") return;
    const dock = dockRef.current;
    const top = topRef.current;
    if (!dock || !top) return;
    const measure = () => {
      setDockHeight(dock.offsetHeight);
      setTopHeight(top.offsetHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(dock);
    observer.observe(top);
    window.addEventListener("orientationchange", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("orientationchange", measure);
    };
  }, [phase]);

  /* ---------- One-time drag hint (desktop / no compass) ---------- */
  useEffect(() => {
    if (phase !== "active" || sensorMode !== "drag") {
      setHintVisible(false);
      return;
    }
    setHintVisible(true);
    const timer = window.setTimeout(() => setHintVisible(false), 6500);
    return () => window.clearTimeout(timer);
  }, [phase, sensorMode]);

  /* ---------- Derived time ---------- */
  // Live mode follows the real clock to the second; planning mode uses the
  // exact local wall-clock instant on the chosen day (date picker + slider).
  const nowMinuteMs = Math.floor(nowMs / 60_000) * 60_000;
  const dayStartFromKey = useMemo(() => parseDayKey(dateStr), [dateStr]);
  const selectedDate = useMemo(() => {
    if (live) return new Date(nowMs);
    return instantFromLocalDay(dayStartFromKey ?? startOfLocalDay(new Date(nowMs)), minutes);
  }, [live, nowMs, dayStartFromKey, minutes]);
  const dayStartMs = useMemo(() => startOfLocalDay(selectedDate).getTime(), [selectedDate]);
  // Rise/set times and the declination change slowly: anchor them to the minute.
  const eventAnchor = useMemo(() => new Date(Math.floor(selectedDate.getTime() / 60_000) * 60_000), [selectedDate]);
  const declinationAnchor = useMemo(() => new Date(nowMinuteMs), [nowMinuteMs]);

  /* ---------- Astronomy (local, no network) ---------- */
  const sun = useMemo(() => getSunPosition(selectedDate, location), [selectedDate, location]);
  const moon = useMemo(() => getMoonInfo(selectedDate, location), [selectedDate, location]);
  // 5-minute steps keep the day paths smooth on screen (15-minute steps looked segmented when zoomed in).
  const samples = useMemo(() => sampleDayTrajectory(new Date(dayStartMs), location, 5), [dayStartMs, location]);
  const sunEvents = useMemo(() => getNextSunEvents(eventAnchor, location), [eventAnchor, location]);
  const moonEvents = useMemo(() => getNextMoonEvents(eventAnchor, location), [eventAnchor, location]);
  const declination = useMemo(() => getDeclination(declinationAnchor, location), [declinationAnchor, location]);

  /* ---------- Day timeline: rise, set, solar noon, golden and blue hour ---------- */
  const timeline = useMemo(() => getDayTimeline(new Date(dayStartMs), location), [dayStartMs, location]);
  const pathMarkers = useMemo<PathMarker[]>(() => {
    const out: PathMarker[] = [];
    const inDay = (time: Date | null): time is Date =>
      time !== null && time.getTime() >= timeline.dayStart.getTime() && time.getTime() < timeline.dayEnd.getTime();
    const add = (id: string, body: "sun" | "moon", time: Date | null, name: string) => {
      if (!inDay(time)) return;
      const position = body === "sun" ? getSunPosition(time, location) : getMoonPosition(time, location);
      out.push({ id, body, azimuth: position.azimuth, altitude: position.altitude, label: `${name} ${formatClock(time)}` });
    };
    add("sunrise", "sun", timeline.sunrise, "Sunrise");
    add("noon", "sun", timeline.solarNoon, "Noon");
    add("sunset", "sun", timeline.sunset, "Sunset");
    add("moonrise", "moon", timeline.moonrise, "Moonrise");
    add("moonset", "moon", timeline.moonset, "Moonset");
    return out;
  }, [timeline, location]);

  /** The next solar noon after the selected time (today, or tomorrow). */
  const nextSolarNoon = useMemo(() => {
    if (timeline.solarNoon && timeline.solarNoon.getTime() > selectedDate.getTime()) return timeline.solarNoon;
    return getDayTimeline(new Date(timeline.dayEnd), location).solarNoon;
  }, [timeline, selectedDate, location]);

  /* ---------- Compass check: poll the measured state while the sheet is open ---------- */
  useEffect(() => {
    if (!compassOpen) {
      setCheckState(null);
      return;
    }
    const tick = () => setCheckState(checkRef.current ? checkRef.current.state() : null);
    tick();
    const id = window.setInterval(tick, 150);
    return () => window.clearInterval(id);
  }, [compassOpen]);

  const handleCompassSample = useCallback((magnetic: number) => {
    checkRef.current?.push(magnetic);
  }, []);

  const restartCompassCheck = useCallback(() => {
    checkRef.current = createCompassCheck();
    setCheckState(checkRef.current.state());
  }, []);

  const vfov = verticalFovFor(hfov);
  const insets = useMemo<ScreenInsets>(() => ({ top: topHeight, right: 0, bottom: dockHeight, left: 0 }), [topHeight, dockHeight]);

  /* ---------- Handlers: settings ---------- */
  const setHfov = (value: number) => setHfovState(clamp(Math.round(value), FOV_MIN, FOV_MAX));
  const setCalibration = (value: number) => setCalibrationState(clamp(value, CALIBRATION_MIN, CALIBRATION_MAX));

  /* ---------- Handlers: time ---------- */
  const handleNow = () => {
    const now = new Date();
    setNowMs(now.getTime());
    setDateStr(dayKey(now));
    setMinutes(minutesOfDay(now));
    setLive(true);
  };

  const handleScrub = (value: number) => {
    if (live) {
      setDateStr(dayKey(new Date(nowMinuteMs)));
      setLive(false);
    }
    setMinutes(clamp(Math.round(value), TIME_MIN, TIME_MAX));
  };

  const handleDateChange = (value: string) => {
    if (!parseDayKey(value)) return;
    if (live) setMinutes(minutesOfDay(new Date(nowMinuteMs)));
    setLive(false);
    setDateStr(value);
  };

  /** Show a chosen instant as planning time (local day + minute of day). */
  const showInstant = (target: Date) => {
    setLive(false);
    setDateStr(dayKey(target));
    setMinutes(clamp(minutesOfDay(target), TIME_MIN, TIME_MAX));
  };

  /** Step the selected time by a number of minutes (for example +15 or −60). */
  const handleStep = (deltaMinutes: number) => {
    showInstant(new Date(selectedDate.getTime() + deltaMinutes * 60_000));
  };

  /** Jump to an event instant (sunrise, solar noon, sunset, next moonrise). */
  const handleJump = (target: Date | null) => {
    if (!target) return;
    showInstant(target);
  };

  /* ---------- Handlers: location ---------- */
  const commitLocation = (point: GeoPoint, source: LocationSource, accuracy: number | null) => {
    setLocation(point);
    setLocationSource(source);
    setLocationAccuracy(accuracy);
    if (source === "gps" || source === "manual" || source === "cached") writeCachedLocation(point, accuracy);
  };

  const handleManualLocation = (point: GeoPoint) => commitLocation(point, "manual", null);

  const handleLocate = async (): Promise<GeoPoint | null> => {
    const result = await getCurrentPositionOnce(8000);
    if (result && aliveRef.current) commitLocation(result.point, "gps", result.accuracy);
    return result ? result.point : null;
  };

  /* ---------- Start flow ---------- */
  const adoptStream = (next: MediaStream | null) => {
    if (!aliveRef.current) {
      stopStream(next);
      return;
    }
    const previous = streamRef.current;
    if (previous && previous !== next) stopStream(previous);
    streamRef.current = next;
    setStream(next);
    setCameraOn(Boolean(next));
  };

  const enterTracker = (point: GeoPoint, source: LocationSource, accuracy: number | null) => {
    commitLocation(point, source, accuracy);
    startingRef.current = false;
    setSensorMode("pending");
    setHeading(null);
    setStartNote("");
    setPhase("active");
  };

  const handleStart = async (manual: GeoPoint | null) => {
    if (startingRef.current || phase === "active") return;
    startingRef.current = true;
    setPhase("starting");
    setStartNote("Asking for camera, location and motion access…");

    // Call requestPermission() synchronously inside the tap (iOS requirement).
    const permissionPromise = requestOrientationPermission();
    const positionPromise: Promise<PositionResult | null> = manual
      ? Promise.resolve<PositionResult | null>({ point: { ...manual, elevation: observerElevation(manual) }, accuracy: null })
      : getCurrentPositionOnce(9000);
    const cameraPromise = startCamera();

    const camera = await cameraPromise;
    if (aliveRef.current) setCameraState(camera.ok ? "live" : camera.code);
    adoptStream(camera.ok ? camera.stream : null);
    if (!aliveRef.current) return;
    if (!camera.ok) setStartNote(`${camera.reason} Continuing without live video.`);

    await permissionPromise;
    const position = await positionPromise;
    if (!aliveRef.current) return;

    if (manual) {
      enterTracker(position ? position.point : manual, "manual", null);
      return;
    }
    if (position) {
      enterTracker(position.point, "gps", position.accuracy);
      return;
    }
    const cached = readCachedLocation();
    if (cached) {
      enterTracker(cached.point, "cached", cached.accuracy);
      return;
    }

    // No manual entry, no GPS, no cache: ask once more before using the default spot.
    setStartNote(camera.ok ? "Location is unavailable." : `${camera.reason} Location is unavailable.`);
    startingRef.current = false;
    setPhase("need-location");
  };

  const handleFallbackLocation = (point: GeoPoint | null) => {
    if (point) {
      enterTracker(point, "manual", null);
      return;
    }
    setLocation(DEFAULT_LOCATION);
    setLocationSource("default");
    setLocationAccuracy(null);
    startingRef.current = false;
    setSensorMode("pending");
    setHeading(null);
    setStartNote("");
    setPhase("active");
  };

  /* ---------- Render ---------- */
  const isActive = phase === "active";
  const launchPhase = phase === "active" ? "idle" : phase;
  const displayedMinutes = live ? minutesOfDay(selectedDate) : minutes;
  const displayedDate = dayKey(selectedDate);
  const clockText = formatClock(selectedDate);
  const dayLabel = formatDayLabel(selectedDate);

  /* ---------- Sensor health strip (plain words, safe when a sensor is missing) ---------- */
  type Tone = "ok" | "warn" | "off" | "plain";
  const metres = (accuracy: number) => `±${accuracy < 10 ? accuracy.toFixed(1) : Math.round(accuracy)} m`;

  let camTone: Tone = "off";
  let camText = "Not started";
  if (cameraState === "live") {
    camTone = "ok";
    camText = "Live video";
  } else if (cameraState === "denied") {
    camTone = "warn";
    camText = "Permission denied";
  } else if (cameraState === "notfound") {
    camTone = "warn";
    camText = "No camera";
  } else if (cameraState === "unsupported") {
    camTone = "warn";
    camText = "Not available here";
  } else if (cameraState === "error") {
    camTone = "warn";
    camText = "Could not start";
  }

  let gpsTone: Tone = "off";
  let gpsText = "default place";
  if (locationSource === "gps") {
    if (locationAccuracy === null) {
      gpsTone = "ok";
      gpsText = "Fix, accuracy unknown";
    } else if (locationAccuracy > LOW_ACCURACY_METERS) {
      gpsTone = "warn";
      gpsText = `${metres(locationAccuracy)} · weak`;
    } else {
      gpsTone = "ok";
      gpsText = metres(locationAccuracy);
    }
  } else if (locationSource === "cached") {
    gpsTone = locationAccuracy !== null && locationAccuracy > LOW_ACCURACY_METERS ? "warn" : "ok";
    gpsText = locationAccuracy !== null ? `last known ${metres(locationAccuracy)}` : "last known";
  } else if (locationSource === "manual") {
    gpsTone = "off";
    gpsText = "manual place";
  }

  const absolute = sensorHealth?.absolute ?? false;
  const compassAccuracy = sensorHealth?.accuracy ?? null;
  let compassTone: Tone = "off";
  let compassText = "starting…";
  if (sensorMode === "sensor") {
    if (compassAccuracy !== null && compassAccuracy < 0) {
      compassTone = "warn";
      compassText = "not calibrated";
    } else if (compassAccuracy !== null && compassAccuracy > 30) {
      compassTone = "warn";
      compassText = `±${Math.round(compassAccuracy)}° · unreliable`;
    } else if (compassAccuracy !== null) {
      compassTone = "ok";
      compassText = `±${Math.round(compassAccuracy)}°`;
    } else {
      compassTone = "ok";
      compassText = "live";
    }
  } else if (sensorMode === "drag") {
    compassTone = "warn";
    compassText = "none, drag";
  }

  let absTone: Tone = "off";
  let absText = "…";
  if (sensorMode === "sensor") {
    absTone = absolute ? "ok" : "warn";
    absText = absolute ? "yes" : "no (relative)";
  } else if (sensorMode === "drag") {
    absTone = "warn";
    absText = "no";
  }

  const handleSensorModeChange = (mode: SensorMode) => {
    setSensorMode(mode);
    if (mode !== "sensor") setHeading(null);
  };

  return (
    <main className="tracker" data-night={isActive && nightMode ? "true" : "false"}>
      {isActive ? (
        <>
          <div className="stage">
            <video
              ref={videoRef}
              className="stage-video"
              data-hidden={cameraOn ? "false" : "true"}
              playsInline
              muted
              autoPlay
              aria-hidden="true"
            />
            {cameraOn ? null : <div className="stage-fallback" aria-hidden="true" />}
            <ArCanvas
              sun={sun}
              moon={moon}
              samples={samples}
              markers={pathMarkers}
              night={nightMode}
              hfov={hfov}
              vfov={vfov}
              calibration={calibration}
              declination={declination}
              insets={insets}
              sampling={compassOpen}
              onSensorModeChange={handleSensorModeChange}
              onHeading={setHeading}
              onSensorHealth={setSensorHealth}
              onCompassSample={handleCompassSample}
            />
          </div>

          <div className="top-strip" ref={topRef}>
            <div className="top-row">
              <div className="brand-chip">
                <svg className="brand-mark small" viewBox="0 0 32 32" aria-hidden="true">
                  <circle cx="16" cy="16" r="14.6" fill="rgba(6,10,16,0.55)" stroke="rgba(255,255,255,0.28)" strokeWidth="1.1" />
                  <circle cx="12.6" cy="16.8" r="4.8" fill="currentColor" />
                  <path d="M5.6 18.6 H26.4" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.3" />
                  <circle cx="21.4" cy="11.1" r="2.9" fill="currentColor" />
                </svg>
                <span>Sunline</span>
              </div>
              <div className="top-actions">
                <span
                  className="calc-badge"
                  title="Sun and Moon positions are calculated from the astronomy engine for this time and place. The camera does not detect them in the picture."
                >
                  Calculated
                </span>
                <button
                  type="button"
                  className="help-btn"
                  onClick={() => setCompassOpen(true)}
                  aria-label="Compass check: figure of eight calibration"
                  title="Compass check"
                >
                  <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M15.4 8.6l-2 4.8-4.8 2 2-4.8z" />
                  </svg>
                </button>
                <button type="button" className="help-btn" onClick={() => setHelpOpen(true)} aria-label="How this screen works" title="How this screen works">
                  <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M9.5 9.4a2.6 2.6 0 1 1 3.8 2.3c-.8.5-1.3 1.1-1.3 2.1" />
                    <circle cx="12" cy="17.1" r="0.9" fill="currentColor" stroke="none" />
                  </svg>
                </button>
              </div>
            </div>
            <div className="sensor-strip" role="status" aria-label="Sensor status" title={`Place ${location.latitude.toFixed(2)}°, ${location.longitude.toFixed(2)}° · altitude ${Math.round(observerElevation(location))} m`}>
              <span className={`sensor-chip is-${camTone}`}>
                <em>Camera</em>
                <b>{camText}</b>
              </span>
              <span className={`sensor-chip is-${gpsTone}`}>
                <em>GPS</em>
                <b>{gpsText}</b>
              </span>
              <span className={`sensor-chip is-${compassTone}`}>
                <em>Compass</em>
                <b>{compassText}</b>
              </span>
              <span className={`sensor-chip is-${absTone}`}>
                <em>Absolute orient.</em>
                <b>{absText}</b>
              </span>
              <span className="sensor-chip is-plain">
                <em>Declination</em>
                <b>{formatDeclination(declination)}</b>
              </span>
            </div>
          </div>

          {hintVisible ? (
            <div className="gesture-hint" style={{ bottom: dockHeight + 14 }}>
              Drag the sky to pan and tilt
            </div>
          ) : null}

          <BottomDock
            dockRef={dockRef}
            nightMode={nightMode}
            onToggleNight={() => setNightMode((value) => !value)}
            clockText={clockText}
            dayLabel={dayLabel}
            live={live}
            selected={selectedDate}
            sun={sun}
            moon={moon}
            sunEvents={sunEvents}
            moonEvents={moonEvents}
            minutes={displayedMinutes}
            dateValue={displayedDate}
            onScrub={handleScrub}
            onDateChange={handleDateChange}
            onNow={handleNow}
            timeline={timeline}
            nextSolarNoon={nextSolarNoon}
            onStep={handleStep}
            onJump={handleJump}
            onOpenCompass={() => setCompassOpen(true)}
            hfov={hfov}
            vfov={vfov}
            onFov={setHfov}
            calibration={calibration}
            onCalibration={setCalibration}
            onResetCalibration={() => setCalibration(0)}
            location={location}
            locationSource={locationSource}
            locationAccuracy={locationAccuracy}
            heading={heading}
            declination={declination}
            onManualLocation={handleManualLocation}
            onLocate={handleLocate}
          />

          <CompassCheck
            open={compassOpen}
            hasCompass={sensorMode === "sensor"}
            absolute={absolute}
            sensorAccuracy={compassAccuracy}
            state={checkState}
            onClose={() => setCompassOpen(false)}
            onRestart={restartCompassCheck}
          />
          <CameraHelp open={helpOpen} onClose={() => setHelpOpen(false)} onOpenCompass={() => setCompassOpen(true)} />
        </>
      ) : (
        <LaunchOverlay
          phase={launchPhase}
          note={startNote}
          defaultLocation={DEFAULT_LOCATION}
          onStart={handleStart}
          onFallbackLocation={handleFallbackLocation}
        />
      )}
    </main>
  );
}
