/**
 * Sunline AR icon artwork. Pure TypeScript + zlib: the PNG files are rendered
 * at build time by app/icons/[name]/route.ts, so no binary assets live in git.
 */

import { deflateSync } from "node:zlib";

export const ICON_NAMES = ["icon-192.png", "icon-512.png", "icon-maskable-512.png", "apple-touch-icon.png"] as const;
export type IconName = (typeof ICON_NAMES)[number];

export function isIconName(value: string): value is IconName {
  return (ICON_NAMES as readonly string[]).includes(value);
}

/* ---------------- PNG encoding ---------------- */

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buffer: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function encodePng(width: number, height: number, rgba: Buffer): Buffer {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    signature,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/* ---------------- Artwork ---------------- */

const SUN = { x: 0.36, y: 0.39, r: 0.112 };
const MOON = { x: 0.655, y: 0.43, r: 0.122 };

type Colour = [number, number, number];

const mix = (a: Colour, b: Colour, t: number): Colour => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function ridgeBack(u: number): number {
  return 0.735 + 0.045 * Math.sin(u * 8.5 + 0.7) + 0.02 * Math.sin(u * 19 + 2.1);
}

function ridgeFront(u: number): number {
  return 0.8 + 0.04 * Math.sin(u * 6.2 + 2.6) + 0.02 * Math.sin(u * 15 + 0.4);
}

/** Colour of the artwork at unit coordinates (u, v). Always opaque. */
function sampleArt(u: number, v: number): Colour {
  // Night sky, slightly lighter toward the horizon.
  let colour = mix([8, 15, 28], [20, 27, 44], clamp01(v / 0.64));

  // Warm glow along the horizon.
  const gx = (u - 0.5) / 0.5;
  const gy = (v - 0.7) / 0.17;
  colour = mix(colour, [214, 112, 56], Math.exp(-(gx * gx + gy * gy)) * 0.82);

  // Sun and Moon glows.
  const sdx = u - SUN.x;
  const sdy = v - SUN.y;
  const sunDist = Math.hypot(sdx, sdy);
  colour = mix(colour, [255, 170, 74], Math.exp(-Math.pow(sunDist / 0.2, 2)) * 0.5);

  const moonDist = Math.hypot(u - MOON.x, v - MOON.y);
  colour = mix(colour, [150, 175, 230], Math.exp(-Math.pow(moonDist / 0.17, 2)) * 0.22);

  // Back ridge silhouette.
  if (v > ridgeBack(u)) colour = [23, 19, 32];

  // Moon: bright disc with an offset shadow disc → crescent (lit on the right).
  const shadowDist = Math.hypot(u - (MOON.x - 0.05), v - (MOON.y - 0.032));
  if (moonDist < MOON.r && shadowDist > MOON.r * 0.88) colour = [228, 237, 255];

  // Front ridge silhouette.
  if (v > ridgeFront(u)) colour = [5, 8, 14];

  // Sun disc on top.
  if (sunDist < SUN.r) colour = [255, 198, 92];

  return colour;
}

/** Signed distance to a rounded square in unit coordinates (negative = inside). */
function roundedSquareDistance(u: number, v: number, radius: number): number {
  const qx = Math.abs(u - 0.5) - (0.5 - radius);
  const qy = Math.abs(v - 0.5) - (0.5 - radius);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}

type RenderOptions = { maskable?: boolean; rounded?: boolean; scale?: number };

function renderPixels(size: number, { maskable = false, rounded = true, scale = 1 }: RenderOptions): Buffer {
  const rgba = Buffer.alloc(size * size * 4);
  const samples = 3;
  const cornerRadius = 0.225;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let hits = 0;

      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const u = (x + (sx + 0.5) / samples) / size;
          const v = (y + (sy + 0.5) / samples) / size;

          if (rounded && !maskable && roundedSquareDistance(u, v, cornerRadius) > 0) continue;

          const colour = sampleArt(0.5 + (u - 0.5) / scale, 0.5 + (v - 0.5) / scale);
          sumR += colour[0];
          sumG += colour[1];
          sumB += colour[2];
          hits += 1;
        }
      }

      const index = (y * size + x) * 4;
      if (hits > 0) {
        rgba[index] = Math.round(sumR / hits);
        rgba[index + 1] = Math.round(sumG / hits);
        rgba[index + 2] = Math.round(sumB / hits);
        rgba[index + 3] = Math.round((hits / (samples * samples)) * 255);
      }
    }
  }

  return rgba;
}

function renderIconPng(size: number, options: RenderOptions = {}): Buffer {
  return encodePng(size, size, renderPixels(size, options));
}

/** Render one of the manifest icons as PNG data. */
export function renderIcon(name: IconName): Buffer {
  switch (name) {
    case "icon-192.png":
      return renderIconPng(192);
    case "icon-512.png":
      return renderIconPng(512);
    case "icon-maskable-512.png":
      return renderIconPng(512, { maskable: true, rounded: false, scale: 0.8 });
    case "apple-touch-icon.png":
      return renderIconPng(180, { maskable: true, rounded: false, scale: 0.86 });
  }
}
