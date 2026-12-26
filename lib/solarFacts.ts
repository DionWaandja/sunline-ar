/**
 * Sunline — Solar System facts (Stage 4).
 *
 * One data file for every physical fact shown on the Solar System screen, the
 * texture file names, the display colours, and the accuracy we can claim for
 * each body's position.
 *
 * Physical facts: NASA NSSDC Planetary Fact Sheet (metric), and the Sun Fact
 * Sheet for the Sun. Values are the fact sheet's rounded values; they are not
 * recomputed here.
 *   Planets: https://nssdc.gsfc.nasa.gov/planetary/factsheet/
 *   Sun:     https://nssdc.gsfc.nasa.gov/planetary/factsheet/sunfact.html
 *
 * Positions (see lib/solar.ts): astronomy-engine 2.1.19 — a truncated VSOP87
 * theory for Mercury to Neptune, a numerical integration for Pluto (valid
 * 1700–2200 only), and a lunar theory for the Moon. The engine does not
 * publish a single accuracy figure, so we claim only what we measured: on
 * 2026-12-26 00:00 UTC the engine's heliocentric positions agreed with JPL
 * Horizons (DE441) to the amounts recorded in `agreement` below. That is a
 * check at one epoch, not a guarantee for every date.
 */

export type SolarBodyId =
  | "sun"
  | "mercury"
  | "venus"
  | "earth"
  | "moon"
  | "mars"
  | "jupiter"
  | "saturn"
  | "uranus"
  | "neptune"
  | "pluto";

export type BodyKind = "star" | "planet" | "moon" | "dwarf";

export interface PositionAgreement {
  /** Heliocentric ecliptic-J2000 distance from JPL Horizons, AU (planets, Sun: from Earth). */
  diffAu?: number;
  /** Geocentric distance from JPL Horizons, km (Moon). */
  diffKm?: number;
  /** Date of the check, UTC. */
  date: string;
}

export interface SolarFacts {
  id: SolarBodyId;
  name: string;
  kind: BodyKind;
  /** What the body moves around in the scene: the Sun, or the Earth for the Moon. */
  parent: "sun" | "earth";
  diameterKm: number;
  /** Mean radius in km (diameter / 2). */
  radiusKm: number;
  massKg: number;
  /** Mean temperature in °C (Sun: photosphere temperature). */
  meanTempC: number;
  /** Known moons. The Sun has none in this sense; null = not applicable. */
  moonCount: number | null;
  /** Orbital period in days around the parent; null for the Sun. */
  orbitalPeriodDays: number | null;
  /** Rotation period in hours. Negative = retrograde (turns the other way). */
  rotationPeriodHours: number;
  /** Axial tilt (obliquity to orbit) in degrees. */
  axialTiltDeg: number;
  /** Colour used for the orbit line, the label and the fallback material. */
  color: string;
  /** File name inside /textures/ (downloaded at build time), or null for a drawn body. */
  texture: string | null;
  /** How well the engine agrees with JPL Horizons at the check date. */
  agreement: PositionAgreement;
  /** One sentence on the position source and what we can claim for this body. */
  accuracy: string;
  /** One short sourced note shown in the panel. */
  note: string;
}

const CHECK_DATE = "2026-12-26T00:00:00Z";

export const SOLAR_SOURCE = {
  facts: "NASA NSSDC Planetary Fact Sheet (metric), accessed December 2026",
  sunFacts: "NASA NSSDC Sun Fact Sheet, accessed December 2026",
  engine: "astronomy-engine 2.1.19 (VSOP87 theory for the planets, numerical integration for Pluto, lunar theory for the Moon)",
  reference: "JPL Horizons (DE441) vector query, 2026-12-26 00:00 UTC",
  factsUrl: "https://nssdc.gsfc.nasa.gov/planetary/factsheet/",
  engineUrl: "https://github.com/cosinekitty/astronomy",
  textures: [
    { name: "Mercury, Venus, Moon, Mars, Jupiter, Saturn, Saturn's rings, Uranus, Neptune", credit: "Solar System Scope (solarsystemscope.com/textures), CC BY 4.0 — mosaics based on NASA imagery" },
    { name: "Earth", credit: "NASA Visible Earth (Blue Marble), public domain, as distributed with the three.js examples" },
    { name: "Pluto", credit: "NASA / JHUAPL / SwRI, New Horizons global colour mosaic, public domain" },
  ],
} as const;

const AU_AGREEMENT_NOTE =
  "Checked against JPL Horizons on 26 Dec 2026";

