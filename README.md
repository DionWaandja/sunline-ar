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
- **Navigation** — four tabs: **Home**, **Observatory**, **Camera**, **Solar System**. Home and
  Camera work today. Observatory and Solar System say plainly that they are coming next.
- **Design** — deep midnight black, navy and charcoal surfaces, solar gold and lunar silver
  accents, amber only for live status. Manrope for UI text and Cormorant Garamond for display
  numerals, self-hosted by Next.js (offline safe).
- **AR camera view** — rear camera video behind a transparent canvas overlay.
- **Sun & Moon overlays** — apparent positions (azimuth and altitude), a Moon icon that shows the real
  illumination phase, a 0° horizon line with N / E / S / W ticks, and 15-minute daily trajectory arcs
  (solid above the horizon, dashed below it). Arcs and icons come from the same functions.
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
- **Works offline** — web app manifest, service worker and a cached app shell (including `/debug`).
  After the first load the app opens with no signal. The last position and its accuracy are cached
  for offline starts. The service worker is registered by the app shell, so the Home screen alone
  is enough to fill the cache.
- **Desktop testing** — with no orientation sensors, drag the sky to pan and tilt. A mouse or touch
  drag also nudges the view when a compass is active.

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # production build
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
  events after local midnight that fall inside the day; solar noon is the Sun's upper transit from
  `astronomy-engine`; golden hour is Sun apparent altitude −4°…+6°, blue hour −6°…−4°, with
  crossings found by a 10-minute scan and bisection (`lib/day.ts`).
- **Rise & set** — searched with the same ephemeris as the icons: the standard horizon test (upper
  limb at the apparent horizon, 34′ refraction and the body radius included, horizon dip for a high
  observer).
- **Projection** — `projectToScreen` uses a pinhole model with heading, pitch and field of view.
  A body behind the camera is never drawn in the view; it gets an edge arrow only.
- **Smoothing** — sensor jitter is reduced with a time-based circular low-pass filter
  (time constant 85 ms).

## Tests

`npm test` runs 32 unit tests with Node's built-in test runner:

- `tests/geomag.test.ts` — WMM2025 declination against the official NOAA WMM2025 test values,
  sign checks for London, Sydney and New York, date clamping.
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
  (`globals.css`, `extra.css`, `premium.css`).
- `app/premium.css` — the current design system for all screens.
- `components/SunlineApp.tsx` — four-tab shell, startup gate, service worker registration.
- `components/SplashIntro.tsx` — galaxy startup animation.
- `components/HomeDashboard.tsx` — Home screen; `SkyBackdrop.tsx` (sky canvas),
  `DayTimeline.tsx` (draggable day timeline), `MoonGlyph.tsx` (moon phase icon).
- `components/ComingSoon.tsx` — honest placeholder screens for Observatory and Solar System.
- `lib/day.ts` — day timeline: rise/set events of the local day, golden and blue hour, solar noon.
- `lib/astro.ts` — Sun/Moon positions with corrections, rise/set, trajectory sampling, smoothing,
  projection, orientation → view, time and text helpers.
- `lib/geomag.ts` — WMM2025 magnetic declination.
- `lib/config.ts` — defaults, limits, storage keys, validation helpers.
- `components/ArCanvas.tsx` — canvas draw loop, sensors, drag, heading reporting.
- `components/ArTracker.tsx` — camera tab state machine, start flow, time, location, settings.
- `components/BottomDock.tsx` — camera readout and controls.
- `components/LaunchOverlay.tsx` — camera launch screen, manual coordinates (lat, lon, altitude).
- `components/DebugPanel.tsx`, `app/debug/page.tsx` — verification page.
- `app/icons/[name]/route.ts` + `lib/icon-art.ts` — app icons drawn in code and rendered to PNG at
  build time, so the repository holds no binary files.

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
`localStorage`. The app makes no network calls for astronomy.

## Deploy

The repository is linked to Vercel: pushes to `main` deploy automatically. No environment variables
are needed. HTTPS is provided by Vercel.
