"use client";

import { useState, type FormEvent } from "react";
import { isValidLatitude, isValidLongitude, type GeoPoint } from "@/lib/astro";
import { ELEVATION_MAX, ELEVATION_MIN, isValidElevation } from "@/lib/config";

export type LaunchPhase = "idle" | "starting" | "need-location";

type Props = {
  phase: LaunchPhase;
  note: string;
  defaultLocation: GeoPoint;
  /** Start with optional manual coordinates (null = use GPS / cache / default). */
  onStart: (manual: GeoPoint | null) => void;
  /** Resolve a missing location: a manual point, or null to continue with the default. */
  onFallbackLocation: (point: GeoPoint | null) => void;
};

function parseCoords(
  latText: string,
  lonText: string,
  altText: string,
): { point: GeoPoint | null; error: string | null } {
  const latTrim = latText.trim().replace(",", ".");
  const lonTrim = lonText.trim().replace(",", ".");
  const altTrim = altText.trim().replace(",", ".");
  if (!latTrim && !lonTrim) return { point: null, error: null };
  if (!latTrim || !lonTrim) return { point: null, error: "Enter both latitude and longitude." };
  const latitude = Number(latTrim);
  const longitude = Number(lonTrim);
  const elevation = altTrim ? Number(altTrim) : 0;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { point: null, error: "Coordinates must be numbers, for example 35.012 and 33.045." };
  }
  if (!isValidLatitude(latitude)) return { point: null, error: "Latitude must be between −90 and 90." };
  if (!isValidLongitude(longitude)) return { point: null, error: "Longitude must be between −180 and 180." };
  if (!isValidElevation(elevation)) {
    return { point: null, error: `Altitude must be between ${ELEVATION_MIN} and ${ELEVATION_MAX} m.` };
  }
  return { point: { latitude, longitude, elevation }, error: null };
}

type CoordFieldsProps = {
  idPrefix: string;
  latText: string;
  lonText: string;
  altText: string;
  latPlaceholder: string;
  lonPlaceholder: string;
  onLat: (value: string) => void;
  onLon: (value: string) => void;
  onAlt: (value: string) => void;
};

function CoordFields({
  idPrefix,
  latText,
  lonText,
  altText,
  latPlaceholder,
  lonPlaceholder,
  onLat,
  onLon,
  onAlt,
}: CoordFieldsProps) {
  return (
    <div className="coord-grid">
      <div className="coord-field">
        <label htmlFor={`${idPrefix}-lat`}>Latitude</label>
        <input
          id={`${idPrefix}-lat`}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder={latPlaceholder}
          value={latText}
          onChange={(event) => onLat(event.target.value)}
        />
      </div>
      <div className="coord-field">
        <label htmlFor={`${idPrefix}-lon`}>Longitude</label>
        <input
          id={`${idPrefix}-lon`}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder={lonPlaceholder}
          value={lonText}
          onChange={(event) => onLon(event.target.value)}
        />
      </div>
      <div className="coord-field span-2">
        <label htmlFor={`${idPrefix}-alt`}>Altitude above sea level (m, optional)</label>
        <input
          id={`${idPrefix}-alt`}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="0"
          value={altText}
          onChange={(event) => onAlt(event.target.value)}
        />
      </div>
    </div>
  );
}

