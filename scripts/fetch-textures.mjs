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
 * The script is safe to run again: existing files that look complete are kept.
 * If a download fails, the screen falls back to a plain colour for that body
 * and the build continues.
 */

import { createWriteStream } from "node:fs";
import { mkdir, rename, stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import path from "node:path";

const OUT_DIR = path.join(process.cwd(), "public", "textures");

const THREE_BASES = [
  "https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/textures/planets/",
  "https://cdn.jsdelivr.net/gh/mrdoob/three.js@dev/examples/textures/planets/",
];
const SSS = "https://www.solarsystemscope.com/textures/download/";
const NASA_ASSETS = "https://assets.science.nasa.gov/content/dam/science/psd/solar/2023/09/p/l/";

/* name = file saved in public/textures/, urls = sources tried in order */
const FILES = [
  // Observatory (Earth)
  { name: "earth_atmos_2048.jpg", minBytes: 300_000, urls: THREE_BASES.map((b) => b + "earth_atmos_2048.jpg") },
  { name: "earth_lights_2048.png", minBytes: 200_000, urls: THREE_BASES.map((b) => b + "earth_lights_2048.png") },
  { name: "earth_clouds_1024.png", minBytes: 100_000, urls: THREE_BASES.map((b) => b + "earth_clouds_1024.png") },
  // Solar System
  { name: "2k_mercury.jpg", minBytes: 400_000, urls: [SSS + "2k_mercury.jpg"] },
  { name: "2k_venus_surface.jpg", minBytes: 400_000, urls: [SSS + "2k_venus_surface.jpg"] },
  { name: "2k_moon.jpg", minBytes: 400_000, urls: [SSS + "2k_moon.jpg"] },
  { name: "2k_mars.jpg", minBytes: 400_000, urls: [SSS + "2k_mars.jpg"] },
  { name: "2k_jupiter.jpg", minBytes: 300_000, urls: [SSS + "2k_jupiter.jpg"] },
  { name: "2k_saturn.jpg", minBytes: 100_000, urls: [SSS + "2k_saturn.jpg"] },
  { name: "2k_saturn_ring_alpha.png", minBytes: 5_000, urls: [SSS + "2k_saturn_ring_alpha.png"] },
  { name: "2k_uranus.jpg", minBytes: 40_000, urls: [SSS + "2k_uranus.jpg"] },
  { name: "2k_neptune.jpg", minBytes: 100_000, urls: [SSS + "2k_neptune.jpg"] },
  { name: "pluto_color_mapmosaic.jpg", minBytes: 200_000, urls: [NASA_ASSETS + "pluto_color_mapmosaic.jpg"] },
];

async function good(name, minBytes) {
  try {
    const info = await stat(path.join(OUT_DIR, name));
    return info.size >= minBytes;
  } catch {
    return false;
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
  if (failed > 0) {
    // Do not stop the build: the screens show a clear fallback if a texture is missing,
    // and the rest of the app does not need the textures.
    console.warn(`[textures] ${failed} texture(s) missing; the affected screens will report them.`);
  }
}

main().catch((error) => {
  console.warn(`[textures] skipped: ${error.message}`);
});
