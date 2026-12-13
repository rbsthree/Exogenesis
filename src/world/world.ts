import { BUILDINGS, type BuildingType } from '../data/buildings';
import { type Building, type GameState, TILE } from '../core/state';
import { buildCost, canAfford, countOf, isUnlocked, type EconContext } from '../sim/economy';
import { generateWorld, POD_TX, POD_TY, type Prop, type ResourceNode, Terrain, WORLD_H, WORLD_W, type WorldData } from './worldgen';

const CELL = 8; // tiles per spatial cell

export class World {
  data: WorldData;
  occ: Int32Array; // building id per tile (0 = empty)
  removed = new Set<number>(); // props cleared by construction
  cells: number[][] = [];
  cw = Math.ceil(WORLD_W / CELL);
  ch = Math.ceil(WORLD_H / CELL);
  nodeById = new Map<number, ResourceNode>();
  /** Bumped whenever ground decals (pads, cleared props) change. */
  groundVersion = 0;

  constructor(seed: number, rebirths: number) {
    this.data = generateWorld(seed, rebirths);
    this.occ = new Int32Array(WORLD_W * WORLD_H);
    for (let i = 0; i < this.cw * this.ch; i++) this.cells.push([]);
    for (const p of this.data.props) this.cells[this.cellOf(p.x, p.y)].push(p.idx);
    for (const n of this.data.nodes) this.nodeById.set(n.id, n);
  }

  cellOf(x: number, y: number) {
    const cx = Math.max(0, Math.min(this.cw - 1, Math.floor(x / TILE / CELL)));
    const cy = Math.max(0, Math.min(this.ch - 1, Math.floor(y / TILE / CELL)));
    return cy * this.cw + cx;
  }

