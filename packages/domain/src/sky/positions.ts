/**
 * Planet positions as a pure function of the game date.
 *
 * No state, no history, no I/O: the same date always gives the same sky, so the
 * layer is branch-correct by construction (two timelines at one date share one
 * sky). Coordinates are heliocentric, in au, in the mean ecliptic and equinox
 * of J2000 — the frame Standish's elements are fitted in (see elements.ts).
 *
 * The method is JPL's "Approximate Positions of the Planets" verbatim:
 * elements at T, then ω = ϖ − Ω and M = L − ϖ (+ Table 2b terms), Kepler's
 * equation by Newton iteration to 1e-6°, then the orbital-plane → ecliptic
 * rotation.
 *
 * Time scale: the game's dates are UTC calendar dates; the elements want TDB.
 * The difference (ΔT) is minutes in 1492 and seconds today, far below the
 * table's own error, so dates are used as TDB directly.
 */
import {
  J2000_JD,
  PLANET_IDS,
  TABLE_2A,
  TABLE_2B,
  TABLE_2_FIT_JD,
  type PlanetId,
} from "./elements.ts";

export { PLANET_IDS, PLANET_NAMES, type PlanetId } from "./elements.ts";

const DEG = Math.PI / 180;
const MS_PER_DAY = 86_400_000;
/** JD of the Unix epoch, 1970-01-01T00:00Z. */
const UNIX_EPOCH_JD = 2440587.5;

/** Where a position came from: the grade the sky is allowed to claim. */
export type PositionGrade = "jpl-approx-table-2" | "origin";

export interface BodyPosition {
  readonly id: "sun" | PlanetId;
  /** Heliocentric J2000 ecliptic coordinates, au. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly distanceAu: number;
  /** Heliocentric ecliptic longitude, degrees in [0, 360). */
  readonly longitudeDeg: number;
  /** Heliocentric ecliptic latitude, degrees. */
  readonly latitudeDeg: number;
  readonly grade: PositionGrade;
  /** False outside 3000 BC – 3000 AD, where JPL says the elements are not valid. */
  readonly inFitRange: boolean;
}

export interface SkySnapshot {
  readonly jd: number;
  /** The Sun first, then the planets in PLANET_IDS order. */
  readonly bodies: readonly BodyPosition[];
}

/** Julian date of an ISO date or date-time, read the way Date.parse reads it (proleptic Gregorian, UTC). */
export function julianDateFromIso(iso: string): number {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) throw new RangeError(`Not a date: ${JSON.stringify(iso)}`);
  return ms / MS_PER_DAY + UNIX_EPOCH_JD;
}

