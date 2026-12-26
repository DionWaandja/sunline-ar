"use client";

import { useEffect, useRef } from "react";
import type { CompassCheckState } from "@/lib/compass";

type Props = {
  open: boolean;
  /** True when the compass sensor is driving the view. */
  hasCompass: boolean;
  /** True when absolute orientation events arrive (true north reference). */
  absolute: boolean;
  /** Accuracy reported by the phone (degrees), or null when it reports none. -1 = not calibrated. */
  sensorAccuracy: number | null;
  state: CompassCheckState | null;
  onClose: () => void;
  onRestart: () => void;
};

function resultText(state: CompassCheckState): string {
  const result = state.result;
  if (!result) return "";
  const spread = result.spread < 10 ? result.spread.toFixed(1) : String(Math.round(result.spread));
  if (result.grade === "good") return `The compass is steady (about ±${spread}°). The heading should be reliable.`;
  if (result.grade === "fair") return `The compass is a little noisy (±${spread}°). Move away from metal and repeat the check.`;
  return `The compass is unreliable (±${spread}°). Move away from metal, or use the fine correction slider in Calibrate.`;
}

function FigureEight({ active }: { active: boolean }) {
  return (
    <div className={active ? "fig8 is-active" : "fig8"} aria-hidden="true">
      <svg viewBox="0 0 160 64" className="fig8-path">
        <path
          d="M80 32 C 104 4, 152 4, 152 32 C 152 60, 104 60, 80 32 C 56 4, 8 4, 8 32 C 8 60, 56 60, 80 32"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeDasharray="1 6"
        />
      </svg>
      <span className="fig8-dot" />
    </div>
  );
}

/**
 * Compass check sheet: a short figure-of-eight guide, then a plain report of
 * how steady the heading is (or that the sensor is missing or unreliable).
 * The measured spread is a stability figure, not a guaranteed accuracy.
 */
export default function CompassCheck({ open, hasCompass, absolute, sensorAccuracy, state, onClose, onRestart }: Props) {
  const closeRef = useRef<HTMLButtonElement | null>(null);

  // Keyboard: focus the close button on open and close with Escape.
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const phase = state?.phase ?? "idle";
  const progress = state?.progress ?? 0;
  const stale = Boolean(state?.stale) && phase !== "done" && phase !== "idle";
  const done = phase === "done" && Boolean(state?.result);
  const grade = state?.result?.grade ?? null;

  let phaseText = "Get ready…";
  if (phase === "moving") phaseText = "Move the phone in a slow figure of eight, three times.";
  else if (phase === "settling") phaseText = "Good. Now hold the phone still for a moment…";
  else if (done) phaseText = resultText(state as CompassCheckState);

  return (
    <div className="sheet-layer" role="dialog" aria-modal="true" aria-labelledby="compass-title">
      <button type="button" className="sheet-backdrop" aria-label="Close compass check" tabIndex={-1} onClick={onClose} />
      <div className="sheet">
        <div className="sheet-head">
          <h2 id="compass-title">Compass check</h2>
          <button ref={closeRef} type="button" className="sheet-close" onClick={onClose} aria-label="Close compass check">
            <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
              <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {!hasCompass ? (
          <>
            <p className="sheet-lead">No compass is sending data on this device.</p>
            <p className="sheet-text">
              The camera screen still works: drag the sky to pan and tilt. On a phone, allow motion access when the browser asks for
              it, and keep the phone away from magnets and metal cases.
            </p>
            <p className="sheet-note">Absolute orientation: not available.</p>
            <div className="sheet-actions">
              <button type="button" className="btn-sheet-primary" onClick={onClose}>
                Close
              </button>
            </div>
          </>
        ) : (
          <>
            <ol className="sheet-steps">
              <li>Hold the phone in front of you, screen up.</li>
              <li>Move it in a slow figure of eight, three times.</li>
              <li>Hold it still for about one second.</li>
            </ol>

            <FigureEight active={phase === "moving" || phase === "settling"} />

            <div className="check-meter">
              <p
                className={done ? `check-text is-${grade}` : "check-text"}
                role="status"
                aria-live="polite"
              >
                {stale ? "The compass stopped sending data. Allow motion access, or drag the sky to look." : phaseText}
              </p>
              <div
                className="check-bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(progress * 100)}
                aria-label="Figure-of-eight progress"
              >
                <i style={{ width: `${Math.round(progress * 100)}%` }} />
              </div>
            </div>

            {sensorAccuracy !== null && !done ? (
              <p className="sheet-note">
                {sensorAccuracy < 0
                  ? "The phone reports: compass not calibrated yet."
                  : `The phone reports: compass accuracy ±${Math.round(sensorAccuracy)}°.`}
              </p>
            ) : null}
            {!absolute ? (
              <p className="sheet-note is-warn">
                Absolute orientation: no. This device gives a relative heading only, so it can drift away from true north.
              </p>
            ) : null}
            <p className="sheet-note">
              The figures come from the heading samples during the still hold. They show stability, not a guaranteed accuracy.
            </p>

            <div className="sheet-actions">
              <button type="button" className="btn-sheet-ghost" onClick={onRestart}>
                Try again
              </button>
              <button type="button" className="btn-sheet-primary" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
