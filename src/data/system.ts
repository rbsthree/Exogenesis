import type { ResId } from './resources';

/**
 * The Veyrath system, flattened onto the ecliptic plane for accessible flight.
 * Distances are compressed game units (Veyrath radius = 60).
 */
export interface Body {
  id: string;
  name: string;
  kind: 'planet' | 'moon';
  x: number; z: number;
  radius: number;
  /** Can be entered and landed on in this build. */
  landable: boolean;
  /** Shield rating required for entry. */
  heatRequired: number;
  atmosphere: string; // css colour for HUD / glow
  desc: string;
}

export const BODIES: Body[] = [
  { id: 'veyrath', name: 'Veyrath', kind: 'planet', x: 0, z: 0, radius: 60, landable: true, heatRequired: 0, atmosphere: '#8fe3e0',
    desc: 'Home. Temperate, crystalline, and quietly humming.' },
  { id: 'seren', name: 'Seren', kind: 'moon', x: 300, z: -150, radius: 15, landable: false, heatRequired: 0, atmosphere: '#b9b4c8',
    desc: 'Veyrath\'s airless moon. Its craters are too regular.' },
  { id: 'ignaros', name: 'Ignaros', kind: 'planet', x: 1500, z: -820, radius: 46, landable: false, heatRequired: 2, atmosphere: '#ff7a3a',
    desc: 'The inner world. Molten seas under a sky of ash.' },
];

export type PoiKind = 'satellite' | 'derelict' | 'field' | 'signal';

export interface Poi {
  id: string;
  name: string;
  kind: PoiKind;
  x: number; z: number;
  /** Interaction radius. */
  r: number;
  /** Only visible with a scanner module. */
  hidden?: boolean;
  /** Orbits a body (angular speed rad/s, orbit radius). */
  orbit?: { body: string; radius: number; speed: number; phase: number };
  desc: string;
  action: string;
}

export const POIS: Poi[] = [
  { id: 'warden', name: 'The Warden', kind: 'satellite', x: 0, z: 0, r: 16, orbit: { body: 'veyrath', radius: 135, speed: 0.045, phase: 1.2 },
    desc: 'An ancient satellite in a perfect polar orbit. It is still transmitting.', action: 'Interface' },
  { id: 'kestrel', name: 'Silent Derelict', kind: 'derelict', x: 560, z: 420, r: 20,
    desc: 'A dead ship drifting on the edge of the Shoal. Its silhouette is familiar.', action: 'Salvage' },
  { id: 'shoal', name: 'The Shoal', kind: 'field', x: -420, z: 340, r: 150,
    desc: 'A slow river of ferrite and Lumen rock. Mine it with a cargo pod.', action: 'Mine' },
  { id: 'echo', name: 'Veil Echo', kind: 'signal', x: -760, z: -560, r: 22, hidden: true,
    desc: 'A fold in space where the stars repeat themselves.', action: 'Enter the fold' },
];

export const BODY_BY_ID: Record<string, Body> = Object.fromEntries(BODIES.map((b) => [b.id, b]));
export const POI_BY_ID: Record<string, Poi> = Object.fromEntries(POIS.map((p) => [p.id, p]));

/** Position of a POI at time t (orbiting POIs move). */
export function poiPos(p: Poi, t: number): { x: number; z: number } {
  if (!p.orbit) return { x: p.x, z: p.z };
  const b = BODY_BY_ID[p.orbit.body];
  const a = p.orbit.phase + t * p.orbit.speed;
  return { x: b.x + Math.cos(a) * p.orbit.radius, z: b.z + Math.sin(a) * p.orbit.radius };
}

/** Velocity of a point of interest (zero unless it orbits). */
export function poiVel(p: Poi, t: number): { x: number; z: number } {
  if (!p.orbit) return { x: 0, z: 0 };
  const a = p.orbit.phase + t * p.orbit.speed, k = p.orbit.radius * p.orbit.speed;
  return { x: -Math.sin(a) * k, z: Math.cos(a) * k };
}

export interface AsteroidDef { x: number; z: number; y: number; size: number; res: ResId; amount: number; rot: number }

/** Deterministic asteroid field for the Shoal. */
export function shoalAsteroids(seed = 91): AsteroidDef[] {
  let a = seed >>> 0;
  const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const f = POI_BY_ID.shoal;
  const out: AsteroidDef[] = [];
  for (let i = 0; i < 140; i++) {
    // elongated river shape
    const u = rnd() * 2 - 1, v = (rnd() * 2 - 1) * 0.42;
    const ang = 0.6;
    const x = f.x + (u * Math.cos(ang) - v * Math.sin(ang)) * f.r;
    const z = f.z + (u * Math.sin(ang) + v * Math.cos(ang)) * f.r;
    const big = rnd() < 0.12;
    const size = big ? 5 + rnd() * 5 : 1.2 + rnd() * 3;
    const lumen = rnd() < 0.3;
    out.push({ x, z, y: (rnd() - 0.5) * 18, size, res: lumen ? 'crystal' : 'ore', amount: Math.round(size * size * (lumen ? 4 : 6)), rot: rnd() * 6 });
  }
  return out;
}
