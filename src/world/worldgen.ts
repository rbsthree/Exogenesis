import { fbm } from '../core/noise';
import { Rng } from '../core/rng';
import { TILE } from '../core/state';

export const WORLD_W = 128;
export const WORLD_H = 128;
export const POD_TX = 63;
export const POD_TY = 63;

export const enum Terrain { Ground = 0, Pool = 1, Rock = 2, Cliff = 3 }

export interface ResourceNode {
  id: number;
  kind: 'ore' | 'crystal' | 'relic';
  /** Top-left tile of the 2x2 (3x3 for relic) footprint. */
  tx: number;
  ty: number;
  rich: number; // yield multiplier
  bloom?: boolean;
}

export type PropKind = 'bulb' | 'frond' | 'spire' | 'boulder' | 'grass' | 'monolith' | 'probe' | 'ruin' | 'stone';

export interface Prop {
  idx: number;
  kind: PropKind;
  x: number;
  y: number;
  variant: number;
  scale: number;
  phase: number;
  /** Collision radius in px (0 = walk-through). */
  radius: number;
  /** Named discovery id (logs / one-time scans). */
  discovery?: string;
  /** Hidden until a flag is set. */
  requires?: string;
}

export interface Clearing { x: number; y: number; r: number }

/** Clearings keep the crash site, the relic and authored discoveries dry and reachable. */
export function clearingsFor(rebirths: number): Clearing[] {
  const cx = POD_TX + 1, cy = POD_TY + 1;
  const rx = POD_TX + 25 + 1, ry = POD_TY - 23 + 1;
  const c: Clearing[] = [{ x: cx, y: cy, r: 8.5 }, { x: rx, y: ry, r: 6.5 }];
  for (const [, tx, ty] of authoredList(rebirths)) c.push({ x: tx, y: ty, r: 2.8 });
  return c;
}

/** Terrain fields shaped by clearings. Same function drives collision (tile centres) and visuals (per pixel). */
export function shapedFields(seed: number, x: number, y: number, clearings: Clearing[]): { h: number; m: number } {
  let h = fbm(x / 20, y / 20, seed, 5);
  let m = fbm(x / 13 + 40, y / 13 - 17, seed + 7, 4);
  let k = 0;
  for (const c of clearings) {
    const d = Math.hypot(x - c.x, y - c.y);
    if (d < c.r + 3) k = Math.max(k, 1 - Math.max(0, d - c.r + 1) / 4);
  }
  if (k > 0) {
    // compress only the high end so clearings stay natural (moss stays moss) but never flood or rise into rock
    const e = k * k * (3 - 2 * k);
    if (m > 0.58) m = 0.58 + (m - 0.58) * (1 - e * 0.9);
    if (h > 0.6) h = 0.6 + (h - 0.6) * (1 - e * 0.9);
  }
  return { h, m };
}

type Authored = [PropKind, number, number, string];
function authoredList(rebirths: number): Authored[] {
  const relicTx = POD_TX + 25, relicTy = POD_TY - 23;
  const a: Authored[] = [
    ['monolith', POD_TX - 11, POD_TY - 5, 'monolithA'],
    ['monolith', POD_TX + 17, POD_TY + 16, 'monolithB'],
    ['probe', POD_TX - 24, POD_TY + 22, 'probe'],
    ['ruin', POD_TX + 9, POD_TY - 9, 'ruin'],
    ['ruin', relicTx - 4, relicTy - 3, 'ruin2'],
    ['ruin', relicTx + 6, relicTy + 1, 'ruin3'],
    ['ruin', relicTx + 1, relicTy + 6, 'ruin4'],
  ];
  if (rebirths > 0) {
    a.push(['monolith', POD_TX + 6, POD_TY - 14, 'rebirth1']);
    a.push(['monolith', POD_TX - 30, POD_TY - 26, 'rebirth2']);
  }
  return a;
}

export interface WorldData {
  seed: number;
  terrain: Uint8Array;
  height: Float32Array; // per tile, 0..1
  moisture: Float32Array;
  clearings: Clearing[];
  nodes: ResourceNode[];
  props: Prop[];
  relic: ResourceNode;
}

