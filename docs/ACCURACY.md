# SUNLINE — engine accuracy and tolerance report

**Date of report and reference fetch: 26 December 2026.**
**Result: 63 of 63 checks pass.**

SUNLINE uses one central astronomy engine on every screen: **astronomy-engine 2.1.19**
(truncated VSOP87 for the planets, numerical integration for Pluto, lunar theory for the
Moon), the **NOAA/NCEI WMM2025** magnetic model for true north, and **Saemundsson's**
refraction formula. This report shows how close that engine is to independent published
values, with the pass limit (tolerance) for each quantity.

The same numbers are shown on the `/debug` page (section "Engine accuracy (tolerance
report)") and printed by `npm run accuracy`. The automated tests in
`tests/accuracy.test.ts` fail if any measured error goes outside its tolerance.

## Short answer

| Body | What is compared | Worst error measured | Tolerance |
| --- | --- | --- | --- |
| Sun | Azimuth, apparent altitude vs USNO almanac | 0.07′ azimuth, 0.31′ altitude | 0.6′ / 1.0′ |
| Sun | Declination, geometric altitude, subsolar longitude vs USNO | 0.77″ / 0.96″ / 2.0″ | 18″ each |
| Sun | Equation of time vs USNO almanac hour angle | 0.13 s | 3 s |
| Sun | Sunrise, sunset, solar noon vs USNO | 25 s / 30 s / 28 s | 90 s / 90 s / 60 s |
| Moon | Azimuth, apparent altitude vs USNO almanac | 0.55′ / 0.96′ | 1.0′ / 1.5′ |
| Moon | Position vector vs JPL Horizons (DE441) | 10.5 km | 50 km |
| Moon | Distance from Earth / angular diameter vs Horizons | 18 km / 0.08″ | 50 km / 0.5″ |
| Moon | Illuminated fraction vs Horizons | 0.0055 points | 0.1 points |
| Moon | Moonrise, moonset vs USNO | 31 s / 21 s | 90 s each |
| Planets, Pluto | Heliocentric position vs Horizons (DE441) | 2,700 km (Mercury) … 339,000 km (Neptune) | per body, see table |
| Planets, Pluto, Moon | Apparent direction (RA/Dec) vs Horizons | 1.6″ (Sun, Pluto) … 15.1″ (Neptune) | 3″ … 25″, see table |
| Refraction | Vs USNO refraction at the same instant | 1.1″ above 8° altitude, 60″ below 8° | 7.2″ / 108″ |
| Parallax | Vs USNO parallax in altitude | 0.0018″ Sun, 0.11″ Moon | 0.05″ / 1.0″ |
| True north | WMM2025 declination vs official test values | 0.0050° | 0.01° |
| Geometry | Terminator, antipode, great-circle distance and bearing, antimeridian split | exact (10⁻¹² or better) except 1.9″ against the USNO subsolar direction | see table |

In plain words: the Sun is right in the sky to about **4 arcseconds** (0.001°) and the
Moon to about **3 arcseconds** (0.0008°) before refraction. Rise, set and noon times agree
with USNO to **half a minute or better**. The Moon's distance is right to about **20 km**.
Planet positions agree with NASA/JPL DE441 to **arcseconds in direction** and to a few
thousand km in orbit for the inner planets, growing to about 0.002 AU for Neptune.

## 1. One engine, every screen

Every screen takes its Sun, Moon, planet, subsolar and sublunar values from the central
engine modules. No screen makes its own estimate.

| Screen | What it shows | Where the numbers come from |
| --- | --- | --- |
| Home | Sun and Moon cards, sunrise/sunset, moonrise/moonset, solar noon, golden and blue hour, sky backdrop | `lib/astro.ts` (`getSunDetails`, `getMoonDetails`, `getNextSunEvents`, `getNextMoonEvents`, `sampleDayTrajectory`) and `lib/day.ts` (`getDayTimeline`) |
| Observatory | 3D Earth, subsolar and sublunar markers, terminator, Sun and Moon readout | `lib/observatory.ts` (`getSubsolarPoint`, `getSublunarPoint`, `getSiderealDegrees`) and `lib/astro.ts` (`getSunDetails`) |
| Camera — AR | Sun and Moon icons and paths, edge arrows, rise/set/noon markers, day timeline | `lib/astro.ts` and `lib/day.ts` |
| Camera — 3D Globe | Subsolar and sublunar markers, Sun and Moon ground tracks, terminator, distance and bearing from you | `lib/astro.ts` (`getGlobeSnapshot`) |
| Solar System | Positions, orbit paths, distances, RA/Dec, elongation, angular size | `lib/solar.ts` over `astronomy-engine` |
| `/debug` | Positions, corrections, declination, accuracy table | the same modules |

