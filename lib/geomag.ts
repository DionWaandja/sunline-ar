/**
 * Sunline AR — World Magnetic Model 2025 (WMM2025) magnetic declination.
 *
 * A phone compass measures the direction of magnetic north (the horizontal
 * direction of the local magnetic field). True north is the direction of the
 * geographic North Pole. The angle between them is the magnetic declination:
 *
 *     true heading = magnetic heading + declination        (east declination is positive)
 *
 * WMM2025 is the model that NOAA / NCEI and the British Geological Survey
 * publish for 2025.0 – 2030.0. It is a degree-12 spherical harmonic model with
 * a linear secular-variation term. It runs fully offline: the coefficients are
 * embedded below, copied from the official WMM2025.COF file (public domain).
 *
 * Accuracy near the surface is about 0.5° (1 sigma) at mid latitudes, far
 * better than the typical ±5–15° error of a phone magnetometer.
 *
 * Reference: Chulliat et al., "The US/UK World Magnetic Model for 2025–2030:
 * Technical Report", NOAA NCEI (2025).
 */

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

const WMM_EPOCH = 2025.0;
const WMM_VALID_UNTIL = 2030.0;
const MAX_DEGREE = 12;

/** Geomagnetic reference radius of the WMM, km. */
const GEOMAG_RADIUS_KM = 6371.2;
/** WGS 84 ellipsoid, km. */
const WGS84_A_KM = 6378.137;
const WGS84_B_KM = 6356.7523142;

export const WMM_MODEL_NAME = "WMM2025";

/** Gauss coefficients: [n, m, g (nT), h (nT), dg/dt (nT/yr), dh/dt (nT/yr)] at epoch 2025.0. */
const COEFFICIENTS: readonly (readonly [number, number, number, number, number, number])[] = [
  [1, 0, -29351.8, 0.0, 12.0, 0.0],
  [1, 1, -1410.8, 4545.4, 9.7, -21.5],
  [2, 0, -2556.6, 0.0, -11.6, 0.0],
  [2, 1, 2951.1, -3133.6, -5.2, -27.7],
  [2, 2, 1649.3, -815.1, -8.0, -12.1],
  [3, 0, 1361.0, 0.0, -1.3, 0.0],
  [3, 1, -2404.1, -56.6, -4.2, 4.0],
  [3, 2, 1243.8, 237.5, 0.4, -0.3],
  [3, 3, 453.6, -549.5, -15.6, -4.1],
  [4, 0, 895.0, 0.0, -1.6, 0.0],
  [4, 1, 799.5, 278.6, -2.4, -1.1],
  [4, 2, 55.7, -133.9, -6.0, 4.1],
  [4, 3, -281.1, 212.0, 5.6, 1.6],
  [4, 4, 12.1, -375.6, -7.0, -4.4],
  [5, 0, -233.2, 0.0, 0.6, 0.0],
  [5, 1, 368.9, 45.4, 1.4, -0.5],
  [5, 2, 187.2, 220.2, 0.0, 2.2],
  [5, 3, -138.7, -122.9, 0.6, 0.4],
  [5, 4, -142.0, 43.0, 2.2, 1.7],
  [5, 5, 20.9, 106.1, 0.9, 1.9],
  [6, 0, 64.4, 0.0, -0.2, 0.0],
  [6, 1, 63.8, -18.4, -0.4, 0.3],
  [6, 2, 76.9, 16.8, 0.9, -1.6],
  [6, 3, -115.7, 48.8, 1.2, -0.4],
  [6, 4, -40.9, -59.8, -0.9, 0.9],
  [6, 5, 14.9, 10.9, 0.3, 0.7],
  [6, 6, -60.7, 72.7, 0.9, 0.9],
  [7, 0, 79.5, 0.0, -0.0, 0.0],
  [7, 1, -77.0, -48.9, -0.1, 0.6],
  [7, 2, -8.8, -14.4, -0.1, 0.5],
  [7, 3, 59.3, -1.0, 0.5, -0.8],
  [7, 4, 15.8, 23.4, -0.1, 0.0],
  [7, 5, 2.5, -7.4, -0.8, -1.0],
  [7, 6, -11.1, -25.1, -0.8, 0.6],
  [7, 7, 14.2, -2.3, 0.8, -0.2],
  [8, 0, 23.2, 0.0, -0.1, 0.0],
  [8, 1, 10.8, 7.1, 0.2, -0.2],
  [8, 2, -17.5, -12.6, 0.0, 0.5],
  [8, 3, 2.0, 11.4, 0.5, -0.4],
  [8, 4, -21.7, -9.7, -0.1, 0.4],
  [8, 5, 16.9, 12.7, 0.3, -0.5],
  [8, 6, 15.0, 0.7, 0.2, -0.6],
  [8, 7, -16.8, -5.2, -0.0, 0.3],
  [8, 8, 0.9, 3.9, 0.2, 0.2],
  [9, 0, 4.6, 0.0, -0.0, 0.0],
  [9, 1, 7.8, -24.8, -0.1, -0.3],
  [9, 2, 3.0, 12.2, 0.1, 0.3],
  [9, 3, -0.2, 8.3, 0.3, -0.3],
  [9, 4, -2.5, -3.3, -0.3, 0.3],
  [9, 5, -13.1, -5.2, 0.0, 0.2],
  [9, 6, 2.4, 7.2, 0.3, -0.1],
  [9, 7, 8.6, -0.6, -0.1, -0.2],
  [9, 8, -8.7, 0.8, 0.1, 0.4],
  [9, 9, -12.9, 10.0, -0.1, 0.1],
  [10, 0, -1.3, 0.0, 0.1, 0.0],
  [10, 1, -6.4, 3.3, 0.0, 0.0],
  [10, 2, 0.2, 0.0, 0.1, -0.0],
  [10, 3, 2.0, 2.4, 0.1, -0.2],
  [10, 4, -1.0, 5.3, -0.0, 0.1],
  [10, 5, -0.6, -9.1, -0.3, -0.1],
  [10, 6, -0.9, 0.4, 0.0, 0.1],
  [10, 7, 1.5, -4.2, -0.1, 0.0],
  [10, 8, 0.9, -3.8, -0.1, -0.1],
  [10, 9, -2.7, 0.9, -0.0, 0.2],
  [10, 10, -3.9, -9.1, -0.0, -0.0],
  [11, 0, 2.9, 0.0, 0.0, 0.0],
  [11, 1, -1.5, 0.0, -0.0, -0.0],
  [11, 2, -2.5, 2.9, 0.0, 0.1],
  [11, 3, 2.4, -0.6, 0.0, -0.0],
  [11, 4, -0.6, 0.2, 0.0, 0.1],
  [11, 5, -0.1, 0.5, -0.1, -0.0],
  [11, 6, -0.6, -0.3, 0.0, -0.0],
  [11, 7, -0.1, -1.2, -0.0, 0.1],
  [11, 8, 1.1, -1.7, -0.1, -0.0],
  [11, 9, -1.0, -2.9, -0.1, 0.0],
  [11, 10, -0.2, -1.8, -0.1, 0.0],
  [11, 11, 2.6, -2.3, -0.1, 0.0],
  [12, 0, -2.0, 0.0, 0.0, 0.0],
  [12, 1, -0.2, -1.3, 0.0, -0.0],
  [12, 2, 0.3, 0.7, -0.0, 0.0],
  [12, 3, 1.2, 1.0, -0.0, -0.1],
  [12, 4, -1.3, -1.4, -0.0, 0.1],
  [12, 5, 0.6, -0.0, -0.0, -0.0],
  [12, 6, 0.6, 0.6, 0.1, -0.0],
  [12, 7, 0.5, -0.1, -0.0, -0.0],
  [12, 8, -0.1, 0.8, 0.0, 0.0],
  [12, 9, -0.4, 0.1, 0.0, -0.0],
  [12, 10, -0.2, -1.0, -0.1, -0.0],
  [12, 11, -1.3, 0.1, -0.0, 0.0],
  [12, 12, -0.7, 0.2, -0.1, -0.1],
];

