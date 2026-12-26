"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GeoJSONSource, Map as MlMap, StyleSpecification } from "maplibre-gl";
import FallbackGlobe, { type FallbackHandle, type GlobeToggles } from "./FallbackGlobe";
import {
  cardinal16,
  clamp,
  getGlobeSnapshot,
  type GeoPoint,
  type GlobeSnapshot,
  type LatLng,
  type TrackArrow,
} from "@/lib/astro";

type Props = {
  /** The shared selected instant (the same clock as every screen). */
  selected: Date;
  /** Clock text for the selected instant, for the HUD note. */
  clockText: string;
  /** The shared observer place. */
  location: GeoPoint;
  /** Space at the top of the screen used by the top strip, px. */
  topInset: number;
  /** Height of the dock that covers the bottom of the screen, px. */
  bottomInset: number;
};

type FlyTarget = "location" | "sun" | "moon" | "reset";

/* A phone on its side has little height: start with a smaller globe so it fits above the dock. */
function isShortLandscape() {
  return typeof window !== "undefined" && window.innerHeight < 600 && window.innerWidth > window.innerHeight * 1.25;
}
function startZoom() {
  return isShortLandscape() ? 0.35 : 1.05;
}
function homeZoom() {
  return isShortLandscape() ? 0.25 : 0.85;
}
type GlobeMode = "loading" | "map" | "fallback";

type AnyMarker = {
  setLngLat(center: [number, number]): AnyMarker;
  setRotation?(rotation: number): AnyMarker;
  addTo(map: MlMap): AnyMarker;
  remove(): void;
  getElement(): HTMLElement;
};

type MarkerSet = {
  loc: AnyMarker;
  sun: AnyMarker;
  moon: AnyMarker;
  sunArrows: AnyMarker[];
  moonArrows: AnyMarker[];
};

/* ------------------------------------------------------------------ */
/* Map style: dark base tiles on a 3D globe, plus the data layers      */
/* ------------------------------------------------------------------ */

/* Dark grey base map, no API key needed. Esri's tile path is {z}/{y}/{x}. */
const TILE_URLS = ["https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}"];
const TILE_ATTRIBUTION = "Map tiles © Esri, HERE, Garmin, © OpenStreetMap contributors";
const EMPTY_FC = { type: "FeatureCollection", features: [] };

const GLOBE_STYLE = {
  version: 8,
  projection: { type: "globe" },
  sky: {
    "sky-color": "#04060b",
    "horizon-color": "#16243c",
    "fog-color": "#04060b",
    "sky-horizon-blend": 0.55,
    "horizon-fog-blend": 0.5,
    "fog-ground-blend": 0.85,
    "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 5, 0.45, 8, 0],
  },
  sources: {
    base: {
      type: "raster",
      tiles: TILE_URLS,
      tileSize: 256,
      maxzoom: 16,
      attribution: TILE_ATTRIBUTION,
    },
    graticule: { type: "geojson", data: EMPTY_FC },
    terminator: { type: "geojson", data: EMPTY_FC },
    sunLine: { type: "geojson", data: EMPTY_FC },
    moonLine: { type: "geojson", data: EMPTY_FC },
  },
  layers: [
    { id: "bg", type: "background", paint: { "background-color": "#03060c" } },
    {
      id: "base",
      type: "raster",
      source: "base",
      paint: {
        "raster-opacity": 0.95,
        "raster-fade-duration": 120,
        "raster-saturation": -0.25,
        "raster-contrast": 0.08,
        "raster-brightness-min": 0.04,
        "raster-brightness-max": 0.82,
      },
    },
    {
      id: "night",
      type: "fill",
      source: "terminator",
      paint: { "fill-color": "#02040a", "fill-opacity": 0.56 },
    },
    {
      id: "grid",
      type: "line",
      source: "graticule",
      paint: { "line-color": "#8fb4d8", "line-opacity": 0.28, "line-width": 0.7 },
    },
    {
      id: "sun-past",
      type: "line",
      source: "sunLine",
      filter: ["==", ["get", "kind"], "past"],
      paint: { "line-color": "#ffb347", "line-opacity": 0.55, "line-width": 2, "line-dasharray": [1.6, 1.8] },
    },
    {
      id: "sun-future",
      type: "line",
      source: "sunLine",
      filter: ["==", ["get", "kind"], "future"],
      paint: { "line-color": "#ffcf7a", "line-opacity": 0.98, "line-width": 3 },
    },
    {
      id: "moon-past",
      type: "line",
      source: "moonLine",
      filter: ["==", ["get", "kind"], "past"],
      paint: { "line-color": "#c8d6ea", "line-opacity": 0.5, "line-width": 1.8, "line-dasharray": [1.6, 1.8] },
    },
    {
      id: "moon-future",
      type: "line",
      source: "moonLine",
      filter: ["==", ["get", "kind"], "future"],
      paint: { "line-color": "#dbe6f5", "line-opacity": 0.92, "line-width": 2.6 },
    },
  ],
};

