import { BUILDINGS, type BuildingType, type TierDef } from '../data/buildings';
import { RESEARCH_BY_ID } from '../data/research';
import type { Cost, ResId } from '../data/resources';
import { type Building, type GameState, hasResearch, upg } from '../core/state';

/** Length of a full Veyrath day in seconds. */
export const DAY_LENGTH = 360;
export const POD_ENERGY_CAP = 60;
export const EXCAVATE_TIME = 140;
export const REACTOR_CHARGE_TIME = 80;
export const DRONE_CAPACITY = 10;
export const DRONE_SPEED = 115;
export const DRONE_LOAD_TIME = 0.6;

/** 0 at midnight, 1 at noon. Smooth cosine curve. */
export function sunLevel(clock: number): number {
  const t = (clock % DAY_LENGTH) / DAY_LENGTH; // 0 = midnight
  const raw = 0.5 - 0.5 * Math.cos(t * Math.PI * 2);
  return Math.max(0, Math.min(1, raw * 1.3 - 0.15));
}

export function solarFactor(clock: number): number {
  return 0.15 + 0.85 * sunLevel(clock);
}

export function prodMult(s: GameState): number {
  return 1.5 ** upg(s, 'yield');
}
export function manualMult(s: GameState): number {
  return upg(s, 'hands') ? 3 : 1;
}
export function shardMult(s: GameState): number {
  return 1 + 0.3 * upg(s, 'lens');
}

export function tierDef(b: Building): TierDef {
  return BUILDINGS[b.type].tiers[b.tier - 1];
}

export function countOf(s: GameState, type: BuildingType): number {
  let n = 0;
  for (const b of s.buildings) if (b.type === type) n++;
  return n;
}

export function scaleCost(c: Cost, k: number): Cost {
  const out: Cost = {};
  for (const [r, v] of Object.entries(c)) out[r as ResId] = r === 'relic' ? v : Math.ceil((v as number) * k);
  return out;
}

export function buildCost(s: GameState, type: BuildingType): Cost {
  const def = BUILDINGS[type];
  let k = def.costGrowth ** countOf(s, type);
  if (type === 'reactor' && upg(s, 'recall')) k *= 0.6;
  return scaleCost(def.tiers[0].cost, k);
}

export function upgradeCost(b: Building): Cost | null {
  const def = BUILDINGS[b.type];
  if (b.tier >= def.tiers.length) return null;
  return def.tiers[b.tier].cost;
}

export function canAfford(s: GameState, c: Cost): boolean {
  for (const [r, v] of Object.entries(c)) if ((s.res[r as ResId] ?? 0) < (v as number) - 1e-9) return false;
  return true;
}

export function pay(s: GameState, c: Cost): boolean {
  if (!canAfford(s, c)) return false;
  for (const [r, v] of Object.entries(c)) s.res[r as ResId] -= v as number;
  return true;
}

export function refund(s: GameState, c: Cost, frac: number) {
  for (const [r, v] of Object.entries(c)) if (r !== 'relic') s.res[r as ResId] += Math.floor((v as number) * frac);
}

export function isUnlocked(s: GameState, type: BuildingType): boolean {
  const def = BUILDINGS[type];
  if (type === 'pod') return false;
  return !def.unlock || hasResearch(s, def.unlock);
}

export function researchState(s: GameState, id: string): 'done' | 'available' | 'locked' | 'gated' {
  if (hasResearch(s, id)) return 'done';
  const r = RESEARCH_BY_ID[id];
  if (!r.requires.every((q) => hasResearch(s, q))) return 'locked';
  if (r.gate) {
    const g = r.gate;
    if (g.flag && !s.flags[g.flag]) return 'gated';
    if (g.rebirths && s.prestige.rebirths < g.rebirths) return 'gated';
    if (g.found && !s.space.found.includes(g.found)) return 'gated';
  }
  return 'available';
}

export function energyCap(s: GameState): number {
  let cap = POD_ENERGY_CAP;
  for (const b of s.buildings) if (b.build >= 1) cap += tierDef(b).storage ?? 0;
  return cap;
}