export function generateWorld(seed: number, rebirths: number): WorldData {
  const rng = new Rng(seed);
  const N = WORLD_W * WORLD_H;
  const terrain = new Uint8Array(N);
  const height = new Float32Array(N);
  const moisture = new Float32Array(N);
  const clearings = clearingsFor(rebirths);
  const cx = POD_TX + 1, cy = POD_TY + 1;
  const relicTx = POD_TX + 25, relicTy = POD_TY - 23;

  for (let y = 0; y < WORLD_H; y++) {
    for (let x = 0; x < WORLD_W; x++) {
      const i = y * WORLD_W + x;
      const { h, m } = shapedFields(seed, x, y, clearings);
      height[i] = h; moisture[i] = m;
      const edge = Math.min(x, y, WORLD_W - 1 - x, WORLD_H - 1 - y);
      const edgeNoise = fbm(x / 6, y / 6, seed + 99, 2) * 4;
      let t = Terrain.Ground;
      if (edge < 2 + edgeNoise) t = Terrain.Cliff;
      else if (m > 0.66) t = Terrain.Pool;
      else if (h > 0.67) t = Terrain.Rock;
      terrain[i] = t;
    }
  }

  const free = (tx: number, ty: number, w: number, h: number, pad = 0) => {
    for (let y = ty - pad; y < ty + h + pad; y++)
      for (let x = tx - pad; x < tx + w + pad; x++) {
        if (x < 0 || y < 0 || x >= WORLD_W || y >= WORLD_H) return false;
        if (terrain[y * WORLD_W + x] !== Terrain.Ground) return false;
      }
    return true;
  };

  const nodes: ResourceNode[] = [];
  let nid = 1;
  const farFromNodes = (tx: number, ty: number, minD: number) =>
    nodes.every((n) => Math.hypot(n.tx - tx, n.ty - ty) >= minD) &&
    Math.hypot(tx - cx, ty - cy) > 4.5 && Math.hypot(tx - relicTx, ty - relicTy) > 6;

  const place = (kind: 'ore' | 'crystal', minR: number, maxR: number, count: number, spacing: number, bloom = false) => {
    let placed = 0, tries = 0;
    while (placed < count && tries++ < 4000) {
      const a = rng.range(0, Math.PI * 2), r = rng.range(minR, maxR);
      const tx = Math.round(cx + Math.cos(a) * r), ty = Math.round(cy + Math.sin(a) * r);
      if (!free(tx, ty, 2, 2, 1) || !farFromNodes(tx, ty, spacing)) continue;
      const rich = bloom ? 3 : r > 32 && rng.chance(0.45) ? 2 : 1;
      nodes.push({ id: nid++, kind, tx, ty, rich, bloom });
      placed++;
    }
  };
  // Guaranteed starter deposits, then the wider field.
  place('ore', 5, 8, 2, 4);
  place('crystal', 5.5, 9, 2, 4);
  place('ore', 9, 22, 5, 6);
  place('crystal', 9, 22, 4, 6);
  place('ore', 22, 58, 12, 7);
  place('crystal', 22, 58, 10, 7);
  if (rebirths > 0) place('crystal', 10, 40, 4 + Math.min(4, rebirths), 6, true);

  const relic: ResourceNode = { id: nid++, kind: 'relic', tx: relicTx, ty: relicTy, rich: 1 };
  nodes.push(relic);

  // Props
  const props: Prop[] = [];
  const nodeBlock = (x: number, y: number) =>
    nodes.some((n) => { const s = n.kind === 'relic' ? 3 : 2; return x >= n.tx - 1 && x <= n.tx + s && y >= n.ty - 1 && y <= n.ty + s; });
  const addProp = (p: Omit<Prop, 'idx'>) => props.push({ ...p, idx: props.length });

  const auth = authoredList(rebirths);
  for (const [kind, tx, ty, id] of auth) {
    addProp({ kind, x: (tx + 0.5) * TILE, y: (ty + 0.7) * TILE, variant: id.length % 3, scale: 1, phase: rng.float() * 6, radius: kind === 'probe' ? 22 : 16, discovery: id });
  }

  for (let ty = 2; ty < WORLD_H - 2; ty++) {
    for (let tx = 2; tx < WORLD_W - 2; tx++) {
      const i = ty * WORLD_W + tx;
      if (terrain[i] !== Terrain.Ground) continue;
      const dPod = Math.hypot(tx - cx, ty - cy);
      if (dPod < 4 || nodeBlock(tx, ty)) continue;
      if (Math.hypot(tx - relicTx - 1, ty - relicTy - 1) < 3) continue;
      const m = moisture[i], h = height[i];
      const r = rng.float();
      const x = (tx + rng.float()) * TILE, y = (ty + rng.float()) * TILE;
      const near = (t: Terrain) => {
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (terrain[(ty + dy) * WORLD_W + tx + dx] === t) return true;
        return false;
      };
      if (m > 0.55 && r < 0.22) addProp({ kind: 'bulb', x, y, variant: rng.int(0, 2), scale: rng.range(0.7, 1.25), phase: rng.float() * 6, radius: 0 });
      else if (m > 0.42 && m <= 0.6 && r < 0.16) addProp({ kind: 'frond', x, y, variant: rng.int(0, 2), scale: rng.range(0.7, 1.3), phase: rng.float() * 6, radius: 0 });
      else if (near(Terrain.Rock) && r < 0.12) addProp({ kind: 'spire', x, y, variant: rng.int(0, 2), scale: rng.range(0.8, 1.5), phase: rng.float() * 6, radius: 8 });
      else if (h > 0.55 && r < 0.05) addProp({ kind: 'boulder', x, y, variant: rng.int(0, 2), scale: rng.range(0.7, 1.4), phase: 0, radius: 12 });
      else if (r < 0.2) addProp({ kind: 'grass', x, y, variant: rng.int(0, 3), scale: rng.range(0.7, 1.2), phase: rng.float() * 6, radius: 0 });
      else if (r < 0.215) addProp({ kind: 'stone', x, y, variant: rng.int(0, 2), scale: rng.range(0.6, 1), phase: 0, radius: 0 });
    }
  }

  return { seed, terrain, height, moisture, clearings, nodes, props, relic };
}