/* ------------------------------------------------------------------ */
/* GeoJSON builders                                                    */
/* ------------------------------------------------------------------ */

const round = (value: number) => Math.round(value * 10000) / 10000;

function lineFeatures(segments: LatLng[][], kind: string) {
  return {
    type: "FeatureCollection" as const,
    features: segments
      .filter((segment) => segment.length > 1)
      .map((segment) => ({
        type: "Feature" as const,
        properties: { kind },
        geometry: { type: "LineString" as const, coordinates: segment.map((p) => [round(p.longitude), round(p.latitude)]) },
      })),
  };
}

function sunLineFC(snapshot: GlobeSnapshot) {
  return {
    type: "FeatureCollection" as const,
    features: [
      ...lineFeatures(snapshot.sun.pastSegments, "past").features,
      ...lineFeatures(snapshot.sun.futureSegments, "future").features,
    ],
  };
}

function moonLineFC(snapshot: GlobeSnapshot) {
  return {
    type: "FeatureCollection" as const,
    features: [
      ...lineFeatures(snapshot.moon.pastSegments, "past").features,
      ...lineFeatures(snapshot.moon.futureSegments, "future").features,
    ],
  };
}

function terminatorFC(ring: LatLng[]) {
  return {
    type: "FeatureCollection" as const,
    features: [
      {
        type: "Feature" as const,
        properties: {},
        geometry: { type: "Polygon" as const, coordinates: [ring.map((p) => [round(p.longitude), round(p.latitude)])] },
      },
    ],
  };
}

let graticuleCache: ReturnType<typeof lineFeatures> | null = null;
function graticuleFC() {
  if (graticuleCache) return graticuleCache;
  const segments: LatLng[][] = [];
  for (let lon = -180; lon < 180; lon += 30) {
    const line: LatLng[] = [];
    for (let lat = -80; lat <= 80; lat += 5) line.push({ latitude: lat, longitude: lon });
    segments.push(line);
  }
  for (const lat of [-60, -30, 0, 30, 60]) {
    const line: LatLng[] = [];
    for (let lon = -180; lon <= 180; lon += 5) line.push({ latitude: lat, longitude: lon });
    segments.push(line);
  }
  graticuleCache = lineFeatures(segments, "grid");
  return graticuleCache;
}

/* ------------------------------------------------------------------ */
/* Text helpers                                                        */
/* ------------------------------------------------------------------ */

