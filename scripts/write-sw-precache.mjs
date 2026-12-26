/**
 * Write public/sw-precache.json after `next build`.
 *
 * The service worker pre-caches the app shell and /debug from the page HTML.
 * The per-tab code (Observatory, Camera globe, Solar System) is split into
 * separate chunks, so without this list a first offline visit to those tabs
 * fails. This script lists every file the build wrote under .next/static
 * (JavaScript, CSS, fonts) plus the generated planet textures in
 * public/textures, as URL paths the service worker can cache.
 * The MapLibre worker in public/maplibre is not listed: Vercel does not serve
 * that .mjs file, and MapLibre uses its own bundled worker in production.
 *
 * Run by `npm run build` in package.json.
 */
import { readdir, stat, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const staticDir = path.join(root, ".next", "static");
const outFile = path.join(root, "public", "sw-precache.json");
const EXTENSIONS = new Set([".js", ".css", ".woff2"]);

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full)));
    else if (entry.isFile() && EXTENSIONS.has(path.extname(entry.name))) files.push(full);
  }
  return files;
}

try {
  await stat(staticDir);
  const files = await walk(staticDir);
  const urls = files
    .map((file) => "/_next/" + path.relative(path.join(root, ".next"), file).split(path.sep).join("/"))
    .sort();
  for (const [dir, prefix, extensions] of [
    ["textures", "/textures/", new Set([".jpg", ".png"])],
  ]) {
    const full = path.join(root, "public", dir);
    let entries = [];
    try {
      entries = await readdir(full, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isFile() && extensions.has(path.extname(entry.name))) {
        urls.push(prefix + entry.name);
      }
    }
  }
  await mkdir(path.dirname(outFile), { recursive: true });
  await writeFile(outFile, JSON.stringify(urls));
  console.log(`sw-precache.json: ${urls.length} files`);
} catch (error) {
  console.warn("sw-precache.json: skipped (", error?.message ?? error, ")");
}
