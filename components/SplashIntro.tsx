"use client";

import { useEffect, useRef } from "react";

type Props = {
  /** Called once when the intro has fully faded. */
  onDone: () => void;
};

/**
 * SUNLINE opening animation (galaxy theme).
 *
 * Points of light and dust drift inward on slow spiral paths. They come
 * together into the SUNLINE mark: a solar-gold ring, the sun, the horizon line
 * and the crescent Moon. A thin gold flare passes, the mark settles, the
 * wordmark appears, and the screen opens.
 *
 * - Plays on every cold start (2.7 s).
 * - Taps are ignored: the overlay swallows pointer events and has no skip.
 * - Reduced motion: a calm 1.4 s fade-in of the finished mark. Still not skippable.
 * - Canvas only: no video, no images. One requestAnimationFrame loop, ~300 dots.
 */

const DURATION = 2700;
const FADE = 520;
const CALM_DURATION = 1400;
const CALM_FADE = 420;
const CONVERGE_WINDOW = 1750;

type RGB = [number, number, number];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function rgba(colour: RGB, alpha: number): string {
  return `rgba(${colour[0]}, ${colour[1]}, ${colour[2]}, ${alpha.toFixed(4)})`;
}

const GOLD: RGB = [232, 196, 132];
const GOLD_LIGHT: RGB = [248, 224, 176];
const SILVER: RGB = [214, 224, 240];
const STAR_WHITE: RGB = [236, 240, 248];

type Particle = {
  startAngle: number;
  startRadius: number;
  targetAngle: number;
  targetRadius: number;
  delay: number;
  duration: number;
  size: number;
  alpha: number;
  colour: RGB;
  swirl: number;
};

