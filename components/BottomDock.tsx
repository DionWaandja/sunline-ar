"use client";

import { useEffect, useState, type CSSProperties, type RefObject } from "react";
import {
  cardinal16,
  clamp,
  formatDeclination,
  formatDegrees,
  formatEventTime,
  formatSignedDegrees,
  observerElevation,
  type GeoPoint,
  type HeadingReading,
  type HorizontalPosition,
  type MoonInfo,
  type RiseSet,
} from "@/lib/astro";
import {
  CALIBRATION_MAX,
  CALIBRATION_MIN,
  ELEVATION_MAX,
  ELEVATION_MIN,
  FOV_MAX,
  FOV_MIN,
  FOV_PRESETS,
  LOW_ACCURACY_METERS,
  TIME_MAX,
  TIME_MIN,
  formatAccuracy,
  isGeoPoint,
  isValidElevation,
  type LocationSource,
} from "@/lib/config";

export type TunePanel = "calibrate" | "fov" | null;

type Props = {
  dockRef?: RefObject<HTMLElement | null>;
  nightMode: boolean;
  onToggleNight: () => void;

  clockText: string;
  dayLabel: string;
  live: boolean;
  selected: Date;

  sun: HorizontalPosition;
  moon: MoonInfo;
  sunEvents: RiseSet;
  moonEvents: RiseSet;

  minutes: number;
  dateValue: string;
  onScrub: (minutes: number) => void;
  onDateChange: (value: string) => void;
  onNow: () => void;

  hfov: number;
  vfov: number;
  onFov: (hfov: number) => void;

  calibration: number;
  onCalibration: (value: number) => void;
  onResetCalibration: () => void;

  location: GeoPoint;
  locationSource: LocationSource;
  /** GPS accuracy in metres, when the position came from GPS. */
  locationAccuracy: number | null;
  /** Live compass numbers (null without a compass). */
  heading: HeadingReading | null;
  /** Magnetic declination used at the observer, degrees east positive. */
  declination: number;
  onManualLocation: (point: GeoPoint) => void;
  onLocate: () => Promise<GeoPoint | null>;
};

const SOURCE_LABEL: Record<LocationSource, string> = {
  gps: "GPS",
  cached: "Last known",
  manual: "Manual",
  default: "Default",
};

function fillStyle(percent: number): CSSProperties {
  return { "--fill": `${clamp(percent, 0, 100)}%` } as CSSProperties;
}

