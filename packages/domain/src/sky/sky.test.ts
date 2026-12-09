import { describe, expect, it } from "vitest";
import horizons from "./__fixtures__/horizons.json" with { type: "json" };
import {
  PLANET_IDS,
  julianDateFromIso,
  nextHeliocentricConjunction,
  planetPosition,
  positionsAt,
  solveKepler,
  synodicPeriodDays,
  type PlanetId,
} from "./positions.ts";
import { TABLE_2B } from "./elements.ts";

const ARCSEC = 1 / 3600;
const wrap180 = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;
const lonOf = (x: number, y: number) => (Math.atan2(y, x) * 180) / Math.PI;
const latOf = (x: number, y: number, z: number) =>
  (Math.asin(z / Math.hypot(x, y, z)) * 180) / Math.PI;

// JPL's stated nominal errors for Table 2a/2b (3000 BC – 3000 AD), from the
// "Approximate Positions of the Planets" page, in arcseconds of heliocentric
// longitude and latitude. The test allows 1.5x longitude and 2x latitude.
const NOMINAL: Record<PlanetId, { lon: number; lat: number }> = {
  mercury: { lon: 20, lat: 15 },
  venus: { lon: 40, lat: 30 },
  emb: { lon: 40, lat: 15 },
  mars: { lon: 100, lat: 40 },
  jupiter: { lon: 600, lat: 100 },
  saturn: { lon: 1000, lat: 100 },
  uranus: { lon: 2000, lat: 30 },
  neptune: { lon: 400, lat: 15 },
};

describe("julianDateFromIso", () => {
  it("J2000.0 is JD 2451545.0", () => {
    expect(julianDateFromIso("2000-01-01T12:00:00Z")).toBe(2451545.0);
  });

  it("reads game dates as proleptic Gregorian midnight UTC, like Date.parse", () => {
    expect(julianDateFromIso("1492-10-12")).toBe(2266286.5);
    expect(julianDateFromIso("2454-06-01")).toBe(2617516.5);
  });

  it("refuses a date Date.parse cannot read", () => {
    expect(() => julianDateFromIso("the twelfth of never")).toThrow(RangeError);
  });
});

describe("solveKepler", () => {
  it("is the identity for a circular orbit", () => {
    expect(solveKepler(123.4, 0)).toBeCloseTo(123.4, 9);
  });

  it("satisfies Kepler's equation to the tolerance at high eccentricity", () => {
    for (const M of [-179.9, -90, -1, 0.5, 45, 179.9]) {
      const e = 0.97;
      const E = solveKepler(M, e);
      const estar = (180 / Math.PI) * e;
      const back = E - estar * Math.sin((E * Math.PI) / 180);
      expect(Math.abs(wrap180(back - M))).toBeLessThan(1e-6);
    }
  });

  it("wraps the mean anomaly: 359 degrees and -1 degree are the same point", () => {
    expect(solveKepler(359, 0.2)).toBeCloseTo(solveKepler(-1, 0.2), 9);
  });
});

describe("planetPosition against JPL Horizons (DE441)", () => {
  const pins = horizons.positions as Record<PlanetId, { jd: number; x: number; y: number; z: number }[]>;

  for (const id of PLANET_IDS) {
    it(`${id}: within JPL's stated error at 1492, 1609, 2026 and 2454`, () => {
      const rows = pins[id];
      expect(rows).toHaveLength(4);
      for (const row of rows) {
        const p = planetPosition(id, row.jd);
        const dLon = Math.abs(wrap180(p.longitudeDeg - lonOf(row.x, row.y))) / ARCSEC;
        const dLat = Math.abs(p.latitudeDeg - latOf(row.x, row.y, row.z)) / ARCSEC;
        expect(dLon, `${id} longitude at JD ${row.jd}`).toBeLessThan(1.5 * NOMINAL[id].lon);
        expect(dLat, `${id} latitude at JD ${row.jd}`).toBeLessThan(2 * NOMINAL[id].lat);
        // The headline promise: every planet within about half a degree.
        expect(dLon / 3600).toBeLessThan(0.5);
      }
    });
  }

  it("labels the provenance and whether the date is inside the table's fit", () => {
    const p = planetPosition("mars", 2266286.5);
    expect(p.grade).toBe("jpl-approx-table-2");
    expect(p.inFitRange).toBe(true);
    expect(planetPosition("mars", julianDateFromIso("3500-01-01")).inFitRange).toBe(false);
  });
});

describe("Table 2b, as JPL publishes it", () => {
  // The Horizons pins can't see every term: one of Saturn's 0.13° terms with its
  // sign flipped stays inside JPL's own stated error at the four pinned dates.
  // So the correction terms are pinned literally, as typed from JPL's page.
  it("carries JPL's b, c, s, f for Jupiter through Neptune, and nothing for the inner planets", () => {
    expect(TABLE_2B).toEqual({
      jupiter: { b: -0.00012452, c: 0.0606406, s: -0.35635438, f: 38.35125 },
      saturn: { b: 0.00025899, c: -0.13434469, s: 0.87320147, f: 38.35125 },
      uranus: { b: 0.00058331, c: -0.97731848, s: 0.17689245, f: 7.67025 },
      neptune: { b: -0.00041348, c: 0.68346318, s: -0.10162547, f: 7.67025 },
    });
  });
});

describe("positionsAt", () => {
  it("returns the Sun at the origin and the eight planets, in a fixed order", () => {
    const s = positionsAt("1492-10-12");
    expect(s.jd).toBe(2266286.5);
    expect(s.bodies.map((b) => b.id)).toEqual(["sun", ...PLANET_IDS]);
    const sun = s.bodies[0]!;
    expect([sun.x, sun.y, sun.z]).toEqual([0, 0, 0]);
  });

  it("is a pure function of the date: two calls agree exactly", () => {
    expect(positionsAt("2026-11-17")).toEqual(positionsAt("2026-11-17"));
  });

  it("computes ten thousand dates of the full roster quickly", () => {
    const t0 = Date.now();
    for (let i = 0; i < 10_000; i++) positionsAt(new Date(Date.UTC(1492, 0, 1) + i * 86_400_000 * 36).toISOString());
    expect(Date.now() - t0).toBeLessThan(2_000);
  });
});

describe("synodic periods and conjunctions", () => {
  it("Earth–Mars and Earth–Venus synodic periods match the textbook values", () => {
    expect(synodicPeriodDays("emb", "mars")).toBeCloseTo(779.9, 0);
    expect(synodicPeriodDays("emb", "venus")).toBeCloseTo(583.9, 0);
  });

  it("finds the January 2025 Earth–Mars heliocentric conjunction where Horizons puts it", () => {
    // Horizons (DE441) daily vectors cross at JD ~2460691.60 (2025-01-16 ~02:30 TDB).
    const jd = nextHeliocentricConjunction("emb", "mars", julianDateFromIso("2025-01-01"));
    expect(Math.abs(jd - 2460691.6)).toBeLessThan(0.5);
  });

  it("returns the next conjunction strictly after the start", () => {
    const first = nextHeliocentricConjunction("emb", "mars", julianDateFromIso("2025-01-01"));
    const second = nextHeliocentricConjunction("emb", "mars", first + 1);
    expect(second - first).toBeGreaterThan(700);
    expect(second - first).toBeLessThan(860);
  });
});
