# Sunline AR

An offline-capable, mobile-first Sun & Moon almanac and AR camera tracker for outdoor and canyon
photographers. The Home screen shows the sky, the live solar clock, Sun and Moon positions and the
whole day at a glance. The camera tab lets you point your phone at the ridge, see the real Sun and
Moon over the sky, and scrub the day to the exact minute the light clears the wall.

Built with Next.js (App Router), TypeScript, Tailwind CSS, `suncalc`, `astronomy-engine` and
`@types/suncalc`. There are no accounts, no backend database and no external API calls.

Live: https://sunline-ar.vercel.app · Verification page: https://sunline-ar.vercel.app/debug

## Features

- **Home dashboard** — a live sky backdrop drawn for the current place and time (stars, Sun and Moon
  arcs, moon phase, horizon), a large live clock with the date, minimal Sun and Moon indicators
  (icon, altitude, direction, moon phase), one panel with the key numbers (azimuth, altitude,
  sunrise, sunset, moonrise, moonset, illumination, golden and blue hour), and a draggable day
  timeline with sunrise, solar noon, sunset, moonrise, moonset, golden hour and blue hour.
  A compact **Technical details** section holds compass calibration, manual location, GPS and the
  finer numbers (instant, time zone, magnetic declination, air pressure, moon parallax and
  distance, position accuracy) plus the link to `/debug`.
- **Startup animation** — on every cold start a galaxy of light points and dust drifts inward and
  forms the SUNLINE mark with a gold ring and flare (about 2.7 s, canvas). It cannot be skipped:
  taps are ignored. With reduced motion a shorter, calmer version plays (about 1.4 s).
- **Observatory (Stage 2)** — an interactive 3D Earth (three.js) for the selected instant and
  place. Real NASA Blue Marble day map, city lights on the night side, a cloud layer that drifts a
  little faster than the ground, a thin blue atmospheric rim, and a star field that turns with
  sidereal time. The day/night terminator comes from the real subsolar point. The observer has a pin
  and a label. Drag to turn, pinch or scroll to zoom from the surface out into space (Sun and Moon
  markers, with a line that shows the direction of sunlight), twist with two fingers, double-tap a
  place to focus, plus **My location** and **Reset view** buttons. Zooming far out shows the Earth
  as a small sphere in the star field. A first-time hint fades after a few seconds or on the first
  touch. The time slider here and the Home timeline share one time state (`lib/sharedTime.ts`), so
  a time chosen on one screen is the time the other screen shows. A **Low quality** switch drops
  the clouds and pixel ratio, and the scene lowers its own detail (clouds → resolution → stars) if
  the frame rate stays low. The scene says plainly that it is a calculated view from real
  ephemerides, not a photograph. three.js loads only when the tab is opened.
- **Solar System (Stage 4)** — a calculated 3D map of the Solar System:
  - **Positions from a real ephemeris** — every planet, Earth's Moon and Pluto come from
    `astronomy-engine` (`HelioVector`, `GeoVector`, `HelioDistance`; VSOP87 theory for the
    planets, numerical integration for Pluto, a lunar theory for the Moon) for the selected
    instant. All maths is in UTC; local time is shown only for display. Positions are recomputed
    whenever the date or time changes. On 2026-12-26 00:00 UTC they agree with JPL Horizons
    (DE441) to 0.000012–0.0022 AU for the planets and Pluto, and 81 km for the Moon. The full
    per-body accuracy we claim is in `lib/solarFacts.ts` and in the help sheet.
  - **Scene** — the Sun at the centre with a drawn warm glow; the eight planets, the Moon and
    Pluto lit from the Sun's direction with real NASA/Solar System Scope surface maps (downloaded
    at build time, served from the app's own origin); Saturn's rings (real ring plane and ring
    texture); orbit lines sampled from the same engine with their real plane and tilt; an
    asteroid belt drawn as a dust ring and labelled a representation; a star field backdrop.
  - **Two labelled scales** — **Readable** compresses distances and inflates sizes, labelled
    *"distances and sizes exaggerated"*, and the planet panel names the exact size and distance
    factors for the selected body. **True scale** uses 1 AU = 20 units and real radii; planets
    smaller than a pixel get a thin ring marker.
  - **Exploration** — drag to rotate, pinch or scroll to zoom, tap a body or pick it from the
    body list to focus the camera; **Sun**, **Earth** and **Whole system** buttons; a planet
    panel with distance from the Sun, distance from Earth, current distance in km, apparent
    position (RA, Dec, elongation), orbital and rotation period, diameter, mass, mean temperature,
    moon count, the display factor in use and the accuracy note. All facts live in
    `lib/solarFacts.ts` (NASA NSSDC fact sheets, accessed December 2026).
  - **Time** — a date and time field (local time, UTC shown), −1 d / +1 d steps, play forwards
    and reverse, and **Now**; the time and the playing state are the shared store in
    `lib/sharedTime.ts`, so Home, the Observatory and the Camera follow them, and play keeps
    running when another tab opens.
  - **Honesty** — a permanent line on the screen says positions are calculated from the
    astronomy-engine ephemeris for the selected time, that sizes, distances and belt density may
    be exaggerated, and that nothing is a photograph. A legend and a help sheet say what is
    calculated and what is drawn or exaggerated.
  - **Performance and access** — the screen and the three.js scene load only when the tab opens;
    quality steps down automatically (texture size, belt points, stars, sphere detail, pixel
    ratio) when the frame rate stays low, plus a manual **Low quality** switch; the loop pauses
    when the document is hidden; all geometries, textures and materials are disposed on unmount;
    large touch targets, screen-reader labels, arrow-key navigation in the body list, and
    reduced-motion (instant camera moves).