export const SOLAR_FACTS: Record<SolarBodyId, SolarFacts> = {
  sun: {
    id: "sun",
    name: "Sun",
    kind: "star",
    parent: "sun",
    diameterKm: 1391400,
    radiusKm: 695700,
    massKg: 1.989e30,
    meanTempC: 5505,
    moonCount: null,
    orbitalPeriodDays: null,
    rotationPeriodHours: 609.12,
    axialTiltDeg: 7.25,
    color: "#ffcf7a",
    texture: null,
    agreement: { diffAu: 0.000016, date: CHECK_DATE },
    accuracy:
      `${AU_AGREEMENT_NOTE}: the Sun's position (as seen from Earth, derived from the Earth–Sun vector) agrees to 0.000016 AU. The Sun is held at the centre of the scene; the planets orbit it.`,
    note: "Photosphere temperature; the Sun is a drawn glowing sphere, not a texture.",
  },
  mercury: {
    id: "mercury",
    name: "Mercury",
    kind: "planet",
    parent: "sun",
    diameterKm: 4879,
    radiusKm: 2439.5,
    massKg: 3.3e23,
    meanTempC: 167,
    moonCount: 0,
    orbitalPeriodDays: 88.0,
    rotationPeriodHours: 1407.6,
    axialTiltDeg: 0.034,
    color: "#b8b0a6",
    texture: "2k_mercury.jpg",
    agreement: { diffAu: 0.000012, date: CHECK_DATE },
    accuracy: `${AU_AGREEMENT_NOTE}: heliocentric position agrees to 0.000012 AU (VSOP87 theory, truncated).`,
    note: "Smallest planet; no moons; a day on Mercury is longer than its year.",
  },
  venus: {
    id: "venus",
    name: "Venus",
    kind: "planet",
    parent: "sun",
    diameterKm: 12104,
    radiusKm: 6052,
    massKg: 4.87e24,
    meanTempC: 464,
    moonCount: 0,
    orbitalPeriodDays: 224.7,
    rotationPeriodHours: -5832.5,
    axialTiltDeg: 177.4,
    color: "#e6cf9f",
    texture: "2k_venus_surface.jpg",
    agreement: { diffAu: 0.000043, date: CHECK_DATE },
    accuracy: `${AU_AGREEMENT_NOTE}: heliocentric position agrees to 0.000043 AU (VSOP87 theory, truncated).`,
    note: "The texture is the radar-mapped surface under the clouds; Venus turns backwards, very slowly.",
  },
  earth: {
    id: "earth",
    name: "Earth",
    kind: "planet",
    parent: "sun",
    diameterKm: 12756,
    radiusKm: 6378,
    massKg: 5.97e24,
    meanTempC: 15,
    moonCount: 1,
    orbitalPeriodDays: 365.2,
    rotationPeriodHours: 23.9,
    axialTiltDeg: 23.4,
    color: "#5b8fd6",
    texture: "earth_atmos_2048.jpg",
    agreement: { diffAu: 0.000016, date: CHECK_DATE },
    accuracy: `${AU_AGREEMENT_NOTE}: heliocentric position agrees to 0.000016 AU (VSOP87 theory, truncated).`,
    note: "Your home planet; the Moon's orbit in this scene is drawn around it.",
  },
  moon: {
    id: "moon",
    name: "Moon",
    kind: "moon",
    parent: "earth",
    diameterKm: 3475,
    radiusKm: 1737.5,
    massKg: 7.3e22,
    meanTempC: -20,
    moonCount: null,
    orbitalPeriodDays: 27.3,
    rotationPeriodHours: 655.7,
    axialTiltDeg: 6.7,
    color: "#cfcfcf",
    texture: "2k_moon.jpg",
    agreement: { diffKm: 81, date: CHECK_DATE },
    accuracy: `${AU_AGREEMENT_NOTE}: geocentric position agrees to 81 km, about 0.013° in the sky (lunar theory in astronomy-engine).`,
    note: "Earth's only moon; it keeps the same face toward Earth (rotation = orbital period).",
  },
  mars: {
    id: "mars",
    name: "Mars",
    kind: "planet",
    parent: "sun",
    diameterKm: 6792,
    radiusKm: 3396,
    massKg: 6.42e23,
    meanTempC: -65,
    moonCount: 2,
    orbitalPeriodDays: 687.0,
    rotationPeriodHours: 24.6,
    axialTiltDeg: 25.2,
    color: "#d47c52",
    texture: "2k_mars.jpg",
    agreement: { diffAu: 0.000019, date: CHECK_DATE },
    accuracy: `${AU_AGREEMENT_NOTE}: heliocentric position agrees to 0.000019 AU (VSOP87 theory, truncated).`,
    note: "Two small moons; Olympus Mons is the tallest volcano in the Solar System.",
  },
  jupiter: {
    id: "jupiter",
    name: "Jupiter",
    kind: "planet",
    parent: "sun",
    diameterKm: 142984,
    radiusKm: 71492,
    massKg: 1.898e27,
    meanTempC: -110,
    moonCount: 95,
    orbitalPeriodDays: 4331,
    rotationPeriodHours: 9.9,
    axialTiltDeg: 3.1,
    color: "#d9b48a",
    texture: "2k_jupiter.jpg",
    agreement: { diffAu: 0.000097, date: CHECK_DATE },
    accuracy: `${AU_AGREEMENT_NOTE}: heliocentric position agrees to 0.000097 AU (VSOP87 theory, truncated).`,
    note: "Largest planet; the Great Red Spot is a storm wider than Earth.",
  },
  saturn: {
    id: "saturn",
    name: "Saturn",
    kind: "planet",
    parent: "sun",
    diameterKm: 120536,
    radiusKm: 60268,
    massKg: 5.68e26,
    meanTempC: -140,
    moonCount: 274,
    orbitalPeriodDays: 10747,
    rotationPeriodHours: 10.7,
    axialTiltDeg: 26.7,
    color: "#e3cf9e",
    texture: "2k_saturn.jpg",
    agreement: { diffAu: 0.000464, date: CHECK_DATE },
    accuracy: `${AU_AGREEMENT_NOTE}: heliocentric position agrees to 0.00046 AU (VSOP87 theory, truncated); agreement is looser for the outer planets.`,
    note: "The rings are the planet's real ring plane, drawn with a ring texture; they are not solid.",
  },
  uranus: {
    id: "uranus",
    name: "Uranus",
    kind: "planet",
    parent: "sun",
    diameterKm: 51118,
    radiusKm: 25559,
    massKg: 8.68e25,
    meanTempC: -195,
    moonCount: 28,
    orbitalPeriodDays: 30589,
    rotationPeriodHours: -17.2,
    axialTiltDeg: 97.8,
    color: "#a9d8df",
    texture: "2k_uranus.jpg",
    agreement: { diffAu: 0.000579, date: CHECK_DATE },
    accuracy: `${AU_AGREEMENT_NOTE}: heliocentric position agrees to 0.00058 AU (VSOP87 theory, truncated); agreement is looser for the outer planets.`,
    note: "Tilted on its side: its poles point almost along its orbit; it turns backwards.",
  },
  neptune: {
    id: "neptune",
    name: "Neptune",
    kind: "planet",
    parent: "sun",
    diameterKm: 49528,
    radiusKm: 24764,
    massKg: 1.02e26,
    meanTempC: -200,
    moonCount: 16,
    orbitalPeriodDays: 59800,
    rotationPeriodHours: 16.1,
    axialTiltDeg: 28.3,
    color: "#5a7ff0",
    texture: "2k_neptune.jpg",
    agreement: { diffAu: 0.002235, date: CHECK_DATE },
    accuracy: `${AU_AGREEMENT_NOTE}: heliocentric position agrees to 0.0022 AU (VSOP87 theory, truncated); Neptune has the loosest agreement of the eight planets.`,
    note: "The farthest planet; it takes about 165 Earth years to go round the Sun once.",
  },
  pluto: {
    id: "pluto",
    name: "Pluto",
    kind: "dwarf",
    parent: "sun",
    diameterKm: 2376,
    radiusKm: 1188,
    massKg: 1.3e22,
    meanTempC: -225,
    moonCount: 5,
    orbitalPeriodDays: 90560,
    rotationPeriodHours: -153.3,
    axialTiltDeg: 119.5,
    color: "#cdb39a",
    texture: "pluto_color_mapmosaic.jpg",
    agreement: { diffAu: 0.000954, date: CHECK_DATE },
    accuracy: `${AU_AGREEMENT_NOTE}: heliocentric position agrees to 0.00095 AU (numerical integration in astronomy-engine, defined for 1700–2200 only).`,
    note: "Dwarf planet; its tilted orbit sometimes brings it closer to the Sun than Neptune.",
  },
};

