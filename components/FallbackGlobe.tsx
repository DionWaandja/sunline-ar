"use client";

import { useEffect, useRef } from "react";
import {
  DEG,
  RAD,
  clamp,
  wrap180,
  type GeoPoint,
  type GlobeSnapshot,
  type LatLng,
} from "@/lib/astro";

/** Layer switches shared by the map globe and the drawn fallback globe. */
export type GlobeToggles = { sunLine: boolean; moonLine: boolean; shadow: boolean; grid: boolean };

/** What the HUD buttons can ask the drawn globe to do. */
export type FallbackHandle = { flyTo: (longitude: number, latitude: number, zoom: number) => void };

type Props = {
  snapshot: GlobeSnapshot;
  location: GeoPoint;
  toggles: GlobeToggles;
  topInset: number;
  bottomInset: number;
  bind: (handle: FallbackHandle | null) => void;
};

type View = { lon: number; lat: number; scale: number };

const MIN_SCALE = 0.7;
const MAX_SCALE = 20;

/** Zoom value (map style) → globe radius factor for the drawn globe. */
function scaleForZoom(zoom: number): number {
  return clamp(Math.pow(2, (zoom - 1) * 0.78), MIN_SCALE, MAX_SCALE);
}

/** A place reached by travelling `distanceDeg` degrees along a compass bearing. */
function destination(latitude: number, longitude: number, bearing: number, distanceDeg: number): LatLng {
  const phi1 = latitude * RAD;
  const lam1 = longitude * RAD;
  const theta = bearing * RAD;
  const delta = distanceDeg * RAD;
  const phi2 = Math.asin(Math.sin(phi1) * Math.cos(delta) + Math.cos(phi1) * Math.sin(delta) * Math.cos(theta));
  const lam2 = lam1 + Math.atan2(Math.sin(theta) * Math.sin(delta) * Math.cos(phi1), Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2));
  return { latitude: phi2 * DEG, longitude: wrap180(lam2 * DEG) };
}

/**
 * Offline fallback globe: a dark-navy globe drawn on a canvas with latitude and
 * longitude lines. It draws the same calculated layers (Sun and Moon ground
 * tracks, night shadow, markers) from the same snapshot, so every layer stays
 * usable when map tiles cannot load. Drag to turn it, wheel or pinch to zoom.
 */