- **Seamless transitions (Stage 6)** — moving between the four screens is a cross-fade, not a hard
  cut. The new screen fades and rises in on top while the old screen fades out below it; both use
  the same easing and the same 380 ms in every direction, and the old screen stays drawn until
  the new one covers it, so no blank frame shows. The tab bar stays live during the change, and
  tapping another tab mid-fade switches at once. Every screen is kept after its first visit (the
  3D code still loads only when its tab first opens); a screen that is not on show stops drawing
  and hides with `display: none`. With reduced motion the change is a short fade only.
  - **State carried across screens**: the time and date, the playing state, the observer's place
    (`lib/sharedLocation.ts`) and the picked body (`lib/sharedFocus.ts`) live in shared stores,
    so they are the same on every screen. The Solar System selection and view, the Observatory
    view and the Camera view are kept when you come back.
  - **Picked body**: tap the Sun or Moon card on Home, the Sun or Moon row in the Observatory, a
    body in the Solar System, or the Sun/Moon tile in the Camera dock. Without a compass, the
    Camera turns its manual view to the Sun or Moon when one of those was picked; with a compass the
    view stays on the real phone heading. The Solar System selects the picked body. Camera picks
    are of calculated positions only, never a detection in the picture.
- **Accuracy test suite and tolerance report (Stage 8)** — the one central engine is now measured
  against independent published references, and every check states its tolerance.
  - **References** — USNO Astronomical Applications API (almanac declination, GHA, altitude,
    azimuth, parallax, refraction, rise/set/transit, for London, Sydney, New York, Windhoek in
    Namibia and Tromsø), NASA/JPL Horizons DE441 (planet, Pluto and Moon vectors, apparent RA/Dec,
    illumination, angular size, distance at two instants), NOAA/NCEI official WMM2025 test values,
    and exact spherical geometry. References were fetched on 2026-12-26 by
    `scripts/fetch-accuracy-refs.mjs` and stored with their source URLs and queries in
    `lib/accuracyRefs.json`. No reference value is typed by hand.
  - **Checks** — 63 measurements in `lib/accuracy.ts` (tolerance table, measurements, known
    limits). `tests/accuracy.test.ts` prints the measured worst error next to the tolerance and
    fails when an error is outside it. `npm run accuracy` prints the same summary table.
  - **On `/debug`** — a new "Engine accuracy (tolerance report)" section shows every check with
    its worst error, tolerance and pass/fail, computed on the device from `lib/accuracy.ts`.
  - **Report** — `docs/ACCURACY.md` gives the references, exact queries, the full table and the
    known limits (refraction near the horizon, lunar parallax, outer planets and Pluto, time
    zones and leap seconds, WMM2025 validity and real compass error, terminator near the
    equinox).
  - **Accuracy suite with references and tolerances** — 63 of 63 checks pass. References: USNO
    almanac and rise/set/transit API (London, Sydney, New York, Windhoek, Tromsø), NASA/JPL
    Horizons DE441 (planet, Pluto and Moon vectors, apparent RA/Dec, distance, illumination,
    angular size), NOAA/NCEI WMM2025 official test values (100 rows), and exact spherical geometry.
    Worst errors: Sun 0.07′ azimuth and 0.31′ altitude (limits 0.6′ / 1.0′), rise/set within 30 s
    (limit 90 s); Moon 0.55′ azimuth (limit 1.0′), distance within 18 km (limit 50 km); planet
    direction 2.1″–15.1″ (limits 5″–25″); WMM2025 declination within 0.005° (limit 0.01°).
    Full tables and exact queries: [`docs/ACCURACY.md`](docs/ACCURACY.md).
  - **One engine, every screen** — Home, Observatory, Camera AR, 3D Globe, Solar System and
    `/debug` all take their Sun, Moon, planet, subsolar and sublunar values from the central
    engine modules. Raw SunCalc stays only on `/debug` as a comparison. The accuracy work found
    and fixed one engine error: the globe's sublunar point used a surface observer at 0°N 0°E
    instead of the Earth's centre, which moved the Moon's overhead point by up to ~1°.
