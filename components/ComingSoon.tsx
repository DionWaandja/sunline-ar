"use client";

import type { ReactNode } from "react";

export type ComingSoonKind = "observatory" | "solar";

type Props = {
  kind: ComingSoonKind;
  onHome: () => void;
};

type Copy = {
  kicker: string;
  title: string;
  lede: string;
  planned: string[];
  icon: ReactNode;
};

const COPY: Record<ComingSoonKind, Copy> = {
  observatory: {
    kicker: "Stage 2 · Coming next",
    title: "Observatory",
    lede: "This screen is not built yet. It will be a calm place for sky conditions and planning, not a finished tool today.",
    planned: [
      "Full rise, set and twilight table for the chosen day and place",
      "Seeing, transparency and a short night forecast",
      "Moon phase calendar and dark-sky windows",
      "An observation log for saved places",
    ],
    icon: (
      <svg viewBox="0 0 96 96" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 78h68" />
        <path d="M24 78V61a24 24 0 0 1 48 0v17" />
        <path d="M48 37V22" />
        <path d="M48 22 65 15" />
        <circle cx="48" cy="22" r="2.4" />
        <path d="M40 78V66h16v12" />
        <path d="M8 78c8-5 15-6 22-3M66 75c8-3 15-2 22 3" strokeOpacity="0.5" />
      </svg>
    ),
  },
  solar: {
    kicker: "Stage 3 · Coming next",
    title: "Solar System",
    lede: "This screen is not built yet. It will show where the planets are for your place and time. Nothing on this screen is live today.",
    planned: [
      "Planet positions, altitude and rise/set for your place",
      "Orbit view of the inner and outer planets",
      "Conjunctions, oppositions and close approaches",
      "Visibility windows for the current night",
    ],
    icon: (
      <svg viewBox="0 0 96 96" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="48" cy="48" r="7" />
        <ellipse cx="48" cy="48" rx="34" ry="15" />
        <ellipse cx="48" cy="48" rx="19" ry="35" transform="rotate(28 48 48)" strokeOpacity="0.55" />
        <circle cx="78" cy="42" r="3.2" />
        <circle cx="30" cy="59" r="2.4" />
        <circle cx="60" cy="18" r="2.2" />
      </svg>
    ),
  },
};

/**
 * A plain "coming next" screen. It is deliberately honest: the stage is named,
 * the status is repeated, and nothing pretends to work.
 */
export default function ComingSoon({ kind, onHome }: Props) {
  const copy = COPY[kind];
  return (
    <section className="soon" aria-labelledby={`soon-title-${kind}`}>
      <div className="soon-inner">
        <p className="soon-kicker">{copy.kicker}</p>
        <div className="soon-art" aria-hidden="true">
          {copy.icon}
        </div>
        <h1 id={`soon-title-${kind}`} className="soon-title">
          {copy.title}
        </h1>
        <p className="soon-lede">{copy.lede}</p>

        <div className="soon-status" role="note">
          <span className="soon-status-dot" aria-hidden="true" />
          In development — not available yet
        </div>

        <div className="soon-card">
          <h2>Planned for this screen</h2>
          <ul>
            {copy.planned.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>

        <button type="button" className="soon-home" onClick={onHome}>
          Back to Home
        </button>
      </div>
    </section>
  );
}
