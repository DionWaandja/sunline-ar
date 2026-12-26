/*
 * Downloads the public-domain Earth textures used by the Observatory into
 * public/textures/ before a build. The files are not kept in the repository,
 * so they are fetched at build time and served from the app's own origin
 * (and cached by the service worker for offline use).
 *
 * Source: NASA Visible Earth (Blue Marble: Next Generation, and Earth at
 * Night), as distributed with the three.js examples (MIT repository).
 * NASA imagery is public domain.
 *
 * The script is safe to run again: existing files that look complete are kept.
 * If the download fails but older files are present, the build continues.
 */

import { createWriteStream } from "node:fs";
import { mkdir, rename, stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import path from "node:path";

const OUT_DIR = path.join(process.cwd(), "public", "textures");

const SOURCES = [
  "https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/textures/planets/",
  "https://cdn.jsdelivr.net/gh/mrdoob/three.js@dev/examples/textures/planets/",
];

const FILES = [
  { name: "earth_atmos_2048.jpg", minBytes: 300_000 },
  { name: "earth_lights_2048.png", minBytes: 200_000 },
  { name: "earth_clouds_1024.png", minBytes: 100_000 },
];

async function good(name, minBytes) {
  try {
    const info = await stat(path.join(OUT_DIR, name));
    return info.size >= minBytes;
  } catch {
    return false;
  }
}

async function download(base, name, minBytes) {
  const response = await fetch(base + name, { redirect: "follow" });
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
    for (const base of SOURCES) {
      try {
        await download(base, file.name, file.minBytes);
        console.log(`[textures] downloaded ${file.name} from ${new URL(base).host}`);
        ok = true;
        break;
      } catch (error) {
        console.warn(`[textures] ${file.name} from ${new URL(base).host} failed: ${error.message}`);
      }
    }
    if (!ok) {
      failed += 1;
      console.warn(`[textures] could not download ${file.name}`);
    }
  }
  if (failed > 0) {
    // Do not stop the build: the Observatory shows a clear message if a texture is missing,
    // and the rest of the app does not need the textures.
    console.warn(`[textures] ${failed} texture(s) missing; the Observatory will report them.`);
  }
}

main().catch((error) => {
  console.warn(`[textures] skipped: ${error.message}`);
});