export type MagneticField = {
  /** Declination in degrees: positive = magnetic north is east of true north. */
  declination: number;
  /** Inclination (dip) in degrees: positive = field points down into the ground. */
  inclination: number;
  /** Horizontal intensity in nT. */
  horizontalIntensity: number;
  /** Total intensity in nT. */
  totalIntensity: number;
};

/** Decimal year (UTC) used for the secular-variation term. */
export function decimalYear(date: Date): number {
  const year = date.getUTCFullYear();
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  return year + (date.getTime() - start) / (end - start);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Magnetic field components at a place and time.
 * `latitude` / `longitude` in degrees (WGS 84 geodetic), `elevationMeters` above sea level.
 * The model is valid for 2025.0–2030.0; dates outside are clamped to the edge of the range.
 */
export function getMagneticField(latitude: number, longitude: number, elevationMeters: number, date: Date): MagneticField {
  const year = clamp(decimalYear(date), WMM_EPOCH, WMM_VALID_UNTIL);
  const dt = year - WMM_EPOCH;

  const altitudeKm = (Number.isFinite(elevationMeters) ? elevationMeters : 0) / 1000;
  const phi = clamp(latitude, -90, 90) * RAD;
  const lambda = clamp(longitude, -180, 180) * RAD;

  /* ---- Geodetic → geocentric coordinates (WGS 84) ---- */
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const a2 = WGS84_A_KM * WGS84_A_KM;
  const b2 = WGS84_B_KM * WGS84_B_KM;
  const c2 = a2 - b2;
  const a4 = a2 * a2;
  const c4 = a4 - b2 * b2;

  const q = Math.sqrt(a2 - c2 * sinPhi * sinPhi);
  const q1 = altitudeKm * q;
  const q2 = Math.pow((q1 + a2) / (q1 + b2), 2);
  const sinPhiGc = sinPhi / Math.sqrt(q2 * cosPhi * cosPhi + sinPhi * sinPhi);
  const phiGc = Math.asin(clamp(sinPhiGc, -1, 1));
  const radius = Math.sqrt(altitudeKm * altitudeKm + 2 * q1 + (a4 - c4 * sinPhi * sinPhi) / (q * q));
  /** Angle between the geodetic vertical and the geocentric radius. */
  const delta = phi - phiGc;

  /** Colatitude θ and its cosine / sine (geomagnetic spherical frame). */
  const cosTheta = sinPhiGc;
  const sinTheta = Math.cos(phiGc);

  /* ---- Schmidt quasi-normalised associated Legendre functions P(n,m) and dP/dθ ---- */
  const P: number[][] = [];
  const dP: number[][] = [];
  for (let n = 0; n <= MAX_DEGREE; n += 1) {
    P.push(new Array<number>(MAX_DEGREE + 1).fill(0));
    dP.push(new Array<number>(MAX_DEGREE + 1).fill(0));
  }

  P[0][0] = 1;
  dP[0][0] = 0;
  P[1][0] = cosTheta;
  dP[1][0] = -sinTheta;
  P[1][1] = sinTheta;
  dP[1][1] = cosTheta;

  for (let n = 2; n <= MAX_DEGREE; n += 1) {
    // Diagonal term: P(n,n) = sqrt((2n-1)/(2n)) · sinθ · P(n-1,n-1)
    const k = Math.sqrt((2 * n - 1) / (2 * n));
    P[n][n] = k * sinTheta * P[n - 1][n - 1];
    dP[n][n] = k * (cosTheta * P[n - 1][n - 1] + sinTheta * dP[n - 1][n - 1]);

    for (let m = 0; m < n; m += 1) {
      const a = (2 * n - 1) / Math.sqrt((n - m) * (n + m));
      const b = Math.sqrt(((n + m - 1) * (n - m - 1)) / ((n - m) * (n + m)));
      const p1 = P[n - 1][m];
      const dp1 = dP[n - 1][m];
      const p2 = n - 2 >= m ? P[n - 2][m] : 0;
      const dp2 = n - 2 >= m ? dP[n - 2][m] : 0;
      P[n][m] = a * cosTheta * p1 - b * p2;
      dP[n][m] = a * (-sinTheta * p1 + cosTheta * dp1) - b * dp2;
    }
  }

  /* ---- Spherical harmonic sums ---- */
  const sinM: number[] = new Array<number>(MAX_DEGREE + 1).fill(0);
  const cosM: number[] = new Array<number>(MAX_DEGREE + 1).fill(0);
  sinM[0] = 0;
  cosM[0] = 1;
  sinM[1] = Math.sin(lambda);
  cosM[1] = Math.cos(lambda);
  for (let m = 2; m <= MAX_DEGREE; m += 1) {
    sinM[m] = sinM[1] * cosM[m - 1] + cosM[1] * sinM[m - 1];
    cosM[m] = cosM[1] * cosM[m - 1] - sinM[1] * sinM[m - 1];
  }

  const ratio = GEOMAG_RADIUS_KM / radius; // (a / r)
  let br = 0; // radial (outward)
  let bt = 0; // colatitude direction (southward along the surface)
  let bp = 0; // eastward

  for (const [n, m, g0, h0, gd, hd] of COEFFICIENTS) {
    const g = g0 + dt * gd;
    const h = h0 + dt * hd;
    const field = (g * cosM[m] + h * sinM[m]) * Math.pow(ratio, n + 2);
    br += (n + 1) * field * P[n][m];
    bt -= field * dP[n][m];
    if (m > 0) {
      bp += m * (g * sinM[m] - h * cosM[m]) * Math.pow(ratio, n + 2) * P[n][m];
    }
  }
  // B_phi = (1/sinθ) · sum; guard the geographic poles.
  bp /= Math.max(sinTheta, 1e-8);

  /* ---- Rotate from geocentric spherical to geodetic local frame ---- */
  const cosDelta = Math.cos(delta);
  const sinDelta = Math.sin(delta);
  const north = -bt * cosDelta - br * sinDelta;
  const east = bp;
  const down = bt * sinDelta - br * cosDelta;

  const horizontalIntensity = Math.hypot(north, east);
  return {
    declination: Math.atan2(east, north) * DEG,
    inclination: Math.atan2(down, horizontalIntensity) * DEG,
    horizontalIntensity,
    totalIntensity: Math.hypot(horizontalIntensity, down),
  };
}

/**
 * Magnetic declination in degrees at a place and time.
 * Positive = magnetic north lies east of true north (add it to a magnetic heading
 * to get a true heading). Negative = west.
 */
export function magneticDeclination(latitude: number, longitude: number, elevationMeters: number, date: Date): number {
  return getMagneticField(latitude, longitude, elevationMeters, date).declination;
}