function Chevron({ up = false }: { up?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" className={up ? "chevron is-up" : "chevron"} aria-hidden="true">
      <path d="M3.2 6.2 8 11l4.8-4.8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function BottomDock({
  dockRef,
  nightMode,
  onToggleNight,
  clockText,
  dayLabel,
  live,
  selected,
  sun,
  moon,
  sunEvents,
  moonEvents,
  minutes,
  dateValue,
  onScrub,
  onDateChange,
  onNow,
  hfov,
  vfov,
  onFov,
  calibration,
  onCalibration,
  onResetCalibration,
  location,
  locationSource,
  locationAccuracy,
  heading,
  declination,
  onManualLocation,
  onLocate,
}: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const [panel, setPanel] = useState<TunePanel>(null);
  const [latText, setLatText] = useState(() => location.latitude.toFixed(4));
  const [lonText, setLonText] = useState(() => location.longitude.toFixed(4));
  const [altText, setAltText] = useState(() => String(Math.round(observerElevation(location))));
  const [locMessage, setLocMessage] = useState<string | null>(null);
  const [locBusy, setLocBusy] = useState(false);

  // Keep the location fields in sync when coordinates change from GPS or the start screen.
  useEffect(() => {
    setLatText(location.latitude.toFixed(4));
    setLonText(location.longitude.toFixed(4));
    setAltText(String(Math.round(observerElevation(location))));
  }, [location]);

  const togglePanel = (next: Exclude<TunePanel, null>) => {
    setPanel((current) => (current === next ? null : next));
    setLocMessage(null);
  };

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
    onManualLocation({ latitude, longitude, elevation: altitude });
    setLocMessage("Location set. All values now use these coordinates.");
  };

  const locate = async () => {
    setLocBusy(true);
    setLocMessage("Finding GPS position…");
    const point = await onLocate();
    setLocBusy(false);
    setLocMessage(point ? "GPS position updated." : "GPS did not respond. Check location permission.");
  };

  const illumPercent = Math.round(moon.illumination * 100);
  const activePreset = FOV_PRESETS.find((preset) => Math.abs(preset.hfov - hfov) < 0.5);
  const fovBadge = activePreset ? activePreset.label : `${Math.round(hfov)}°`;
  const calBadge = `${calibration > 0 ? "+" : "−"}${Math.abs(calibration).toFixed(1)}°`;
  const scrubFill = (clamp(minutes, TIME_MIN, TIME_MAX) / TIME_MAX) * 100;
  const lowAccuracy = locationAccuracy !== null && locationAccuracy > LOW_ACCURACY_METERS;
  const accuracyText =
    locationAccuracy !== null
      ? `GPS ${formatAccuracy(locationAccuracy)}`
      : locationSource === "gps"
        ? "GPS accuracy unknown"
        : locationSource === "manual"
          ? "manual coordinates"
          : locationSource === "default"
            ? "default location"
            : "saved coordinates";

  return (
    <section ref={dockRef} className="dock" data-collapsed={collapsed ? "true" : "false"} aria-label="Sun and Moon controls">
      <div className="dock-inner">
        {collapsed ? (
          <div className="dock-mini">
            <button type="button" className="dock-icon-btn" onClick={() => setCollapsed(false)} aria-label="Show controls" aria-expanded={false}>
              <Chevron up />
            </button>
            <div className="mini-text">
              <span className="mini-clock">{clockText}</span>
              <span className="mini-meta">
                <i className="dot sun" aria-hidden="true" />
                {formatSignedDegrees(sun.altitude)}
                <span className="mini-sep">·</span>
                <i className="dot moon" aria-hidden="true" />
                {illumPercent}% {formatSignedDegrees(moon.altitude)}
                <span className="mini-sep">·</span>
                {dayLabel}
              </span>
            </div>
            <button type="button" className={live ? "btn-now is-live" : "btn-now"} onClick={onNow}>
              Now
            </button>
          </div>
        ) : (
          <>
            <button type="button" className="dock-collapse" onClick={() => setCollapsed(true)} aria-label="Hide controls" aria-expanded>
              <Chevron />
            </button>

            <div className="readout">
              <div className="readout-time">
                <span className="clock">{clockText}</span>
                <div className="time-meta">
                  <span className={live ? "mode-pill is-live" : "mode-pill is-plan"}>{live ? "Live" : "Planning"}</span>
                  <span className="date-text">{dayLabel}</span>
                </div>
              </div>

              <div className="body-tile tile-sun">
                <div className="body-head">
                  <i className="dot sun" aria-hidden="true" />
                  Sun
                </div>
                <div className="body-vals">
                  <span>
                    <em>Az</em> <b>{formatDegrees(sun.azimuth)}</b> <span className="card">{cardinal16(sun.azimuth)}</span>
                  </span>
                  <span>
                    <em>Alt</em> <b>{formatSignedDegrees(sun.altitude)}</b>
                  </span>
                </div>
              </div>

              <div className="body-tile tile-moon">
                <div className="body-head">
                  <i className="dot moon" aria-hidden="true" />
                  Moon
                  <span className="illum" title={`${moon.name}, ${illumPercent}% lit`}>
                    {illumPercent}%
                  </span>
                </div>
                <div className="body-vals">
                  <span>
                    <em>Az</em> <b>{formatDegrees(moon.azimuth)}</b> <span className="card">{cardinal16(moon.azimuth)}</span>
                  </span>
                  <span>
                    <em>Alt</em> <b>{formatSignedDegrees(moon.altitude)}</b>
                  </span>
                </div>
              </div>

              <div className="readout-events" aria-label="Next rise and set times from the selected time, in local time">
                <span className="event" title="Next sunrise (local time)">
                  <i className="arrow" aria-hidden="true">
                    ↑
                  </i>
                  <em>Sunrise</em>
                  <b>{formatEventTime(sunEvents.rise, selected)}</b>
                </span>
                <span className="event" title="Next sunset (local time)">
                  <i className="arrow" aria-hidden="true">
                    ↓
                  </i>
                  <em>Sunset</em>
                  <b>{formatEventTime(sunEvents.set, selected)}</b>
                </span>
                <span className="event" title="Next moonrise (local time)">
                  <i className="arrow" aria-hidden="true">
                    ↑
                  </i>
                  <em>Moonrise</em>
                  <b>{formatEventTime(moonEvents.rise, selected)}</b>
                </span>
                <span className="event" title="Next moonset (local time)">
                  <i className="arrow" aria-hidden="true">
                    ↓
                  </i>
                  <em>Moonset</em>
                  <b>{formatEventTime(moonEvents.set, selected)}</b>
                </span>
              </div>

              <div className="readout-meta">
                <span
                  className="meta-item"
                  title="Compass heading (magnetic), the declination used for this place, and the true heading. The calibrate slider adds a small offset on top of true north."
                >
                  <em>Heading</em>{" "}
                  {heading ? (
                    <>
                      mag <b>{formatDegrees(heading.magnetic)}</b> · decl <b>{formatDeclination(heading.declination)}</b> · true{" "}
                      <b>{formatDegrees(heading.trueHeading)}</b>
                    </>
                  ) : (
                    <>
                      decl <b>{formatDeclination(declination)}</b> · no compass (drag to look)
                    </>
                  )}
                </span>
                <span
                  className={lowAccuracy ? "meta-item is-warn" : "meta-item"}
                  title="Altitude above sea level and position accuracy used for refraction, parallax and the sky position"
                >
                  <em>Position</em> alt <b>{Math.round(observerElevation(location))} m</b> · {accuracyText}
                </span>
              </div>
            </div>

            <div className="time-row">
              <button type="button" className={live ? "btn-now is-live" : "btn-now"} onClick={onNow} aria-pressed={live}>
                {live ? <i className="live-dot" aria-hidden="true" /> : null}
                Now
              </button>
              <label className="date-field">
                <span className="sr-only">Date to plan</span>
                <input
                  type="date"
                  value={dateValue}
                  onChange={(event) => {
                    if (event.target.value) onDateChange(event.target.value);
                  }}
                  aria-label="Date to plan"
                />
              </label>
              <span className="time-row-hint">Scrub to the minute</span>
            </div>

            <div className="scrub">
              <input
                type="range"
                className="range range-scrub"
                min={TIME_MIN}
                max={TIME_MAX}
                step={1}
                value={clamp(minutes, TIME_MIN, TIME_MAX)}
                onChange={(event) => onScrub(Number(event.target.value))}
                style={fillStyle(scrubFill)}
                aria-label="Time of day, 0 to 1439 minutes"
                aria-valuetext={`${clockText} on ${dayLabel}`}
              />
              <div className="scrub-ticks" aria-hidden="true">
                <span>00:00</span>
                <span>06:00</span>
                <span>12:00</span>
                <span>18:00</span>
                <span>24:00</span>
              </div>
            </div>

            {panel === "calibrate" ? (
              <div className="tune-panel" role="group" aria-label="Fine heading correction and location">
                <div className="panel-head">
                  <span>Fine correction on top of true north</span>
                  <output className="panel-value">{formatSignedDegrees(calibration)}</output>
                </div>
                <input
                  type="range"
                  className="range"
                  min={CALIBRATION_MIN}
                  max={CALIBRATION_MAX}
                  step={0.5}
                  value={calibration}
                  onChange={(event) => onCalibration(Number(event.target.value))}
                  style={fillStyle(((calibration - CALIBRATION_MIN) / (CALIBRATION_MAX - CALIBRATION_MIN)) * 100)}
                  aria-label="Fine heading correction on top of true north, minus 30 to plus 30 degrees"
                  aria-valuetext={formatSignedDegrees(calibration)}
                />
                <p className="panel-hint">
                  The compass heading plus the local declination already gives true north. Keep this at 0° unless the overlay sits
                  to one side of the real Sun or Moon. Then slide left or right until they line up.
                  {calibration !== 0 ? (
                    <>
                      {" "}
                      <button type="button" className="link-btn" onClick={onResetCalibration}>
                        Reset to 0°
                      </button>
                    </>
                  ) : null}
                </p>

                <div className="loc-block">
                  <div className="panel-head">
                    <span>Location</span>
                    <span className="panel-small">{SOURCE_LABEL[locationSource]}</span>
                  </div>
                  <div className="loc-row">
                    <div className="coord-field compact">
                      <label htmlFor="dock-lat">Lat</label>
                      <input
                        id="dock-lat"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        spellCheck={false}
                        value={latText}
                        onChange={(event) => setLatText(event.target.value)}
                      />
                    </div>
                    <div className="coord-field compact">
                      <label htmlFor="dock-lon">Lon</label>
                      <input
                        id="dock-lon"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        spellCheck={false}
                        value={lonText}
                        onChange={(event) => setLonText(event.target.value)}
                      />
                    </div>
                    <div className="coord-field compact">
                      <label htmlFor="dock-alt">Alt m</label>
                      <input
                        id="dock-alt"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="0"
                        value={altText}
                        onChange={(event) => setAltText(event.target.value)}
                      />
                    </div>
                  </div>
                  <div className="loc-row loc-actions">
                    <button type="button" className="btn-small" onClick={applyManualLocation}>
                      Set
                    </button>
                    <button type="button" className="btn-small btn-ghost-small" onClick={locate} disabled={locBusy}>
                      {locBusy ? "…" : "Use GPS"}
                    </button>
                    {locMessage ? (
                      <span className="panel-hint loc-msg" role="status">
                        {locMessage}
                      </span>
                    ) : null}
                  </div>
                  <p className="panel-hint">
                    Latitude, longitude and altitude (metres above sea level) drive every calculation: sky position, refraction,
                    the Moon parallax, declination and rise/set times.
                  </p>
                </div>

                <a className="verify-link" href="/debug">
                  Verify numbers: raw SunCalc vs corrected →
                </a>
              </div>
            ) : null}

            {panel === "fov" ? (
              <div className="tune-panel" role="group" aria-label="Field of view">
                <div className="panel-head">
                  <span>Field of view</span>
                  <output className="panel-value">
                    {Math.round(hfov)}° × {Math.round(vfov)}°
                  </output>
                </div>
                <div className="preset-row">
                  {FOV_PRESETS.map((preset) => {
                    const active = Math.abs(hfov - preset.hfov) < 0.5;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        className={active ? "preset-btn is-active" : "preset-btn"}
                        onClick={() => onFov(preset.hfov)}
                        aria-pressed={active}
                      >
                        <b>{preset.label}</b>
                        <span>{preset.hint}</span>
                      </button>
                    );
                  })}
                </div>
                <input
                  type="range"
                  className="range"
                  min={FOV_MIN}
                  max={FOV_MAX}
                  step={1}
                  value={hfov}
                  onChange={(event) => onFov(Number(event.target.value))}
                  style={fillStyle(((hfov - FOV_MIN) / (FOV_MAX - FOV_MIN)) * 100)}
                  aria-label="Horizontal field of view in degrees"
                  aria-valuetext={`${Math.round(hfov)} degrees horizontal, ${Math.round(vfov)} degrees vertical`}
                />
                <p className="panel-hint">Match the overlay to your lens. 1× = 60° × 45°. Drag the sky to pan and tilt.</p>
              </div>
            ) : null}

            <div className="tune-tabs" role="group" aria-label="View options">
              <button
                type="button"
                className={panel === "calibrate" ? "tune-btn is-open" : "tune-btn"}
                aria-expanded={panel === "calibrate"}
                onClick={() => togglePanel("calibrate")}
              >
                <span>Calibrate</span>
                {calibration !== 0 ? <span className="tune-badge">{calBadge}</span> : null}
              </button>
              <button
                type="button"
                className={panel === "fov" ? "tune-btn is-open" : "tune-btn"}
                aria-expanded={panel === "fov"}
                onClick={() => togglePanel("fov")}
              >
                <span>FOV</span>
                <span className="tune-badge">{fovBadge}</span>
              </button>
              <button
                type="button"
                role="switch"
                aria-checked={nightMode}
                className={nightMode ? "tune-btn tune-switch is-on" : "tune-btn tune-switch"}
                onClick={onToggleNight}
              >
                <span className="switch-track" aria-hidden="true">
                  <span className="switch-knob" />
                </span>
                <span>Red Night</span>
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
