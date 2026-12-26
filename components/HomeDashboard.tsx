"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  alphaFromCompassHeading,
  cardinal16,
  clamp,
  dayKey,
  formatClock,
  formatDeclination,
  formatDegrees,
  formatLocalDateTime,
  formatSignedDegrees,
  formatUtcDateTime,
  formatUtcOffset,
  getDeclination,
  getMoonDetails,
  getSunDetails,
  instantFromLocalDay,
  magneticToTrueHeading,
  minutesOfDay,
  observerElevation,
  orientationToView,
  parseDayKey,
  sampleDayTrajectory,
  standardPressure,
  startOfLocalDay,
  type GeoPoint,
} from "@/lib/astro";
import { getDayTimeline, timelineClock, timelineRange } from "@/lib/day";
import {
  CALIBRATION_MAX,
  CALIBRATION_MIN,
  DEFAULT_LOCATION,
  ELEVATION_MAX,
  ELEVATION_MIN,
  FOV_DEFAULT,
  FOV_MAX,
  FOV_MIN,
  LOW_ACCURACY_METERS,
  STORAGE_KEYS,
  TIME_MAX,
  TIME_MIN,
  formatAccuracy,
  isGeoPoint,
  isValidElevation,
  type LocationSource,
} from "@/lib/config";
import DayTimeline from "./DayTimeline";
import MoonGlyph from "./MoonGlyph";
import SkyBackdrop from "./SkyBackdrop";

type Props = {
  /** Open the Sun & Moon camera (one tap from Home). */
  onOpenCamera: () => void;
};

type LocationState = { point: GeoPoint; source: LocationSource; accuracy: number | null };

const LONG_DATE = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

const SOURCE_LABEL: Record<LocationSource, string> = {
  gps: "GPS",
  cached: "Saved",
  manual: "Manual",
  default: "Default",
};

function chevronStyle(open: boolean): CSSProperties {
  return { transform: open ? "rotate(180deg)" : "none" };
}

function rangeFill(value: number, min: number, max: number): CSSProperties {
  return { "--fill": `${clamp(((value - min) / (max - min)) * 100, 0, 100)}%` } as CSSProperties;
}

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
    const point: GeoPoint = {
      latitude: parsed.latitude,
      longitude: parsed.longitude,
      elevation: observerElevation(parsed),
    };
    const source: LocationSource = isLocationSource(record.source)
      ? record.source
      : accuracy !== null
        ? "gps"
        : "manual";
    return { point, source, accuracy };
  } catch {
    return null;
  }
}

function writeStoredLocation(state: LocationState): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEYS.location,
      JSON.stringify({
        latitude: state.point.latitude,
        longitude: state.point.longitude,
        elevation: observerElevation(state.point),
        accuracy: state.accuracy,
        source: state.source,
      }),
    );
  } catch {
    /* storage can be blocked (private mode) — the app still works */
  }
}

function getGpsOnce(timeoutMs = 9000): Promise<{ point: GeoPoint; accuracy: number | null } | null> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      resolve(null);
      return;
    }
    let settled = false;
    let timer = 0;
    const finish = (result: { point: GeoPoint; accuracy: number | null } | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(result);
    };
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

function SunGlyph({ size = 22 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4.2" fill="currentColor" stroke="none" />
      <path d="M12 2.6v2.4M12 19v2.4M2.6 12H5M19 12h2.4M5.3 5.3 7 7M17 17l1.7 1.7M18.7 5.3 17 7M7 17l-1.7 1.7" />
    </svg>
  );
}

function BrandMark() {
  return (
    <svg className="brand-mark small" viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="14.6" fill="rgba(6,10,16,0.55)" stroke="rgba(255,255,255,0.28)" strokeWidth="1.1" />
      <circle cx="12.6" cy="16.8" r="4.8" fill="currentColor" />
      <path d="M5.6 18.6 H26.4" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.3" />
      <circle cx="21.4" cy="11.1" r="2.9" fill="currentColor" />
    </svg>
  );
}

function CameraGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 8.5h3l1.4-2h8.2l1.4 2h3v10h-17z" />
      <circle cx="12" cy="13.4" r="3.2" />
    </svg>
  );
}

export default function HomeDashboard({ onOpenCamera }: Props) {
  /* ---------- Time ---------- */
  const [live, setLive] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [minutes, setMinutes] = useState(() => minutesOfDay(new Date()));

  /* ---------- Settings (shared with the camera through localStorage) ---------- */
  const [nightMode, setNightMode] = useState(false);
  const [calibration, setCalibrationState] = useState(0);
  const [hfov, setHfov] = useState(FOV_DEFAULT); // preserved for the camera; not shown here
  const [settingsReady, setSettingsReady] = useState(false);

  /* ---------- Location ---------- */
  const [locationState, setLocationState] = useState<LocationState>({
    point: DEFAULT_LOCATION,
    source: "default",
    accuracy: null,
  });

  /* ---------- Technical section ---------- */
  const [techOpen, setTechOpen] = useState(false);
  const techOpenRef = useRef(false);
  const [compass, setCompass] = useState<number | null>(null);
  const [latText, setLatText] = useState(String(DEFAULT_LOCATION.latitude.toFixed(4)));
  const [lonText, setLonText] = useState(String(DEFAULT_LOCATION.longitude.toFixed(4)));
  const [altText, setAltText] = useState("0");
  const [locMessage, setLocMessage] = useState<string | null>(null);
  const [locBusy, setLocBusy] = useState(false);

  /* ---------- Load saved settings and location ---------- */
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEYS.settings);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          const saved = parsed as Record<string, unknown>;
          if (typeof saved.nightMode === "boolean") setNightMode(saved.nightMode);
          if (typeof saved.hfov === "number" && Number.isFinite(saved.hfov)) setHfov(clamp(saved.hfov, FOV_MIN, FOV_MAX));
          if (typeof saved.calibration === "number" && Number.isFinite(saved.calibration)) {
            setCalibrationState(clamp(saved.calibration, CALIBRATION_MIN, CALIBRATION_MAX));
          }
        }
      }
    } catch {
      /* ignore unreadable storage */
    }
    setSettingsReady(true);
    const stored = readStoredLocation();
    if (stored) setLocationState(stored);
  }, []);

  /* ---------- Persist settings (same key and shape as the camera) ---------- */
  useEffect(() => {
    if (!settingsReady) return;
    try {
      window.localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify({ nightMode, hfov, calibration }));
    } catch {
      /* storage can be blocked */
    }
  }, [settingsReady, nightMode, hfov, calibration]);

  const location = locationState.point;
  const elevation = observerElevation(location);

  // Keep the location fields in sync when the place changes from GPS or the editor.
  useEffect(() => {
    setLatText(location.latitude.toFixed(4));
    setLonText(location.longitude.toFixed(4));
    setAltText(String(Math.round(observerElevation(location))));
  }, [location]);

  /* ---------- Live clock ---------- */
  useEffect(() => {
    if (!live) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [live]);

  const selectedDate = useMemo(() => {
    if (live) return new Date(nowMs);
    const today = startOfLocalDay(new Date(nowMs));
    return instantFromLocalDay(today, clamp(minutes, TIME_MIN, TIME_MAX));
  }, [live, nowMs, minutes]);

  /* ---------- Astronomy (local, no network) ---------- */
  const selectedDayKey = dayKey(selectedDate);
  const dayInfo = useMemo(() => {
    const day = parseDayKey(selectedDayKey) ?? startOfLocalDay(new Date());
    return {
      samples: sampleDayTrajectory(day, location, 10),
      timeline: getDayTimeline(day, location),
    };
  }, [selectedDayKey, location]);

  const sun = useMemo(() => getSunDetails(selectedDate, location), [selectedDate, location]);
  const moon = useMemo(() => getMoonDetails(selectedDate, location), [selectedDate, location]);
  const nowMinuteMs = useMemo(() => Math.floor(nowMs / 60_000) * 60_000, [nowMs]);
  const declination = useMemo(() => getDeclination(new Date(nowMinuteMs), location), [nowMinuteMs, location]);
  const pressure = standardPressure(elevation);
  const trueHeading = compass !== null ? magneticToTrueHeading(compass, declination) : null;

  /* ---------- Compass (only while the technical section is open) ---------- */
  useEffect(() => {
    techOpenRef.current = techOpen;
    if (!techOpen) setCompass(null);
  }, [techOpen]);

  useEffect(() => {
    let gotAbsolute = false;
    let last = 0;
    const handle = (event: DeviceOrientationEvent) => {
      if (!techOpenRef.current) return;
      if (event.alpha == null) return;
      const gamma = typeof event.gamma === "number" ? event.gamma : 0;
      const beta = typeof event.beta === "number" ? event.beta : 90;
      const webkit = (event as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading;
      let alpha = event.alpha;
      if (typeof webkit === "number" && Number.isFinite(webkit) && webkit >= 0) {
        alpha = alphaFromCompassHeading(webkit);
      }
      const reading = orientationToView(alpha, beta, gamma);
      const now = performance.now();
      if (now - last < 250) return;
      last = now;
      setCompass(reading.heading);
    };
    const onAbsolute = (event: Event) => {
      handle(event as DeviceOrientationEvent);
      gotAbsolute = true;
    };
    const onRelative = (event: Event) => {
      if (gotAbsolute) return;
      handle(event as DeviceOrientationEvent);
    };
    window.addEventListener("deviceorientationabsolute", onAbsolute);
    window.addEventListener("deviceorientation", onRelative);
    return () => {
      window.removeEventListener("deviceorientationabsolute", onAbsolute);
      window.removeEventListener("deviceorientation", onRelative);
    };
  }, []);

  /* ---------- Handlers ---------- */
  const commitLocation = useCallback((point: GeoPoint, source: LocationSource, accuracy: number | null) => {
    const next: LocationState = { point, source, accuracy };
    setLocationState(next);
    writeStoredLocation(next);
  }, []);

  const handleScrub = useCallback((value: number) => {
    setLive(false);
    setMinutes(clamp(Math.round(value), TIME_MIN, TIME_MAX));
  }, []);

  const handleNow = useCallback(() => {
    const now = new Date();
    setNowMs(now.getTime());
    setMinutes(minutesOfDay(now));
    setLive(true);
  }, []);

  const setCalibration = (value: number) => setCalibrationState(clamp(value, CALIBRATION_MIN, CALIBRATION_MAX));

  const applyManualLocation = () => {
    const latitude = Number(latText.trim().replace(",", "."));
    const longitude = Number(lonText.trim().replace(",", "."));
    const altitude = altText.trim() ? Number(altText.trim().replace(",", ".")) : 0;
    if (!isGeoPoint({ latitude, longitude })) {
      setLocMessage("Use latitude −90…90 and longitude −180…180.");
      return;
    }
    if (!isValidElevation(altitude)) {
      setLocMessage(`Altitude must be between ${ELEVATION_MIN} and ${ELEVATION_MAX} m.`);
      return;
    }
    commitLocation({ latitude, longitude, elevation: altitude }, "manual", null);
    setLocMessage("Location set. All values now use these coordinates.");
  };

  const locate = async () => {
    setLocBusy(true);
    setLocMessage("Finding GPS position…");
    const result = await getGpsOnce(9000);
    setLocBusy(false);
    if (result) {
      commitLocation(result.point, "gps", result.accuracy);
      setLocMessage("GPS position updated.");
    } else {
      setLocMessage("GPS did not respond. Check location permission, or type the coordinates.");
    }
  };

  /* ---------- Display ---------- */
  const clock = formatClock(selectedDate);
  const seconds = String(selectedDate.getSeconds()).padStart(2, "0");
  const dateLabel = LONG_DATE.format(selectedDate);
  const lowAccuracy = locationState.accuracy !== null && locationState.accuracy > LOW_ACCURACY_METERS;
  const accuracyText =
    locationState.accuracy !== null
      ? `GPS ${formatAccuracy(locationState.accuracy)}`
      : locationState.source === "manual"
        ? "manual coordinates"
        : locationState.source === "default"
          ? "default location"
          : "saved coordinates";
  const locationTitle = `${SOURCE_LABEL[locationState.source]} · ${coordinateLabel(location)} · altitude ${Math.round(elevation)} m${
    locationState.accuracy !== null ? ` · accuracy ±${locationState.accuracy.toFixed(1)} m` : ""
  }`;
  const timeline = dayInfo.timeline;

  return (
    <div className="home" data-night={nightMode ? "true" : "false"}>
      <div className="home-sky">
        <SkyBackdrop
          sunAzimuth={sun.azimuth}
          sunAltitude={sun.altitude}
          moonAzimuth={moon.azimuth}
          moonAltitude={moon.altitude}
          moonIllumination={moon.illumination}
          moonWaxing={moon.waxing}
          latitude={location.latitude}
          samples={dayInfo.samples}
          night={nightMode}
        />
      </div>

      <div className="home-scroll">
        <header className="home-top">
          <div className="home-brand">
            <BrandMark />
            <span className="home-brand-name">SUNLINE</span>
          </div>
          <div className="home-actions">
            <button type="button" className="h-pill" onClick={onOpenCamera}>
              <CameraGlyph />
              <span>Camera</span>
            </button>
            <button
              type="button"
              className={nightMode ? "h-pill h-pill-night is-on" : "h-pill h-pill-night"}
              aria-pressed={nightMode}
              onClick={() => setNightMode((value) => !value)}
            >
              <i className="night-dot" aria-hidden="true" />
              <span>Red Night</span>
            </button>
          </div>
        </header>

        <button
          type="button"
          className={lowAccuracy ? "home-loc is-warn" : "home-loc"}
          title={`${locationTitle} — open technical details to change it`}
          onClick={() => setTechOpen(true)}
        >
          <i className="chip-dot" aria-hidden="true" />
          <span className="home-loc-source">{SOURCE_LABEL[locationState.source]}</span>
          <span className="home-loc-coords">{coordinateLabel(location)}</span>
          <span className="home-loc-alt">alt {Math.round(elevation)} m</span>
        </button>

        <section className="home-hero" aria-label="Live time">
          <div className="hero-clock">
            <span className="hero-time">{clock}</span>
            {live ? (
              <span className="hero-seconds" aria-hidden="true">
                {seconds}
              </span>
            ) : null}
          </div>
          <div className="hero-meta">
            <span className="hero-date">{dateLabel}</span>
            <span className={live ? "live-pill is-live" : "live-pill is-plan"}>
              <i className="live-dot" aria-hidden="true" />
              {live ? "Live" : "Planning"}
            </span>
            {!live ? (
              <button type="button" className="hero-now" onClick={handleNow}>
                Back to now
              </button>
            ) : null}
          </div>
        </section>

        <section className="home-bodies" aria-label="Sun and Moon right now">
          <article className="body-card body-sun">
            <div className="body-card-head">
              <span className="body-icon is-sun" aria-hidden="true">
                <SunGlyph />
              </span>
              <span className="body-name">Sun</span>
            </div>
            <div className="body-alt">{formatSignedDegrees(sun.altitude)}</div>
            <div className="body-sub">
              <b>{cardinal16(sun.azimuth)}</b> · {formatDegrees(sun.azimuth)} azimuth
            </div>
          </article>

          <article className="body-card body-moon">
            <div className="body-card-head">
              <span className="body-icon is-moon" aria-hidden="true">
                <MoonGlyph illumination={moon.illumination} waxing={moon.waxing} size={21} />
              </span>
              <span className="body-name">Moon</span>
            </div>
            <div className="body-alt">{formatSignedDegrees(moon.altitude)}</div>
            <div className="body-sub">
              <b>{cardinal16(moon.azimuth)}</b> · {formatDegrees(moon.azimuth)} azimuth
            </div>
            <div className="body-phase">
              <span className="body-illum">{Math.round(moon.illumination * 100)}%</span> {moon.name}
            </div>
          </article>
        </section>

        <section className="panel" aria-label="Key numbers for the day">
          <div className="panel-group">
            <h2 className="panel-title">
              <i className="dot-gold" aria-hidden="true" /> Sun
            </h2>
            <dl className="stats">
              <div className="stat">
                <dt>Azimuth</dt>
                <dd>
                  {formatDegrees(sun.azimuth)} <span>{cardinal16(sun.azimuth)}</span>
                </dd>
              </div>
              <div className="stat">
                <dt>Altitude</dt>
                <dd>{formatSignedDegrees(sun.altitude)}</dd>
              </div>
              <div className="stat">
                <dt>Sunrise</dt>
                <dd>{timelineClock(timeline.sunrise)}</dd>
              </div>
              <div className="stat">
                <dt>Sunset</dt>
                <dd>{timelineClock(timeline.sunset)}</dd>
              </div>
            </dl>
          </div>

          <div className="panel-group">
            <h2 className="panel-title">
              <i className="dot-silver" aria-hidden="true" /> Moon
            </h2>
            <dl className="stats">
              <div className="stat">
                <dt>Azimuth</dt>
                <dd>
                  {formatDegrees(moon.azimuth)} <span>{cardinal16(moon.azimuth)}</span>
                </dd>
              </div>
              <div className="stat">
                <dt>Altitude</dt>
                <dd>{formatSignedDegrees(moon.altitude)}</dd>
              </div>
              <div className="stat">
                <dt>Illumination</dt>
                <dd>
                  {Math.round(moon.illumination * 100)}% <span>{moon.name}</span>
                </dd>
              </div>
              <div className="stat">
                <dt>Moonrise</dt>
                <dd>{timelineClock(timeline.moonrise)}</dd>
              </div>
              <div className="stat">
                <dt>Moonset</dt>
                <dd>{timelineClock(timeline.moonset)}</dd>
              </div>
            </dl>
          </div>

          <div className="panel-group">
            <h2 className="panel-title">
              <i className="dot-gold" aria-hidden="true" /> Light
            </h2>
            <dl className="stats">
              <div className="stat stat-wide">
                <dt>Golden hour</dt>
                <dd>
                  {timelineRange(timeline.goldenMorning)}
                  {timeline.goldenEvening ? ` · ${timelineRange(timeline.goldenEvening)}` : ""}
                </dd>
              </div>
              <div className="stat stat-wide">
                <dt>Blue hour</dt>
                <dd>
                  {timelineRange(timeline.blueMorning)}
                  {timeline.blueEvening ? ` · ${timelineRange(timeline.blueEvening)}` : ""}
                </dd>
              </div>
            </dl>
          </div>
        </section>

        <DayTimeline timeline={timeline} selected={selectedDate} live={live} onScrub={handleScrub} onNow={handleNow} />

        <details
          className="tech"
          open={techOpen}
          onToggle={(event) => setTechOpen(event.currentTarget.open)}
        >
          <summary className="tech-summary">
            <span className="tech-summary-main">Technical details</span>
            <span className="tech-summary-hint">Calibration · Location · GPS</span>
            <svg className="tech-chev" style={chevronStyle(techOpen)} viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3.2 6.2 8 11l4.8-4.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </summary>

          <div className="tech-body">
            <div className="tech-row">
              <span className="tech-label">Heading</span>
              <span className="tech-value">
                {compass !== null && trueHeading !== null ? (
                  <>
                    mag <b>{formatDegrees(compass)}</b> · decl <b>{formatDeclination(declination)}</b> · true{" "}
                    <b>{formatDegrees(trueHeading)}</b>
                  </>
                ) : (
                  <>
                    decl <b>{formatDeclination(declination)}</b> · no compass input
                  </>
                )}
              </span>
            </div>

            <div className="tech-block">
              <div className="tech-field-head">
                <label htmlFor="home-calibration" className="tech-label">
                  Fine correction on top of true north
                </label>
                <output className="tech-output" htmlFor="home-calibration">
                  {formatSignedDegrees(calibration)}
                </output>
              </div>
              <input
                id="home-calibration"
                type="range"
                className="h-range"
                min={CALIBRATION_MIN}
                max={CALIBRATION_MAX}
                step={0.5}
                value={calibration}
                onChange={(event) => setCalibration(Number(event.target.value))}
                style={rangeFill(calibration, CALIBRATION_MIN, CALIBRATION_MAX)}
                aria-valuetext={formatSignedDegrees(calibration)}
              />
              <p className="tech-hint">
                Heading plus declination already gives true north. Keep 0° unless the camera overlay sits to one side.
                {calibration !== 0 ? (
                  <>
                    {" "}
                    <button type="button" className="tech-reset" onClick={() => setCalibration(0)}>
                      Reset to 0°
                    </button>
                  </>
                ) : null}
              </p>
            </div>

            <div className="tech-block">
              <div className="tech-field-head">
                <span className="tech-label">Location</span>
                <span className="tech-source">{SOURCE_LABEL[locationState.source]}</span>
              </div>
              <div className="tech-loc">
                <label>
                  <span>Lat</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    spellCheck={false}
                    value={latText}
                    onChange={(event) => setLatText(event.target.value)}
                  />
                </label>
                <label>
                  <span>Lon</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    spellCheck={false}
                    value={lonText}
                    onChange={(event) => setLonText(event.target.value)}
                  />
                </label>
                <label>
                  <span>Alt m</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="0"
                    value={altText}
                    onChange={(event) => setAltText(event.target.value)}
                  />
                </label>
              </div>
              <div className="tech-actions">
                <button type="button" className="h-btn is-primary" onClick={applyManualLocation}>
                  Set
                </button>
                <button type="button" className="h-btn" onClick={locate} disabled={locBusy}>
                  {locBusy ? "Locating…" : "Use GPS"}
                </button>
                {locMessage ? (
                  <span className="tech-msg" role="status">
                    {locMessage}
                  </span>
                ) : null}
              </div>
            </div>

            <dl className="tech-grid">
              <div>
                <dt>Selected instant</dt>
                <dd>{formatLocalDateTime(selectedDate, true)}</dd>
              </div>
              <div>
                <dt>UTC</dt>
                <dd>{formatUtcDateTime(selectedDate, true)}</dd>
              </div>
              <div>
                <dt>Time zone</dt>
                <dd>{formatUtcOffset(selectedDate)}</dd>
              </div>
              <div>
                <dt>Magnetic declination</dt>
                <dd>{formatDeclination(declination, 2)}</dd>
              </div>
              <div>
                <dt>Air pressure (refraction)</dt>
                <dd>{pressure.toFixed(1)} hPa</dd>
              </div>
              <div>
                <dt>Moon parallax</dt>
                <dd>{moon.corrections.parallax.toFixed(4)}°</dd>
              </div>
              <div>
                <dt>Moon distance</dt>
                <dd>{Math.round(moon.distance).toLocaleString("en-US")} km</dd>
              </div>
              <div>
                <dt>Position accuracy</dt>
                <dd>{locationState.accuracy !== null ? `±${locationState.accuracy.toFixed(1)} m` : "—"}</dd>
              </div>
            </dl>
            <p className="tech-hint tech-accuracy">{accuracyText}</p>

            <a className="h-verify" href="/debug">
              Verify numbers: raw SunCalc vs corrected →
            </a>
          </div>
        </details>

        <p className="home-foot">
          Ephemeris: astronomy-engine · Geomagnetism: WMM2025 · All calculations run on this device · Offline ready
        </p>
      </div>
    </div>
  );
}
