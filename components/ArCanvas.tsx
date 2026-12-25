"use client";

import { useEffect, useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import {
  RAD,
  TAU,
  alphaFromCompassHeading,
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

export type SensorMode = "pending" | "sensor" | "drag";

type Props = {
  sun: HorizontalPosition;
  moon: MoonInfo;
  samples: TrajectorySample[];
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

function drawTag(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, accentRgb: string, pal: Palette) {
  ctx.save();
  ctx.font = `600 11px ${FONT_STACK}`;
  const textWidth = ctx.measureText(text).width;
  const boxW = Math.ceil(textWidth) + 28;
  const boxH = 21;
  const x0 = x - boxW / 2;
  const y0 = y - boxH / 2;
  roundedRect(ctx, x0, y0, boxW, boxH, 10.5);
  ctx.fillStyle = pal.tagBg;
  ctx.fill();
  ctx.fillStyle = `rgb(${accentRgb})`;
  ctx.beginPath();
  ctx.arc(x0 + 10.5, y, 2.6, 0, TAU);
  ctx.fill();
  ctx.fillStyle = pal.tagText;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x0 + 17, y + 0.5);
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
  const maxX = Math.max(76, viewportWidth - 76);
  const lx = clamp(arrow.x - Math.cos(arrow.angle) * back, 76, maxX);
  const ly = clamp(arrow.y - Math.sin(arrow.angle) * back, 16, Math.max(16, viewportHeight - 16));
  drawTag(ctx, label, lx, ly, accentRgb, pal);
}

/* ------------------------------------------------------------------ */
/* Scene layers                                                        */
/* ------------------------------------------------------------------ */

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

  let previous: { x: number; y: number; above: boolean } | null = null;

  for (const sample of samples) {
    const position = body === "sun" ? sample.sun : sample.moon;
    const point = projectToScreen(position.azimuth, position.altitude, view);
    const sane =
      point.inFront &&
      Number.isFinite(point.x) &&
      Number.isFinite(point.y) &&
      Math.abs(point.x) < 40000 &&
      Math.abs(point.y) < 40000;
    const current = sane ? { x: point.x, y: point.y, above: position.altitude >= 0 } : null;

    if (previous && current) {
      const above = previous.above && current.above;
      ctx.beginPath();
      ctx.moveTo(previous.x, previous.y);
      ctx.lineTo(current.x, current.y);
      ctx.setLineDash(above ? [] : [5, 7]);
      ctx.lineWidth = above ? 2.1 : 1.6;
      ctx.strokeStyle =
        body === "sun"
          ? above
            ? pal.sunArcAbove
            : pal.sunArcBelow
          : above
            ? pal.moonArcAbove
            : pal.moonArcBelow;
      ctx.stroke();
    }
    previous = current;
  }

  ctx.restore();
}

const CARDINAL_LABELS: Record<number, string> = { 0: "N", 90: "E", 180: "S", 270: "W" };

function drawHorizon(ctx: CanvasRenderingContext2D, view: CameraView, pal: Palette) {
  if (Math.abs(view.pitch) > 88) return;

  // With zero roll the horizon maps to a straight horizontal line.
  const cy = view.height / 2;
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

export default function ArCanvas({ sun, moon, samples, night, hfov, vfov, calibration, declination, insets, onSensorModeChange, onHeading }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const latestRef = useRef({ sun, moon, samples, night, hfov, vfov, calibration, declination, insets });
  useEffect(() => {
    latestRef.current = { sun, moon, samples, night, hfov, vfov, calibration, declination, insets };
  }, [sun, moon, samples, night, hfov, vfov, calibration, declination, insets]);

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

    const handle = (event: DeviceOrientationEvent): boolean => {
      if (!active) return false;
      if (event.alpha == null || event.beta == null) return false;
      const gamma = typeof event.gamma === "number" ? event.gamma : 0;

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
      if (handle(event as DeviceOrientationEvent)) gotAbsolute = true;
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
    const view: CameraView = {
      heading: wrap360(trueHeading + props.calibration),
      pitch: basePitch,
      hfov: props.hfov,
      vfov: props.vfov,
      width,
      height,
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
    } else {
      reportHeading(null);
    }
    const pal = props.night ? NIGHT_PALETTE : DAY_PALETTE;

    drawTrajectory(ctx, props.samples, "sun", view, pal);
    drawTrajectory(ctx, props.samples, "moon", view, pal);
    drawHorizon(ctx, view, pal);

    const sunMarker = getScreenMarker(props.sun.azimuth, props.sun.altitude, view, props.insets, 30);
    const moonMarker = getScreenMarker(props.moon.azimuth, props.moon.altitude, view, props.insets, 30);

    const moonText = `MOON ${Math.round(props.moon.illumination * 100)}% ${formatSignedDegrees(props.moon.altitude)}`;

    // Sun marker.
    const sunPoint = sunMarker.point;
    if (sunPoint.inFront && sunPoint.x > -16 && sunPoint.x < width + 16 && sunPoint.y > -16 && sunPoint.y < height + 16) {
      const x = clamp(sunPoint.x, 26, Math.max(26, width - 26));
      const y = clamp(sunPoint.y, 28, Math.max(28, height - 28));
      drawSunIcon(ctx, x, y, pal);
      const tagY = y + 44 > height - 12 ? y - 42 : y + 44;
      drawTag(
        ctx,
        `SUN ${formatSignedDegrees(props.sun.altitude)}`,
        clamp(x, 64, Math.max(64, width - 64)),
        clamp(tagY, 16, Math.max(16, height - 14)),
        pal.sunRgb,
        pal,
      );
    }

    // Moon marker.
    const moonPoint = moonMarker.point;
    if (moonPoint.inFront && moonPoint.x > -16 && moonPoint.x < width + 16 && moonPoint.y > -16 && moonPoint.y < height + 16) {
      const x = clamp(moonPoint.x, 26, Math.max(26, width - 26));
      const y = clamp(moonPoint.y, 28, Math.max(28, height - 28));
      drawMoonIcon(ctx, x, y, 12.5, props.moon, pal);
      const tagY = y + 44 > height - 12 ? y - 42 : y + 44;
      drawTag(
        ctx,
        moonText,
        clamp(x, 80, Math.max(80, width - 80)),
        clamp(tagY, 16, Math.max(16, height - 14)),
        pal.moonRgb,
        pal,
      );
    }

    // Edge arrows for targets outside the safe view.
    if (sunMarker.arrow) {
      drawEdgeArrow(ctx, sunMarker.arrow, width, height, pal.sunRgb, "SUN", pal);
    }
    if (moonMarker.arrow) {
      drawEdgeArrow(ctx, moonMarker.arrow, width, height, pal.moonRgb, moonText, pal);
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
      if (canvas && ctx && width > 1 && height > 1) {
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