export default function FallbackGlobe({ snapshot, location, toggles, topInset, bottomInset, bind }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const latest = useRef({ snapshot, location, toggles, topInset, bottomInset });
  latest.current = { snapshot, location, toggles, topInset, bottomInset };
  const viewRef = useRef<View>({ lon: location.longitude, lat: clamp(location.latitude, -50, 50), scale: 1 });
  const dirtyRef = useRef(true);

  useEffect(() => {
    dirtyRef.current = true;
  }, [snapshot, location, toggles, topInset, bottomInset]);

  /* ---------- Fly-to API for the HUD buttons ---------- */
  useEffect(() => {
    let raf = 0;
    const flyTo = (longitude: number, latitude: number, zoom: number) => {
      cancelAnimationFrame(raf);
      const from = { ...viewRef.current };
      const to: View = { lon: wrap180(longitude), lat: clamp(latitude, -80, 80), scale: scaleForZoom(zoom) };
      const dLon = wrap180(to.lon - from.lon);
      const start = performance.now();
      const duration = 650;
      const step = (now: number) => {
        const t = clamp((now - start) / duration, 0, 1);
        const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        viewRef.current = {
          lon: wrap180(from.lon + dLon * ease),
          lat: from.lat + (to.lat - from.lat) * ease,
          scale: from.scale * Math.pow(to.scale / from.scale, ease),
        };
        dirtyRef.current = true;
        if (t < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };
    bind({ flyTo });
    return () => {
      cancelAnimationFrame(raf);
      bind(null);
    };
  }, [bind]);

  /* ---------- Pointer control + drawing loop ---------- */
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;

    const sizeRef = { w: 1, h: 1, dpr: 1 };
    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      sizeRef.w = Math.max(1, rect.width);
      sizeRef.h = Math.max(1, rect.height);
      sizeRef.dpr = dpr;
      canvas.width = Math.round(sizeRef.w * dpr);
      canvas.height = Math.round(sizeRef.h * dpr);
      dirtyRef.current = true;
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);

    const onDown = (event: PointerEvent) => {
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        /* capture is optional */
      }
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
    };
    const onMove = (event: PointerEvent) => {
      const prev = pointers.get(event.pointerId);
      if (!prev) return;
      const dx = event.clientX - prev.x;
      const dy = event.clientY - prev.y;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const view = viewRef.current;
      if (pointers.size === 1) {
        const degPerPx = (DEG / Math.max(40, Math.min(sizeRef.w, sizeRef.h) * 0.44 * view.scale)) * 0.9;
        view.lon = wrap180(view.lon - dx * degPerPx);
        view.lat = clamp(view.lat + dy * degPerPx, -85, 85);
        dirtyRef.current = true;
      } else if (pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch > 0 && dist > 0) {
          view.scale = clamp(view.scale * (dist / pinch), MIN_SCALE, MAX_SCALE);
          dirtyRef.current = true;
        }
        pinch = dist;
      }
    };
    const onUp = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      if (pointers.size < 2) pinch = 0;
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const view = viewRef.current;
      view.scale = clamp(view.scale * Math.exp(-event.deltaY * 0.0014), MIN_SCALE, MAX_SCALE);
      dirtyRef.current = true;
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });

    const draw = () => {
      const { w, h, dpr } = sizeRef;
      const { snapshot: snap, location: loc, toggles: on, topInset: top, bottomInset: bottom } = latest.current;
      const view = viewRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const cx = w / 2;
      const cy = (top + (h - bottom)) / 2;
      const R = Math.max(30, Math.min(w, Math.max(80, h - top - bottom)) * 0.44) * view.scale;
      const phi0 = view.lat * RAD;
      const lam0 = view.lon * RAD;
      const cosPhi0 = Math.cos(phi0);
      const sinPhi0 = Math.sin(phi0);

      type P = { x: number; y: number; z: number; sx: number; sy: number };
      const project = (lat: number, lon: number): P => {
        const phi = lat * RAD;
        const dl = (lon - view.lon) * RAD;
        const cosPhi = Math.cos(phi);
        const sinPhi = Math.sin(phi);
        const cosDl = Math.cos(dl);
        const x = cosPhi * Math.sin(dl);
        const y = cosPhi0 * sinPhi - sinPhi0 * cosPhi * cosDl;
        const z = sinPhi0 * sinPhi + cosPhi0 * cosPhi * cosDl;
        return { x, y, z, sx: cx + R * x, sy: cy - R * y };
      };

      /* Sphere. */
      const shade = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R);
      shade.addColorStop(0, "#122341");
      shade.addColorStop(0.55, "#0a1528");
      shade.addColorStop(1, "#040912");
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fillStyle = shade;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = "rgba(143, 180, 216, 0.35)";
      ctx.stroke();

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, R - 0.5, 0, Math.PI * 2);
      ctx.clip();

      const strokeLine = (points: LatLng[], color: string, width: number, dash: number[] = []) => {
        ctx.beginPath();
        let started = false;
        let previous: P | null = null;
        for (const p of points) {
          const q = project(p.latitude, p.longitude);
          if (q.z > 0.01) {
            if (previous && previous.z <= 0.01) {
              // Enter the disc exactly on the horizon.
              const t = (0.01 - previous.z) / (q.z - previous.z);
              const ex = previous.x + (q.x - previous.x) * t;
              const ey = previous.y + (q.y - previous.y) * t;
              const len = Math.hypot(ex, ey) || 1;
              ctx.moveTo(cx + R * (ex / len), cy - R * (ey / len));
              started = true;
            }
            if (!started) {
              ctx.moveTo(q.sx, q.sy);
              started = true;
            } else {
              ctx.lineTo(q.sx, q.sy);
            }
            previous = q;
          } else {
            if (previous && previous.z > 0.01 && started) {
              const t = (0.01 - previous.z) / (q.z - previous.z);
              const ex = previous.x + (q.x - previous.x) * t;
              const ey = previous.y + (q.y - previous.y) * t;
              const len = Math.hypot(ex, ey) || 1;
              ctx.lineTo(cx + R * (ex / len), cy - R * (ey / len));
            }
            started = false;
            previous = q;
          }
        }
        ctx.setLineDash(dash);
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.stroke();
        ctx.setLineDash([]);
      };

      /* Lat/Lng graticule. */
      if (on.grid) {
        for (let lon = -180; lon < 180; lon += 30) {
          const line: LatLng[] = [];
          for (let lat = -84; lat <= 84; lat += 4) line.push({ latitude: lat, longitude: lon });
          strokeLine(line, "rgba(143, 180, 216, 0.26)", 0.8);
        }
        for (const lat of [-60, -30, 0, 30, 60]) {
          const line: LatLng[] = [];
          for (let lon = -180; lon <= 180; lon += 4) line.push({ latitude: lat, longitude: lon });
          strokeLine(line, lat === 0 ? "rgba(160, 196, 232, 0.42)" : "rgba(143, 180, 216, 0.26)", 0.8);
        }
      }

      /* Night shadow: the terminator ring, pushed to the horizon where it goes round the back. */
      if (on.shadow) {
        ctx.beginPath();
        let first = true;
        for (const p of snap.terminator) {
          const q = project(p.latitude, p.longitude);
          let x = q.x;
          let y = q.y;
          if (q.z < 0) {
            const len = Math.hypot(x, y) || 1;
            x /= len;
            y /= len;
          }
          const sx = cx + R * x;
          const sy = cy - R * y;
          if (first) {
            ctx.moveTo(sx, sy);
            first = false;
          } else {
            ctx.lineTo(sx, sy);
          }
        }
        ctx.closePath();
        ctx.fillStyle = "rgba(2, 4, 10, 0.58)";
        ctx.fill();
      }

      const drawArrow = (lat: number, lon: number, bearing: number, color: string) => {
        const a = project(lat, lon);
        const ahead = destination(lat, lon, bearing, 4);
        const b = project(ahead.latitude, ahead.longitude);
        if (a.z <= 0.05 || b.z <= 0.05) return;
        const angle = Math.atan2(b.sy - a.sy, b.sx - a.sx);
        const size = 6;
        ctx.beginPath();
        ctx.moveTo(a.sx + Math.cos(angle) * size, a.sy + Math.sin(angle) * size);
        ctx.lineTo(a.sx + Math.cos(angle + 2.5) * size, a.sy + Math.sin(angle + 2.5) * size);
        ctx.lineTo(a.sx + Math.cos(angle - 2.5) * size, a.sy + Math.sin(angle - 2.5) * size);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
      };

      /* Sun track: gold, solid for the next 12 h and dashed for the past 12 h. */
      if (on.sunLine) {
        for (const seg of snap.sun.pastSegments) strokeLine(seg, "rgba(255, 179, 71, 0.55)", 1.6, [4, 5]);
        for (const seg of snap.sun.futureSegments) strokeLine(seg, "rgba(255, 207, 122, 0.95)", 2.4);
        for (const a of snap.sun.arrows) drawArrow(a.latitude, a.longitude, a.bearing, "rgba(255, 207, 122, 0.95)");
      }
      /* Moon track: silver, same split. */
      if (on.moonLine) {
        for (const seg of snap.moon.pastSegments) strokeLine(seg, "rgba(200, 214, 234, 0.5)", 1.5, [4, 5]);
        for (const seg of snap.moon.futureSegments) strokeLine(seg, "rgba(219, 230, 245, 0.9)", 2.1);
        for (const a of snap.moon.arrows) drawArrow(a.latitude, a.longitude, a.bearing, "rgba(219, 230, 245, 0.9)");
      }

      /* Markers: Sun, Moon and My Location. */
      const drawMarker = (lat: number, lon: number, kind: "sun" | "moon" | "loc", label: string) => {
        const p = project(lat, lon);
        if (p.z <= 0.03) return;
        if (kind === "sun") {
          const glow = ctx.createRadialGradient(p.sx, p.sy, 1, p.sx, p.sy, 20);
          glow.addColorStop(0, "rgba(255, 214, 130, 0.9)");
          glow.addColorStop(0.4, "rgba(255, 190, 90, 0.35)");
          glow.addColorStop(1, "rgba(255, 190, 90, 0)");
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, 20, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#ffd27a";
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, 4.6, 0, Math.PI * 2);
          ctx.fill();
        } else if (kind === "moon") {
          ctx.fillStyle = "rgba(207, 217, 234, 0.28)";
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, 14, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#cfd9ea";
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, 4.4, 0, Math.PI * 2);
          ctx.fill();
          const illum = snap.moon.illumination;
          ctx.fillStyle = "rgba(4, 9, 18, 0.82)";
          ctx.beginPath();
          ctx.arc(p.sx - (snap.moon.waxing ? 1 : -1) * (1 - illum) * 4.4, p.sy, 4.2 * Math.max(0.1, 1 - illum * 0.4), 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.strokeStyle = "rgba(80, 220, 230, 0.55)";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, 9, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = "#5fe3ea";
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, 3.8, 0, Math.PI * 2);
          ctx.fill();
        }
        if (label) {
          ctx.font = "700 9.5px ui-sans-serif, system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          ctx.fillStyle = "rgba(4, 8, 14, 0.72)";
          const tw = ctx.measureText(label).width + 10;
          ctx.fillRect(p.sx - tw / 2, p.sy + 11, tw, 15);
          ctx.fillStyle = kind === "sun" ? "#ffe0a6" : kind === "moon" ? "#e4ecfa" : "#9ff3f6";
          ctx.fillText(label, p.sx, p.sy + 13.5);
        }
      };
      drawMarker(snap.sun.subpoint.latitude, snap.sun.subpoint.longitude, "sun", "Sun");
      drawMarker(snap.moon.subpoint.latitude, snap.moon.subpoint.longitude, "moon", `Moon ${Math.round(snap.moon.illumination * 100)}%`);
      drawMarker(loc.latitude, loc.longitude, "loc", "You");

      ctx.restore();
    };

    const loop = () => {
      if (wrap.offsetParent !== null && dirtyRef.current) {
        dirtyRef.current = false;
        draw();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("wheel", onWheel);
    };
  }, []);

  return (
    <div ref={wrapRef} className="globe-fallback" aria-label="Drawn globe with latitude and longitude lines">
      <canvas ref={canvasRef} className="globe-fallback-canvas" aria-hidden="true" />
    </div>
  );
}
