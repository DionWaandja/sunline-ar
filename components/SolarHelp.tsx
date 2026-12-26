"use client";

import { useEffect, useRef } from "react";
import { SOLAR_FACTS, SOLAR_ORDER, SOLAR_SOURCE } from "@/lib/solarFacts";

type Props = {
  open: boolean;
  onClose: () => void;
};

function agreementText(id: (typeof SOLAR_ORDER)[number]): string {
  const a = SOLAR_FACTS[id].agreement;
  if (a.diffKm !== undefined) return `${a.diffKm} km`;
  return `${a.diffAu} AU`;
}

/**
 * Help sheet for the Solar System screen: what is calculated from the
 * ephemeris, what is drawn or exaggerated, and what accuracy we can claim.
 */
export default function SolarHelp({ open, onClose }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null);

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
    <div className="solar-sheet" role="dialog" aria-modal="true" aria-labelledby="solar-help-title">
      <div className="solar-sheet-card">
        <header className="solar-sheet-head">
          <div>
            <p className="solar-kicker">Solar System · Help</p>
            <h2 id="solar-help-title">What is calculated, what is exaggerated</h2>
          </div>
          <button ref={closeRef} type="button" className="solar-close" onClick={onClose} aria-label="Close help">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
              <path d="M5.5 5.5l13 13M18.5 5.5l-13 13" />
            </svg>
          </button>
        </header>

        <div className="solar-sheet-body">
          <section>
            <h3>Positions are calculated from a real ephemeris</h3>
            <p>
              The position of every planet, the Moon and Pluto comes from <strong>astronomy-engine 2.1.19</strong> for the instant shown on
              screen. The engine uses a VSOP87 theory for Mercury to Neptune, a numerical integration for Pluto (defined for the years
              1700–2200 only) and a lunar theory for the Moon. Positions are recomputed when you change the date or time.
            </p>
            <p>
              All the maths runs in UTC. Your device clock and time zone only choose which instant that is; the time field shows your local
              time, and the UTC instant is shown next to it.
            </p>
          </section>

          <section>
            <h3>What accuracy we can claim</h3>
            <p>
              The engine does not publish a single accuracy figure, so this screen claims only what was measured. On{" "}
              {SOLAR_FACTS.earth.agreement.date.replace("T", " ").replace("Z", " UTC")} the engine&rsquo;s positions agreed with JPL
              Horizons (DE441) to:
            </p>
            <div className="solar-sheet-table" role="table" aria-label="Agreement with JPL Horizons on 26 December 2026">
              {SOLAR_ORDER.map((id) => (
                <div key={id} role="row" className="solar-sheet-row">
                  <span role="cell">{SOLAR_FACTS[id].name}</span>
                  <span role="cell">{agreementText(id)}</span>
                </div>
              ))}
            </div>
            <p className="solar-sheet-small">
              That is one check date, not a guarantee for every date. The Moon figure is its geocentric position; the others are
              heliocentric (the Sun: geocentric, derived from the Earth–Sun vector). Agreement is loosest for the outer planets.
            </p>
          </section>

          <section>
            <h3>Orbit lines and orbits</h3>
            <p>
              Each orbit line is sampled from the same engine over one orbital period starting at the selected time (the Moon&rsquo;s path
              is drawn around Earth). The plane and tilt are real — Mercury&rsquo;s orbit is tilted about 7°, Mars&rsquo;s about 1.9° — and
              the paths are in the fixed J2000 ecliptic frame, so they keep their orientation while the bodies move along them.
            </p>
          </section>

          <section>
            <h3>Two scales, plainly labelled</h3>
            <ul>
              <li>
                <strong>Readable</strong> — <em>distances and sizes exaggerated</em>. Planet distances are compressed and every body is drawn
                much larger than true scale so that everything stays visible and can be tapped. The planet panel names the exact factor
                in use for the selected body (for example &ldquo;size ×400 true · distance ×1.00 true&rdquo;).
              </li>
              <li>
                <strong>True scale</strong> — 1 AU = 20 units and every radius is the real radius at the same scale. At whole-system size
                the planets are smaller than a pixel, so a thin ring marks where each one is. Zoom in (pinch, scroll, or tap it in the
                list) to see it at its real size.
              </li>
            </ul>
          </section>

          <section>
            <h3>What is drawn or exaggerated</h3>
            <ul>
              <li>The Sun&rsquo;s warm glow is a drawn element, not data.</li>
              <li>
                The asteroid belt is a <strong>representation</strong>: a ring of dots between 2.1 and 3.3 AU. It does not show every
                asteroid, and its density is only illustrative.
              </li>
              <li>Saturn&rsquo;s rings are drawn on the planet&rsquo;s real equatorial plane from a ring texture; they are not a solid disc.</li>
              <li>
                Axial tilts and rotation periods are real values from NASA, and each body turns in the correct direction at the correct
                rate. The starting rotation angle at the reference epoch is arbitrary.
              </li>
              <li>The star field behind the scene is a drawn backdrop; it is not a star catalogue.</li>
              <li>Surface maps are mosaic textures, not photographs taken at the selected moment, and not observations from your place.</li>
            </ul>
            <p>
              <strong>Nothing in this scene is a photograph or an observation.</strong> It is a calculated picture.
            </p>
          </section>

          <section>
            <h3>Controls</h3>
            <ul>
              <li>Drag to rotate around the system; pinch or scroll to zoom; tap a body or pick it from the list to focus it.</li>
              <li>Sun, Earth and Whole system set the camera; the list and the time controls work with a keyboard (Tab, Enter, arrow keys in the list).</li>
              <li>Play runs time forwards or backwards; &minus;1d / +1d step by one day; Now returns to live time, which is shared with Home and Observatory.</li>
            </ul>
          </section>

          <section>
            <h3>Facts, maps and licences</h3>
            <p>
              Physical facts (diameter, mass, mean temperature, moon count, rotation and orbital periods, axial tilt): NASA NSSDC
              Planetary Fact Sheet (metric) and the Sun Fact Sheet, accessed December 2026.
            </p>
            <ul>
              {SOLAR_SOURCE.textures.map((item) => (
                <li key={item.name}>
                  <strong>{item.name}:</strong> {item.credit}.
                </li>
              ))}
            </ul>
            <p className="solar-sheet-small">
              Position engine: astronomy-engine ({SOLAR_SOURCE.engineUrl}). Reference vectors: JPL Horizons, DE441. Full numbers and
              sources live in lib/solarFacts.ts.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