export function droneCount(s: GameState): number {
  let n = upg(s, 'swarm') ? 2 : 0;
  const bonus = hasResearch(s, 'swarm') ? 1 : 0;
  for (const b of s.buildings) if (b.build >= 1 && b.enabled && b.type === 'dronebay') n += (tierDef(b).drones ?? 0) + bonus;
  return n;
}

export function droneSpeed(s: GameState): number {
  return DRONE_SPEED * (hasResearch(s, 'swarm') ? 1.5 : 1);
}

export interface EconContext {
  /** Yield multiplier of the node under an extractor. */
  nodeRich(nodeId: number | undefined): number;
  /** Pixel distance from a building to the nearest drone home (for offline hauling estimates). */
  haulDistance(b: Building): number;
}

export interface PowerSummary {
  supply: number;
  demand: number;
  satisfaction: number;
  cap: number;
}

export type EconEvent = 'artifactFound' | 'reactorCharged';

/** Does this building want power right now? */
function wantsWork(s: GameState, b: Building): boolean {
  const t = tierDef(b);
  if (t.buffer !== undefined) return b.buffer < t.buffer * 0.999;
  if (t.input) return Object.entries(t.input).every(([r]) => s.res[r as ResId] > 0.01);
  if (b.type === 'excavator') return !s.flags.artifactFound;
  if (b.type === 'reactor') return b.progress < 1;
  return true;
}

export function computePower(s: GameState): PowerSummary {
  const sf = solarFactor(s.clock);
  let supply = 0, demand = 0;
  for (const b of s.buildings) {
    if (b.build < 1) continue;
    const p = tierDef(b).power;
    if (p < 0) supply += b.type === 'solar' ? -p * sf : -p;
    else if (p > 0 && b.enabled && wantsWork(s, b)) demand += p;
  }
  return { supply, demand, satisfaction: 1, cap: energyCap(s) };
}

export interface TickOptions {
  /** When true, hoppers are emptied by an aggregate hauling model (offline simulation). */
  aggregateHauling: boolean;
}

/**
 * Advance the colony economy by dt seconds. Deterministic, frame-independent.
 * Used both by the live fixed-step loop and by offline catch-up.
 */
export function econTick(s: GameState, dt: number, ctx: EconContext, opt: TickOptions): EconEvent[] {
  const events: EconEvent[] = [];
  const pw = computePower(s);
  const cap = pw.cap;
  let sat = 1;
  const net = pw.supply - pw.demand;
  if (net >= 0) {
    s.energy = Math.min(cap, s.energy + net * dt);
  } else {
    const need = -net * dt;
    if (s.energy >= need) s.energy -= need;
    else {
      sat = pw.demand > 0 ? Math.max(0, (pw.supply + s.energy / dt) / pw.demand) : 1;
      s.energy = 0;
    }
  }
  lastPower = { ...pw, satisfaction: sat };
  const pm = prodMult(s);

  for (const b of s.buildings) {
    if (b.build < 1) { b.status = 'Under construction'; b.rate = 0; continue; }
    const t = tierDef(b);
    if (!b.enabled) { b.status = 'Disabled'; b.rate = 0; continue; }
    const f = t.power > 0 ? sat : 1;
    if (t.buffer !== undefined && t.output) {
      const rate = t.output.rate * ctx.nodeRich(b.nodeId) * pm * f;
      const room = t.buffer - b.buffer;
      const add = Math.min(room, rate * dt);
      b.buffer += add;
      b.rate = add / dt;
      b.status = room <= 1e-6 ? 'Hopper full — output stalled' : f < 0.999 ? 'Underpowered' : 'Operating';
    } else if (t.input && t.output) {
      let k = f;
      let missing: string | null = null;
      for (const [r, v] of Object.entries(t.input)) {
        const need = (v as number) * pm * k * dt;
        const have = s.res[r as ResId];
        if (need > have) { k *= need > 0 ? have / need : 0; missing = r; }
      }
      for (const [r, v] of Object.entries(t.input)) s.res[r as ResId] -= (v as number) * pm * k * dt;
      const out = t.output.rate * pm * k * dt;
      s.res[t.output.res] += out;
      s.run.produced[t.output.res] += out;
      b.rate = out / dt;
      b.status = missing ? `Waiting for ${missing === 'ore' ? 'Ferrite' : 'Lumen Crystal'}` : f < 0.999 ? 'Underpowered' : 'Operating';
    } else if (b.type === 'excavator') {
      if (s.flags.artifactFound) { b.status = 'Excavation complete'; b.rate = 0; continue; }
      b.progress = Math.min(1, b.progress + (dt / EXCAVATE_TIME) * f * (upg(s, 'recall') ? 3 : 1));
      b.status = f < 0.999 ? 'Underpowered — digging slowly' : 'Excavating';
      if (b.progress >= 1) { s.flags.artifactFound = true; s.res.relic += 1; events.push('artifactFound'); }
    } else if (b.type === 'reactor') {
      if (b.progress < 1) {
        b.progress = Math.min(1, b.progress + (dt / REACTOR_CHARGE_TIME) * f);
        b.status = f < 0.999 ? 'Charging — insufficient power' : 'Charging';
        if (b.progress >= 1) events.push('reactorCharged');
      } else b.status = 'Charged — ready for Rebirth';
    } else {
      b.status = 'Operating';
    }
  }

  if (opt.aggregateHauling) aggregateHaul(s, dt, ctx);
  return events;
}

