/*
 * Copies the MapLibre GL worker into public/maplibre/ before a build.
 *
 * MapLibre GL JS v6 loads its worker as a separate module file next to the
 * main bundle. The bundler does not emit that file, so the app serves the
 * worker from its own origin (set with setWorkerUrl in GlobeView.tsx) and the
 * service worker caches it for offline use. The file is not kept in the
 * repository, like the texture maps in public/textures/.
 */

import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";

const SRC = path.join(process.cwd(), "node_modules", "maplibre-gl", "dist", "maplibre-gl-worker.mjs");
const OUT_DIR = path.join(process.cwd(), "public", "maplibre");
const DEST = path.join(OUT_DIR, "maplibre-gl-worker.mjs");

try {
  await mkdir(OUT_DIR, { recursive: true });
  await copyFile(SRC, DEST);
  console.log("MapLibre worker copied to public/maplibre/maplibre-gl-worker.mjs");
} catch (error) {
  console.warn("MapLibre worker copy skipped:", error?.message ?? error);
}
