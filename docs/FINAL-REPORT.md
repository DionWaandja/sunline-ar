# SUNLINE — closing report (Stage 9: performance, accessibility, offline)

**Date:** 26 December 2026
**Live app:** https://sunline-ar.vercel.app
**Verification page:** https://sunline-ar.vercel.app/debug
**Repository:** https://github.com/DionWaandja/sunline-ar (branch `main`)

This report is written in plain words. It says what was built, what was kept from the
original app, where every number comes from, what was measured, what was fixed, and what is
still open. It does **not** claim any test on a real phone. All measurements in this report
were taken in a cloud browser on a desktop-class machine (see section 5).

---

## 1. What was implemented (all stages)

| Stage | What was added |
| --- | --- |
| 1 | **Home dashboard** — live sky backdrop drawn for the place and time, live clock, Sun and Moon cards, key numbers (azimuth, altitude, sunrise, sunset, moonrise, moonset, illumination, golden and blue hour), draggable day timeline, Technical details section. Canvas start-up animation (about 2.7 s, not skippable). |
| 2 | **Observatory** — interactive 3D Earth (three.js): NASA Blue Marble day map, city lights at night, drifting cloud layer, atmosphere rim, star field turning with sidereal time, real terminator from the subsolar point, observer pin, Sun and Moon markers, low-quality switch, automatic quality drop when the frame rate stays low. |
| 3 | **Camera AR** — camera view with calculated Sun and Moon positions, paths, edge arrows, rise/set/noon markers and the day timeline; the day can be scrubbed to the minute. Positions are calculated from the ephemeris, never from image detection. |
| 4 | **Solar System** — calculated 3D map with the Sun, eight planets, the Moon and Pluto from `astronomy-engine`, real surface maps, Saturn's rings, orbit lines, asteroid belt drawn as a representation, Readable and True scale, body facts (NASA NSSDC), date/time controls, play forwards and reverse. A permanent line says what is calculated and what is exaggerated. |
| 5 | **Shared state and polish** — one shared time, place and picked-body store so all screens show the same instant and place. |
| 6 | **Seamless transitions** — 380 ms cross-fade between the four screens; the old screen stays drawn until the new one covers it, so no blank frame shows. |
| 7 | **3D Globe** — the Camera tab opens on a MapLibre GL globe with dark Esri base tiles, drag to turn, pinch/scroll zoom, two-finger tilt and bearing, fly-to buttons (My Location, Sun, Moon, Reset Globe), layer toggles, legend. Last viewed tiles (up to 400) are cached. If tiles fail offline, a drawn navy globe with grid lines takes over and **Retry map** brings the map back. |
| 8 | **Accuracy validation** — one central engine on every screen, measured against USNO, NASA/JPL Horizons DE441 and NOAA WMM2025 official test values. 63 of 63 checks pass. Full detail in `docs/ACCURACY.md`. |
| 9 | **This stage** — real performance and accessibility QA on the live production build, offline hardening, fixes, and this report. |

## 2. What was preserved from the original app

- The design, layout, colours, fonts, icons and the start-up animation.
- The four tabs (Home, Observatory, Camera, Solar System), the bottom tab bar, the dock, the
  sheets (help, compass check, legend) and the home Technical details.
- The original feature set: Home dashboard, 3D Observatory, AR camera tracker with day
  scrubbing, Solar System, 3D globe, `/debug`.
- No screen was redesigned. The Stage 9 changes are additions: CSS for skip link, touch
  sizes and focus, small landmark attributes, a service-worker precache step, a texture
  shrink step at build time, and a static `/favicon.ico` route.

## 3. Data sources and references

**In the running app (no network calls at run time except map tiles):**