function fmtLat(value: number): string {
  return `${Math.abs(value).toFixed(2)}°${value >= 0 ? "N" : "S"}`;
}
function fmtLon(value: number): string {
  const rounded = Math.abs(value) < 0.005 ? 0 : value;
  return `${Math.abs(rounded).toFixed(2)}°${rounded >= 0 ? "E" : "W"}`;
}
function fmtKm(km: number): string {
  return km >= 1000 ? `${Math.round(km).toLocaleString("en-US")} km` : `${Math.round(km)} km`;
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function GlobeView({ selected, clockText, location, topInset, bottomInset }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const libRef = useRef<{ Marker: new (options: { element: HTMLElement; anchor?: string; rotationAlignment?: string }) => AnyMarker } | null>(null);
  const markersRef = useRef<MarkerSet | null>(null);
  const fallbackRef = useRef<FallbackHandle | null>(null);
  const modeRef = useRef<GlobeMode>("loading");
  const locationRef = useRef(location);
  locationRef.current = location;

  const [mode, setMode] = useState<GlobeMode>("loading");
  modeRef.current = mode;
  const [toggles, setToggles] = useState<GlobeToggles>({ sunLine: true, moonLine: true, shadow: true, grid: true });
  const [mapAttempt, setMapAttempt] = useState(0);
  const [hudOpen, setHudOpen] = useState(true);

  /* On a phone, start with the HUD collapsed so the globe is visible; one tap opens it. */
  useEffect(() => {
    if (window.innerWidth < 640 || window.innerHeight < 560) setHudOpen(false);
  }, []);

  /* ---------- Data: anchor to the minute so live mode stays cheap ---------- */
  const anchor = useMemo(() => new Date(Math.floor(selected.getTime() / 60_000) * 60_000), [selected]);
  const snapshot = useMemo(() => getGlobeSnapshot(anchor, location, 12), [anchor, location]);
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;

  /* ---------- Overlay update (layers + markers) ---------- */
  const syncArrows = useCallback((list: AnyMarker[], arrows: TrackArrow[], cls: string, visible: boolean, map: MlMap) => {
    const lib = libRef.current;
    if (!lib) return;
    while (list.length < arrows.length) {
      const el = document.createElement("div");
      el.className = `g-arrow ${cls}`;
      el.innerHTML = "<i></i>";
      list.push(new lib.Marker({ element: el, anchor: "center", rotationAlignment: "map" }).setLngLat([0, 0]).addTo(map));
    }
    while (list.length > arrows.length) list.pop()?.remove();
    arrows.forEach((arrow, index) => {
      const marker = list[index];
      marker.setLngLat([arrow.longitude, arrow.latitude]);
      marker.setRotation?.(arrow.bearing);
      marker.getElement().style.display = visible ? "" : "none";
    });
  }, []);

  const pushOverlays = useCallback(
    (snap: GlobeSnapshot, loc: GeoPoint, flags: GlobeToggles) => {
      const map = mapRef.current;
      const lib = libRef.current;
      if (!map || !lib || !map.getSource("graticule")) return;
      const source = (id: string) => map.getSource(id) as GeoJSONSource | undefined;
      try {
        source("graticule")?.setData(graticuleFC() as never);
        source("terminator")?.setData(terminatorFC(snap.terminator) as never);
        source("sunLine")?.setData(sunLineFC(snap) as never);
        source("moonLine")?.setData(moonLineFC(snap) as never);
      } catch {
        /* style is reloading */
      }
      const visibility = (id: string, on: boolean) => {
        if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
      };
      visibility("grid", flags.grid);
      visibility("night", flags.shadow);
      visibility("sun-past", flags.sunLine);
      visibility("sun-future", flags.sunLine);
      visibility("moon-past", flags.moonLine);
      visibility("moon-future", flags.moonLine);

      if (!markersRef.current) {
        const locEl = document.createElement("div");
        locEl.className = "g-marker g-loc";
        locEl.innerHTML = '<span class="g-ring"></span><span class="g-core"></span><span class="g-tag">You</span>';
        const sunEl = document.createElement("div");
        sunEl.className = "g-marker g-sun";
        sunEl.innerHTML = '<span class="g-glow"></span><span class="g-core"></span><span class="g-tag">Sun</span>';
        const moonEl = document.createElement("div");
        moonEl.className = "g-marker g-moon";
        moonEl.innerHTML = '<span class="g-glow"></span><span class="g-core"><i class="g-phase"></i></span><span class="g-tag">Moon</span>';
        markersRef.current = {
          loc: new lib.Marker({ element: locEl, anchor: "center" }).setLngLat([loc.longitude, loc.latitude]).addTo(map),
          sun: new lib.Marker({ element: sunEl, anchor: "center" }).setLngLat([snap.sun.subpoint.longitude, snap.sun.subpoint.latitude]).addTo(map),
          moon: new lib.Marker({ element: moonEl, anchor: "center" }).setLngLat([snap.moon.subpoint.longitude, snap.moon.subpoint.latitude]).addTo(map),
          sunArrows: [],
          moonArrows: [],
        };
      }
      const markers = markersRef.current;
      markers.loc.setLngLat([loc.longitude, loc.latitude]);
      markers.sun.setLngLat([snap.sun.subpoint.longitude, snap.sun.subpoint.latitude]);
      markers.moon.setLngLat([snap.moon.subpoint.longitude, snap.moon.subpoint.latitude]);

      const moonTag = markers.moon.getElement().querySelector(".g-tag");
      if (moonTag) moonTag.textContent = `Moon ${Math.round(snap.moon.illumination * 100)}%`;
      const phase = markers.moon.getElement().querySelector(".g-phase") as HTMLElement | null;
      if (phase) {
        const offset = (snap.moon.waxing ? -1 : 1) * Math.round(snap.moon.illumination * 13);
        phase.style.transform = `translateX(${offset}px)`;
      }
      syncArrows(markers.sunArrows, snap.sun.arrows, "g-arrow-sun", flags.sunLine, map);
      syncArrows(markers.moonArrows, snap.moon.arrows, "g-arrow-moon", flags.moonLine, map);
    },
    [syncArrows],
  );

  const applyRef = useRef<() => void>(() => undefined);
  applyRef.current = () => pushOverlays(snapshot, location, toggles);

  useEffect(() => {
    applyRef.current();
  }, [snapshot, location, toggles, mode]);

  /* ---------- Create the map once (maplibre-gl loads only with this screen) ---------- */
  useEffect(() => {
    let cancelled = false;
    const container = containerRef.current;
    if (!container) return;
    let failTimer = 0;
    let idle = false;
    let tileErrors = 0;
    let lastTileOk = Date.now();
    let resizeObserver: ResizeObserver | null = null;

    const fallBack = () => {
      if (!cancelled) setMode("fallback");
    };
    const checkOffline = () => {
      if (navigator.onLine) return;
      window.clearTimeout(failTimer);
      failTimer = window.setTimeout(() => {
        if (!idle) fallBack();
      }, 4200);
    };
    window.addEventListener("offline", checkOffline);
    checkOffline();

    (async () => {
      try {
        // maplibre-gl v6 has named exports only (no default export).
        const { Map: MapLibreMap, Marker: MapLibreMarker, setWorkerUrl } = await import("maplibre-gl");
        if (cancelled) return;
        /* The worker file is copied to public/maplibre/ before the build (scripts/copy-maplibre-worker.mjs). */
        setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
        libRef.current = { Marker: MapLibreMarker } as unknown as typeof libRef.current;
        const map = new MapLibreMap({
          container,
          style: GLOBE_STYLE as unknown as StyleSpecification,
          center: [locationRef.current.longitude, locationRef.current.latitude],
          zoom: startZoom(),
          minZoom: 0.2,
          maxZoom: 19,
          maxPitch: 85,
          attributionControl: false,
          dragRotate: true,
          pitchWithRotate: true,
        });
        mapRef.current = map;
        (window as unknown as { __sunlineGlobeMap?: MlMap }).__sunlineGlobeMap = map;
        map.touchPitch.enable();
        map.touchZoomRotate.enableRotation();
        map.scrollZoom.enable();
        map.dragRotate.enable();
        map.on("style.load", () => {
          try {
            map.setProjection({ type: "globe" });
          } catch {
            /* globe projection not supported: the flat map still works */
          }
          setMode("map");
          window.requestAnimationFrame(() => applyRef.current());
        });
        /* The style can become ready in steps: keep applying until the markers exist. */
        map.on("styledata", () => {
          if (!markersRef.current) applyRef.current();
        });
        map.once("idle", () => {
          idle = true;
        });
        /* A tile arrived: the base map works, so reset the error count. */
        map.on("sourcedata", (event: unknown) => {
          const e = event as { sourceId?: string; tile?: unknown };
          if (e?.sourceId === "base" && e.tile) {
            lastTileOk = Date.now();
            tileErrors = 0;
          }
        });
        map.on("error", (event: unknown) => {
          const e = event as { sourceId?: string; error?: { message?: string } };
          const message = String(e?.error?.message || "");
          if (e?.sourceId === "base" || /arcgisonline|tile/i.test(message)) {
            tileErrors += 1;
            /* Three tile errors in a row and no tile for a while means the tiles are gone
               (offline or blocked). The first load also counts as stale until it is idle. */
            const stale = !idle || Date.now() - lastTileOk > 1800 || !navigator.onLine;
            if (tileErrors >= 3 && stale) fallBack();
          }
        });
        resizeObserver = new ResizeObserver(() => {
          try {
            mapRef.current?.resize();
          } catch {
            /* map already removed */
          }
        });
        resizeObserver.observe(container);
      } catch {
        fallBack();
      }
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(failTimer);
      window.removeEventListener("offline", checkOffline);
      resizeObserver?.disconnect();
      if (markersRef.current) {
        markersRef.current.loc.remove();
        markersRef.current.sun.remove();
        markersRef.current.moon.remove();
        markersRef.current.sunArrows.forEach((m) => m.remove());
        markersRef.current.moonArrows.forEach((m) => m.remove());
        markersRef.current = null;
      }
      const map = mapRef.current;
      mapRef.current = null;
      libRef.current = null;
      if ((window as unknown as { __sunlineGlobeMap?: MlMap }).__sunlineGlobeMap === map) {
        delete (window as unknown as { __sunlineGlobeMap?: MlMap }).__sunlineGlobeMap;
      }
      if (map) {
        try {
          map.remove();
        } catch {
          /* already gone */
        }
      }
    };
  }, [mapAttempt]);

  /* ---------- Destroy the map when the drawn fallback takes over ---------- */
  useEffect(() => {
    if (mode !== "fallback") return;
    const map = mapRef.current;
    if (!map) return;
    if (markersRef.current) {
      markersRef.current.loc.remove();
      markersRef.current.sun.remove();
      markersRef.current.moon.remove();
      markersRef.current.sunArrows.forEach((m) => m.remove());
      markersRef.current.moonArrows.forEach((m) => m.remove());
      markersRef.current = null;
    }
    mapRef.current = null;
    try {
      map.remove();
    } catch {
      /* already gone */
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      /* fallback keeps its own layers */
    }
  }, [mode]);

  /* ---------- Keep the globe centred in the visible area between the strips ---------- */
  useEffect(() => {
    if (mode !== "map") return;
    const apply = () => {
      const map = mapRef.current;
      if (!map) return;
      try {
        map.setPadding({ top: topInset + 8, bottom: bottomInset + 8, left: 0, right: 0 });
        map.resize();
      } catch {
        /* style is loading */
      }
    };
    apply();
  }, [mode, topInset, bottomInset]);

  /* ---------- HUD buttons ---------- */
  const flyTo = (target: FlyTarget) => {
    const snap = snapshotRef.current;
    const map = mapRef.current;
    const fallback = fallbackRef.current;
    let lng = location.longitude;
    let lat = location.latitude;
    let zoom = startZoom();
    let pitch = 0;
    if (target === "sun") {
      lng = snap.sun.subpoint.longitude;
      lat = clamp(snap.sun.subpoint.latitude, -72, 72);
      zoom = 3.4;
    } else if (target === "moon") {
      lng = snap.moon.subpoint.longitude;
      lat = clamp(snap.moon.subpoint.latitude, -72, 72);
      zoom = 3.8;
    } else if (target === "location") {
      zoom = 8.2;
      pitch = 40;
    } else {
      lat = clamp(location.latitude, -40, 40);
      zoom = homeZoom();
    }
    if (map) {
      map.flyTo({ center: [lng, lat], zoom, pitch, bearing: 0, speed: 0.9, curve: 1.42, essential: true });
    } else {
      fallback?.flyTo(lng, lat, zoom);
    }
  };

  const bindFallback = useCallback((handle: FallbackHandle | null) => {
    fallbackRef.current = handle;
  }, []);

  const toggle = (key: keyof GlobeToggles) => setToggles((current) => ({ ...current, [key]: !current[key] }));

  const toggleItems: Array<{ key: keyof GlobeToggles; label: string }> = [
    { key: "sunLine", label: "Sun Line" },
    { key: "moonLine", label: "Moon Line" },
    { key: "shadow", label: "Day/Night Shadow" },
    { key: "grid", label: "Lat/Lng Grid" },
  ];

  return (
    <div className="globe-stage" data-mode={mode}>
      <div ref={containerRef} className="globe-map" role="application" aria-label="3D globe map with calculated Sun and Moon paths" />

      {mode === "fallback" ? (
        <FallbackGlobe snapshot={snapshot} location={location} toggles={toggles} topInset={topInset} bottomInset={bottomInset} bind={bindFallback} />
      ) : null}

      {mode === "loading" ? (
        <div className="globe-loading" role="status">
          Loading the 3D globe…
        </div>
      ) : null}

      {mode === "fallback" ? (
        <div className="globe-offline" role="status" style={{ bottom: bottomInset + 56 }}>
          <span>Map tiles are offline. Showing the drawn globe with grid lines.</span>
          <button
            type="button"
            className="globe-chip is-fly"
            onClick={() => {
              setMode("loading");
              setMapAttempt((value) => value + 1);
            }}
          >
            Retry map
          </button>
        </div>
      ) : null}

      <section
        className="globe-hud"
        data-open={hudOpen ? "true" : "false"}
        aria-label="Globe legend and controls"
        style={{ top: topInset + 8, maxHeight: `calc(100% - ${topInset + bottomInset + 66}px)` }}
      >
        <button type="button" className="globe-hud-head" aria-expanded={hudOpen} onClick={() => setHudOpen((value) => !value)}>
          <span className="globe-hud-title">Globe</span>
          <span className="globe-hud-sub">Legend · layers · fly to</span>
          <svg className="globe-chev" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3.2 6.2 8 11l4.8-4.8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>

        {hudOpen ? (
          <div className="globe-hud-body">
            <ul className="globe-legend" aria-label="Colour key">
              <li>
                <i className="g-key g-key-loc" aria-hidden="true" /> My Location
              </li>
              <li>
                <i className="g-key g-key-sun" aria-hidden="true" /> Sun Path
              </li>
              <li>
                <i className="g-key g-key-moon" aria-hidden="true" /> Moon Path
              </li>
            </ul>

            <div className="globe-facts">
              <div className="globe-fact is-sun">
                <em>Sun overhead</em>
                <b>
                  {fmtLat(snapshot.sun.subpoint.latitude)}, {fmtLon(snapshot.sun.subpoint.longitude)}
                </b>
                <span>
                  {fmtKm(snapshot.sun.distanceKm)} · bearing {Math.round(snapshot.sun.bearing)}° {cardinal16(snapshot.sun.bearing)} from you
                </span>
              </div>
              <div className="globe-fact is-moon">
                <em>Moon overhead · {Math.round(snapshot.moon.illumination * 100)}% lit</em>
                <b>
                  {fmtLat(snapshot.moon.subpoint.latitude)}, {fmtLon(snapshot.moon.subpoint.longitude)}
                </b>
                <span>
                  {fmtKm(snapshot.moon.distanceKm)} · bearing {Math.round(snapshot.moon.bearing)}° {cardinal16(snapshot.moon.bearing)} from you
                </span>
              </div>
            </div>

            <div className="globe-toggles" role="group" aria-label="Show or hide layers">
              {toggleItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={toggles[item.key] ? "globe-chip is-on" : "globe-chip"}
                  aria-pressed={toggles[item.key]}
                  onClick={() => toggle(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="globe-fly" role="group" aria-label="Fly the globe to">
              <button type="button" className="globe-chip is-fly" onClick={() => flyTo("location")}>
                My Location
              </button>
              <button type="button" className="globe-chip is-fly" onClick={() => flyTo("sun")}>
                Sun
              </button>
              <button type="button" className="globe-chip is-fly" onClick={() => flyTo("moon")}>
                Moon
              </button>
              <button type="button" className="globe-chip is-fly" onClick={() => flyTo("reset")}>
                Reset Globe
              </button>
            </div>

            <p className="globe-note">
              Calculated for {clockText} · not detected, not a photograph · {TILE_ATTRIBUTION}
            </p>
          </div>
        ) : null}
      </section>
    </div>
  );
}