  /** Props within a pixel rectangle. */
  propsIn(x0: number, y0: number, x1: number, y1: number, out: Prop[], s?: GameState): Prop[] {
    out.length = 0;
    const c0x = Math.max(0, Math.floor(x0 / TILE / CELL)), c1x = Math.min(this.cw - 1, Math.floor(x1 / TILE / CELL));
    const c0y = Math.max(0, Math.floor(y0 / TILE / CELL)), c1y = Math.min(this.ch - 1, Math.floor(y1 / TILE / CELL));
    for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) {
      for (const i of this.cells[cy * this.cw + cx]) {
        if (this.removed.has(i)) continue;
        const p = this.data.props[i];
        if (p.requires && s && !s.flags[p.requires]) continue;
        if (p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1) out.push(p);
      }
    }
    return out;
  }

  terrainAt(tx: number, ty: number): Terrain {
    if (tx < 0 || ty < 0 || tx >= WORLD_W || ty >= WORLD_H) return Terrain.Cliff;
    return this.data.terrain[ty * WORLD_W + tx] as Terrain;
  }

  rebuildOccupancy(s: GameState) {
    this.occ.fill(0);
    this.removed.clear();
    for (const b of s.buildings) this.stamp(b);
    this.groundVersion++;
  }

  stamp(b: Building) {
    const def = BUILDINGS[b.type];
    for (let y = b.ty; y < b.ty + def.h; y++) for (let x = b.tx; x < b.tx + def.w; x++) this.occ[y * WORLD_W + x] = b.id;
    // clear vegetation beneath and around the foundation
    const tmp: Prop[] = [];
    this.propsIn((b.tx - 0.3) * TILE, (b.ty - 0.3) * TILE, (b.tx + def.w + 0.3) * TILE, (b.ty + def.h + 0.3) * TILE, tmp);
    for (const p of tmp) if (!p.discovery) this.removed.add(p.idx);
    this.groundVersion++;
  }

  unstamp(b: Building) {
    const def = BUILDINGS[b.type];
    for (let y = b.ty; y < b.ty + def.h; y++) for (let x = b.tx; x < b.tx + def.w; x++) this.occ[y * WORLD_W + x] = 0;
    this.groundVersion++;
  }

  /** Solid for movement? */
  solidAt(px: number, py: number, s: GameState): boolean {
    const tx = Math.floor(px / TILE), ty = Math.floor(py / TILE);
    const t = this.terrainAt(tx, ty);
    if (t !== Terrain.Ground) return true;
    const id = this.occ[ty * WORLD_W + tx];
    if (id) {
      const b = s.buildings.find((q) => q.id === id);
      // Players can walk across foundations' bottom row edges a little; keep simple: buildings are solid.
      if (b) return true;
    }
    return false;
  }

  collidesProps(px: number, py: number, r: number): boolean {
    const tmp: Prop[] = [];
    this.propsIn(px - 48, py - 48, px + 48, py + 48, tmp);
    for (const p of tmp) if (p.radius > 0 && (p.x - px) ** 2 + (p.y - py) ** 2 < (p.radius * p.scale + r) ** 2) return true;
    return false;
  }

  nodeAt(tx: number, ty: number, kind: ResourceNode['kind'], w: number): ResourceNode | undefined {
    // The building must cover the node footprint exactly (aligned) for clean visuals.
    return this.data.nodes.find((n) => n.kind === kind && n.tx === tx && n.ty === ty && (kind !== 'relic' || w === 3));
  }

  nodeOccupied(n: ResourceNode): boolean {
    return this.occ[n.ty * WORLD_W + n.tx] !== 0;
  }

  /** Snap a desired top-left tile to a nearby node for node-bound buildings. */
  snap(type: BuildingType, tx: number, ty: number): { tx: number; ty: number } {
    const def = BUILDINGS[type];
    if (def.placement === 'free') return { tx, ty };
    let best: ResourceNode | undefined, bd = 4.5;
    for (const n of this.data.nodes) {
      if (n.kind !== def.placement) continue;
      const d = Math.hypot(n.tx - tx, n.ty - ty);
      if (d < bd) { bd = d; best = n; }
    }
    return best ? { tx: best.tx, ty: best.ty } : { tx, ty };
  }

  /** Validate a placement; returns null if OK, otherwise a player-facing reason. */
  placementError(s: GameState, type: BuildingType, tx: number, ty: number, ignoreCost = false): string | null {
    const def = BUILDINGS[type];
    if (!isUnlocked(s, type)) return 'Not yet researched';
    if (def.max && countOf(s, type) >= def.max) return `Only ${def.max} allowed`;
    if (def.placement === 'relic' && !s.flags.relicKnown) return 'The anomaly has not been located';
    if (def.placement !== 'free') {
      const n = this.nodeAt(tx, ty, def.placement, def.w);
      if (!n) return def.placement === 'ore' ? 'Must be placed on a Ferrite vein' : def.placement === 'crystal' ? 'Must be placed on a Lumen cluster' : 'Must be placed over the anomaly';
    }
    for (let y = ty; y < ty + def.h; y++) for (let x = tx; x < tx + def.w; x++) {
      const t = this.terrainAt(x, y);
      if (t === Terrain.Pool) return 'Cannot build on water';
      if (t !== Terrain.Ground) return 'Blocked by rock';
      if (this.occ[y * WORLD_W + x]) return 'Space occupied';
      if (def.placement === 'free') {
        const onNode = this.data.nodes.some((n) => { const sz = n.kind === 'relic' ? 3 : 2; return x >= n.tx && x < n.tx + sz && y >= n.ty && y < n.ty + sz; });
        if (onNode) return 'Keep resource deposits clear';
      }
    }
    // discovery props block construction
    const tmp: Prop[] = [];
    this.propsIn(tx * TILE, ty * TILE, (tx + def.w) * TILE, (ty + def.h) * TILE, tmp);
    if (tmp.some((p) => p.discovery || p.kind === 'boulder')) return 'Obstructed';
    if (!ignoreCost && !canAfford(s, buildCost(s, type))) return 'Insufficient resources';
    return null;
  }

  podCenter() { return { x: (POD_TX + 1.5) * TILE, y: (POD_TY + 1.5) * TILE }; }

  econContext(s: GameState): EconContext {
    const homes = () => s.buildings.filter((b) => b.type === 'dronebay' || b.type === 'pod');
    return {
      nodeRich: (id) => (id ? this.nodeById.get(id)?.rich ?? 1 : 1),
      haulDistance: (b) => {
        let best = 1e9;
        const bx = (b.tx + 1) * TILE, by = (b.ty + 1) * TILE;
        for (const h of homes()) best = Math.min(best, Math.hypot((h.tx + 1) * TILE - bx, (h.ty + 1) * TILE - by));
        return best === 1e9 ? 600 : best;
      },
    };
  }
}

export function centerOf(b: Building): { x: number; y: number } {
  const def = BUILDINGS[b.type];
  return { x: (b.tx + def.w / 2) * TILE, y: (b.ty + def.h / 2) * TILE };
}

export { POD_TX, POD_TY, WORLD_W, WORLD_H, Terrain };
