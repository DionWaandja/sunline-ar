# Sunline AR

An offline-capable, mobile-first AR Sun & Moon camera tracker for outdoor and canyon photographers.
Point your phone at the ridge, see the real Sun and Moon over the sky, and scrub the day to the
exact minute the light clears the wall.

Built with Next.js (App Router), TypeScript, Tailwind CSS, `suncalc` and `@types/suncalc`.
There are no accounts, no backend database and no external API calls.

## Features

- **AR camera view** — rear camera video behind a transparent canvas overlay.
- **Sun & Moon overlays** — live positions (azimuth and altitude), a Moon icon that shows the real
  illumination phase, a 0° horizon line with N / E / S / W ticks, and 15-minute daily trajectory arcs
  (solid above the horizon, dashed below it).
- **Edge arrows** — when the Sun or Moon is outside the current view, an arrow on the screen edge
  points to it.
- **Time scrubber** — slider from 0 to 1439 minutes, a date picker and a **Now** reset button.
  Readout: selected time, Sun azimuth/altitude, Moon azimuth/altitude with illumination %, and next
  sunrise, sunset, moonrise and moonset.
- **Compass calibration** — offset slider from −30° to +30° to line the overlays up with the real
  Sun or Moon on site.
- **Field of view** — presets 0.5× (wide), 1× (main) and 2× (tele), plus a fine slider (30°–100°
  horizontal, vertical = 0.75 × horizontal; 1× is 60° × 45°).
- **Red Night-Vision Mode** — tints the HUD, the canvas and the camera feed red.
- **Works offline** — web app manifest, service worker and a cached app shell. After the first load
  the app opens with no signal. The last GPS position is cached for offline starts.
- **Desktop testing** — with no orientation sensors, drag the sky to pan and tilt. A mouse or touch
  drag also nudges the view when a compass is active.

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # production build
npm run start      # serve the production build
npm run typecheck  # tsc --noEmit
```

Camera, motion sensors and geolocation need a secure context: `https://` or `localhost`.

## How it works

- `lib/astro.ts` holds all math: SunCalc conversions, rise/set search, trajectory sampling,
  the low-pass filters, the device-orientation → camera-view matrix and the pinhole projection.
- SunCalc v1 reports azimuth in radians, measured westward from South. `suncalcAzimuthToCompass`
  converts that to compass degrees: 0° = North, 90° = East, 180° = South, 270° = West.
- `projectToScreen` projects (azimuth, altitude) through a camera with heading, pitch and field of
  view onto the canvas. Sensor jitter is reduced with a time-based circular low-pass filter
  (time constant 85 ms).
- On Android Chrome the app listens to `deviceorientationabsolute` first and falls back to
  `deviceorientation`. On iOS, `DeviceOrientationEvent.requestPermission()` is called inside the
  "Start AR Camera" tap. iOS `webkitCompassHeading` is used when the browser provides it.
- `components/ArCanvas.tsx` draws the overlay with Canvas 2D: trajectories, horizon, icons, labels
  and edge arrows. `components/BottomDock.tsx` holds all controls; the top strip is read-only status.
- App icons are drawn in code (`lib/icon-art.ts`) and rendered to PNG at build time by
  `app/icons/[name]/route.ts`, so the repository holds no binary files.

## Install on a phone (Android / iOS)

1. Open the live URL in Chrome (Android) or Safari (iOS). HTTPS is required.
2. Tap **Start AR Camera** and allow camera, location and motion access.
3. Android Chrome: menu → **Add to Home screen** / **Install app**. iOS Safari: Share → **Add to Home Screen**.
4. Open Sunline AR from the home screen once while online so the offline cache fills.

If the compass is off, open **Calibrate** in the dock and slide the offset until the virtual Sun or
Moon sits on the real one. If GPS is blocked, open **Calibrate → Location** and type latitude and
longitude, or enter them on the launch screen before starting.

## Privacy

All data stays on the device. Coordinates and settings are stored in `localStorage`. The app makes
no network calls for astronomy.

## Deploy

The repository is ready for Vercel: import it, keep the default Next.js settings, and deploy.
No environment variables are needed. HTTPS is provided by Vercel.