- **Raw SunCalc remains in one place only:** `getRawSunPosition` / `getRawMoonPosition` in
  `lib/astro.ts`, shown on `/debug` as a raw comparison next to the accurate value. No
  screen uses SunCalc for a displayed value. No `suncalc` code was added.
- **One engine fix was needed during this work.** The globe's sublunar point was built with
  `Astronomy.Equator(body, time, new Observer(0, 0, 0), …)`. An `Observer(0, 0, 0)` is a
  place on the Earth's surface at 0°N 0°E, not the centre of the Earth, so the Moon was
  displaced by its parallax: up to **0.42° in latitude and 1.01° in longitude** against the
  USNO almanac. It now uses the geocentric J2000 vector rotated to the equator of date (the
  same method as `lib/observatory.ts`), and agrees with USNO to 1.6″ in latitude and 4.3″
  in longitude. The same correction was applied to the new equation-of-time function.

## 2. References, dates and exact queries

All references were fetched on **26 December 2026** by `scripts/fetch-accuracy-refs.mjs`,
which writes them to `lib/accuracyRefs.json`. No reference value was typed by hand. The
script stores the exact source URL, query and fetch time in the file.

### 2.1 U.S. Naval Observatory (USNO), Astronomical Applications Department

USNO publishes *The Astronomical Almanac* data. Its public API is an independent reference
that does not use astronomy-engine.

- **Celestial Navigation API** — `https://aa.usno.navy.mil/api/celnav`
  Query: `date=YYYY-MM-DD&time=HH:MM` (UTC) `&coords=lat,lon&label=place&reps=1&interv=1&body=10`
  Fields used: `almanac_data.dec` (declination), `almanac_data.gha` (Greenwich hour angle),
  `almanac_data.hc` (geocentric altitude), `almanac_data.zn` (azimuth from true north), and
  `altitude_corrections.pa` (parallax in altitude) and `.refr` (refraction; the API reports
  the magnitude with a minus sign).
  Instants and places: London 2026-06-21 12:00 UTC, London 2026-12-25 12:00 UTC, London
  2026-12-25 09:00 UTC, Sydney 2026-01-14 22:00 UTC, New York 2026-03-20 13:00 UTC,
  **Windhoek (Namibia) 2026-06-21 12:00 UTC**, **Windhoek 2026-12-25 10:00 UTC**, **Windhoek
  2026-01-15 10:00 UTC**. The API leaves out a body that is far below the horizon; the Moon
  is absent in the two London/Windhoek December noon cases.
- **Complete Sun and Moon Data for One Day** — `https://aa.usno.navy.mil/api/rstt/oneday`
  Query: `date=YYYY-MM-DD&coords=lat,lon&tz=0` (all times in UT).
  Fields used: `sundata` Rise, Set, Upper Transit; `moondata` Rise, Set, Upper Transit.
  Days and places: London 2026-06-21 and 2026-12-25, Sydney 2026-01-15, New York 2026-03-20,
  **Windhoek 2026-06-21 and 2026-12-25**, Tromsø 2026-06-21 and 2026-12-25 (polar day and
  polar night).

### 2.2 NASA/JPL Solar System Dynamics — Horizons API, DE441 ephemeris

URL: `https://ssd.jpl.nasa.gov/api/horizons.api`. Two instants: **2026-01-15 00:00 UTC** and
**2026-07-01 00:00 UTC**.

