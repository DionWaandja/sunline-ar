import { clamp } from "@/lib/astro";

type Props = {
  /** Illuminated fraction 0…1. */
  illumination: number;
  /** True while the Moon grows from new to full. */
  waxing: boolean;
  /** Outer diameter in CSS pixels. */
  size?: number;
  className?: string;
};

/**
 * Minimal Moon phase glyph (SVG). The lit limb is a half circle; the terminator
 * is a half ellipse whose width is r·|1 − 2·illumination|, so the shape is
 * correct for crescent, quarter, gibbous and full.
 */
export default function MoonGlyph({ illumination, waxing, size = 22, className }: Props) {
  const r = 9;
  const k = clamp(illumination, 0, 1);
  const terminator = r * (1 - 2 * k);
  const semi = Math.max(Math.abs(terminator), 0.02);
  // Outer limb: right half (top → bottom). Terminator: bottom → top.
  // terminator > 0 (crescent): bulge right;  terminator < 0 (gibbous): bulge left.
  const path =
    `M 0 ${-r} A ${r} ${r} 0 0 1 0 ${r} ` +
    `A ${semi.toFixed(2)} ${r} 0 0 ${terminator >= 0 ? 0 : 1} 0 ${-r} Z`;

  return (
    <svg
      className={className}
      viewBox="-12 -12 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="0" cy="0" r={r} fill="currentColor" opacity="0.16" />
      <circle cx="0" cy="0" r={r} fill="none" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1" />
      <g transform={waxing ? undefined : "scale(-1 1)"}>
        <path d={path} fill="currentColor" />
      </g>
    </svg>
  );
}