export const SOLAR_ORDER: ReadonlyArray<SolarBodyId> = [
  "sun",
  "mercury",
  "venus",
  "earth",
  "moon",
  "mars",
  "jupiter",
  "saturn",
  "uranus",
  "neptune",
  "pluto",
];

/* ------------------------------------------------------------------ */
/* Display scale                                                        */
/*                                                                      */
/* The scene offers two scales and labels both plainly:                 */
/*  - True scale: 1 AU = TRUE_UNITS_PER_AU world units and every radius  */
/*    is its real radius at that same scale. Nothing is exaggerated.     */
/*  - Readable scale: distances are compressed with a power law and      */
/*    radii are inflated, so every body stays visible and selectable.    */
/*    This mode is labelled "distances and sizes exaggerated" and the    */
/*    panel names the factor in use for the selected body.               */
/* ------------------------------------------------------------------ */

export const TRUE_UNITS_PER_AU = 20;
/** Readable distance: units = DIST_BASE * (AU ^ DIST_EXPONENT). */
export const READABLE_DIST_BASE = 20;
export const READABLE_DIST_EXPONENT = 0.62;
/** Readable planet radius: units = RADIUS_BASE * sqrt(radius_km / EARTH_RADIUS_KM). */
export const READABLE_RADIUS_BASE = 0.34;
export const EARTH_RADIUS_KM = 6378;
/** Readable radius of the Sun. */
export const READABLE_SUN_RADIUS = 2.2;
/** Readable Earth–Moon distance in world units (true is about 0.051 units). */
export const READABLE_MOON_DISTANCE = 1.35;

/** Semi-major axis of the asteroid belt in AU (2.1–3.3 AU), drawn as a representation. */
export const BELT_INNER_AU = 2.1;
export const BELT_OUTER_AU = 3.3;