| Data | Source | Note |
| --- | --- | --- |
| Sun, Moon, planets, Pluto positions | `astronomy-engine` 2.1.19 (truncated VSOP87 for planets, numerical integration for Pluto, lunar theory for the Moon) | The single engine for every screen. |
| True north / magnetic declination | NOAA/NCEI World Magnetic Model WMM2025 | Valid 2025.0–2030.0. |
| Refraction | Saemundsson's formula | One standard atmosphere. |
| Earth day, night and cloud maps | NASA Visible Earth (Blue Marble), as distributed with the three.js examples | Public domain. Shrunk at build to 1024 px. |
| Mercury, Venus, Moon, Mars, Jupiter, Saturn, Saturn ring, Uranus, Neptune maps | Solar System Scope (https://www.solarsystemscope.com/textures/), CC BY 4.0 | Shrunk at build to 1024 px (Uranus and Neptune 512 px). A jsDelivr mirror of the same files is used when the official site refuses the build machine. |
| Pluto map | NASA/JHUAPL/SwRI New Horizons global colour mosaic | Public domain. |
| Map tiles (3D globe) | Esri World Dark Grey basemap, no key | Tiles are cached by the service worker. |
| Planet facts (NSSDC) | NASA NSSDC fact sheets, accessed December 2026 | In `lib/solarFacts.ts`. |
| Raw SunCalc | `suncalc` | Shown on `/debug` only as a comparison; no screen uses it for a displayed value. |

**Accuracy references (fetched 26 December 2026 by `scripts/fetch-accuracy-refs.mjs`,
stored with URLs and queries in `lib/accuracyRefs.json`):**

- **USNO Astronomical Applications API** — celestial navigation almanac
  (`aa.usno.navy.mil/api/celnav`) and rise/set/transit (`aa.usno.navy.mil/api/rstt/oneday`),
  for London, Sydney, New York, Windhoek (Namibia) and Tromsø.
- **NASA/JPL Solar System Dynamics — Horizons API, DE441** — heliocentric vectors, apparent
  RA/Dec, distance, illumination and angular size at two instants (2026-01-15 and
  2026-07-01 UTC) for the Sun, Moon, planets and Pluto.
- **NOAA/NCEI WMM2025 official test values** — all 100 rows.
- Exact spherical geometry on a sphere of mean radius 6371.0088 km.

## 4. Accuracy validation (summary; full tables in `docs/ACCURACY.md`)

**63 of 63 checks pass.** Worst errors against the tolerance:

| Body / quantity | Worst error | Tolerance |
| --- | --- | --- |
| Sun azimuth / apparent altitude (vs USNO) | 0.07′ / 0.31′ | 0.6′ / 1.0′ |
| Sun declination / subsolar longitude | 0.77″ / 2.0″ | 18″ |
| Equation of time | 0.13 s | 3 s |
| Sunrise / sunset / solar noon | 25 s / 30 s / 28 s | 90 s / 90 s / 60 s |
| Moon azimuth / apparent altitude (vs USNO) | 0.55′ / 0.96′ | 1.0′ / 1.5′ |
| Moon distance / angular diameter (vs Horizons) | 18 km / 0.08″ | 50 km / 0.5″ |
| Moon illuminated fraction | 0.0055 points | 0.1 points |
| Moonrise / moonset | 31 s / 21 s | 90 s |
| Sun apparent direction (RA/Dec, vs Horizons) | 1.6″ | 3″ |
| Planet apparent direction (RA/Dec, vs Horizons) | 2.1″ (Mars) … 15.1″ (Neptune) | 5″ … 25″ |
| Planet heliocentric vector (vs Horizons) | 2,197 km (Venus) … 339,051 km (Neptune) | 3,500 km … 500,000 km |
| Pluto direction / vector | 1.6″ / 138,234 km | 5″ / 250,000 km |
| Refraction ≥ 8° / < 8° altitude | 1.1″ / 60.3″ | 7.2″ / 108″ |
| Parallax (Sun / Moon) | 0.0018″ / 0.11″ | 0.05″ / 1.0″ |
| WMM2025 declination | 0.0050° | 0.01° |
| Geometry (terminator, antipode, great-circle, antimeridian) | exact to 10⁻¹² or better; 1.9″ against the USNO subsolar direction | see table |

In plain words: the Sun is right in the sky to about 4 arcseconds, the Moon to about 3
arcseconds before refraction; rise, set and noon agree with USNO to half a minute or better.

## 5. Performance numbers (live production build)

**Device and browser class.** All numbers below were measured on the live site
(https://sunline-ar.vercel.app) in a cloud browser: **Playwright Chromium, desktop-class
machine (24 CPU cores, 32 GB RAM, ANGLE Intel UHD Graphics GPU, no phone hardware)**. Phone
size = 390×844 viewport with touch and 3× pixel density emulation; desktop = 1440×900. This
is **not a real phone**, and the GPU is not a phone GPU. Frame rates on a real phone will
differ.

**Method.** FCP, LCP, CLS and long tasks come from `PerformanceObserver` (buffered), set up
before page load, on a new browser profile each run. Bundle weights are the sum of
`decodedBodySize` of resource entries (JS, CSS, textures) after visiting the tab; the service
worker serves cached files, so transfer size is not a useful number. FPS is counted with
`requestAnimationFrame` over 2.5–3 s while the tab is visible.

| Tab | Size | FCP | LCP | CLS | Long tasks | JS loaded | CSS | Textures |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Home | phone | 204 ms | 336 ms | 0 | 1 (62 ms) | 629 KB (9 files) | 105 KB | — |
| Home | desktop | 224 ms | 324 ms | 0 | 1 (64 ms) | 629 KB | 105 KB | — |
| Observatory | phone | (same page) | | 0 | max 296 ms, plus ~50 tasks of 110–190 ms while the 3D scene runs | 1,203 KB total | 105 KB | 630 KB (3) |
| Observatory | desktop | (same page) | | 0 | max 231 ms | 1,203 KB total | 105 KB | 630 KB (3) |
| Camera (globe) | phone | (same page) | | 0.0011 | max 748 ms | 2,192 KB total | 175 KB | 630 KB |
| Camera (globe) | desktop | (same page) | | 0.0002 | max 661 ms | 2,192 KB total | 175 KB | 630 KB |
| Solar System | phone | (same page) | | 0.0012 | max 6,659 ms on first open | 2,233 KB total | 175 KB | 1,255 KB (14) |
| Solar System | desktop | (same page) | | 0.0002 | max 954 ms on first open | 2,233 KB total | 175 KB | 1,255 KB (14) |

Frame rates (same cloud browser, visible tab):

| Scene | Phone size | Desktop size |
| --- | --- | --- |
| Home | 60 fps (earlier run) | 60 fps (earlier run) |
| Observatory (3D Earth) | 15.6 fps | 14.5 fps |
| Globe idle | 2.2 fps | 10.4 fps |
| **Globe during drag** | **2.4 fps** | **10.8 fps** |
| Globe after drag | 2.4 fps | 18.8 fps |
| **Solar System animation** | **2.6 fps** | **8.4 fps** |

Earlier in this stage, with the same build family, a run measured globe drag at 19.5 fps and
idle at 4.5 fps; frame-rate readings in this headless cloud browser vary a lot between runs.
The 3D scenes are heavy for this software-rendered GPU. Both 3D tabs include automatic
quality drop when the frame rate stays low, and a manual Low quality switch. Home is fast
and stable.

**What was fixed in Stage 9 (no design change):**

1. **Textures shrunk at build** — the 13 planet/Earth maps were 9.7 MB; they are now about
   1.22 MB (1024 px wide, 512 px for Uranus and Neptune, JPEG quality 80 / PNG level 9),
   done in `scripts/fetch-textures.mjs` with `sharp` when present. The build still works if
   `sharp` is missing.
2. **Service worker precaches everything the tabs need** — after `next build`, a new script
   `scripts/write-sw-precache.mjs` writes `public/sw-precache.json` (37 JS/CSS/font files +
   13 textures = 50 entries). The service worker (version `sunline-ar-v11`) caches them in
   batches of six during install.
3. **Textures served from the app's own origin** in production, from a working source
   (jsDelivr mirror for the Solar System Scope set; the official site returned 404 from the
   Vercel build machine).
4. **Favicon** added as a static route (`app/favicon.ico/route.ts`, built from the existing
   192 px icon art) so the browser's `/favicon.ico` request no longer returns 404. This
   removes the last console error on first load.
5. **Touch targets on touch screens** — a `@media (pointer: coarse)` block in
   `app/extra.css` gives controls a minimum 44×44 px hit area.
6. **Lazy loading per tab** was already in place from earlier stages (three.js and MapLibre
   load only when their tab opens) and was kept.

**What was not changed:** the three.js and MapLibre bundles themselves. They are the main
weight (about 1.6 MB of the 2.2 MB on the Camera and Solar System tabs) and the main reason
those tabs are slow on weak GPUs. Cutting them further would mean changing the 3D scenes.

## 6. Accessibility results

Checked on the live build with **axe-core 4.10.2** (WCAG 2.0/2.1 A and AA rules) on all four
tabs at 390×844 and 1440×900, plus manual keyboard checks.

| Check | Result |
| --- | --- |
| axe-core violations (all four tabs, both sizes) | **0** (after fixes below) |
| Colour contrast of text | Pass (no axe contrast violations). Text colours on the dark surfaces were already defined with contrast in mind. |
| Skip link | Added. First Tab shows "Skip to main content"; it targets the current view (`#main-content`). |
| Landmarks | Added: every tab exposes a `main` landmark with a name. Home, Observatory and Solar System get `role="main"` on their view wrapper; Camera uses its existing `<main>`. A visually hidden `h1` ("SUNLINE") gives every page a top-level heading. |
| Heading order | Sensible per tab (one h1, then section headings). |
| Labels and names | Every button, icon control and slider has a name (text, `aria-label` or a real `<label>`). |
| Focus visible | Focus ring is defined for controls; the skip link has its own visible style. |
| Keyboard | Tabs and dock are buttons (Tab + Enter/Space); sheets (help, compass check) move focus to the close button on open and close with Escape. This was added to `components/CameraHelp.tsx` and `components/CompassCheck.tsx`. |
| Touch targets on a phone | With touch emulation, all 30 visible controls measured at or above 44×44 px. |
| Page zoom | The viewport no longer blocks zoom (`maximumScale: 1` removed from `app/layout.tsx`). |
| `prefers-reduced-motion` | Already handled in the start-up animation, Observatory, Solar System, the Earth scene, screen transitions and the CSS. Kept and not removed. |

**Fixed in Stage 9:** viewport zoom lock removed (critical axe finding); skip link added;
`main` landmarks and h1 added; sheet focus and Escape added; touch sizes enlarged on coarse
pointers; favicon 404 removed.

**Not changed:** the visual design. Some small labels kept their original small font size
where contrast passes; no text was enlarged beyond the touch-target rule.

## 7. Offline and resilience

- **Service worker version:** `sunline-ar-v11` (bumped from v9). Older caches are deleted
  on activate; the tile cache `sunline-tiles-v1` is kept across versions.
- **Fresh-profile offline test (phone size):** open Home online once, wait for the worker
  to finish installing, go offline, reload. Result: Home loads from cache; Observatory
  opens with the 3D Earth and real textures; Camera opens and, with no cached tiles for the
  new view, shows the drawn globe with the message *"Map tiles are offline. Showing the
  drawn globe with grid lines."* and a **Retry map** button; Solar System opens with the
  planet maps. No "This page couldn't load" page on any tab. (Before this stage's fix, the
  first offline visit to Observatory, Camera and Solar System failed because their lazy
  code chunks were not cached. That is fixed.)
- **Failed map tile:** clear message plus Retry map; the drawn globe keeps every control
  working. One 503 offline message in the console is expected when tiles cannot be fetched.
- **Missing texture:** Observatory and Solar System show a clear message with a retry
  instead of a blank screen; no screen shows a cached or made-up value.
- **Precache cost:** the first online load now downloads about 2.2 MB (code + textures)
  in the background so later offline use works. Textures are not loaded into the page until
  the 3D tab opens.

## 8. Tests and build

- `npx tsc --noEmit` — 0 errors.
- `npm test` — 80 tests, 80 pass, 0 fail (includes the 63 accuracy checks).
- `npm run build` — succeeds; writes `sw-precache.json` with 50 files.
- Production deployment: Vercel, commit `e3756df9` (this report is committed after it).
- Live check after deploy, at 390×844 and 1440×900: all four tabs open, **0 console
  errors**, **0 failed requests**, **0 axe violations**. Favicon and all 13 textures return
  200.

## 9. Limitations and open items

1. **No real-phone test was done.** Every measurement and interaction check was done in a
   cloud Chromium browser on a desktop-class machine. Real camera access, motion sensors,
   compass and true phone GPU speed are untested here.
2. **Frame rate in the 3D tabs is low in this test environment** (globe drag 2–11 fps, Solar
   System 3–8 fps, Observatory 15 fps, on a software-rendered GPU). Real phones with a
   hardware GPU should do better, but this is not proven. The automatic quality drop and the
   Low quality switches exist for this reason. Reducing the three.js and MapLibre bundles
   would be a further piece of work.
3. **First open of Solar System** causes one long task (about 1 s on desktop, up to 6.7 s on
   the emulated phone profile) while textures and shaders are set up.
4. **MapLibre worker file:** `public/maplibre/maplibre-gl-worker.mjs` is generated before the
   build but is not served by Vercel (404). It is no longer requested by the service worker.
   The globe works in production with MapLibre's bundled worker; if a future MapLibre update
   needs the external worker file, this needs a different hosting path.
5. **Solar System Scope textures in the Vercel build** come from a jsDelivr mirror of the
   same CC BY 4.0 files because the official site returned 404 to the build machine. File
   names and sizes match the originals; the app credits Solar System Scope.
6. **Accuracy limits** are listed in `docs/ACCURACY.md` (refraction near the horizon, lunar
   parallax, outer planets and Pluto, leap seconds, WMM2025 validity and real compass error,
   terminator near the equinox).
7. **README** still describes the app through Stage 8; this report covers Stage 9.
8. **Textures in the offline cache** make the install about 2 MB larger than before. The
   first online visit downloads this in the background; on a slow connection it may take a
   little while to finish.

## 10. Left for the owner to test on a real phone

- Camera tab: allow camera and motion access; check the AR overlay lines up with the sun
  and moon in the sky; try the compass check sheet.
- Frame rate of the 3D Earth, the 3D globe drag and the Solar System on a real phone GPU.
- Offline: open the app once online, turn on flight mode, reload, and open each tab.
- Touch feel: tab bar, dock, sliders, sheets, Retry map button.
- Location permission and manual location in Technical details.