let lastPower: PowerSummary = { supply: 0, demand: 0, satisfaction: 1, cap: POD_ENERGY_CAP };
export function powerSnapshot(): PowerSummary { return lastPower; }

/** Move hopper contents into storage, crediting production stats. */
export function deliver(s: GameState, b: Building, amount: number): number {
  const t = tierDef(b);
  const take = Math.min(amount, b.buffer);
  if (take <= 0 || !t.output) return 0;
  b.buffer -= take;
  s.res[t.output.res] += take;
  s.run.produced[t.output.res] += take;
  return take;
}

/** Offline approximation of the drone swarm: throughput limited by round-trip time. */
function aggregateHaul(s: GameState, dt: number, ctx: EconContext) {
  const drones = droneCount(s);
  if (drones <= 0) return;
  const hoppers = s.buildings.filter((b) => b.build >= 1 && tierDef(b).buffer !== undefined && b.buffer > 0);
  if (!hoppers.length) return;
  const speed = droneSpeed(s);
  const avgTrip = hoppers.reduce((a, b) => a + (2 * ctx.haulDistance(b)) / speed + DRONE_LOAD_TIME, 0) / hoppers.length;
  let budget = (drones * DRONE_CAPACITY * dt) / Math.max(0.5, avgTrip);
  const total = hoppers.reduce((a, b) => a + b.buffer, 0);
  const frac = Math.min(1, budget / total);
  for (const b of hoppers) deliver(s, b, b.buffer * frac);
}

/** Total rates per resource (net), for HUD display. */
export function netRates(s: GameState, ctx: EconContext): Record<ResId, number> {
  const out: Record<ResId, number> = { ore: 0, crystal: 0, alloy: 0, data: 0, relic: 0, fuel: 0 };
  const pm = prodMult(s);
  for (const b of s.buildings) {
    if (b.build < 1 || !b.enabled) continue;
    const t = tierDef(b);
    if (t.buffer !== undefined && t.output) out[t.output.res] += b.rate ?? 0;
    else if (t.input && t.output) {
      const r = b.rate ?? 0;
      const k = t.output.rate * pm > 0 ? r / (t.output.rate * pm) : 0;
      out[t.output.res] += r;
      for (const [res, v] of Object.entries(t.input)) out[res as ResId] -= (v as number) * pm * k;
    }
  }
  return out;
}

export function shardPreview(s: GameState): number {
  const a = s.run.produced.alloy, d = s.run.produced.data;
  const base = Math.sqrt(a / 150) + Math.sqrt(d / 300) + s.prestige.rebirths * 0.5;
  return Math.max(1, Math.floor(base * shardMult(s)));
}

/** Alloy needed (holding data constant) for the next shard — shown to inform prestige timing. */
export function nextShardHint(s: GameState): number {
  const cur = shardPreview(s);
  const d = s.run.produced.data;
  const target = (cur + 1) / shardMult(s) - Math.sqrt(d / 300) - s.prestige.rebirths * 0.5;
  if (target <= 0) return 0;
  return Math.max(0, target * target * 150 - s.run.produced.alloy);
}