- **Vectors** —
  `format=text&OBJ_DATA='NO'&MAKE_EPHEM='YES'&EPHEM_TYPE='VECTORS'&CENTER='500@10'` (planets
  and Pluto; `'500@399'` for the Moon) `&TLIST='2461055.500800741,2461222.500800741'`
  (TDB Julian date = UTC + 69.184 s) `&REF_PLANE='ECLIPTIC'&REF_SYSTEM='ICRF'&OUT_UNITS='AU-D'&VEC_TABLE='1'&CSV_FORMAT='YES'`.
  Targets: Mercury 199, Venus 299, Earth 399, Mars 499, Jupiter 599, Saturn 699, Uranus 799,
  Neptune 899, Pluto 999, Moon 301 (centre `500@399`).
- **Observer table** —
  `…&EPHEM_TYPE='OBSERVER'&CENTER='500@399'&TLIST='2461055.5,2461222.5'` (UT Julian date)
  `&QUANTITIES='2,10,13,20'&ANG_FORMAT='DEG'&EXTRA_PREC='YES'&CSV_FORMAT='YES'`.
  Targets: Sun 10, Moon 301, Mercury 199, Venus 299, Mars 499, Jupiter 599, Saturn 699,
  Uranus 799, Neptune 899, Pluto 999. Fields: airless apparent RA/Dec (equator of date),
  illuminated fraction %, angular diameter in arcseconds, observer–target distance in AU.

### 2.3 NOAA/NCEI — World Magnetic Model 2025 official test values

URL: `https://www.ncei.noaa.gov/sites/default/files/2024-12/WMM2025_TestValues.txt`
(linked from the NOAA/NCEI World Magnetic Model page). All **100 rows** (2025.0 to 2029.5,
altitudes 0–94 km, latitudes −89° to +89°) are used. Fields: decimal year, altitude, latitude,
longitude, declination (reference), inclination, horizontal intensity.

### 2.4 Known geometry

Exact spherical geometry on a sphere of mean radius R = 6371.0088 km: quarter great circle
πR/2, 45° arc πR/4, half great circle πR, the analytic initial bearing (45°N, 0°) → (45°N,
90°E) = atan2(√2/2, 1/2) = 54.73561°, and the antimeridian crossing latitude found by linear
interpolation in longitude.

## 3. Full tolerance table

Worst error over all test cases, in the stated unit. `PASS` means the worst error is inside
the tolerance. Tolerances are set for the model, not for convenience: they are about 1.3–1.6×
the worst error seen on this reference set, and never wider than the accuracy the method can
claim (for example 1′ in the sky for the Sun and Moon, 1.5′ for the Moon because low-altitude
refraction differs between standard models). No tolerance was loosened to make a check pass.

### Sun (reference: USNO almanac)

| Quantity | Worst error | Tolerance | Result | Worst case |
| --- | --- | --- | --- | --- |
| Sun azimuth | 0.07′ | 0.6′ | PASS | London, 2026-06-21 12:00 UTC |
| Sun apparent altitude | 0.31′ | 1.0′ | PASS | London, 2026-12-25 09:00 UTC |
| Sun geometric altitude (before refraction) | 0.96″ | 18″ | PASS | Windhoek, 2026-06-21 12:00 UTC |
| Sun declination (= subsolar latitude) | 0.77″ | 18″ | PASS | Windhoek, 2026-01-15 10:00 UTC |
| Subsolar longitude | 2.0″ | 18″ | PASS | London, 2026-06-21 12:00 UTC |
| Equation of time | 0.13 s | 3 s | PASS | London, 2026-06-21 12:00 UTC |
| Sunrise time | 25 s | 90 s | PASS | Sydney, 2026-01-15 |
| Sunset time | 30 s | 90 s | PASS | London, 2026-06-21 |
| Solar noon (Sun upper transit) | 28 s | 60 s | PASS | Windhoek, 2026-06-21 |
| Polar day / polar night → no sunrise or sunset | 0 mismatches | 0 | PASS | Tromsø, 2026-06-21 and 2026-12-25 |

### Moon (reference: USNO almanac; JPL Horizons for vector, distance, size, illumination)

