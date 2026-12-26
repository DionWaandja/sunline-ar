"use client";

import { memo, useEffect, useRef } from "react";
import { clamp, wrap180, type TrajectorySample } from "@/lib/astro";

type Props = {
  sunAzimuth: number;
  sunAltitude: number;
  moonAzimuth: number;
  moonAltitude: number;
  moonIllumination: number;
  moonWaxing: boolean;
  latitude: number;
  /** Daily tracks, from `sampleDayTrajectory` (same positions as the icons). */
  samples: TrajectorySample[];
  /** Red Night mode. */
  night: boolean;
};

type RGB = [number, number, number];

function mix(a: RGB, b: RGB, t: number): RGB {
  const k = clamp(t, 0, 1);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function css(colour: RGB, alpha = 1): string {
  return `rgba(${Math.round(colour[0])}, ${Math.round(colour[1])}, ${Math.round(colour[2])}, ${alpha})`;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const TAU = Math.PI * 2;

/**
 * Immersive sky for the home screen: the real sky for the chosen place and
 * instant. The dome is centred on South in the northern hemisphere and on
 * North in the southern hemisphere, so the daily arcs stay in view.
 */
function SkyBackdrop({
  sunAzimuth,
  sunAltitude,
  moonAzimuth,
  moonAltitude,
  moonIllumination,
  moonWaxing,
  latitude,
  samples,
  night,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const draw = () => {
      raf = 0;
      const rect = wrap.getBoundingClientRect();
      const width = Math.max(1, rect.width);
      const height = Math.max(1, rect.height);
      const pixelWidth = Math.max(1, Math.round(width * dpr));
      const pixelHeight = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const horizonY = height * 0.675;
      const minSide = Math.min(width, height);
      const sunAlt = sunAltitude;

      /* ---------- Palette for this moment ---------- */
      let top: RGB;
      let mid: RGB;
      let horizon: RGB;
      let ridge: RGB;
      let starAlpha: number;
      let arcSun: string;
      let arcMoon: string;
      let sunColour: RGB;
      let moonColour: RGB;
      let glowStrength: number;
      let starColour: RGB;

      if (night) {
        top = [7, 2, 2];
        mid = [17, 5, 4];
        horizon = [44, 12, 9];
        ridge = [5, 1, 1];
        starAlpha = clamp(-sunAlt / 8, 0.2, 0.75) * 0.65;
        arcSun = "rgba(255, 92, 76, 0.36)";
        arcMoon = "rgba(255, 128, 110, 0.28)";
        sunColour = [255, 98, 82];
        moonColour = [255, 132, 114];
        starColour = [255, 150, 132];
        glowStrength = 0.24;
      } else {
        const day = smoothstep(-6, 8, sunAlt); // night → day
        const twilight = clamp(1 - Math.abs(sunAlt - 0.5) / 8.5, 0, 1); // warm band near the horizon
        top = mix([4, 7, 14], [9, 20, 38], day);
        mid = mix([8, 15, 29], [22, 42, 68], day);
        horizon = mix([18, 29, 47], [58, 72, 94], day);
        horizon = mix(horizon, [116, 78, 58], twilight * 0.55);
        horizon = mix(horizon, [156, 116, 76], Math.max(0, twilight - 0.42) * 0.55);
        ridge = [4, 7, 12];
        starAlpha = clamp(-sunAlt / 10, 0, 1) * 0.85;
        arcSun = "rgba(232, 196, 132, 0.42)";
        arcMoon = "rgba(200, 212, 232, 0.3)";
        sunColour = [248, 214, 158];
        moonColour = [214, 224, 240];
        starColour = [226, 233, 246];
        glowStrength = 0.3 + twilight * 0.22;
      }

      /* ---------- Sky and ground ---------- */
      const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
      sky.addColorStop(0, css(top));
      sky.addColorStop(0.6, css(mid));
      sky.addColorStop(1, css(horizon));
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, width, height);

      const ground = ctx.createLinearGradient(0, horizonY, 0, height);
      ground.addColorStop(0, css(mix(ridge, horizon, 0.22)));
      ground.addColorStop(0.3, css(ridge));
      ground.addColorStop(1, css(mix(ridge, [0, 0, 0], 0.35)));
      ctx.fillStyle = ground;
      ctx.fillRect(0, horizonY, width, height - horizonY);

      /* ---------- Stars ---------- */
      if (starAlpha > 0.01) {
        const rand = seeded(20261225);
        for (let i = 0; i < 150; i += 1) {
          const x = rand() * width;
          const y = rand() * horizonY * 0.95;
          const magnitude = Math.pow(rand(), 2.6);
          const size = 0.45 + magnitude * 1.25;
          const alpha = starAlpha * (0.3 + 0.7 * rand());
          if (alpha < 0.03) continue;
          ctx.fillStyle = css(starColour, alpha);
          ctx.beginPath();
          ctx.arc(x, y, size, 0, TAU);
          ctx.fill();
        }
      }

      /* ---------- Dome projection ---------- */
      const centreAzimuth = latitude >= 0 ? 180 : 0;
      const halfSpan = 104;
      const halfWidth = width * 0.6;
      const topY = height * 0.035;
      const toX = (azimuth: number) => width / 2 + (wrap180(azimuth - centreAzimuth) / halfSpan) * halfWidth;
      const toY = (altitude: number) => horizonY - (altitude / 90) * (horizonY - topY);
      const inDome = (azimuth: number, altitude: number) =>
        altitude >= 0 && Math.abs(wrap180(azimuth - centreAzimuth)) <= halfSpan;

      /* ---------- Daily arcs (above the horizon only) ---------- */
      const drawArc = (getter: (sample: TrajectorySample) => { azimuth: number; altitude: number }, stroke: string) => {
        ctx.save();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.2;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        let pen = false;
        for (const sample of samples) {
          const position = getter(sample);
          if (!inDome(position.azimuth, position.altitude)) {
            pen = false;
            continue;
          }
          const x = toX(position.azimuth);
          const y = toY(position.altitude);
          if (pen) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
          pen = true;
        }
        ctx.stroke();
        ctx.restore();
      };
      drawArc((sample) => sample.moon, arcMoon);
      drawArc((sample) => sample.sun, arcSun);

      /* ---------- Sun disc ---------- */
      const sunVisible = sunAlt > -0.9 && Math.abs(wrap180(sunAzimuth - centreAzimuth)) < halfSpan + 6;
      if (sunVisible) {
        const x = clamp(toX(sunAzimuth), 10, width - 10);
        const y = toY(Math.max(-0.6, sunAlt));
        const strength = glowStrength * smoothstep(-1.2, 1.5, sunAlt);
        if (strength > 0.01) {
          const glow = ctx.createRadialGradient(x, y, 0, x, y, minSide * 0.62);
          glow.addColorStop(0, css(sunColour, strength));
          glow.addColorStop(0.28, css(sunColour, strength * 0.32));
          glow.addColorStop(1, css(sunColour, 0));
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(x, y, minSide * 0.62, 0, TAU);
          ctx.fill();
        }
        if (sunAlt > -0.6) {
          const disc = Math.max(4.5, minSide * 0.014);
          ctx.fillStyle = css(sunColour, 0.96);
          ctx.beginPath();
          ctx.arc(x, y, disc, 0, TAU);
          ctx.fill();
        }
      }

      /* ---------- Moon disc with phase ---------- */
      const moonVisible = moonAltitude > -0.9 && Math.abs(wrap180(moonAzimuth - centreAzimuth)) < halfSpan + 6;
      if (moonVisible) {
        const x = clamp(toX(moonAzimuth), 10, width - 10);
        const y = toY(Math.max(-0.6, moonAltitude));
        const moonRadius = Math.max(4, minSide * 0.0125);
        const strength = 0.16 * smoothstep(-1.2, 2, moonAltitude);
        if (strength > 0.01) {
          const glow = ctx.createRadialGradient(x, y, 0, x, y, minSide * 0.34);
          glow.addColorStop(0, css(moonColour, strength));
          glow.addColorStop(1, css(moonColour, 0));
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(x, y, minSide * 0.34, 0, TAU);
          ctx.fill();
        }
        if (moonAltitude > -0.6) {
          const r = moonRadius;
          ctx.save();
          // Dark disc.
          ctx.fillStyle = night ? "rgba(30, 8, 6, 0.9)" : "rgba(10, 16, 28, 0.85)";
          ctx.beginPath();
          ctx.arc(x, y, r, 0, TAU);
          ctx.fill();
          // Lit shape.
          const k = clamp(moonIllumination, 0, 1);
          const terminator = r * (1 - 2 * k);
          const semi = Math.max(Math.abs(terminator), 0.02);
          ctx.translate(x, y);
          if (!moonWaxing) ctx.scale(-1, 1);
          ctx.beginPath();
          ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, false);
          if (terminator >= 0) ctx.ellipse(0, 0, semi, r, 0, Math.PI / 2, -Math.PI / 2, true);
          else ctx.ellipse(0, 0, semi, r, 0, Math.PI / 2, (3 * Math.PI) / 2, false);
          ctx.closePath();
          ctx.fillStyle = css(moonColour, 0.95);
          ctx.fill();
          ctx.restore();
        }
      }

      /* ---------- Horizon line ---------- */
      const line = ctx.createLinearGradient(0, 0, width, 0);
      const lineColour: RGB = night ? [255, 120, 100] : [210, 220, 236];
      line.addColorStop(0, css(lineColour, 0));
      line.addColorStop(0.18, css(lineColour, 0.22));
      line.addColorStop(0.82, css(lineColour, 0.22));
      line.addColorStop(1, css(lineColour, 0));
      ctx.strokeStyle = line;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, horizonY + 0.5);
      ctx.lineTo(width, horizonY + 0.5);
      ctx.stroke();

      /* ---------- Distant ridge silhouette ---------- */
      const ridgeLayer = (seedValue: number, heightFactor: number, colour: RGB) => {
        const rand = seeded(seedValue);
        const points: Array<{ x: number; y: number }> = [];
        const steps = 16;
        let peak = 0.2;
        for (let i = 0; i <= steps; i += 1) {
          peak = clamp(peak + (rand() - 0.5) * 0.62, 0.08, 1);
          points.push({
            x: (i / steps) * width,
            y: horizonY - peak * height * heightFactor,
          });
        }
        ctx.beginPath();
        ctx.moveTo(0, horizonY + height);
        ctx.lineTo(points[0].x, points[0].y);
        for (const point of points) ctx.lineTo(point.x, point.y);
        ctx.lineTo(width, horizonY + height);
        ctx.closePath();
        ctx.fillStyle = css(colour);
        ctx.fill();
      };
      ridgeLayer(4711, 0.085, mix(ridge, horizon, night ? 0.06 : 0.14));
      ridgeLayer(1337, 0.05, mix(ridge, [0, 0, 0], 0.15));
    };

    const schedule = () => {
      if (!raf) raf = window.requestAnimationFrame(draw);
    };

    schedule();
    const observer = new ResizeObserver(schedule);
    observer.observe(wrap);
    window.addEventListener("orientationchange", schedule);
    return () => {
      observer.disconnect();
      window.removeEventListener("orientationchange", schedule);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [
    sunAzimuth,
    sunAltitude,
    moonAzimuth,
    moonAltitude,
    moonIllumination,
    moonWaxing,
    latitude,
    samples,
    night,
  ]);

  return (
    <div ref={wrapRef} className="sky-backdrop" aria-hidden="true">
      <canvas ref={canvasRef} className="sky-canvas" />
    </div>
  );
}

export default memo(SkyBackdrop);