/** Wraps degrees into [-180, 180). */
function wrap180(deg: number): number {
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

/**
 * Solves Kepler's equation M = E − e*·sin E (degrees; e* = e·180/π) by JPL's
 * Newton iteration from E₀ = M + e*·sin M. M is wrapped to [-180, 180) first.
 */
export function solveKepler(meanAnomalyDeg: number, e: number, tolDeg = 1e-6): number {
  const M = wrap180(meanAnomalyDeg);
  const estar = e / DEG;
  let E = M + estar * Math.sin(M * DEG);
  for (let i = 0; i < 64; i++) {
    const dM = M - (E - estar * Math.sin(E * DEG));
    const dE = dM / (1 - e * Math.cos(E * DEG));
    E += dE;
    if (Math.abs(dE) <= tolDeg) break;
  }
  return E;
}

/** One planet's heliocentric position at a Julian date (TDB ≈ the game's UTC; see the header). */
export function planetPosition(id: PlanetId, jd: number): BodyPosition {
  const el = TABLE_2A[id];
  const T = (jd - J2000_JD) / 36525;
  const a = el.a[0] + el.a[1] * T;
  const e = el.e[0] + el.e[1] * T;
  const I = el.I[0] + el.I[1] * T;
  const L = el.L[0] + el.L[1] * T;
  const varpi = el.varpi[0] + el.varpi[1] * T;
  const Omega = el.Omega[0] + el.Omega[1] * T;

  const omega = varpi - Omega;
  let M = L - varpi;
  const extra = TABLE_2B[id];
  if (extra !== undefined) {
    M += extra.b * T * T + extra.c * Math.cos(extra.f * T * DEG) + extra.s * Math.sin(extra.f * T * DEG);
  }
  const E = solveKepler(M, e);

  const xp = a * (Math.cos(E * DEG) - e);
  const yp = a * Math.sqrt(1 - e * e) * Math.sin(E * DEG);

  const cw = Math.cos(omega * DEG);
  const sw = Math.sin(omega * DEG);
  const cO = Math.cos(Omega * DEG);
  const sO = Math.sin(Omega * DEG);
  const cI = Math.cos(I * DEG);
  const sI = Math.sin(I * DEG);

  const x = (cw * cO - sw * sO * cI) * xp + (-sw * cO - cw * sO * cI) * yp;
  const y = (cw * sO + sw * cO * cI) * xp + (-sw * sO + cw * cO * cI) * yp;
  const z = sw * sI * xp + cw * sI * yp;

  const distanceAu = Math.hypot(x, y, z);
  const lon = Math.atan2(y, x) / DEG;
  return {
    id,
    x,
    y,
    z,
    distanceAu,
    longitudeDeg: lon < 0 ? lon + 360 : lon,
    latitudeDeg: Math.asin(z / distanceAu) / DEG,
    grade: "jpl-approx-table-2",
    inFitRange: jd >= TABLE_2_FIT_JD[0] && jd <= TABLE_2_FIT_JD[1],
  };
}

const SUN: Omit<BodyPosition, "inFitRange"> = {
  id: "sun",
  x: 0,
  y: 0,
  z: 0,
  distanceAu: 0,
  longitudeDeg: 0,
  latitudeDeg: 0,
  grade: "origin",
};

/** The whole default sky at a game date: the Sun at the origin, then the eight planets. */
export function positionsAt(isoDate: string): SkySnapshot {
  const jd = julianDateFromIso(isoDate);
  const planets = PLANET_IDS.map((id) => planetPosition(id, jd));
  const inFitRange = planets.every((p) => p.inFitRange);
  return { jd, bodies: [{ ...SUN, inFitRange }, ...planets] };
}

/** Mean sidereal period from Table 2a's mean-longitude rate, in days. */
function siderealPeriodDays(id: PlanetId): number {
  return (360 / TABLE_2A[id].L[1]) * 36525;
}

/** Mean synodic period of two planets (the interval between their alignments as seen from the Sun), in days. */
export function synodicPeriodDays(a: PlanetId, b: PlanetId): number {
  if (a === b) throw new RangeError("A planet has no synodic period with itself.");
  return 1 / Math.abs(1 / siderealPeriodDays(a) - 1 / siderealPeriodDays(b));
}

/**
 * The first Julian date after `fromJd` at which planets `a` and `b` share a
 * heliocentric ecliptic longitude (for Earth and an outer planet, this is the
 * planet's opposition as seen from Earth, to within a day or so). Brackets the
 * sign change of the longitude difference in steps of 1/72 of the synodic
 * period, then bisects to about a minute.
 */
export function nextHeliocentricConjunction(a: PlanetId, b: PlanetId, fromJd: number): number {
  const diff = (jd: number) => wrap180(planetPosition(a, jd).longitudeDeg - planetPosition(b, jd).longitudeDeg);
  const synodic = synodicPeriodDays(a, b);
  const step = synodic / 72;
  let lo = fromJd;
  let dLo = diff(lo);
  // Two synodic periods always contain a crossing; the bound only stops a runaway.
  for (let t = fromJd + step; t <= fromJd + 2 * synodic + step; t += step) {
    const dT = diff(t);
    // A true crossing passes through 0 with both sides small; the ±180 wrap does not.
    if (Math.sign(dLo) !== Math.sign(dT) && Math.abs(dLo - dT) < 180) {
      let hi = t;
      let dHi = dT;
      while (hi - lo > 1e-3) {
        const mid = (lo + hi) / 2;
        const dMid = diff(mid);
        if (Math.sign(dMid) === Math.sign(dLo)) {
          lo = mid;
          dLo = dMid;
        } else {
          hi = mid;
          dHi = dMid;
        }
      }
      void dHi;
      return (lo + hi) / 2;
    }
    lo = t;
    dLo = dT;
  }
  throw new Error(`No ${a}–${b} conjunction found within two synodic periods of JD ${fromJd}.`);
}
