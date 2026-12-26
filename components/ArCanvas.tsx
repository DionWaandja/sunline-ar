"use client";

import { useEffect, useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import {
  RAD,
  TAU,
  alphaFromCompassHeading,
  cardinal16,
  clamp,
  formatSignedDegrees,
  getScreenMarker,
  lowPass,
  lowPassAngle,
  orientationToView,
  projectToScreen,
  timeBasedAlpha,
  wrap180,
  wrap360,
  type CameraView,
  type EdgeArrow,
  type HeadingReading,
  type HorizontalPosition,
  type MoonInfo,
  type ScreenInsets,
  type TrajectorySample,
} from "@/lib/astro";
import { BLUE_HOUR_LOW, GOLDEN_HOUR_HIGH, GOLDEN_HOUR_LOW } from "@/lib/day";

export type SensorMode = "pending" | "sensor" | "drag";

/** What the phone compass reports about itself. */
export type SensorHealth = {
  /** True when absolute orientation events arrive (true north reference). */
  absolute: boolean;
  /** Accuracy reported by the phone in degrees, or null when it reports none. -1 = not calibrated. */
  accuracy: number | null;
};

/** A named point on a sky path: sunrise, sunset, solar noon, moonrise, moonset. */
export type PathMarker = {
  id: string;
  body: "sun" | "moon";
  azimuth: number;
  altitude: number;
  label: string;
};

type Props = {
  sun: HorizontalPosition;
  moon: MoonInfo;
  samples: TrajectorySample[];
  /** Named points drawn on the paths (rise, set, noon). */
  markers: PathMarker[];
  night: boolean;
  hfov: number;
  vfov: number;
  calibration: number;
  /** Magnetic declination at the observer, degrees east positive. */
  declination: number;
  insets: ScreenInsets;
  onSensorModeChange: (mode: SensorMode) => void;
  /** Live compass numbers for the readout (null when there is no compass). */
  onHeading?: (reading: HeadingReading | null) => void;
  /** Reports whether absolute orientation arrives and the accuracy the phone gives. */
  onSensorHealth?: (health: SensorHealth) => void;
  /** Compass samples for the figure-of-eight check (only sent while `sampling` is true). */
  onCompassSample?: (magnetic: number, pitch: number, accuracy: number | null) => void;
  /** True while the compass check sheet is open. */
  sampling?: boolean;
  /**
   * A body picked on another screen (or in the dock). Each new `seq` turns the
   * view to that calculated position: the Sun or the Moon. This moves the
   * calculated view only; it does not detect anything in the camera picture.
   */
  focusRequest?: { body: "sun" | "moon"; seq: number } | null;
};

/* ------------------------------------------------------------------ */
/* Palettes                                                            */
/* ------------------------------------------------------------------ */

type Palette = {
  sunRgb: string;
  moonRgb: string;
  inkRgb: string;
  sunArcAbove: string;
  sunArcBelow: string;
  moonArcAbove: string;
  moonArcBelow: string;
  /** Golden-hour band on the Sun path (Sun −4° … +6°). */
  hourGolden: string;
  /** Blue-hour band on the Sun path (Sun −6° … −4°). */
  hourBlue: string;
  tagBg: string;
  tagText: string;
  discDark: string;
  outline: string;
};

const DAY_PALETTE: Palette = {
  sunRgb: "255, 198, 92",
  moonRgb: "214, 228, 255",
  inkRgb: "246, 249, 255",
  sunArcAbove: "rgba(255, 190, 88, 0.95)",
  sunArcBelow: "rgba(255, 190, 88, 0.42)",
  moonArcAbove: "rgba(174, 200, 255, 0.92)",
  moonArcBelow: "rgba(174, 200, 255, 0.4)",
  hourGolden: "rgba(255, 207, 122, 0.98)",
  hourBlue: "rgba(120, 168, 255, 0.95)",
  tagBg: "rgba(5, 9, 15, 0.72)",
  tagText: "#f5f8fc",
  discDark: "rgba(7, 11, 18, 0.8)",
  outline: "rgba(0, 0, 0, 0.55)",
};

const NIGHT_PALETTE: Palette = {
  sunRgb: "255, 84, 70",
  moonRgb: "255, 124, 108",
  inkRgb: "255, 96, 84",
  sunArcAbove: "rgba(255, 76, 62, 0.95)",
  sunArcBelow: "rgba(255, 76, 62, 0.45)",
  moonArcAbove: "rgba(255, 124, 108, 0.92)",
  moonArcBelow: "rgba(255, 124, 108, 0.42)",
  hourGolden: "rgba(255, 128, 96, 0.98)",
  hourBlue: "rgba(214, 64, 52, 0.92)",
  tagBg: "rgba(22, 2, 2, 0.8)",
  tagText: "#ffd3cc",
  discDark: "rgba(20, 2, 2, 0.84)",
  outline: "rgba(0, 0, 0, 0.68)",
};

const FONT_STACK = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

/* ------------------------------------------------------------------ */
/* Low-level drawing helpers                                           */
/* ------------------------------------------------------------------ */

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
}