export default function LaunchOverlay({ phase, note, defaultLocation, onStart, onFallbackLocation }: Props) {
  const [manualOpen, setManualOpen] = useState(false);
  const [latText, setLatText] = useState("");
  const [lonText, setLonText] = useState("");
  const [altText, setAltText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const busy = phase === "starting";
  const needLocation = phase === "need-location";
  const defaultLat = defaultLocation.latitude.toFixed(2);
  const defaultLon = defaultLocation.longitude.toFixed(2);

  const handleStartClick = () => {
    if (busy) return;
    setError(null);
    const parsed = parseCoords(latText, lonText, altText);
    if (parsed.error) {
      setError(parsed.error);
      return;
    }
    onStart(parsed.point);
  };

  const handleFallbackSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    const parsed = parseCoords(latText, lonText, altText);
    if (!parsed.point) {
      setError(parsed.error ?? "Enter both latitude and longitude, or continue with the default location.");
      return;
    }
    onFallbackLocation(parsed.point);
  };

  const handleFallbackDefault = () => {
    setError(null);
    onFallbackLocation(null);
  };

  return (
    <div className="launch">
      <div className="launch-art" aria-hidden="true">
        <div className="launch-stars" />
        <div className="launch-glow" />
        <div className="launch-sun" />
        <div className="launch-ridge launch-ridge-back" />
        <div className="launch-ridge launch-ridge-mid" />
        <div className="launch-ridge launch-ridge-front" />
      </div>

      <div className="launch-content">
        <header className="launch-brand">
          <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
            <circle cx="16" cy="16" r="14.6" fill="rgba(6,10,16,0.55)" stroke="rgba(255,255,255,0.28)" strokeWidth="1.1" />
            <circle cx="12.6" cy="16.8" r="4.8" fill="#ffc46a" />
            <path d="M5.6 18.6 H26.4" fill="none" stroke="#f5f8fc" strokeLinecap="round" strokeWidth="1.3" />
            <circle cx="21.4" cy="11.1" r="2.9" fill="#e8efff" />
            <circle cx="22.7" cy="10.2" r="2.5" fill="#0a1322" />
          </svg>
          <div className="brand-text">
            <p className="brand-name">Sunline</p>
            <p className="brand-sub">AR Sun &amp; Moon tracker</p>
          </div>
          <span className="brand-tag">Offline ready</span>
        </header>

        <div className="launch-hero">
          <h1>Know when the light clears the ridge.</h1>
          <p>
            Point your phone at the canyon wall and see the real Sun and Moon over the sky. Scrub the day to the exact minute the
            light breaks through.
          </p>
        </div>

        <div className="launch-gap" aria-hidden="true" />

        <div className="launch-actions">
          {needLocation ? (
            <form className="launch-card" onSubmit={handleFallbackSubmit} noValidate>
              <p className="launch-card-title">Location unavailable</p>
              <p className="launch-card-text">
                GPS did not answer and no earlier position is saved. Enter your latitude, longitude and (if you know it) altitude,
                or continue from the default spot ({defaultLat}, {defaultLon}).
              </p>
              <CoordFields
                idPrefix="fallback"
                latText={latText}
                lonText={lonText}
                altText={altText}
                latPlaceholder={defaultLat}
                lonPlaceholder={defaultLon}
                onLat={setLatText}
                onLon={setLonText}
                onAlt={setAltText}
              />
              {error ? (
                <p className="form-error" role="alert">
                  {error}
                </p>
              ) : null}
              <button type="submit" className="btn-start">
                Use these coordinates
              </button>
              <button type="button" className="btn-ghost" onClick={handleFallbackDefault}>
                Continue with default location
              </button>
            </form>
          ) : (
            <>
              <button type="button" className="btn-start" onClick={handleStartClick} disabled={busy}>
                {busy ? (
                  <>
                    <span className="spinner" aria-hidden="true" />
                    Starting…
                  </>
                ) : (
                  <>
                    Start AR Camera
                    <span className="btn-arrow" aria-hidden="true">
                      →
                    </span>
                  </>
                )}
              </button>

              <p className="launch-note" role="status" aria-live="polite">
                {busy
                  ? note || "Asking for camera, location and motion access…"
                  : "Uses your rear camera, location and compass. Everything stays on this device."}
              </p>

              {error ? (
                <p className="form-error" role="alert">
                  {error}
                </p>
              ) : null}

              {manualOpen ? (
                <div className="manual-panel">
                  <p className="manual-title">
                    Manual coordinates <span>optional — overrides GPS</span>
                  </p>
                  <CoordFields
                    idPrefix="manual"
                    latText={latText}
                    lonText={lonText}
                    altText={altText}
                    latPlaceholder="35.000"
                    lonPlaceholder="33.000"
                    onLat={setLatText}
                    onLon={setLonText}
                    onAlt={setAltText}
                  />
                  <button
                    type="button"
                    className="btn-text"
                    onClick={() => {
                      setManualOpen(false);
                      setLatText("");
                      setLonText("");
                      setAltText("");
                      setError(null);
                    }}
                  >
                    Use GPS instead
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn-text"
                  onClick={() => {
                    setManualOpen(true);
                    setError(null);
                  }}
                  disabled={busy}
                >
                  Enter coordinates manually
                </button>
              )}
            </>
          )}
        </div>

        <footer className="launch-foot">No account · No tracking · Offline after the first load</footer>
      </div>
    </div>
  );
}