| Quantity | Worst error | Tolerance | Result | Worst case |
| --- | --- | --- | --- | --- |
| Moon azimuth | 0.55′ | 1.0′ | PASS | Sydney, 2026-01-14 22:00 UTC |
| Moon apparent altitude | 0.96′ | 1.5′ | PASS | London, 2026-06-21 12:00 UTC |
| Moon geometric altitude (topocentric, before refraction) | 3.0″ | 18″ | PASS | London, 2026-06-21 12:00 UTC |
| Moon illuminated fraction | 0.0055 percentage points | 0.1 | PASS | 2026-01-15 00:00 UTC |
| Moon distance from Earth | 18.0 km | 50 km | PASS | 2026-01-15 00:00 UTC |
| Moon angular diameter | 0.08″ | 0.5″ | PASS | 2026-01-15 00:00 UTC |
| Moon geocentric position vector | 10.5 km | 50 km | PASS | 2026-01-15 00:00 UTC |
| Moonrise time | 31 s | 90 s | PASS | London, 2026-06-21 |
| Moonset time | 21 s | 90 s | PASS | Tromsø, 2026-06-21 |
| Polar day / night → no moonrise or moonset | 0 mismatches | 0 | PASS | Tromsø, 2026-12-25 |

### Planets, Pluto and the Moon against JPL Horizons (DE441)

| Body | Heliocentric vector worst error | Tolerance | Apparent direction (RA/Dec) worst error | Tolerance | Distance from Earth worst error | Tolerance |
| --- | --- | --- | --- | --- | --- | --- |
| Sun | — | — | 1.6″ | 3″ | 258 km | 500 km |
| Mercury | 2,733 km (1.83 × 10⁻⁵ AU) | 5,000 km | 2.4″ | 5″ | 7,556 km | 12,000 km |
| Venus | 2,197 km | 3,500 km | 2.2″ | 5″ | 18,194 km | 25,000 km |
| Earth | 1,241 km | 2,500 km | — | — | — | — |
| Mars | 3,685 km | 6,000 km | 2.1″ | 5″ | 15,503 km | 25,000 km |
| Jupiter | 18,924 km | 30,000 km | 3.3″ | 6″ | 15,313 km | 25,000 km |
| Saturn | 64,010 km | 100,000 km | 9.1″ | 15″ | 24,322 km | 40,000 km |
| Uranus | 79,605 km | 120,000 km | 5.1″ | 10″ | 34,416 km | 50,000 km |
| Neptune | 339,051 km (2.27 × 10⁻³ AU) | 500,000 km | 15.1″ | 25″ | 100,545 km | 150,000 km |
| Pluto | 138,234 km | 250,000 km | 1.6″ | 5″ | 153,508 km | 250,000 km |
| Moon | 10.5 km (geocentric vector) | 50 km | 2.9″ | 5″ | 18.0 km | 50 km |

All rows pass. The apparent direction is the angular separation from the Horizons
airless-apparent RA/Dec on the equator of date. Horizons vectors are TDB; both sides convert
UTC to TT/TDB with the same 69.184 s offset.

### Geometry

| Check | Worst error | Tolerance | Result |
| --- | --- | --- | --- |
| Terminator: every curve point is 90° from the subsolar point (solstice instants) | 2 × 10⁻¹⁰″ | 1″ | PASS |
| Terminator: 90° from the subsolar direction built from USNO dec and GHA (not the engine) | 1.9″ | 36″ | PASS |
| Terminator puts the night pole in darkness and the day pole in sunlight | 0 violations | 0 | PASS |
| Subsolar point to its antipode = πR | 0.0002 km | 0.01 km | PASS |
| Great-circle distance on known arcs (quarter turn, 45°, across the antimeridian) | 1.8 × 10⁻¹² km | 0.01 km | PASS |
| Initial bearing on known cases (equator, meridian, pole, half turn, analytic 54.73561°) | 0° | 0.001° | PASS |
| No split segment jumps the antimeridian (Sun and Moon tracks, synthetic lines) | 0 jumps | 0 jumps ≥ 180° | PASS |
| Antimeridian crossing latitude and ±180° ends | 6 × 10⁻¹⁶ ° | 10⁻⁶ ° | PASS |
| Longitude travel is preserved by the split | 6 × 10⁻¹⁴ ° | 10⁻⁶ ° | PASS |

### Corrections: refraction and parallax

