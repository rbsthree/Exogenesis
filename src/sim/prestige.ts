import { BUILDINGS, type BuildingType } from '../data/buildings';
import { DRYDOCK_RESEARCH, MEMORY_RESEARCH } from '../data/research';
import { type GameState, upg, zeroRes } from '../core/state';
import { shardPreview } from './economy';

export interface RebirthSummary {
  gained: number;
  buildingsCollapsed: number;
  alloy: number;
  data: number;
}

/** Collapse the colony into Quantum Shards. Mutates the state into a fresh cycle. */
export function performRebirth(s: GameState): RebirthSummary {
  const gained = shardPreview(s);
  const summary: RebirthSummary = {
    gained,
    buildingsCollapsed: s.buildings.filter((b) => b.type !== 'pod').length,
    alloy: s.run.produced.alloy,
    data: s.run.produced.data,
  };
  const p = s.prestige;
  p.shards += gained;
  p.totalShards += gained;
  p.rebirths += 1;
  if (!p.bestRunTime || s.runTime < p.bestRunTime) p.bestRunTime = s.runTime;

  // Echo Blueprints remember machines regardless of whether the node is owned yet.
  const echoable: BuildingType[] = ['rig', 'solar', 'smelter', 'dronebay', 'lab', 'harvester', 'battery'];
  p.echo = s.buildings
    .filter((b) => echoable.includes(b.type))
    .sort((a, b) => a.id - b.id)
    .slice(0, 8)
    .map((b) => ({ type: b.type, tx: b.tx, ty: b.ty }));

  // Drydock Memory keeps the ship (docked, refuelled from nothing) and remembers where its pad stood.
  const pad = s.buildings.find((b) => b.type === 'shipyard');
  if (upg(s, 'drydock') && s.ship) {
    s.ship.site = null; s.ship.cargo = {};
    s.space.padAt = pad ? { tx: pad.tx, ty: pad.ty } : s.space.padAt;
  } else {
    s.ship = null;
  }

  resetCycle(s);
  return summary;
}

/** Wipe per-cycle state; keep prestige, logs, total playtime and the clock. */
export function resetCycle(s: GameState) {
  s.runTime = 0;
  s.res = zeroRes();
  s.energy = 0;
  s.buildings = [];
  s.research = [];
  s.scanned = [];
  s.nodeDepletion = {};
  s.objective = 0;
  const keep = { tutorialDone: !!s.flags.tutorialDone };
  s.flags = { ...keep };
  s.run = { produced: zeroRes(), manualMined: 0, scans: 0 };
  s.space.mined = {};
}

/** Apply lattice bonuses at the start of a cycle (research only; buildings are placed by the world). */
export function applyCycleStart(s: GameState) {
  if (upg(s, 'memory')) for (const r of MEMORY_RESEARCH) if (!s.research.includes(r)) s.research.push(r);
  if (upg(s, 'recall')) s.flags.relicKnown = true;
  if (upg(s, 'drydock')) for (const r of DRYDOCK_RESEARCH) if (!s.research.includes(r)) s.research.push(r);
  if (s.prestige.rebirths > 0) { s.res.ore += 20 * s.prestige.rebirths; s.res.crystal += 10 * s.prestige.rebirths; }
}

export function canBuyLattice(s: GameState, id: string, cost: number, maxLevel: number, requires: string[]): boolean {
  const lvl = upg(s, id);
  return lvl < maxLevel && s.prestige.shards >= cost && requires.every((r) => upg(s, r) > 0);
}

export { BUILDINGS };