function drawTag(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  accentRgb: string,
  pal: Palette,
  bounds?: { width: number; minY?: number; maxY?: number },
) {
  ctx.save();
  ctx.font = `600 11px ${FONT_STACK}`;
  const textWidth = ctx.measureText(text).width;
  const boxW = Math.ceil(textWidth) + 28;
  const boxH = 21;
  let cx = x;
  if (bounds && bounds.width >= boxW + 12) cx = clamp(x, boxW / 2 + 6, bounds.width - boxW / 2 - 6);
  let cy = y;
  if (bounds?.minY !== undefined) cy = Math.max(bounds.minY, cy);
  if (bounds?.maxY !== undefined) cy = Math.min(bounds.maxY, cy);
  const x0 = cx - boxW / 2;
  const y0 = cy - boxH / 2;
  roundedRect(ctx, x0, y0, boxW, boxH, 10.5);
  ctx.fillStyle = pal.tagBg;
  ctx.fill();
  ctx.fillStyle = `rgb(${accentRgb})`;
  ctx.beginPath();
  ctx.arc(x0 + 10.5, cy, 2.6, 0, TAU);
  ctx.fill();
  ctx.fillStyle = pal.tagText;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x0 + 17, cy + 0.5);
  ctx.restore();
}

function drawGlow(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, rgb: string, strength: number) {
  const glow = ctx.createRadialGradient(x, y, 2, x, y, radius);
  glow.addColorStop(0, `rgba(${rgb}, ${strength})`);
  glow.addColorStop(0.38, `rgba(${rgb}, ${strength * 0.36})`);
  glow.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fill();
}

