/*
 * Downloads the surface texture maps used by the Observatory and the Solar
 * System screen into public/textures/ before a build. The files are not kept
 * in the repository; they are fetched at build time, served from the app's own
 * origin, and cached by the service worker for offline use.
 *
 * Sources (all free to use, credited in the app's help sheet and README):
 *  - Earth day / night / clouds: NASA Visible Earth (Blue Marble), as
 *    distributed with the three.js examples (MIT repository). Public domain.
 *  - Mercury, Venus, Moon, Mars, Jupiter, Saturn, Saturn's rings, Uranus,
 *    Neptune: Solar System Scope (https://www.solarsystemscope.com/textures/),
 *    CC BY 4.0, mosaics based on NASA imagery.
 *  - Pluto: NASA/JHUAPL/SwRI New Horizons global colour mosaic
 *    (science.nasa.gov, public domain).
 *
 * The Solar System Scope files also have a jsDelivr mirror, tried when the
 * official site refuses the build machine (Vercel's build IP receives 404).
 *
 * After download the textures are shrunk with sharp (when available) to the
 * widths in SHRINK: the set drops from about 9.7 MB to about 1.2 MB.
 *
 * The script is safe to run again: existing files that look complete are kept.
 * If a download fails, the screen falls back to a plain colour for that body
 * and the build continues.
 */

import { createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import path from "node:path";

const OUT_DIR = path.join(process.cwd(), "public", "textures");

const THREE_BASES = [
  "https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/textures/planets/",
  "https://cdn.jsdelivr.net/gh/mrdoob/three.js@dev/examples/textures/planets/",
];
const SSS = "https://www.solarsystemscope.com/textures/download/";
/* Mirror of the same CC BY 4.0 files, used when the official site refuses the build machine. */
const SSS_MIRROR = "https://cdn.jsdelivr.net/gh/elymas/solar-simulator@main/public/textures/";
const NASA_ASSETS = "https://assets.science.nasa.gov/content/dam/science/psd/solar/2023/09/p/l/";

/* name = file saved in public/textures/, urls = sources tried in order */
const FILES = [
  // Observatory (Earth)
  { name: "earth_atmos_2048.jpg", minBytes: 300_000, urls: THREE_BASES.map((b) => b + "earth_atmos_2048.jpg") },
  { name: "earth_lights_2048.png", minBytes: 200_000, urls: THREE_BASES.map((b) => b + "earth_lights_2048.png") },
  { name: "earth_clouds_1024.png", minBytes: 100_000, urls: THREE_BASES.map((b) => b + "earth_clouds_1024.png") },
  // Solar System
  { name: "2k_mercury.jpg", minBytes: 400_000, urls: [SSS + "2k_mercury.jpg", SSS_MIRROR + "2k_mercury.jpg"] },
  { name: "2k_venus_surface.jpg", minBytes: 400_000, urls: [SSS + "2k_venus_surface.jpg", SSS_MIRROR + "2k_venus_surface.jpg"] },
  { name: "2k_moon.jpg", minBytes: 400_000, urls: [SSS + "2k_moon.jpg", SSS_MIRROR + "2k_moon.jpg"] },
  { name: "2k_mars.jpg", minBytes: 400_000, urls: [SSS + "2k_mars.jpg", SSS_MIRROR + "2k_mars.jpg"] },
  { name: "2k_jupiter.jpg", minBytes: 300_000, urls: [SSS + "2k_jupiter.jpg", SSS_MIRROR + "2k_jupiter.jpg"] },
  { name: "2k_saturn.jpg", minBytes: 100_000, urls: [SSS + "2k_saturn.jpg", SSS_MIRROR + "2k_saturn.jpg"] },
  { name: "2k_saturn_ring_alpha.png", minBytes: 5_000, urls: [SSS + "2k_saturn_ring_alpha.png", SSS_MIRROR + "2k_saturn_ring_alpha.png"] },
  { name: "2k_uranus.jpg", minBytes: 40_000, urls: [SSS + "2k_uranus.jpg", SSS_MIRROR + "2k_uranus.jpg"] },
  { name: "2k_neptune.jpg", minBytes: 100_000, urls: [SSS + "2k_neptune.jpg", SSS_MIRROR + "2k_neptune.jpg"] },
  { name: "pluto_color_mapmosaic.jpg", minBytes: 200_000, urls: [NASA_ASSETS + "pluto_color_mapmosaic.jpg"] },
];

/**
 * Widths (pixels) the textures are shrunk to after download. The originals
 * total about 9.7 MB; at these widths the set is about 1.2 MB and still sharp
 * on a phone screen up to 1024 px wide. The step is skipped when sharp is not
 * available, so the build still works with the original files.
 */
const SHRINK = {
  "earth_atmos_2048.jpg": 1024,
  "earth_lights_2048.png": 1024,
  "earth_clouds_1024.png": 1024,
  "2k_mercury.jpg": 1024,
  "2k_venus_surface.jpg": 1024,
  "2k_moon.jpg": 1024,
  "2k_mars.jpg": 1024,
  "2k_jupiter.jpg": 1024,
  "2k_saturn.jpg": 1024,
  "2k_uranus.jpg": 512,
  "2k_neptune.jpg": 512,
  "pluto_color_mapmosaic.jpg": 1024,
};

async function good(name, minBytes) {
  try {
    const info = await stat(path.join(OUT_DIR, name));
    // A shrunk texture is smaller than the downloaded original; accept it.
    return info.size >= Math.min(minBytes, 2_000);
  } catch {
    return false;
  }
}

async function shrinkTextures() {
  let sharp;
  try {
    sharp = (await import("sharp")).default;
  } catch {
    return;
  }
  for (const [name, width] of Object.entries(SHRINK)) {
    const file = path.join(OUT_DIR, name);
    try {
      if (!(await good(name, 2_000))) continue;
      const meta = await sharp(file).metadata();
      if (!meta.width || meta.width <= width) continue;
      const temp = `${file}.opt`;
      const pipelineSharp = sharp(file).resize({ width });
      if (/\.jpe?g$/i.test(name)) await pipelineSharp.jpeg({ quality: 80 }).toFile(temp);
      else await pipelineSharp.png({ compressionLevel: 9 }).toFile(temp);
      const before = (await stat(file)).size;
      const after = (await stat(temp)).size;
      if (after < before) {
        await rename(temp, file);
        console.log(`[textures] shrunk ${name}: ${Math.round(before / 1024)} KB → ${Math.round(after / 1024)} KB`);
      } else {
        await rm(temp, { force: true });
      }
    } catch (error) {
      console.warn(`[textures] could not shrink ${name}: ${error.message}`);
    }
  }
}

async function download(url, name, minBytes) {
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
  const temp = path.join(OUT_DIR, `${name}.part`);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(temp));
  const info = await stat(temp);
  if (info.size < minBytes) throw new Error(`file too small (${info.size} bytes)`);
  await rename(temp, path.join(OUT_DIR, name));
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  let failed = 0;
  for (const file of FILES) {
    if (await good(file.name, file.minBytes)) {
      console.log(`[textures] ${file.name} already present`);
      continue;
    }
    let ok = false;
    for (const url of file.urls) {
      try {
        await download(url, file.name, file.minBytes);
        console.log(`[textures] downloaded ${file.name} from ${new URL(url).host}`);
        ok = true;
        break;
      } catch (error) {
        console.warn(`[textures] ${file.name} from ${new URL(url).host} failed: ${error.message}`);
      }
    }
    if (!ok) {
      failed += 1;
      console.warn(`[textures] could not download ${file.name}`);
    }
  }
  await shrinkTextures();
  if (failed > 0) {
    // Do not stop the build: the screens show a clear fallback if a texture is missing,
    // and the rest of the app does not need the textures.
    console.warn(`[textures] ${failed} texture(s) missing; the affected screens will report them.`);
  }
}

main().catch((error) => {
  console.warn(`[textures] skipped: ${error.message}`);
});
