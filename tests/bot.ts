/**
 * Headless pacing bot. Plays the real economy (same econTick, costs and placement rules as the game)
 * with a reasonable greedy strategy, and records when milestones happen.
 * Walking time is approximated with fixed overheads; hauling before drones assumes periodic pickups.
 */
import { BUILDINGS, type BuildingType } from '../src/data/buildings';
import { RESEARCH } from '../src/data/research';
import { type Building, type GameState, newGameState, TILE, upg } from '../src/core/state';
import {
  buildCost, canAfford, computePower, deliver, droneCount, econTick, manualMult, pay, researchState, shardPreview, tierDef, upgradeCost,
} from '../src/sim/economy';
import { applyCycleStart } from '../src/sim/prestige';
import { World } from '../src/world/world';
import { SCAN_KINDS } from '../src/data/discoveries';

export interface BotResult { milestones: Record<string, number>; shards: number; state: GameState; log: string[] }

export function runCycle(state: GameState | null, maxTime = 3600, verbose = false): BotResult {
  const s = state ?? newGameState();
  if (state) applyCycleStart(s);
  const world = new World(s.seed, s.prestige.rebirths);
  const ms: Record<string, number> = {};
  const log: string[] = [];
  const mark = (k: string) => { if (ms[k] === undefined) { ms[k] = s.runTime; if (verbose) log.push(`${fmt(s.runTime)} ${k}`); } };
  let nextId = 1;
  const add = (type: BuildingType, tx: number, ty: number) => {
    const def = BUILDINGS[type];
    const nodeId = def.placement !== 'free' ? world.nodeAt(tx, ty, def.placement, def.w)?.id : undefined;
    const b: Building = { id: nextId++, type, tx, ty, tier: 1, buffer: 0, build: 1, enabled: true, nodeId, progress: 0 };
    s.buildings.push(b); world.stamp(b);
    return b;
  };
  s.buildings = []; add('pod', 63, 63);
  // Echo blueprints
  if (upg(s, 'echo')) for (const e of s.prestige.echo) if (!world.placementError(s, e.type, e.tx, e.ty, true)) add(e.type, e.tx, e.ty);
  const pod = { x: 64.5, y: 64.5 };
  const ctx = world.econContext(s);

  const freeSpot = (type: BuildingType): [number, number] | null => {
    const def = BUILDINGS[type];
    if (def.placement !== 'free') {
      const nodes = world.data.nodes.filter((n) => n.kind === def.placement && !world.nodeOccupied(n))
        .sort((a, b) => (Math.hypot(a.tx - pod.x, a.ty - pod.y) / a.rich) - (Math.hypot(b.tx - pod.x, b.ty - pod.y) / b.rich));
      for (const n of nodes) if (!world.placementError(s, type, n.tx, n.ty, true)) return [n.tx, n.ty];
      return null;
    }
    for (let r = 2; r < 16; r++) for (let a = 0; a < 32; a++) {
      const tx = Math.round(pod.x + Math.cos((a / 32) * 6.283) * r) - 1, ty = Math.round(pod.y + Math.sin((a / 32) * 6.283) * r) - 1;
      if (!world.placementError(s, type, tx, ty, true)) return [tx, ty];
    }
    return null;
  };
  const tryBuild = (type: BuildingType): boolean => {
    if (world.placementError(s, type, 0, 0, true) === 'Not yet researched') return false;
    const def = BUILDINGS[type];
    if (def.max && s.buildings.filter((b) => b.type === type).length >= def.max) return false;
    const c = buildCost(s, type);
    if (!canAfford(s, c)) return false;
    const spot = type === 'excavator' ? [world.data.relic.tx, world.data.relic.ty] as [number, number] : freeSpot(type);
    if (!spot) return false;
    if (world.placementError(s, type, spot[0], spot[1], true)) return false;
    pay(s, c); add(type, spot[0], spot[1]);
    mark('first ' + type);
    s.runTime += 4; // walking / placing overhead
    return true;
  };
  const research = (id: string) => {
    const r = RESEARCH.find((q) => q.id === id)!;
    if (researchState(s, id) === 'available' && pay(s, r.cost)) { s.research.push(id); mark('research ' + id); if (id === 'gpr') s.flags.relicKnown = true; return true; }
    return false;
  };
  const count = (t: BuildingType) => s.buildings.filter((b) => b.type === t).length;

  // Scan pool: total data available from scanning the starting area (the bot scans as it walks).
  let scanPool = Object.values(SCAN_KINDS).filter((k) => !['bloom', 'probe', 'monolith', 'ruin'].includes(k.id)).reduce((a, k) => a + k.data, 0) + 6 + 5 + 10;
  if (upg(s, 'sight')) scanPool *= 2;
  let pickupTimer = 0;
  const dt = 1;
  while (s.runTime < maxTime) {
    // --- decisions ---
    const pw = computePower(s);
    const deficit = pw.demand > pw.supply * 0.9;
    research('photovoltaics'); research('metallurgy'); research('fieldlab'); research('haulers');
    if (count('rig') < 1) tryBuild('rig');
    if (count('rig') >= 1 && (deficit || count('solar') < 1)) tryBuild('solar');
    if (count('smelter') < 1) tryBuild('smelter');
    if (count('dronebay') < 1 && !upg(s, 'swarm')) tryBuild('dronebay');
    if (count('lab') < 1) tryBuild('lab');
    research('resonance'); research('capacitors'); research('tier2'); research('gpr');
    // saving behaviour: pause labs when Lumen is needed for the excavator / reactor
    const saving = (s.research.includes('gpr') && count('excavator') === 0 && s.res.crystal < 50) || (s.res.relic >= 1 && count('reactor') === 0 && s.res.crystal < 250);
    for (const b of s.buildings) if (b.type === 'lab') b.enabled = !saving;
    if (s.research.includes('gpr')) tryBuild('excavator');
    research('decoding'); research('quantum');
    if (s.res.relic >= 1) tryBuild('reactor');
    // expansion (keep a balance: ore feeds smelters)
    const oreRate = s.buildings.filter((b) => b.type === 'rig').reduce((a, b) => a + (tierDef(b).output!.rate), 0);
    const smeltNeed = s.buildings.filter((b) => b.type === 'smelter').reduce((a, b) => a + (tierDef(b).input!.ore ?? 0), 0);
    if (oreRate < smeltNeed * 1.1 + 0.5) tryBuild('rig');
    else if (count('smelter') < 1 + Math.floor(oreRate / 2.4)) tryBuild('smelter');
    const crysRate = s.buildings.filter((b) => b.type === 'harvester').reduce((a, b) => a + tierDef(b).output!.rate, 0);
    const labNeed = s.buildings.filter((b) => b.type === 'lab').reduce((a, b) => a + (tierDef(b).input!.crystal ?? 0), 0);
    if (crysRate < labNeed + 0.4) tryBuild('harvester'); else if (count('lab') < 4) tryBuild('lab');
    if (deficit) tryBuild('solar');
    if (count('battery') < 2) tryBuild('battery');
    if (droneCount(s) * 2 < count('rig') + count('harvester') + 1) tryBuild('dronebay');
    // upgrades when cheap relative to stock
    for (const b of s.buildings) {
      const c = upgradeCost(b);
      if (!c) continue;
      const next = BUILDINGS[b.type].tiers[b.tier];
      if (next.requires && !s.research.includes(next.requires)) continue;
      if (b.type === 'reactor' || b.type === 'excavator') continue;
      if (canAfford(s, c) && (c.alloy ?? 0) < s.res.alloy * 0.5) { pay(s, c); b.tier++; mark('first upgrade'); }
    }
    // --- player activity: scan & mine when idle ---
    const reactor = s.buildings.find((b) => b.type === 'reactor');
    if (scanPool > 0 && s.runTime > 25) { const d = Math.min(scanPool, 0.22); s.res.data += d; s.run.produced.data += d; scanPool -= d; }
    if (!reactor && s.runTime < 900) {
      const mm = manualMult(s) / 0.42;
      const k = mm * 0.45; // walking between deposits, scanning, building: ~45% of time extracting
      if (s.res.crystal < 12 && s.res.ore >= 12) s.res.crystal += k;
      else if (s.res.ore < 40) { s.res.ore += k; s.run.manualMined += k; }
      else if (s.res.crystal < 40) s.res.crystal += k;
    }
    // hopper pickups before drones: the player walks the loop every ~45 s
    pickupTimer += dt;
    if (droneCount(s) === 0 && pickupTimer > 45) {
      pickupTimer = 0;
      for (const b of s.buildings) if (tierDef(b).buffer !== undefined) deliver(s, b, b.buffer);
      s.runTime += 6;
    }
    // --- simulate ---
    s.clock += dt; s.runTime += dt;
    const ev = econTick(s, dt, ctx, { aggregateHauling: true });
    if (ev.includes('artifactFound')) mark('artifact');
    if (reactor && reactor.progress >= 1) {
      mark('reactor charged');
      // reasonable player: rebirth once charged and yield >= 5 (or after waiting 5 min)
      const pv = shardPreview(s);
      if (pv >= 6 || s.runTime - ms['reactor charged'] > 300) break;
    }
  }
  ms.end = s.runTime;
  const shards = shardPreview(s);
  if (verbose) log.push(`${fmt(s.runTime)} REBIRTH → ${shards} shards (alloy ${Math.round(s.run.produced.alloy)}, data ${Math.round(s.run.produced.data)})`);
  void TILE;
  return { milestones: ms, shards, state: s, log };
}

export function fmt(t: number) { return `${Math.floor(t / 60)}m${String(Math.floor(t % 60)).padStart(2, '0')}s`; }