function drawSunIcon(ctx: CanvasRenderingContext2D, x: number, y: number, pal: Palette) {
  drawGlow(ctx, x, y, 58, pal.sunRgb, 0.5);

  ctx.save();
  ctx.shadowColor = pal.outline;
  ctx.shadowBlur = 8;
  ctx.strokeStyle = `rgb(${pal.sunRgb})`;
  ctx.fillStyle = `rgb(${pal.sunRgb})`;
  ctx.lineWidth = 1.7;

  ctx.beginPath();
  ctx.arc(x, y, 20, 0, TAU);
  ctx.stroke();

  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * 23.5, y + Math.sin(a) * 23.5);
    ctx.lineTo(x + Math.cos(a) * 29, y + Math.sin(a) * 29);
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(x, y, 10.5, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawMoonIcon(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, info: MoonInfo, pal: Palette) {
  drawGlow(ctx, x, y, 56, pal.moonRgb, 0.3);

  ctx.save();
  ctx.shadowColor = pal.outline;
  ctx.shadowBlur = 8;
  ctx.strokeStyle = `rgba(${pal.moonRgb}, 0.95)`;
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.arc(x, y, radius + 8.5, 0, TAU);
  ctx.stroke();

  // Dark disc, then the lit part on top.
  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fillStyle = pal.discDark;
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, radius - 1.2, 0, TAU);
  ctx.clip();
  ctx.translate(x, y);
  if (!info.waxing) ctx.scale(-1, 1); // Waning: mirror so the lit limb sits on the left.

  // Lit limb: right semicircle, top → bottom.
  ctx.beginPath();
  ctx.arc(0, 0, radius, -Math.PI / 2, Math.PI / 2, false);

  // Terminator: half-ellipse from bottom back to top. For a waxing Moon the
  // terminator crosses the equator at x = r·cos(φ) = r·(1 − 2·illumination).
  const terminatorX = radius * (1 - 2 * info.illumination);
  const semi = Math.max(Math.abs(terminatorX), 0.001);
  if (terminatorX >= 0) {
    ctx.ellipse(0, 0, semi, radius, 0, Math.PI / 2, -Math.PI / 2, true); // bulge right (crescent)
  } else {
    ctx.ellipse(0, 0, semi, radius, 0, Math.PI / 2, (3 * Math.PI) / 2, false); // bulge left (gibbous)
  }
  ctx.closePath();
  ctx.fillStyle = `rgb(${pal.moonRgb})`;
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = `rgba(${pal.moonRgb}, 0.5)`;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

function drawEdgeArrow(
  ctx: CanvasRenderingContext2D,
  arrow: EdgeArrow,
  viewportWidth: number,
  viewportHeight: number,
  accentRgb: string,
  label: string,
  pal: Palette,
) {
  ctx.save();
  ctx.translate(arrow.x, arrow.y);
  ctx.rotate(arrow.angle);
  ctx.beginPath();
  ctx.moveTo(17, 0);
  ctx.lineTo(2.5, -10.5);
  ctx.lineTo(2.5, -4.5);
  ctx.lineTo(-17, -4.5);
  ctx.lineTo(-17, 4.5);
  ctx.lineTo(2.5, 4.5);
  ctx.lineTo(2.5, 10.5);
  ctx.closePath();
  ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
  ctx.shadowBlur = 8;
  ctx.fillStyle = `rgb(${accentRgb})`;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowColor = "transparent";
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = pal.outline;
  ctx.stroke();
  ctx.restore();

  const back = 42;
  const lx = arrow.x - Math.cos(arrow.angle) * back;
  const ly = arrow.y - Math.sin(arrow.angle) * back;
  drawTag(ctx, label, lx, ly, accentRgb, pal, { width: viewportWidth, minY: 16, maxY: Math.max(16, viewportHeight - 16) });
}

/* ------------------------------------------------------------------ */
/* Scene layers                                                        */
/* ------------------------------------------------------------------ */

type PathPoint = { x: number; y: number; above: boolean; az: number; alt: number };

/**
 * Draw one predicted path for the selected day.
 * Solid above the horizon, dashed below it. On the Sun path the golden-hour
 * band (Sun −4° … +6°) and the blue-hour band (Sun −6° … −4°) are drawn as
 * thicker coloured sections, so the hour windows can be read from the path.
 */
function drawTrajectory(
  ctx: CanvasRenderingContext2D,
  samples: TrajectorySample[],
  body: "sun" | "moon",
  view: CameraView,
  pal: Palette,
) {
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.shadowColor = "rgba(0, 0, 0, 0.35)";
  ctx.shadowBlur = 4;

  const pointAt = (position: HorizontalPosition): PathPoint | null => {
    const p = projectToScreen(position.azimuth, position.altitude, view);
    const sane = p.inFront && Number.isFinite(p.x) && Number.isFinite(p.y) && Math.abs(p.x) < 40000 && Math.abs(p.y) < 40000;
    return sane ? { x: p.x, y: p.y, above: position.altitude >= 0, az: position.azimuth, alt: position.altitude } : null;
  };

  const styleFor = (alt: number, above: boolean): { color: string; width: number; dash: number[] } => {
    if (body === "moon") {
      return { color: above ? pal.moonArcAbove : pal.moonArcBelow, width: above ? 2.1 : 1.6, dash: above ? [] : [5, 7] };
    }
    if (alt >= GOLDEN_HOUR_HIGH) return { color: pal.sunArcAbove, width: 2.3, dash: above ? [] : [6, 6] };
    if (alt >= GOLDEN_HOUR_LOW) return { color: pal.hourGolden, width: 4.4, dash: above ? [] : [8, 5] };
    if (alt >= BLUE_HOUR_LOW) return { color: pal.hourBlue, width: 3.4, dash: above ? [] : [2, 4] };
    return { color: pal.sunArcBelow, width: 1.5, dash: [5, 7] };
  };

  const stroke = (a: PathPoint, b: PathPoint, alt: number, above: boolean) => {
    const s = styleFor(alt, above);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.setLineDash(s.dash);
    ctx.lineWidth = s.width;
    ctx.strokeStyle = s.color;
    ctx.stroke();
  };

  /** Where a path crosses the horizon between two samples, so solid stops at 0°. */
  const horizonPoint = (a: PathPoint, b: PathPoint): PathPoint | null => {
    if (a.above === b.above) return null;
    const t = (0 - a.alt) / (b.alt - a.alt);
    if (!(t > 0 && t < 1)) return null;
    const az = wrap360(a.az + wrap180(b.az - a.az) * t);
    const p = projectToScreen(az, 0, view);
    if (!p.inFront || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
    return { x: p.x, y: p.y, above: false, az, alt: 0 };
  };

  let previous: PathPoint | null = null;
  for (const sample of samples) {
    const position = body === "sun" ? sample.sun : sample.moon;
    const current = pointAt(position);
    if (previous && current) {
      const cross = horizonPoint(previous, current);
      if (cross) {
        stroke(previous, cross, previous.alt / 2, previous.above);
        stroke(cross, current, current.alt / 2, current.above);
      } else {
        stroke(previous, current, (previous.alt + current.alt) / 2, previous.above && current.above);
      }
    }
    previous = current;
  }
  ctx.setLineDash([]);
  ctx.restore();
}

/** A small diamond with its name on a path: sunrise, sunset, solar noon, moonrise, moonset. */
function drawPathMarker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  label: string,
  rgb: string,
  pal: Palette,
  width: number,
  height: number,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = pal.tagBg;
  ctx.fillRect(-5.6, -5.6, 11.2, 11.2);
  ctx.fillStyle = `rgb(${rgb})`;
  ctx.fillRect(-3.8, -3.8, 7.6, 7.6);
  ctx.restore();
  const below = y + 26 < height - 14;
  drawTag(ctx, label, x, below ? y + 26 : y - 26, rgb, pal, { width, minY: 14, maxY: height - 14 });
}

const CARDINAL_LABELS: Record<number, string> = { 0: "N", 90: "E", 180: "S", 270: "W" };

function drawHorizon(ctx: CanvasRenderingContext2D, view: CameraView, pal: Palette) {
  if (Math.abs(view.pitch) > 88) return;

  // With zero roll the horizon maps to a straight horizontal line.
  const cy = view.centerY ?? view.height / 2;
  const y = cy + Math.tan(view.pitch * RAD) * (cy / Math.tan((view.vfov * RAD) / 2));
  if (y < -4 || y > view.height + 4) return;

  ctx.save();

  // Soft-ended horizontal line.
  const line = ctx.createLinearGradient(0, 0, view.width, 0);
  line.addColorStop(0, `rgba(${pal.inkRgb}, 0)`);
  line.addColorStop(0.1, `rgba(${pal.inkRgb}, 0.5)`);
  line.addColorStop(0.9, `rgba(${pal.inkRgb}, 0.5)`);
  line.addColorStop(1, `rgba(${pal.inkRgb}, 0)`);
  ctx.strokeStyle = line;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(0, y);
  ctx.lineTo(view.width, y);
  ctx.stroke();

  // Ticks every 15°, cardinals taller with N / E / S / W.
  const halfFov = view.hfov / 2;
  for (let az = 0; az < 360; az += 15) {
    if (Math.abs(wrap180(az - view.heading)) > Math.min(89, halfFov + 2)) continue;
    const point = projectToScreen(az, 0, view);
    if (!point.inFront) continue;
    const x = point.x;
    if (x < 12 || x > view.width - 12) continue;

    const cardinal = az % 90 === 0;
    const tickLength = cardinal ? 14 : 6;
    ctx.strokeStyle = `rgba(${pal.inkRgb}, ${cardinal ? 0.88 : 0.4})`;
    ctx.lineWidth = cardinal ? 1.75 : 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - tickLength);
    ctx.stroke();

    if (cardinal) {
      ctx.font = `700 12px ${FONT_STACK}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
      ctx.shadowBlur = 6;
      ctx.fillStyle = `rgb(${pal.inkRgb})`;
      ctx.fillText(CARDINAL_LABELS[az], x, y - tickLength - 5);
      ctx.shadowBlur = 0;
      ctx.shadowColor = "transparent";
    }
  }

  // Small horizon caption near the left edge.
  ctx.font = `600 10px ${FONT_STACK}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
  ctx.shadowBlur = 5;
  ctx.fillStyle = `rgba(${pal.inkRgb}, 0.7)`;
  ctx.fillText("HORIZON 0°", 12, y - 6);

  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

const SENSOR_WAIT_MS = 1500;
const SENSOR_SMOOTHING_MS = 85;

export default function ArCanvas({
  sun,
  moon,
  samples,
  markers,
  night,
  hfov,
  vfov,
  calibration,
  declination,
  insets,
  sampling,
  onSensorModeChange,
  onHeading,
  onSensorHealth,
  onCompassSample,
  focusRequest = null,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const latestRef = useRef({ sun, moon, samples, markers, night, hfov, vfov, calibration, declination, insets, sampling, focusRequest });
  useEffect(() => {
    latestRef.current = { sun, moon, samples, markers, night, hfov, vfov, calibration, declination, insets, sampling, focusRequest };
  }, [sun, moon, samples, markers, night, hfov, vfov, calibration, declination, insets, sampling, focusRequest]);
  /* The last pick this drawing loop has already turned to. */
  const appliedFocusRef = useRef({ seq: 0, initialised: false });

  // Compass health and figure-of-eight samples for the parent screen.
  const healthCallbackRef = useRef<Props["onSensorHealth"]>(onSensorHealth);
  useEffect(() => {
    healthCallbackRef.current = onSensorHealth;
  }, [onSensorHealth]);
  const sampleCallbackRef = useRef<Props["onCompassSample"]>(onCompassSample);
  useEffect(() => {
    sampleCallbackRef.current = onCompassSample;
  }, [onCompassSample]);
  const accuracyRef = useRef<number | null>(null);
  const sampleAtRef = useRef(0);

  const modeCallbackRef = useRef(onSensorModeChange);
  useEffect(() => {
    modeCallbackRef.current = onSensorModeChange;
  }, [onSensorModeChange]);

  // Report the live compass numbers at most a few times per second.
  const headingCallbackRef = useRef<Props["onHeading"]>(onHeading);
  useEffect(() => {
    headingCallbackRef.current = onHeading;
  }, [onHeading]);
  const headingReportRef = useRef<{ key: string; at: number }>({ key: "none", at: 0 });
  const reportHeading = (reading: HeadingReading | null) => {
    const now = performance.now();
    const report = headingReportRef.current;
    if (reading === null) {
      if (report.key === "none") return;
      headingReportRef.current = { key: "none", at: now };
      headingCallbackRef.current?.(null);
      return;
    }
    const key = `${reading.magnetic.toFixed(1)}|${reading.declination.toFixed(2)}|${reading.pitch.toFixed(0)}`;
    if (key === report.key && now - report.at < 1500) return;
    headingReportRef.current = { key, at: now };
    headingCallbackRef.current?.(reading);
  };

  const sizeRef = useRef({ width: 0, height: 0, dpr: 1 });
  const dragRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const sensorRef = useRef({
    mode: "pending" as SensorMode,
    targetHeading: 0,
    targetPitch: 0,
    hasTarget: false,
    heading: 0,
    pitch: 0,
    hasSmoothed: false,
    manualHeading: 0,
    manualPitch: 10,
    manualInit: false,
    panHeading: 0,
    panPitch: 0,
  });

  const reportMode = (mode: SensorMode) => {
    const sensor = sensorRef.current;
    if (sensor.mode === mode) return;
    sensor.mode = mode;
    modeCallbackRef.current(mode);
  };

  const initManualView = () => {
    const sensor = sensorRef.current;
    if (sensor.manualInit) return;
    const { sun: currentSun, moon: currentMoon } = latestRef.current;
    // Start on whichever body is higher in the sky.
    const target = currentSun.altitude >= currentMoon.altitude ? currentSun : currentMoon;
    sensor.manualHeading = target.azimuth;
    // Look at the body when it is near the horizon or higher; otherwise rest on the horizon.
    sensor.manualPitch = target.altitude > -5 ? clamp(target.altitude - 3, 0, 70) : 8;
    sensor.manualInit = true;
  };

  /* ---------------- Canvas sizing (ResizeObserver) ---------------- */

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const apply = () => {
      const rect = wrap.getBoundingClientRect();
      const width = Math.max(1, rect.width);
      const height = Math.max(1, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const pixelWidth = Math.max(1, Math.round(width * dpr));
      const pixelHeight = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      sizeRef.current = { width, height, dpr: pixelWidth / width };
    };

    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(wrap);
    window.addEventListener("resize", apply);
    window.addEventListener("orientationchange", apply);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", apply);
      window.removeEventListener("orientationchange", apply);
    };
  }, []);

  /* ---------------- Orientation sensors ---------------- */

  useEffect(() => {
    let active = true;
    let gotAbsolute = false;
    let absoluteSeen = false;
    let accuracy: number | null = null;
    let lastHealthKey = "";

    const reportHealth = () => {
      const key = `${absoluteSeen}|${accuracy}`;
      if (key === lastHealthKey) return;
      lastHealthKey = key;
      healthCallbackRef.current?.({ absolute: absoluteSeen, accuracy });
    };

    const handle = (event: DeviceOrientationEvent): boolean => {
      if (!active) return false;
      if (event.alpha == null || event.beta == null) return false;
      const gamma = typeof event.gamma === "number" ? event.gamma : 0;

      // Some phones report how well their compass is calibrated (degrees, -1 = not yet).
      const rawAccuracy = (event as DeviceOrientationEvent & { webkitCompassAccuracy?: number }).webkitCompassAccuracy;
      if (typeof rawAccuracy === "number" && Number.isFinite(rawAccuracy) && rawAccuracy !== accuracy) {
        accuracy = rawAccuracy;
        accuracyRef.current = rawAccuracy;
        reportHealth();
      }

      // iOS Safari: `deviceorientation` carries `webkitCompassHeading` (degrees from magnetic north).
      // Android `deviceorientationabsolute` alpha is also referenced to magnetic north.
      const webkit = (event as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading;
      let alpha = event.alpha;
      if (typeof webkit === "number" && Number.isFinite(webkit) && webkit >= 0) {
        alpha = alphaFromCompassHeading(webkit);
      }

      const reading = orientationToView(alpha, event.beta, gamma);
      const sensor = sensorRef.current;
      sensor.targetHeading = reading.heading;
      sensor.targetPitch = reading.pitch;
      sensor.hasTarget = true;
      if (sensor.mode !== "sensor") reportMode("sensor");
      return true;
    };

    // Prefer `deviceorientationabsolute` (Android Chrome); fall back to `deviceorientation`.
    const onAbsolute = (event: Event) => {
      if (handle(event as DeviceOrientationEvent)) {
        gotAbsolute = true;
        if (!absoluteSeen) {
          absoluteSeen = true;
          reportHealth();
        }
      }
    };
    const onRelative = (event: Event) => {
      if (gotAbsolute) return;
      handle(event as DeviceOrientationEvent);
    };

    window.addEventListener("deviceorientationabsolute", onAbsolute);
    window.addEventListener("deviceorientation", onRelative);

    // No sensor data (desktop): switch to drag-to-look.
    const fallback = window.setTimeout(() => {
      if (!active) return;
      if (sensorRef.current.mode === "pending") {
        initManualView();
        healthCallbackRef.current?.({ absolute: false, accuracy: null });
        reportMode("drag");
      }
    }, SENSOR_WAIT_MS);

    return () => {
      active = false;
      window.clearTimeout(fallback);
      window.removeEventListener("deviceorientationabsolute", onAbsolute);
      window.removeEventListener("deviceorientation", onRelative);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------------- Drag to pan and tilt ---------------- */

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    dragRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* pointer capture is optional */
    }
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;

    const { hfov: currentHfov, vfov: currentVfov } = latestRef.current;
    const { width, height } = sizeRef.current;
    const sensor = sensorRef.current;

    // "Grab the sky": the view follows the finger.
    const deltaHeading = -dx * (currentHfov / Math.max(1, width));
    const deltaPitch = dy * (currentVfov / Math.max(1, height));

    if (sensor.mode === "sensor") {
      sensor.panHeading = wrap180(sensor.panHeading + deltaHeading);
      sensor.panPitch = clamp(sensor.panPitch + deltaPitch, -85, 85);
    } else {
      initManualView();
      sensor.manualHeading = wrap360(sensor.manualHeading + deltaHeading);
      sensor.manualPitch = clamp(sensor.manualPitch + deltaPitch, -85, 85);
      if (sensor.mode === "pending") reportMode("drag");
    }
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* capture may already be released */
    }
  };

  /* ---------------- Draw loop ---------------- */

  const drawScene = (ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, width: number, height: number, dpr: number, dt: number) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const props = latestRef.current;
    const sensor = sensorRef.current;
    initManualView();

    /* Turn to the picked body once for each new pick (Sun or Moon, calculated). */
    const request = props.focusRequest;
    if (request && request.seq > 0) {
      const applied = appliedFocusRef.current;
      // A pick made before this canvas was first drawn is applied on the first frame too.
      if (!applied.initialised || applied.seq !== request.seq) {
        applied.initialised = true;
        applied.seq = request.seq;
        const target = request.body === "sun" ? props.sun : props.moon;
        // Look at the body when it is near the horizon or higher; otherwise rest on the horizon.
        const lookPitch = target.altitude > -5 ? clamp(target.altitude - 3, 0, 70) : 8;
        if (sensor.mode === "sensor" && sensor.hasTarget) {
          sensor.panHeading = wrap180(target.azimuth - sensor.heading - props.declination - props.calibration);
          sensor.panPitch = clamp(lookPitch - sensor.pitch, -85, 85);
        } else {
          sensor.manualHeading = target.azimuth;
          sensor.manualPitch = lookPitch;
          sensor.manualInit = true;
        }
      }
    }

    let baseHeading: number;
    let basePitch: number;

    if (sensor.mode === "sensor" && sensor.hasTarget) {
      if (!sensor.hasSmoothed) {
        sensor.heading = sensor.targetHeading;
        sensor.pitch = sensor.targetPitch;
        sensor.hasSmoothed = true;
      }
      const alpha = timeBasedAlpha(dt, SENSOR_SMOOTHING_MS);
      sensor.heading = lowPassAngle(sensor.heading, sensor.targetHeading, alpha);
      sensor.pitch = lowPass(sensor.pitch, sensor.targetPitch, alpha);
      baseHeading = wrap360(sensor.heading + sensor.panHeading);
      basePitch = clamp(sensor.pitch + sensor.panPitch, -88, 88);
    } else {
      baseHeading = sensor.manualHeading;
      basePitch = sensor.manualPitch;
    }

    // baseHeading is relative to true north in drag mode, and relative to
    // magnetic north in sensor mode. Add the declination in sensor mode so the
    // sky is drawn against true north, then add the fine calibration offset.
    const trueHeading = sensor.mode === "sensor" && sensor.hasTarget ? wrap360(baseHeading + props.declination) : wrap360(baseHeading);
    // Put the optical centre in the middle of the sky area that is not covered
    // by the top strip or the dock, so the horizon is visible when pitch is 0.
    const skyTop = props.insets.top;
    const skyBottom = Math.max(skyTop + 80, height - props.insets.bottom);
    const view: CameraView = {
      heading: wrap360(trueHeading + props.calibration),
      pitch: basePitch,
      hfov: props.hfov,
      vfov: props.vfov,
      width,
      height,
      centerY: clamp((skyTop + skyBottom) / 2, 60, Math.max(60, height - 60)),
    };

    // Numbers for the readout: magnetic heading, declination, true heading.
    if (sensor.mode === "sensor" && sensor.hasTarget) {
      const magnetic = wrap360(sensor.heading);
      reportHeading({
        magnetic,
        declination: props.declination,
        trueHeading: wrap360(magnetic + props.declination),
        pitch: sensor.pitch,
      });
      // While the compass check is open, send about 12 samples per second.
      if (props.sampling) {
        const now = performance.now();
        if (now - sampleAtRef.current >= 80) {
          sampleAtRef.current = now;
          sampleCallbackRef.current?.(magnetic, sensor.pitch, accuracyRef.current);
        }
      }
    } else {
      reportHeading(null);
    }
    const pal = props.night ? NIGHT_PALETTE : DAY_PALETTE;

    drawTrajectory(ctx, props.samples, "sun", view, pal);
    drawTrajectory(ctx, props.samples, "moon", view, pal);
    drawHorizon(ctx, view, pal);

    // Named points on the paths: sunrise, sunset, solar noon, moonrise, moonset.
    for (const marker of props.markers) {
      const p = projectToScreen(marker.azimuth, marker.altitude, view);
      if (!p.inFront || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      if (p.x < -8 || p.x > width + 8 || p.y < -8 || p.y > height + 8) continue;
      drawPathMarker(ctx, p.x, p.y, marker.label, marker.body === "sun" ? pal.sunRgb : pal.moonRgb, pal, width, height);
    }

    const sunMarker = getScreenMarker(props.sun.azimuth, props.sun.altitude, view, props.insets, 30);
    const moonMarker = getScreenMarker(props.moon.azimuth, props.moon.altitude, view, props.insets, 30);

    // Every on-screen tag ends with "calculated": positions come from the engine, not from the picture.
    const sunText = `SUN ${Math.round(wrap360(props.sun.azimuth))}° ${cardinal16(props.sun.azimuth)} · ${formatSignedDegrees(props.sun.altitude)} · calculated`;
    const moonIllum = Math.round(props.moon.illumination * 100);
    const moonText = `MOON ${moonIllum}% · ${Math.round(wrap360(props.moon.azimuth))}° ${cardinal16(props.moon.azimuth)} · ${formatSignedDegrees(props.moon.altitude)} · calculated`;

    // Sun marker.
    const sunPoint = sunMarker.point;
    if (sunPoint.inFront && sunPoint.x > -16 && sunPoint.x < width + 16 && sunPoint.y > -16 && sunPoint.y < height + 16) {
      const x = clamp(sunPoint.x, 26, Math.max(26, width - 26));
      const y = clamp(sunPoint.y, 28, Math.max(28, height - 28));
      drawSunIcon(ctx, x, y, pal);
      const tagY = y + 46 > height - 14 ? y - 44 : y + 46;
      drawTag(ctx, sunText, x, tagY, pal.sunRgb, pal, { width, minY: 16, maxY: Math.max(16, height - 14) });
    }

    // Moon marker with its real phase shape.
    const moonPoint = moonMarker.point;
    if (moonPoint.inFront && moonPoint.x > -16 && moonPoint.x < width + 16 && moonPoint.y > -16 && moonPoint.y < height + 16) {
      const x = clamp(moonPoint.x, 26, Math.max(26, width - 26));
      const y = clamp(moonPoint.y, 28, Math.max(28, height - 28));
      drawMoonIcon(ctx, x, y, 12.5, props.moon, pal);
      const tagY = y + 46 > height - 14 ? y - 44 : y + 46;
      drawTag(ctx, moonText, x, tagY, pal.moonRgb, pal, { width, minY: 16, maxY: Math.max(16, height - 14) });
    }

    // Edge arrows for targets outside the safe view.
    if (sunMarker.arrow) {
      drawEdgeArrow(ctx, sunMarker.arrow, width, height, pal.sunRgb, `SUN ${formatSignedDegrees(props.sun.altitude)} · calculated`, pal);
    }
    if (moonMarker.arrow) {
      drawEdgeArrow(ctx, moonMarker.arrow, width, height, pal.moonRgb, `MOON ${moonIllum}% · calculated`, pal);
    }
  };

  useEffect(() => {
    let raf = 0;
    let last = performance.now();

    const frame = (now: number) => {
      const dt = Math.min(80, Math.max(0, now - last));
      last = now;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      const { width, height, dpr } = sizeRef.current;
      // Do not draw while this screen is hidden (another tab is open); the view keeps its state.
      if (canvas && ctx && width > 1 && height > 1 && canvas.offsetParent !== null) {
        drawScene(ctx, canvas, width, height, dpr, dt);
      }
      raf = window.requestAnimationFrame(frame);
    };

    raf = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={wrapRef}
      className="ar-overlay"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onLostPointerCapture={handlePointerEnd}
    >
      <canvas ref={canvasRef} className="ar-canvas" aria-hidden="true" />
    </div>
  );
}
