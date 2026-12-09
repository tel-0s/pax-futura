// Stub, red-first: every export throws until the implementation lands.
export const PLANET_IDS = ["mercury", "venus", "emb", "mars", "jupiter", "saturn", "uranus", "neptune"] as const;
export type PlanetId = (typeof PLANET_IDS)[number];
const todo = (): never => { throw new Error("not implemented"); };
export const julianDateFromIso = (_d: string): number => todo();
export const solveKepler = (_m: number, _e: number): number => todo();
export const planetPosition = (_id: PlanetId, _jd: number): { longitudeDeg: number; latitudeDeg: number; grade: string; inFitRange: boolean } => todo();
export const positionsAt = (_d: string): { jd: number; bodies: { id: string; x: number; y: number; z: number }[] } => todo();
export const synodicPeriodDays = (_a: PlanetId, _b: PlanetId): number => todo();
export const nextHeliocentricConjunction = (_a: PlanetId, _b: PlanetId, _jd: number): number => todo();
