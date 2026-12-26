"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AU_KM, distanceFactor, formatDec, formatRa, formatDistance, sizeFactor, solarSnapshot, type ScaleMode } from "@/lib/solar";
import { SOLAR_FACTS, SOLAR_ORDER, type SolarBodyId } from "@/lib/solarFacts";
import { pickSharedBody, useSharedFocus } from "@/lib/sharedFocus";
import { nowSharedTime, resolveSelectedDate, setSharedTimeInstant, toggleSharedPlay, useSharedTime } from "@/lib/sharedTime";
import SolarHelp from "./SolarHelp";
import type { SolarSceneStatus, ViewCommand } from "./solar/SolarScene";

/* The 3D scene (and three.js) loads only when this screen opens. */
const SolarScene = dynamic(() => import("./solar/SolarScene"), { ssr: false });

const DAY_MS = 86_400_000;
const LOW_QUALITY_KEY = "sunline.solar.lowQuality.v1";
const HINT_KEY = "sunline.solar.hint.v1";

const TIME_FMT = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const DAY_FMT = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const TZ_FMT = new Intl.DateTimeFormat("en-GB", { timeZoneName: "short" });

const KIND_LABEL: Record<string, string> = {
  star: "Star",
  planet: "Planet",
  moon: "Moon of Earth",
  dwarf: "Dwarf planet",
};

const SUPERSCRIPT: Record<string, string> = {
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
};

function toSuperscript(value: number): string {
  return String(value)
    .split("")
    .map((ch) => SUPERSCRIPT[ch] ?? ch)
    .join("");
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** "YYYY-MM-DDTHH:mm" in local time, for the datetime-local field. */
function toLocalInput(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** Parse a datetime-local value as local time; null when it is not a valid date. */
function fromLocalInput(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]), 0, 0);
  return Number.isFinite(date.getTime()) ? date : null;
}

function formatKm(km: number): string {
  return `${Math.round(km).toLocaleString("en-US")} km`;
}

function formatMass(kg: number): string {
  const exponent = Math.floor(Math.log10(kg));
  const mantissa = kg / Math.pow(10, exponent);
  return `${mantissa.toFixed(2)} × 10${toSuperscript(exponent)} kg`;
}

function formatFactor(factor: number): string {
  if (!Number.isFinite(factor)) return "—";
  if (factor >= 100) return `×${Math.round(factor).toLocaleString("en-US")}`;
  if (factor >= 10) return `×${factor.toFixed(0)}`;
  return `×${factor.toFixed(2)}`;
}

function tempLabel(c: number): string {
  return `${c < 0 ? "−" : ""}${Math.abs(c)} °C`;
}

function rotationLabel(hours: number): string {
  const abs = Math.abs(hours);
  const retro = hours < 0 ? " (retrograde)" : "";
  if (abs >= 48) return `${abs.toFixed(abs >= 100 ? 1 : 1)} h ≈ ${(abs / 24).toFixed(1)} Earth days${retro}`;
  return `${abs.toFixed(abs >= 100 ? 1 : 1)} h${retro}`;
}

function periodLabel(days: number, isMoon: boolean): string {
  if (days >= 365.25) return `${Math.round(days).toLocaleString("en-US")} days ≈ ${(days / 365.25).toFixed(2)} Earth years`;
  return `${days} days${isMoon ? " around Earth" : ""}`;
}

/**
 * Solar System (Stage 4).
 *
 * The positions, orbit paths and numbers come from lib/solar.ts
 * (astronomy-engine) for the instant held in the shared time store. The 3D
 * scene is a calculated picture, not a photograph.
 */