export default function SplashIntro({ onDone }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const doneRef = useRef(false);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (!doneRef.current) {
        doneRef.current = true;
        onDone();
      }
    };

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      finish();
      return;
    }

    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const total = calm ? CALM_DURATION : DURATION;
    const fadeStart = total - (calm ? CALM_FADE : FADE);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    let width = 1;
    let height = 1;
    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    /* ---------- Static scene data (built for the current viewport) ---------- */

    const radius = clamp(Math.min(width, height) * 0.14, 30, 88);
    const cx = width / 2;
    const cy = height * 0.46;

    // Distant background stars: very faint, they stay behind the dust.
    const starRand = seeded(90210);
    const stars = Array.from({ length: 90 }, () => ({
      x: starRand() * width,
      y: starRand() * height,
      size: 0.4 + starRand() * 0.9,
      alpha: 0.12 + starRand() * 0.32,
      phase: starRand() * Math.PI * 2,
    }));

    const particles: Particle[] = [];
    if (!calm) {
      const rand = seeded(20260125);
      const arms = 3;
      for (let i = 0; i < 320; i += 1) {
        const arm = i % arms;
        const startRadius = Math.min(width, height) * (0.44 + rand() * 0.62);
        const startAngle = (arm / arms) * Math.PI * 2 + rand() * 0.95 + startRadius * 0.0021;
        const kind = rand();
        let targetRadius: number;
        let targetAngle: number;
        if (kind < 0.74) {
          // Most dust becomes the ring.
          targetAngle = rand() * Math.PI * 2;
          targetRadius = radius * (0.985 + (rand() - 0.5) * 0.045);
        } else if (kind < 0.9) {
          // Some of it becomes the Sun.
          targetAngle = rand() * Math.PI * 2;
          targetRadius = radius * 0.34 * Math.sqrt(rand());
        } else {
          // A few points settle on the crescent Moon (upper right).
          targetAngle = -0.78 + (rand() - 0.5) * 0.42;
          targetRadius = radius * (1 + (rand() - 0.5) * 0.05);
        }
        const colourRoll = rand();
        const colour = colourRoll < 0.2 ? GOLD : colourRoll < 0.34 ? SILVER : STAR_WHITE;
        particles.push({
          startAngle,
          startRadius,
          targetAngle,
          targetRadius,
          delay: rand() * 0.26,
          duration: 0.6 + rand() * 0.36,
          size: 0.55 + Math.pow(rand(), 2) * 1.7,
          alpha: 0.32 + rand() * 0.6,
          colour,
          swirl: (rand() - 0.5) * 0.55,
        });
      }
    }

    /* ---------- Drawing ---------- */

    const drawMark = (t: number, markAlpha: number) => {
      const ring = easeInOutCubic(clamp((t - 760) / 840, 0, 1));
      const sun = easeOutCubic(clamp((t - 1040) / 460, 0, 1));
      const line = easeOutCubic(clamp((t - 1140) / 540, 0, 1));
      const moon = easeOutCubic(clamp((t - 1300) / 440, 0, 1));
      const flare = clamp((t - 1440) / 860, 0, 1);

      // Soft halo behind the mark.
      if (sun > 0) {
        const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 2.2);
        halo.addColorStop(0, rgba(GOLD, 0.2 * sun * markAlpha));
        halo.addColorStop(0.45, rgba(GOLD, 0.055 * sun * markAlpha));
        halo.addColorStop(1, rgba(GOLD, 0));
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(cx, cy, radius * 2.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Thin outer orbit ring, very quiet.
      if (ring > 0.05) {
        ctx.save();
        ctx.strokeStyle = rgba(SILVER, 0.14 * ring * markAlpha);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx, cy, radius * 1.3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Gold ring, drawn clockwise from the top.
      if (ring > 0) {
        ctx.save();
        ctx.strokeStyle = rgba(GOLD, 0.95 * markAlpha);
        ctx.lineWidth = 2;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ring);
        ctx.stroke();
        // A bright leading point while the ring is being drawn.
        if (ring < 1) {
          const angle = -Math.PI / 2 + Math.PI * 2 * ring;
          const gx = cx + Math.cos(angle) * radius;
          const gy = cy + Math.sin(angle) * radius;
          const head = ctx.createRadialGradient(gx, gy, 0, gx, gy, 14);
          head.addColorStop(0, rgba(GOLD_LIGHT, 0.9 * (1 - ring * 0.5) * markAlpha));
          head.addColorStop(1, rgba(GOLD_LIGHT, 0));
          ctx.fillStyle = head;
          ctx.beginPath();
          ctx.arc(gx, gy, 14, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Sun: a warm disc with a soft centre.
      if (sun > 0) {
        const sunRadius = radius * 0.34 * sun;
        const sunGradient = ctx.createRadialGradient(cx - sunRadius * 0.3, cy - sunRadius * 0.3, 0, cx, cy, sunRadius);
        sunGradient.addColorStop(0, rgba(GOLD_LIGHT, 0.98 * markAlpha));
        sunGradient.addColorStop(1, rgba(GOLD, 0.95 * markAlpha));
        ctx.fillStyle = sunGradient;
        ctx.beginPath();
        ctx.arc(cx, cy, sunRadius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Horizon line (grows from the centre outwards).
      if (line > 0) {
        const half = radius * 1.5 * line;
        const lineY = cy + radius * 0.3;
        ctx.save();
        const lineGradient = ctx.createLinearGradient(cx - half, 0, cx + half, 0);
        lineGradient.addColorStop(0, rgba(SILVER, 0));
        lineGradient.addColorStop(0.2, rgba(SILVER, 0.85 * markAlpha));
        lineGradient.addColorStop(0.8, rgba(SILVER, 0.85 * markAlpha));
        lineGradient.addColorStop(1, rgba(SILVER, 0));
        ctx.strokeStyle = lineGradient;
        ctx.lineWidth = 1.4;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(cx - half, lineY);
        ctx.lineTo(cx + half, lineY);
        ctx.stroke();
        ctx.restore();
      }

      // Crescent Moon on the ring, upper right.
      if (moon > 0) {
        const moonAngle = -0.78;
        const mx = cx + Math.cos(moonAngle) * radius;
        const my = cy + Math.sin(moonAngle) * radius;
        const mr = radius * 0.17 * moon;
        ctx.save();
        ctx.fillStyle = rgba(SILVER, 0.96 * markAlpha);
        ctx.beginPath();
        ctx.arc(mx, my, mr, 0, Math.PI * 2);
        ctx.fill();
        // Cut a crescent with the background colour.
        ctx.globalCompositeOperation = "destination-out";
        ctx.fillStyle = "rgba(0,0,0,1)";
        ctx.beginPath();
        ctx.arc(mx + mr * 0.52, my - mr * 0.34, mr * 0.94, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Gold flare: one thin ring that expands and fades, plus a passing glow.
      if (!calm && flare > 0 && flare < 1) {
        const flareEase = easeOutCubic(flare);
        const ringRadius = radius * (0.92 + flareEase * 1.25);
        ctx.save();
        ctx.strokeStyle = rgba(GOLD_LIGHT, Math.pow(1 - flare, 2) * 0.5 * markAlpha);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        // A thin sweeps of light across the ring.
        const sweep = clamp((flare - 0.08) / 0.55, 0, 1);
        if (sweep > 0 && sweep < 1) {
          const sweepAngle = -Math.PI * 0.86 + sweep * Math.PI * 1.72;
          const sx = cx + Math.cos(sweepAngle) * radius;
          const sy = cy + Math.sin(sweepAngle) * radius;
          const sweepGlow = ctx.createRadialGradient(sx, sy, 0, sx, sy, radius * 0.72);
          sweepGlow.addColorStop(0, rgba(GOLD_LIGHT, 0.5 * Math.sin(Math.PI * sweep) * markAlpha));
          sweepGlow.addColorStop(1, rgba(GOLD_LIGHT, 0));
          ctx.fillStyle = sweepGlow;
          ctx.beginPath();
          ctx.arc(sx, sy, radius * 0.72, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    const render = (t: number) => {
      // Background.
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const background = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(width, height) * 0.7);
      background.addColorStop(0, "#0a1020");
      background.addColorStop(0.45, "#05080f");
      background.addColorStop(1, "#020307");
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, width, height);

      // Quiet background stars.
      const starsAlpha = calm ? smoothstep(0, 420, t) : smoothstep(0, 500, t);
      if (starsAlpha > 0.01) {
        for (const star of stars) {
          const twinkle = calm ? 1 : 0.72 + 0.28 * Math.sin(t * 0.0016 + star.phase);
          ctx.fillStyle = rgba(STAR_WHITE, star.alpha * starsAlpha * twinkle);
          ctx.beginPath();
          ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (calm) {
        // Calm version: the finished mark fades in and holds.
        const appear = smoothstep(0, 520, t);
        ctx.save();
        ctx.globalAlpha = 1;
        drawMark(4000, appear);
        ctx.restore();
        return;
      }

      // Galaxy dust drifting inward.
      const dustFade = smoothstep(0, 140, t);
      if (dustFade > 0) {
        for (const particle of particles) {
          const local = (t / CONVERGE_WINDOW - particle.delay) / particle.duration;
          const p = clamp(local, 0, 1);
          const eased = easeInOutCubic(p);
          const angle = particle.startAngle + eased * 1.05 + Math.sin(p * Math.PI) * particle.swirl;
          const r = particle.startRadius + (particle.targetRadius - particle.startRadius) * eased;
          const x = cx + Math.cos(angle) * r;
          const y = cy + Math.sin(angle) * r;
          const alpha = particle.alpha * dustFade * (1 - smoothstep(0.74, 1, p));
          if (alpha <= 0.01) continue;
          ctx.fillStyle = rgba(particle.colour, alpha);
          ctx.beginPath();
          ctx.arc(x, y, particle.size, 0, Math.PI * 2);
          ctx.fill();
          // Brighter specks get a tiny halo.
          if (particle.size > 1.45) {
            ctx.fillStyle = rgba(particle.colour, alpha * 0.18);
            ctx.beginPath();
            ctx.arc(x, y, particle.size * 3, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      drawMark(t, 1);
    };

    /* ---------- Timeline ---------- */

    let raf = 0;
    let startTime = 0;
    const frame = (now: number) => {
      if (finished) return;
      if (!startTime) startTime = now;
      const t = now - startTime;
      render(t);
      const fade = smoothstep(fadeStart, total, t);
      wrap.style.opacity = String(1 - fade);
      if (t >= total) {
        finish();
        return;
      }
      raf = window.requestAnimationFrame(frame);
    };
    raf = window.requestAnimationFrame(frame);

    return () => {
      finished = true;
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Taps and gestures during the intro are ignored: there is no skip.
  const swallow = (event: { preventDefault: () => void; stopPropagation: () => void }) => {
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      ref={wrapRef}
      className="intro"
      role="presentation"
      aria-hidden="true"
      onPointerDown={swallow}
      onClick={swallow}
      onDoubleClick={swallow}
      onContextMenu={swallow}
    >
      <canvas ref={canvasRef} className="intro-canvas" />
      <div className="intro-words">
        <p className="intro-word">SUNLINE</p>
        <p className="intro-sub">Solar &amp; Lunar Almanac</p>
      </div>
    </div>
  );
}