- **Performance, accessibility and offline QA (Stage 9)** — measured on the live production build
  in a cloud browser (desktop-class machine, phone 390×844 and desktop 1440×900; **not a real
  phone**). Full numbers, sources and open items are in [`docs/FINAL-REPORT.md`](docs/FINAL-REPORT.md).
  - **Speed** — Home: first paint 0.2 s, main content 0.33 s, no layout shift, one 62 ms long task,
    629 KB of scripts. Observatory adds about 0.6 MB, the Camera globe about 1.6 MB, Solar System
    about 1.6 MB plus 1.25 MB of planet maps. Frame rates in the cloud browser: Observatory ~15 fps,
    globe drag 2–11 fps, Solar System 3–8 fps, Home 60 fps. The 3D scenes keep their automatic
    quality drop and Low quality switches.
  - **Fixes** — planet maps shrunk at build from 9.7 MB to 1.22 MB; after `next build`,
    `scripts/write-sw-precache.mjs` writes `public/sw-precache.json` (37 code/font files + 13
    textures) so the service worker caches every tab for a first offline visit; textures are served
    from the app's own origin; `/favicon.ico` is a static route (`app/favicon.ico/route.ts`) so it no
    longer returns 404; controls get a 44×44 px minimum hit area on touch screens
    (`@media (pointer: coarse)` in `app/extra.css`).
  - **Accessibility** — axe-core finds 0 WCAG 2.0/2.1 A/AA violations on all four tabs at phone and
    desktop size. Added: skip link, a named `main` landmark and hidden top heading on every tab,
    focus on open and Escape to close for the help and compass sheets, touch targets, and page zoom
    is no longer blocked (`maximumScale` removed). Reduced-motion support was already in place.
  - **Service worker** — version `sunline-ar-v11`. After one online visit every tab opens offline,
    including the 3D Earth and the planet maps. A failed map tile shows a clear message and
    **Retry map** over the drawn globe; a missing texture shows a message with a retry, never a
    blank screen.
  - **Known limits** — no real-phone test was done; 3D frame rates are low on the test GPU; first
    open of Solar System has one long pause (textures and shaders); the generated MapLibre worker
    `.mjs` is not served by Vercel (the globe uses MapLibre's bundled worker); Solar System Scope
    maps in the Vercel build come from a jsDelivr mirror of the same CC BY 4.0 files because the
    official site returned 404 to the build machine; the offline cache is about 2 MB larger.
- **3D globe (Stage 7)** — the **Camera** tab now opens on a MapLibre GL 3D globe
  (`projection: { type: 'globe' }`), with a view switcher **3D Globe | AR Camera** above the dock.
  - **Map** — dark grey base tiles (Esri, no key), scroll or pinch to zoom to the cursor, drag to
    turn the globe, two-finger tilt and bearing (`touchPitch`), and `flyTo` buttons **My Location**,
    **Sun**, **Moon** and **Reset Globe**. The service worker keeps the last viewed tiles (up to 400,
    `sunline-tiles-v1`). If tiles fail offline, a drawn dark-navy globe with graticule lines takes
    over (`FallbackGlobe.tsx`) and every layer, toggle and fly-to still works; **Retry map** brings
    the tiles back.
  - **Calculated layers** — gold Sun ground track and silver Moon ground track (24 h, sampled
    every 12 min: solid future, dashed past, with direction arrows), a pulsing teal My Location
    marker, a Sun marker at the calculated subsolar point and a Moon marker at the calculated
    sublunar point with the lit percentage. The night side is a shaded polygon. Every line is
    split at ±180° so nothing streaks across the map. All of this math lives in `lib/astro.ts`.
  - **HUD** — a collapsible floating panel (starts closed on a phone) with the colour key, the live
    lat/lng of the Sun and Moon with distance and bearing from My Location, toggles for Sun Line,
    Moon Line, Day/Night Shadow and Lat/Lng Grid, and the fly-to buttons. The dock's time scrubber,
    date and **Now** are the same shared time, so moving them moves the markers, tracks and shadow.
  - **AR Camera view** — the Stage 3 camera screen is unchanged behind the switcher; the switcher
    also sits on the AR start screen. The globe map is disposed when you switch to the camera.
  - **No new `suncalc`** — the globe uses the same validated engine, `astronomy-engine`, as every
    other screen. No `suncalc` code was added; `suncalc` stays only in the `/debug` verification
    page.
- **Navigation** — four tabs: **Home**, **Observatory**, **Camera**, **Solar System**. All four
  screens work.
- **Design** — deep midnight black, navy and charcoal surfaces, solar gold and lunar silver
  accents, amber only for live status. Manrope for UI text and Cormorant Garamond for display
  numerals, self-hosted by Next.js (offline safe).
- **AR camera view** — rear camera video behind a transparent canvas overlay.
- **Camera tracker (Stage 3)** — the Sun & Moon camera screen is now a full sky compass:
  - **Sun overlay** — Sun icon at the calculated position, with azimuth, compass point and altitude
    beside it; a smooth daily path (5-minute samples, solid above the horizon, dashed below) with a
    thick warm band for golden hour and a thick blue band for blue hour; diamond markers for
    sunrise, solar noon and sunset with their times; edge arrows with the altitude when the Sun is
    off screen.
  - **Moon overlay** — Moon icon drawn with the real phase shape and illumination %, azimuth and
    altitude beside it, edge arrow when off screen, and a daily Moon path (solid above, dashed
    below) with moonrise and moonset markers.
  - **Time travel** — step the time by −1 h, −15 min, +15 min and +1 h, or jump to the next
    sunrise, solar noon, sunset, moonrise and moonset from one row of buttons with their times.
  - **Golden and blue hour** — the readout names both windows with start and end times for the
    selected day.
  - **Sensor health strip** — always visible at the top: camera state, GPS accuracy in metres (or
    the saved place), compass accuracy (or "none, drag"), whether absolute orientation is
    available, and the magnetic declination in use. Missing or drifting sensors are stated in plain
    words.
  - **Compass check** — a short figure-of-eight flow (move the phone in a figure of eight for about
    10 seconds) that reads the compass, then reports the heading spread as good, fair or poor, and
    restarts when the sensor goes quiet. A note tells you if the phone reports no absolute
    orientation.
  - **Honest labels** — every marker tag and edge arrow ends with "calculated", the top bar shows
    a **Calculated** badge, and the readout says "Predicted, not detected by the camera". Nothing on
    the screen suggests the app found the Sun or Moon in the video: no boxes or circles are drawn
    around anything in the picture. A **?** help sheet explains calculated position, phone
    alignment, the camera picture, and golden and blue hour.
  - **Red Night** — the whole camera HUD, overlays and sheets turn red and stay readable.
  - **Layout** — the projection centre sits in the sky area that the top strip and the dock leave
    free, so the horizon and the paths stay visible. On a short landscape screen the dock fills the
    area under the top strip and scrolls inside itself. Reduced motion turns off the figure-of-eight
    animation.
- **Accurate positions** — high-precision ephemeris, topocentric parallax (up to ~1° for the Moon),
  and atmospheric refraction (~0.5° at the horizon, scaled for the observer's altitude above sea
  level).
- **True north** — the phone compass gives a magnetic heading; the local magnetic declination from
  WMM2025 is added to get a true heading. The readout shows magnetic heading, declination used and
  true heading. The calibrate slider is a fine correction on top of true north.
- **Location** — GPS with `enableHighAccuracy`, accuracy kept in metres and shown in the readout
  (a fix worse than 50 m is marked low accuracy), plus manual latitude, longitude and altitude.
- **Time scrubber** — slider from 0 to 1439 minutes, a date picker and a **Now** reset button.
  The selected date and minute become one real `Date` (local wall-clock time for the device's time
  zone); live mode uses the current instant.
- **Rise & set** — next sunrise, sunset, moonrise and moonset in the observer's local time.
- **Verification page** (`/debug`) — for the chosen place and time: Sun and Moon azimuth, altitude
  and illumination, the raw SunCalc values beside the corrected values, parallax, refraction,
  declination, a heading test and a projection test. Also reachable from **Calibrate → Verify
  numbers**.
- **Field of view** — presets 0.5× (wide), 1× (main) and 2× (tele), plus a fine slider (30°–100°
  horizontal, vertical = 0.75 × horizontal; 1× is 60° × 45°).
- **Red Night-Vision Mode** — tints the HUD, the canvas and the camera feed red.
- **Works offline** — web app manifest, service worker (`sunline-ar-v11`) and a cached app shell
  (including `/debug`). The worker also caches every per-tab code chunk and every planet texture
  listed in `/sw-precache.json`, so after one online visit each tab opens offline from a fresh
  start. The last position and its accuracy are cached for offline starts. The service worker is
  registered by the app shell, so the Home screen alone is enough to fill the cache. Map tiles
  viewed on the 3D globe are kept in a second cache (`sunline-tiles-v1`, up to 400 tiles) that
  survives app updates.
- **Fixed calculated markers** — the Sun and Moon markers in the Camera view are never draggable.
  With a compass active, only the phone heading and tilt move the view; a swipe does not move the
  sky or nudge the markers. Without a compass, a drag pans and tilts the manual view only. The
  markers are always drawn at the exact projected point for their calculated azimuth and altitude,
  or replaced by an edge arrow when off screen. On the 3D Globe and the drawn fallback, dragging
  turns the Earth under the markers; the Sun and Moon stay at the calculated subsolar and sublunar
  points. In the Observatory and Solar System, dragging only moves the camera, never a body.
- **Desktop testing** — with no orientation sensors, drag the sky to pan and tilt. With a compass
  active, a drag does not move the sky. In the Observatory a mouse drag turns the Earth, the wheel
  zooms and a double click focuses on a place.
- **Earth textures** — the Observatory downloads its three textures (day map, night lights, clouds)
  from the NASA Visible Earth imagery distributed with the three.js examples (public domain) into
  `public/textures/` at build time (`scripts/fetch-textures.mjs`, run by `prebuild`). Nothing is
  hotlinked at runtime; the service worker caches `/textures/` after the first visit.

## Run locally

```bash
npm install
npm run textures   # download the Earth textures into public/textures (also runs before build)
npm run dev        # http://localhost:3000
npm run build      # production build (downloads missing textures first)
npm run start      # serve the production build
npm run typecheck  # tsc --noEmit
npm test           # unit tests (node --test, TZ=UTC)
```

Camera, motion sensors and geolocation need a secure context: `https://` or `localhost`.

## How the numbers are made

- **Azimuth** — everything shown is compass degrees: 0° = N, 90° = E, 180° = S, 270° = W.
  SunCalc v1 reports radians westward from South; `suncalcAzimuthToCompass` converts with
  `azimuth × 180/π + 180`, wrapped to 0–360°.
- **Raw vs accurate** — SunCalc's own series is short: against the USNO almanac it is off by up to
  ~0.2° for the Sun and ~1° for the Moon. `getRawSunPosition` / `getRawMoonPosition` return those raw
  values for the verification page. The shown positions come from `astronomy-engine`
  (few-arcsecond accuracy, fully offline), which `getSunDetails` / `getMoonDetails` then correct:
  topocentric parallax is subtracted and atmospheric refraction is added.
- **Refraction** — Saemundsson's formula (Meeus eq. 16.4), scaled by the standard air pressure at the
  observer's altitude. About 0.485° at true altitude 0°, so a body at −0.57° appears on the horizon.
- **Parallax** — topocentric minus geocentric altitude from the ephemeris; horizontal parallax is
  `asin(R_earth / distance)` (about 0.9°–1.02° for the Moon, 9″ for the Sun).
- **Magnetic declination** — WMM2025 (degree 12, valid 2025.0–2030.0), coefficients embedded from
  the official NOAA/NCEI `WMM2025.COF` file (`lib/geomag.ts`). True heading = magnetic heading +
  declination (east positive). Both Android `deviceorientationabsolute` alpha and iOS
  `webkitCompassHeading` are referenced to magnetic north.
- **Time** — `instantFromLocalDay(day, minutes)` turns the date picker and slider into one absolute
  `Date`; live mode uses `new Date(now)` each second. Every calculation (icons, arcs, rise/set,
  verification page) uses that instant.
- **Day timeline** — for the local calendar day, sunrise/sunset and moonrise/moonset are the next
  events after local midnight that fall inside the day; solar noon is the Sun’s upper transit from
  `astronomy-engine`; golden hour is Sun apparent altitude −4°…+6°, blue hour −6°…−4°, with
  crossings found by a 10-minute scan and bisection (`lib/day.ts`).
- **Rise & set** — searched with the same ephemeris as the icons: the standard horizon test (upper
  limb at the apparent horizon, 34′ refraction and the body radius included, horizon dip for a high
  observer).
- **Observatory directions** — `getSubsolarPoint` / `getSublunarPoint` (lib/observatory.ts) take
  the geocentric of-date vector from `astronomy-engine` (light time and aberration included) and
  turn it into a latitude and a longitude: longitude = right ascension − Greenwich apparent
  sidereal time. The 3D Earth is drawn in an Earth-fixed frame: the Sun and Moon markers sit at
  those points, the terminator is the dot product of the surface normal with the Sun direction,
  and the star field is turned by −sidereal time. Sun and Moon distances on screen are not to
  scale (the labels and readouts give the real numbers).
- **Globe** — `getGlobeSnapshot` in `lib/astro.ts` builds everything the globe draws from the same
  engine: the subsolar and sublunar points from apparent right ascension and declination minus
  Greenwich apparent sidereal time, 24 h ground tracks sampled every 12 minutes from −12 h to
  +12 h, the night terminator as a closed polygon (latitude at each longitude from the subsolar
  latitude and longitude, closed over the pole that is in night), great-circle distance and
  initial bearing from the observer to each subpoint, and track arrows every 12 samples. Every
  track is split at ±180° with an interpolated point on the antimeridian before it is drawn.
- **Projection** — `projectToScreen` uses a pinhole model with heading, pitch and field of view.
  A body behind the camera is never drawn in the view; it gets an edge arrow only.
- **Smoothing** — sensor jitter is reduced with a time-based circular low-pass filter
  (time constant 85 ms).

## Tests

`npm test` runs 80 unit tests with Node's built-in test runner:

- `tests/accuracy.test.ts` — the accuracy suite: 63 checks against USNO, JPL Horizons (DE441),
  the official WMM2025 test values and known geometry, each with a stated tolerance. Every check
  prints its measured error and fails when the error is outside the tolerance. `npm run accuracy`
  prints the same summary table. Full report: `docs/ACCURACY.md`.

- `tests/geomag.test.ts` — WMM2025 declination against the official NOAA WMM2025 test values,
  sign checks for London, Sydney and New York, date clamping.
- `tests/observatory.test.ts` — subsolar and sublunar points: the Sun overhead on the equator at
  the March equinox, ±23.44° at the solstices, Greenwich noon longitudes for the equation of time,
  the antimeridian at midnight, Moon distance limits, and sidereal time advancing 15.04° per hour.
- `tests/compass.test.ts` — the compass check state machine: travel accumulates, settling needs a
  still window, a sudden step restarts it, grading of the heading spread, a stale sensor restarts
  the check, and moving the phone too slowly never finishes.
- `tests/solar.test.ts` — heliocentric positions of the eight planets and Pluto against JPL
  Horizons (DE441) vectors at 2026-12-26 00:00 UTC, the Moon against Horizons within 150 km,
  apparent RA/Dec against the Horizons observer table, distance consistency, elongation limits,
  motion over days and years, UTC-offset handling, orbit samples (start point, closure, Mars and
  Mercury orbital tilts, Moon orbit radius), the readable and true display scales, and fact-file
  completeness.
- `tests/globe.test.ts` — globe helpers: subsolar and sublunar points, 24 h ground tracks
  (sample count, start and end at selected ±12 h, 12 min step), initial bearing and great-circle
  distance, splitting a track at the antimeridian (no segment spans more than 180° of longitude),
  the terminator polygon (night pole, latitude at a given longitude, ring closure), arrow samples,
  and the `getGlobeSnapshot` output.
- `tests/astro.test.ts` — azimuth conversion and compass directions, a north-facing view never
  showing a body at 180°, Sun and Moon positions (azimuth, geometric altitude, apparent altitude,
  parallax, illumination) against the USNO Celestial Navigation API at four date/place pairs
  (Sydney, London in June and December, New York), refraction, exact-instant handling, arcs
  matching the icons, rise/set times against timeanddate.com, magnetic → true heading, and
  orientation input handling.

Reference values are written as constants in the tests with their source in the comments.

## App structure

- `app/page.tsx` — renders the app shell.
- `app/layout.tsx` — fonts (Manrope, Cormorant Garamond), metadata, CSS layers
  (`globals.css`, `extra.css`, `premium.css`, `observatory.css`, `camera.css`, `solar.css`,
  `transitions.css`, `globe.css`).
- `app/premium.css` — the current design system for all screens; `app/observatory.css` styles the
  Observatory screen; `app/camera.css` styles the Stage 3 camera additions (sensor strip, hour
  rows, step and jump buttons, compass check and help sheets).
- `components/SunlineApp.tsx` — four-tab shell, startup gate, service worker registration.
- `components/Observatory.tsx` — Observatory screen (time panel, controls, loading and error
  states). `components/observatory/EarthScene.tsx` — the three.js scene (Earth shaders, clouds,
  atmosphere, stars, Sun/Moon/observer markers, camera controls, adaptive quality, disposal). It is
  loaded with `next/dynamic` only when the tab is opened.
- `lib/observatory.ts` — subsolar and sublunar points, sidereal time (no three.js here).
- `lib/sharedTime.ts` — one shared live/planning time state and playing state for Home, the
  Observatory, the Camera and the Solar System. `lib/sharedLocation.ts` — one shared observer
  place; `lib/sharedFocus.ts` — the picked body shared across screens.
- `scripts/fetch-textures.mjs` — downloads the Earth textures and the Solar System surface maps
  into `public/textures` at build time (Earth: NASA Blue Marble; planets, Moon and Saturn's rings:
  Solar System Scope, CC BY 4.0; Pluto: NASA/JHUAPL/SwRI New Horizons mosaic, public domain).
- `public/textures/` — generated at build time (not in the repository).
- `components/SplashIntro.tsx` — galaxy startup animation.
- `components/HomeDashboard.tsx` — Home screen; `SkyBackdrop.tsx` (sky canvas),
  `DayTimeline.tsx` (draggable day timeline), `MoonGlyph.tsx` (moon phase icon).
- `components/SolarSystem.tsx` — Solar System screen (3D scene host, body list, planet panel,
  time controls, legend, view actions); `components/solar/SolarScene.tsx` — the three.js scene
  (bodies, textures, rings, orbits, belt, camera controls, adaptive quality, disposal), loaded
  with `next/dynamic` only when the tab opens; `components/SolarHelp.tsx` — help sheet;
  `app/solar.css` — Solar System styles. `lib/solar.ts` — positions, orbit sampling, apparent
  place, distances and display-scale helpers (no three.js); `lib/solarFacts.ts` — facts, sources,
  accuracy notes, texture names and display parameters.
- `lib/day.ts` — day timeline: rise/set events of the local day, golden and blue hour, solar noon.
- `lib/astro.ts` — Sun/Moon positions with corrections, rise/set, trajectory sampling, smoothing,
  projection, orientation → view, time and text helpers, and the globe helpers (subpoints, ground
  tracks, terminator, bearings, distances, antimeridian split, `getGlobeSnapshot`).
- `lib/geomag.ts` — WMM2025 magnetic declination.
- `lib/config.ts` — defaults, limits, storage keys, validation helpers.
- `components/ArCanvas.tsx` — canvas draw loop, sensors, drag, heading reporting, path bands and
  path markers, compass sampling for the compass check.
- `components/ArTracker.tsx` — camera tab state machine, start flow, time, location, settings,
  sensor health strip, sheets, and the 3D Globe / AR Camera view switcher.
- `components/GlobeView.tsx` — the MapLibre GL 3D globe (map style, GeoJSON layers, markers,
  arrows, HUD, fly-to, offline fallback trigger); loaded with `next/dynamic` only when the Camera
  tab opens. `components/FallbackGlobe.tsx` — the drawn dark-navy globe with graticule lines for
  when map tiles cannot load. `app/globe.css` — globe, HUD, markers and view switcher styles.
- `components/CompassCheck.tsx` — figure-of-eight compass check sheet.
- `components/CameraHelp.tsx` — help sheet: calculated position vs phone alignment vs picture.
- `lib/compass.ts` — compass check logic (travel, settle window, heading spread, grade).
- `components/BottomDock.tsx` — camera readout and controls (hour windows, calculated note, step
  and jump buttons, compass check entry, declination line).
- `components/LaunchOverlay.tsx` — camera launch screen, manual coordinates (lat, lon, altitude).
- `components/DebugPanel.tsx`, `app/debug/page.tsx` — verification page, including the engine
  accuracy table.
- `lib/accuracy.ts` — accuracy measurements, tolerance table and known limits;
  `lib/accuracyRefs.json` — fetched reference values with source URLs and queries;
  `scripts/fetch-accuracy-refs.mjs` — refreshes the references; `scripts/accuracy-summary.mjs` —
  `npm run accuracy`; `docs/ACCURACY.md` — the tolerance report.
- `app/icons/[name]/route.ts` + `lib/icon-art.ts` — app icons drawn in code and rendered to PNG at
  build time, so the repository holds no binary files; `app/favicon.ico/route.ts` serves
  `/favicon.ico` wrapped from the same icon art.
- `scripts/write-sw-precache.mjs` — writes `public/sw-precache.json` after `next build` (all
  `/_next/static` JS, CSS and font files plus the generated planet textures); the service worker
  reads it during install.
- `docs/FINAL-REPORT.md` — the closing report: what was built, what was kept, data sources,
  accuracy summary, performance and accessibility results, offline results, limitations and open
  items. `docs/ACCURACY.md` — the tolerance report.

## Install on a phone (Android / iOS)

1. Open https://sunline-ar.vercel.app in Chrome (Android) or Safari (iOS). HTTPS is required.
2. Wait for the SUNLINE opening animation to finish (it cannot be skipped).
3. For the camera: open the **Camera** tab, tap **Start AR Camera** and allow camera, location and
   motion access.
4. Android Chrome: menu → **Add to Home screen** / **Install app**. iOS Safari: Share → **Add to Home Screen**.
5. Open Sunline AR from the home screen once while online so the offline cache fills.

### Check the alignment on site

1. Open **Calibrate** and check that the slider is **0°**. With the compass and declination the
   overlay already points at true north.
2. Point at the Sun, or at the Moon when it is visible. The icon and its “SUN +xx.x°” tag should sit
   on the real body.
3. If the icon sits a little to one side, slide the **fine correction** slider until it lines up, then
   leave it. It is a small left/right offset on top of true north, not a replacement for it.
4. To check the numbers, tap **Verify numbers** in the Calibrate panel (or open `/debug`). It shows
   the corrected azimuth and altitude, raw SunCalc, parallax, refraction, declination and the next
   rise/set times for the selected place and time.

## Privacy

All data stays on the device. Coordinates (with altitude and accuracy), settings are stored in
`localStorage`. The app makes no network calls for astronomy. The 3D globe loads map tiles from
Esri (services.arcgisonline.com); the tile requests carry no account or personal data.

## Deploy

The repository is linked to Vercel: pushes to `main` deploy automatically. No environment variables
are needed. HTTPS is provided by Vercel.