export default function SolarSystem() {
  const sharedTime = useSharedTime();
  const live = sharedTime.live;
  const playDir = sharedTime.play;
  /* The picked body is shared with Home, the Observatory and the Camera. */
  const focus = useSharedFocus();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [selected, setSelected] = useState<SolarBodyId | null>(() => focus.body ?? "sun");
  const [scale, setScale] = useState<ScaleMode>("readable");
  const [lowQuality, setLowQuality] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [status, setStatus] = useState<SolarSceneStatus>({ phase: "loading" });
  const [sceneKey, setSceneKey] = useState(0);
  const [command, setCommand] = useState<{ id: number; kind: ViewCommand } | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  /* ---------- Live clock while in live mode ---------- */
  useEffect(() => {
    if (!live) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [live]);

  /* ---------- Saved preferences, reduced motion, first-time hint ---------- */
  useEffect(() => {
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

  const dismissHint = useCallback(() => {
    setShowHint(false);
    try {
      window.localStorage.setItem(HINT_KEY, "1");
    } catch {
      /* storage can be blocked */
    }
  }, []);

  useEffect(() => {
    if (!showHint) return;
    const id = window.setTimeout(dismissHint, 7000);
    return () => window.clearTimeout(id);
  }, [showHint, dismissHint]);

  /* ---------- Shared time ---------- */
  const selectedDate = useMemo(() => resolveSelectedDate(sharedTime, nowMs), [sharedTime, nowMs]);
  const instantMs = selectedDate.getTime();
  const instantRef = useRef(instantMs);
  instantRef.current = instantMs;

  /* ---------- Engine positions for the chosen instant (UTC internally) ---------- */
  const snapshot = useMemo(() => solarSnapshot(instantMs), [instantMs]);

  /*
   * Play lives in the shared time store: time keeps moving when another screen
   * opens, and this screen shows the on state when it comes back.
   */
  const stepDays = useCallback((days: number) => {
    setSharedTimeInstant(new Date(instantRef.current + days * DAY_MS));
  }, []);

  const handleNow = useCallback(() => {
    setNowMs(Date.now());
    nowSharedTime();
  }, []);

  const handleWhen = useCallback((value: string) => {
    const next = fromLocalInput(value);
    if (!next) return;
    setSharedTimeInstant(next);
  }, []);

  const togglePlay = useCallback(
    (dir: 1 | -1) => {
      dismissHint();
      toggleSharedPlay(dir);
    },
    [dismissHint],
  );

  /* ---------- View commands and selection ---------- */
  const runCommand = useCallback((kind: ViewCommand) => {
    setCommand((prev) => ({ id: (prev?.id ?? 0) + 1, kind }));
  }, []);

  const selectBody = useCallback(
    (id: SolarBodyId) => {
      setSelected(id);
      pickSharedBody(id);
      dismissHint();
    },
    [dismissHint],
  );

  /* A body picked on another screen (Home, the Observatory or the Camera) selects it here too. */
  useEffect(() => {
    if (focus.seq === 0 || !focus.body) return;
    setSelected(focus.body);
  }, [focus.seq, focus.body]);

  const returnToEarth = useCallback(() => {
    setSelected("earth");
    pickSharedBody("earth");
    runCommand("earth");
    dismissHint();
  }, [runCommand, dismissHint]);

  const returnToSun = useCallback(() => {
    runCommand("sun");
    dismissHint();
  }, [runCommand, dismissHint]);

  const wholeSystem = useCallback(() => {
    runCommand("system");
    dismissHint();
  }, [runCommand, dismissHint]);

  /* ---------- Keyboard support for the planet list ---------- */
  const chipRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const onChipKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      const keys = ["ArrowRight", "ArrowLeft", "Home", "End"];
      if (!keys.includes(event.key)) return;
      const target = event.target as HTMLElement;
      const index = chipRefs.current.findIndex((el) => el === target);
      if (index < 0) return;
      event.preventDefault();
      let next = index;
      if (event.key === "ArrowRight") next = (index + 1) % SOLAR_ORDER.length;
      else if (event.key === "ArrowLeft") next = (index - 1 + SOLAR_ORDER.length) % SOLAR_ORDER.length;
      else if (event.key === "Home") next = 0;
      else next = SOLAR_ORDER.length - 1;
      const id = SOLAR_ORDER[next];
      selectBody(id);
      chipRefs.current[next]?.focus();
    },
    [selectBody],
  );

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

  const retry = useCallback(() => {
    setStatus({ phase: "loading" });
    setSceneKey((value) => value + 1);
  }, []);

  /* ---------- Panel numbers ---------- */
  const facts = selected ? SOLAR_FACTS[selected] : null;
  const state = selected ? snapshot.bodies[selected] : null;

  let panelRows: Array<{ label: string; value: string }> = [];
  let scaleLine = "";
  if (facts && state) {
    const id = facts.id;
    const fromSun = formatDistance(state.distanceFromSunKm);
    const fromEarth = formatDistance(state.distanceFromEarthKm);
    const isSun = id === "sun";
    const isEarth = id === "earth";
    const parentAu = id === "moon" ? state.distanceFromEarthKm / AU_KM : state.distanceFromSunKm / AU_KM;

    panelRows = [
      { label: "Distance from Sun", value: isSun ? "Centre of the scene" : `${fromSun.au} · ${fromSun.km}` },
      { label: "Distance from Earth", value: isEarth ? "You are here" : fromEarth.au },
      { label: "Current distance", value: isEarth ? "—" : fromEarth.km },
      {
        label: "Apparent position now",
        value: isEarth
          ? "—"
          : `${formatRa(state.raHours)} · ${formatDec(state.decDeg)}${isSun ? " (seen from Earth)" : ` · ${Math.round(state.elongationDeg)}° from the Sun`}`,
      },
      {
        label: "Orbital period",
        value: facts.orbitalPeriodDays === null ? "—" : periodLabel(facts.orbitalPeriodDays, id === "moon"),
      },
      { label: "Rotation period", value: rotationLabel(facts.rotationPeriodHours) },
      { label: "Diameter", value: formatKm(facts.diameterKm) },
      { label: "Mass", value: formatMass(facts.massKg) },
      { label: "Mean temperature", value: isSun ? `${tempLabel(facts.meanTempC)} (photosphere)` : tempLabel(facts.meanTempC) },
      { label: "Moons", value: facts.moonCount === null ? "—" : String(facts.moonCount) },
    ];

    if (scale === "true") {
      scaleLine = "True scale: size ×1 true · distance ×1 true. Nothing is exaggerated.";
    } else {
      scaleLine = `Readable scale (distances and sizes exaggerated): size ${formatFactor(sizeFactor(id, "readable"))} true · distance ${formatFactor(
        distanceFactor(id, parentAu, "readable"),
      )} true.`;
    }
  }

  const loading = status.phase === "loading";
  const showPanel = facts !== null && state !== null;

  return (
    <section className="solar" aria-label="Solar System — calculated 3D map">
      <div className="solar-stage-wrap">
        <SolarScene
          key={sceneKey}
          snapshot={snapshot}
          selected={selected}
          scale={scale}
          lowQuality={lowQuality}
          reducedMotion={reducedMotion}
          command={command}
          onSelect={selectBody}
          onStatus={setStatus}
          onInteract={dismissHint}
        />

        <header className="solar-top">
          <div className="solar-heading">
            <p className="solar-kicker">Solar System</p>
            <p className="solar-note">
              Positions calculated from the astronomy-engine ephemeris for the selected time. Not a photograph. Sizes, distances and belt
              density may be exaggerated.
            </p>
          </div>
          <div className="solar-tools">
            <div className="solar-scale" role="group" aria-label="Display scale">
              <button
                type="button"
                className={scale === "readable" ? "solar-scale-btn is-active" : "solar-scale-btn"}
                aria-pressed={scale === "readable"}
                onClick={() => setScale("readable")}
              >
                Readable
              </button>
              <button
                type="button"
                className={scale === "true" ? "solar-scale-btn is-active" : "solar-scale-btn"}
                aria-pressed={scale === "true"}
                onClick={() => setScale("true")}
              >
                True scale
              </button>
            </div>
            <span className={scale === "readable" ? "solar-scale-chip is-exag" : "solar-scale-chip"} role="status" aria-live="polite">
              {scale === "readable" ? "Distances and sizes exaggerated" : "True scale · real distances and sizes"}
            </span>
            <span className="solar-quality-chip" role="status" aria-live="polite">
              {loading ? "Loading 3D view…" : status.phase === "error" ? "3D view off" : status.detail}
            </span>
            <button
              type="button"
              className={lowQuality ? "solar-lq is-on" : "solar-lq"}
              aria-pressed={lowQuality}
              onClick={toggleLowQuality}
              aria-label="Low quality mode: smaller textures, fewer belt points and stars"
            >
              {lowQuality ? "Low quality: on" : "Low quality: off"}
            </button>
          </div>
        </header>

        <div className="solar-legend" aria-label="Legend">
          <span>
            <i className="solar-legend-line" aria-hidden="true" />
            Orbit · ephemeris
          </span>
          <span>
            <i className="solar-legend-dots" aria-hidden="true" />
            Asteroid belt · representation
          </span>
          <span>
            <i className="solar-legend-glow" aria-hidden="true" />
            Sun glow · drawn
          </span>
          <span>
            <i className="solar-legend-ring" aria-hidden="true" />
            Ring · body too small to see at this scale
          </span>
        </div>

        {loading ? (
          <div className="solar-loading" role="status" aria-live="polite">
            <span className="solar-spinner" aria-hidden="true" />
            <span>Loading the 3D Solar System…</span>
          </div>
        ) : null}

        {status.phase === "error" ? (
          <div className="solar-error" role="alert">
            <p>{status.message}</p>
            <button type="button" className="solar-btn" onClick={retry}>
              Try again
            </button>
          </div>
        ) : null}

        {showHint && status.phase === "ready" ? (
          <div className="solar-hint" role="note">
            <span>Drag to orbit</span>
            <i aria-hidden="true" />
            <span>Pinch or scroll to zoom</span>
            <i aria-hidden="true" />
            <span>Tap a body or pick from the list</span>
          </div>
        ) : null}
      </div>

      <div className="solar-side">
        {showPanel && facts && state ? (
          <section className="solar-panel" aria-label={`${facts.name} — calculated values and facts`}>
            <header className="solar-panel-head">
              <div>
                <p className="solar-panel-kind">
                  {KIND_LABEL[facts.kind]} · {selectedDate ? `${DAY_FMT.format(selectedDate)}, ${TIME_FMT.format(selectedDate)} local` : ""}
                </p>
                <h2 className="solar-panel-title">{facts.name}</h2>
              </div>
              <button type="button" className="solar-close" onClick={() => setSelected(null)} aria-label="Close the details panel">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                  <path d="M5.5 5.5l13 13M18.5 5.5l-13 13" />
                </svg>
              </button>
            </header>

            <dl className="solar-facts">
              {panelRows.map((row) => (
                <div key={row.label} className="solar-fact">
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>

            <p className={scale === "readable" ? "solar-panel-scale is-exag" : "solar-panel-scale"}>{scaleLine}</p>
            <p className="solar-panel-note">{facts.note}</p>
            <p className="solar-panel-acc">{facts.accuracy}</p>
            <p className="solar-panel-src">
              Facts: NASA NSSDC fact sheets, Dec 2026 · Surface maps are mosaics, not photographs.
            </p>
          </section>
        ) : null}

        <footer className="solar-dock">
          <div className="solar-chips" role="group" aria-label="Bodies — choose one to focus the camera and show its facts" onKeyDown={onChipKeyDown}>
            {SOLAR_ORDER.map((id, index) => {
              const active = selected === id;
              return (
                <button
                  key={id}
                  ref={(el) => {
                    chipRefs.current[index] = el;
                  }}
                  type="button"
                  className={active ? "solar-chip is-active" : "solar-chip"}
                  aria-pressed={active}
                  aria-label={`Focus on ${SOLAR_FACTS[id].name} and show its facts`}
                  onClick={() => selectBody(id)}
                >
                  <i style={{ background: SOLAR_FACTS[id].color }} aria-hidden="true" />
                  {SOLAR_FACTS[id].name}
                </button>
              );
            })}
          </div>

          <div className="solar-time-row">
            <div className="solar-time-fields">
              <input
                id="solar-when"
                type="datetime-local"
                className="solar-when"
                value={toLocalInput(selectedDate)}
                step={60}
                onChange={(event) => handleWhen(event.target.value)}
                aria-label="Date and time, local time, for the planet positions"
                aria-describedby="solar-utc"
              />
              <button type="button" className={live ? "solar-now is-live" : "solar-now"} onClick={handleNow} aria-label="Reset the time to now (live)">
                {live ? <i className="solar-live-dot" aria-hidden="true" /> : null}
                Now
              </button>
            </div>
            <p id="solar-utc" className="solar-utc">
              {live ? "Live · following your clock" : "Planning time"} · {selectedDate.toISOString().slice(0, 16).replace("T", " ")} UTC ·{" "}
              {TZ_FMT.format(selectedDate)} local
            </p>
            <div className="solar-steps" role="group" aria-label="Time steps and play">
              <button type="button" className="solar-step" onClick={() => stepDays(-1)} aria-label="Step back one day">
                −1d
              </button>
              <button
                type="button"
                className={playDir === -1 ? "solar-step is-on" : "solar-step"}
                aria-pressed={playDir === -1}
                aria-label={playDir === -1 ? "Stop playing time backwards" : "Play time backwards"}
                onClick={() => togglePlay(-1)}
              >
                <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">
                  <path d="M11 6v12L3.5 12zM20.5 6v12L13 12z" />
                </svg>
                <span>Reverse</span>
              </button>
              <button
                type="button"
                className={playDir === 1 ? "solar-step is-on" : "solar-step"}
                aria-pressed={playDir === 1}
                aria-label={playDir === 1 ? "Stop playing time forwards" : "Play time forwards"}
                onClick={() => togglePlay(1)}
              >
                <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">
                  <path d="M13 6v12l7.5-6zM3.5 6v12L11 12z" />
                </svg>
                <span>Play</span>
              </button>
              <button type="button" className="solar-step" onClick={() => stepDays(1)} aria-label="Step forward one day">
                +1d
              </button>
            </div>
          </div>

          <div className="solar-actions">
            <button type="button" className="solar-btn" onClick={returnToSun} aria-label="Return the camera to the Sun">
              Sun
            </button>
            <button type="button" className="solar-btn solar-btn-gold" onClick={returnToEarth} aria-label="Return the camera to Earth">
              Earth
            </button>
            <button type="button" className="solar-btn" onClick={wholeSystem} aria-label="Zoom out to the whole Solar System">
              Whole system
            </button>
            <button type="button" className="solar-btn" onClick={() => setShowHelp(true)} aria-label="Open help: what is calculated and what is exaggerated">
              Help
            </button>
          </div>
        </footer>
      </div>

      <SolarHelp open={showHelp} onClose={() => setShowHelp(false)} />
    </section>
  );
}
