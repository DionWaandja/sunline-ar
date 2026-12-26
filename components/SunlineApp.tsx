"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import ArTracker from "./ArTracker";
import HomeDashboard from "./HomeDashboard";
import Observatory from "./Observatory";
import SplashIntro from "./SplashIntro";

/* The Solar System screen (and its 3D scene) loads only when that tab opens. */
const SolarSystem = dynamic(() => import("./SolarSystem"), {
  ssr: false,
  loading: () => (
    <div className="solar-boot" role="status">
      Loading the Solar System…
    </div>
  ),
});

type Tab = "home" | "observatory" | "camera" | "solar";

/** The opening animation plays once per cold start (page load). */
let introPlayed = false;

const TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: "home", label: "Home" },
  { id: "observatory", label: "Observatory" },
  { id: "camera", label: "Camera" },
  { id: "solar", label: "Solar System" },
];

function TabIcon({ id }: { id: Tab }) {
  if (id === "home") {
    return (
      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3.5 11.2 12 4.2l8.5 7" />
        <path d="M5.6 9.8V19.6h12.8V9.8" />
        <path d="M9.6 19.6v-5.2h4.8v5.2" />
      </svg>
    );
  }
  if (id === "observatory") {
    return (
      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3.5 19.6h17" />
        <path d="M6 19.6v-4.2a6 6 0 0 1 12 0v4.2" />
        <path d="M12 9.4V5.2L16 3.8" />
      </svg>
    );
  }
  if (id === "camera") {
    return (
      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3.5 8.4h3.1l1.4-2.2h8l1.4 2.2h3.1v10.4h-17z" />
        <circle cx="12" cy="13.4" r="3.3" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="2.4" />
      <ellipse cx="12" cy="12" rx="9.2" ry="4.1" transform="rotate(-18 12 12)" />
      <circle cx="19.4" cy="9.4" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export default function SunlineApp() {
  const [tab, setTab] = useState<Tab>("home");
  const [introDone, setIntroDone] = useState(() => introPlayed);
  const showIntro = !introDone;

  /* ---------- Service worker (production only): offline app shell ---------- */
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

  return (
    <div className="app" data-tab={tab}>
      <div className="app-view" key={tab} inert={showIntro}>
        {tab === "home" ? <HomeDashboard onOpenCamera={() => setTab("camera")} /> : null}
        {tab === "camera" ? <ArTracker /> : null}
        {tab === "observatory" ? <Observatory /> : null}
        {tab === "solar" ? <SolarSystem /> : null}
      </div>

      <nav className="tabbar" aria-label="Main" inert={showIntro}>
        {TABS.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={active ? "tab-item is-active" : "tab-item"}
              aria-current={active ? "page" : undefined}
              onClick={() => setTab(item.id)}
            >
              <TabIcon id={item.id} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {showIntro ? (
        <SplashIntro
          onDone={() => {
            introPlayed = true;
            setIntroDone(true);
          }}
        />
      ) : null}
    </div>
  );
}