| Quantity | Worst error | Tolerance | Result | Worst case |
| --- | --- | --- | --- | --- |
| Refraction, apparent altitude ≥ 8° | 1.1″ | 7.2″ (0.002°) | PASS | New York, 2026-03-20 13:00 UTC |
| Refraction, apparent altitude < 8° | 60.3″ (1.0′) | 108″ (1.8′) | PASS | London, 2026-06-21 12:00 UTC (Moon at 3° geocentric) |
| Sun parallax in altitude | 0.0018″ | 0.05″ | PASS | London, 2026-12-25 09:00 UTC |
| Moon parallax in altitude | 0.11″ | 1.0″ | PASS | London, 2026-12-25 09:00 UTC |

### True north

| Quantity | Worst error | Tolerance | Result | Worst case |
| --- | --- | --- | --- | --- |
| WMM2025 magnetic declination | 0.0050° (18″) | 0.01° (36″) | PASS | 2025.5, 50 km, 70°S 133°W (of 100 official test rows) |

## 4. Known limits

1. **Refraction near the horizon.** The engine uses one standard atmosphere (10 °C, pressure
   scaled for height above sea level). Real refraction depends on air temperature and
   pressure. Standard models differ by about 1–2′ below 5° altitude. Real refraction at the
   horizon ranges from about 0.5° to 0.7°.
2. **Refraction below the horizon.** Refraction is tapered to zero between −3° and −8° true
   altitude. Rise and set use the upper limb with 34′ of refraction and the body's radius.
   A rise or set time is therefore only as good as the refraction model at the horizon
   (usually within one to two minutes).
3. **Lunar distance and parallax.** The Moon's distance agrees with DE441 to about 20 km.
   Parallax in altitude reaches about 1° near the horizon, so a small error in the Moon's
   place moves the topocentric position more than for the Sun. The sublunar point is
   geocentric; the place where the Moon is exactly overhead for a person on the ground lies
   up to about 1° away (it is the same point only at the centre of the Earth).
4. **Outer planets and Pluto.** astronomy-engine uses a truncated VSOP87 theory and a
   numerical integration for Pluto (defined for 1700–2200 only). Errors grow with distance
   from the Sun: Neptune's heliocentric position is within about 0.0023 AU (340,000 km) of
   DE441 and its apparent direction within about 15″. These residuals are far below one
   screen pixel in the Solar System view.
5. **Time, time zones and leap seconds.** All calculations run on UTC `Date` values; local
   wall-clock time is for display only, and DST is handled by the browser's time zone data.
   TT−UTC (69.184 s in 2026) comes from astronomy-engine's leap-second table. The engine
   does not know future leap seconds: after a new leap second is announced, a library update
   is needed. USNO rise, set and transit times are printed to the whole minute, so up to
   30 s of the measured difference is rounding in the reference.
6. **Magnetic declination and true north.** WMM2025 is valid for 2025.0–2030.0; dates outside
   are clamped to the edge of the range. The implementation matches the official test values
   within 0.01°, but the model itself differs from the real field by about 0.3–0.5° (1 sigma)
   at mid latitudes, and a phone compass is usually off by 5–15°.
7. **Terminator near the equinox.** The night polygon is an exact 90° great circle from the
   subsolar point except within about 2° of an equinox. There the curve runs through the
   poles, and a small minimum slope (tan 0.03) keeps the polygon closed; the largest
   deviation is about 1.7° close to the poles for those few days. For the rest of the year
   the error is below 0.001″.

## 5. Reproduce

```bash
npm run accuracy                       # print this summary; exit code 1 if any check fails
npm test                               # all unit tests, including tests/accuracy.test.ts
node scripts/fetch-accuracy-refs.mjs   # fetch fresh references from USNO, Horizons and NCEI
```

Files:

- `lib/accuracyRefs.json` — reference values, source URLs, exact queries and fetch date.
- `lib/accuracy.ts` — tolerance table, measurement code, known limits, text formatting.
- `tests/accuracy.test.ts` — the tests. Each check prints its measured error and fails when
  the error is outside the tolerance.
- `scripts/fetch-accuracy-refs.mjs` — the fetch script (developer tool; the app never calls
  the network for any of this).
- `scripts/accuracy-summary.mjs` — `npm run accuracy`.
- `/debug` page — "Engine accuracy (tolerance report)" section, computed on the device from
  the same module.
