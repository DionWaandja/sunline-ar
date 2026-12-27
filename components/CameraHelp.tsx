"use client";

import { useEffect, useRef } from "react";

type Props = {
  open: boolean;
  onClose: () => void;
  onOpenCompass: () => void;
};

/**
 * Camera help sheet — explains what is calculated, what the phone sensors do,
 * and what the camera picture is (and is not).
 */
export default function CameraHelp({ open, onClose, onOpenCompass }: Props) {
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

  return (
    <div className="sheet-layer" role="dialog" aria-modal="true" aria-labelledby="camera-help-title">
      <button type="button" className="sheet-backdrop" aria-label="Close help" tabIndex={-1} onClick={onClose} />
      <div className="sheet sheet-wide">
        <div className="sheet-head">
          <h2 id="camera-help-title">How this screen works</h2>
          <button ref={closeRef} type="button" className="sheet-close" onClick={onClose} aria-label="Close help">
            <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
              <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <section className="sheet-section">
          <h3>Calculated positions</h3>
          <p>
            The Sun and Moon icons, their paths, the rise and set times and every number are calculated from the astronomy engine
            for the selected time and place. They are predicted, not seen by the camera. The app does not detect the Sun or Moon in
            the video, and it never draws a box or circle around anything in the picture.
          </p>
        </section>

        <section className="sheet-section">
          <h3>Phone alignment</h3>
          <p>
            The compass and tilt sensors point the view. Compass heading plus the magnetic declination gives true north. The fine
            correction slider adds a small offset on top of true north if the overlay sits to one side of the real Sun or Moon.
            With a compass, only the phone movement turns or tilts the view: a swipe never moves the Sun or Moon. Without a
            compass, drag the sky to pan and tilt.
          </p>
        </section>

        <section className="sheet-section">
          <h3>The picture</h3>
          <p>
            Live video from the rear camera sits behind a transparent drawing layer. The sky items are painted at their calculated
            place in the frame for the field of view you set, so they line up with the real sky when the phone is held steady.
          </p>
        </section>

        <section className="sheet-section">
          <h3>Golden and blue hour</h3>
          <p>
            Golden hour is when the Sun sits between −4° and +6° altitude. Blue hour is −6° to −4°. Both are drawn as thicker bands
            on the Sun path, and their start and end times are listed in the readout for this day.
          </p>
        </section>

        <div className="sheet-actions">
          <button
            type="button"
            className="btn-sheet-ghost"
            onClick={() => {
              onClose();
              onOpenCompass();
            }}
          >
            Open compass check
          </button>
          <button type="button" className="btn-sheet-primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
