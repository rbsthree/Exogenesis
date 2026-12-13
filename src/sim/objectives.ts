import type { GameState } from '../core/state';
import { hasResearch, upg } from '../core/state';
import { countOf } from './economy';

export interface Objective {
  id: string;
  title: string;
  hint: string;
  done: (s: GameState) => boolean;
  /** Optional progress readout. */
  progress?: (s: GameState) => string;
  /** Only shown when this predicate holds (e.g. after first rebirth). */
  when?: (s: GameState) => boolean;
}

const built = (s: GameState, t: Parameters<typeof countOf>[1]) =>
  s.buildings.some((b) => b.type === t && b.build >= 1);

export const OBJECTIVES: Objective[] = [
  { id: 'mine', title: 'Gather Ferrite', hint: 'Walk to a rust-coloured vein and hold E to extract.',
    done: (s) => s.run.manualMined >= 15 || built(s, 'rig'), progress: (s) => `${Math.min(15, Math.floor(s.run.manualMined))} / 15` },
  { id: 'crystal', title: 'Gather Lumen Crystal', hint: 'Glowing cyan clusters. Hold E beside one.',
    done: (s) => s.res.crystal >= 6 || built(s, 'rig'), progress: (s) => `${Math.floor(s.res.crystal)} / 6` },
  { id: 'rig', title: 'Build an Extraction Rig', hint: 'Press 1 (or B) and place it on a Ferrite vein.',
    done: (s) => built(s, 'rig') },
  { id: 'hopper', title: 'Empty the rig\'s hopper', hint: 'Stand next to the rig — or press E — to collect its ore.',
    done: (s) => !!s.flags.collectedHopper || droneish(s) },
  { id: 'scan', title: 'Survey the unknown', hint: 'Press Q near plants, rocks and ruins to scan them for data.',
    done: (s) => s.res.data >= 6 || hasResearch(s, 'photovoltaics'), progress: (s) => `${Math.floor(s.res.data)} / 6 data` },
  { id: 'pv', title: 'Research Photovoltaics', hint: 'Open the Datapad with R.', done: (s) => hasResearch(s, 'photovoltaics') },
  { id: 'solar', title: 'Raise a Solar Array', hint: 'Power for everything that comes next.', done: (s) => built(s, 'solar') },
  { id: 'smelter', title: 'Refine Alloy', hint: 'Research Arc Metallurgy, then build an Arc Smelter.', done: (s) => built(s, 'smelter') },
  { id: 'lab', title: 'Build a Field Lab', hint: 'Turn Lumen Crystal into a steady stream of data.', done: (s) => built(s, 'lab') },
  { id: 'drones', title: 'Automate hauling', hint: 'Research Hauler Drones and build a Drone Bay.', done: (s) => droneish(s) },
  { id: 'gpr', title: 'Find the signal', hint: 'Research Deep Resonance Scan to locate the energy source.', done: (s) => hasResearch(s, 'gpr') || !!s.flags.relicKnown },
  { id: 'excavate', title: 'Dig into the anomaly', hint: 'Travel to the marked site and build a Relic Excavator over it.', done: (s) => built(s, 'excavator') || !!s.flags.artifactFound },
  { id: 'artifact', title: 'Unearth the artifact', hint: 'Keep the excavator powered. Visit the site when it finishes.',
    done: (s) => !!s.flags.artifactFound, progress: (s) => { const e = s.buildings.find((b) => b.type === 'excavator'); return e ? `${Math.floor(e.progress * 100)}%` : ''; } },
  { id: 'decode', title: 'Decode the Veil Shard', hint: 'Research Relic Decoding, then Quantum Field Theory.', done: (s) => hasResearch(s, 'quantum') },
  { id: 'reactor', title: 'Build the Quantum Reactor', hint: 'It needs the Veil Shard, a lot of alloy, and steady power.', done: (s) => built(s, 'reactor') },
  { id: 'charge', title: 'Charge the Reactor', hint: 'Keep it powered until the core is full.',
    done: (s) => (s.buildings.find((b) => b.type === 'reactor')?.progress ?? 0) >= 1,
    progress: (s) => { const r = s.buildings.find((b) => b.type === 'reactor'); return r ? `${Math.floor(r.progress * 100)}%` : ''; } },
  { id: 'rebirth', title: 'Initiate Rebirth', hint: 'Inspect the Reactor. More alloy and data produced → more Quantum Shards.', done: () => false },
];

function droneish(s: GameState) {
  return built(s, 'dronebay') || upg(s, 'swarm') > 0;
}

/** Advance past every objective already satisfied. Returns true if it changed. */
export function updateObjectives(s: GameState): boolean {
  const exp = updateExpedition(s);
  const start = s.objective;
  while (s.objective < OBJECTIVES.length - 1 && OBJECTIVES[s.objective].done(s)) s.objective++;
  return s.objective !== start || exp;
}

/**
 * The Expedition track runs alongside the colony objectives once the first Rebirth has happened.
 * Its progress is persistent (space.track), so it is only ever taught once.
 */
export const EXPEDITION: Objective[] = [
  { id: 'astro', title: 'Research Astronautics', hint: 'The collapse left a ship\'s design in quantum memory. Open the Datapad (R).', done: (s) => hasResearch(s, 'astronautics') || !!s.ship },
  { id: 'pad', title: 'Build the Launch Complex', hint: 'A 4×4 site of clear ground near the colony.', done: (s) => built(s, 'shipyard') },
  { id: 'assemble', title: 'Assemble a spacecraft', hint: 'Press E at the Launch Complex: a frame, an engine and a tank.', done: (s) => !!s.ship?.modules.frame && !!s.ship.modules.engine && !!s.ship.modules.tank },
  { id: 'fuel', title: 'Make propellant', hint: 'Research Propellant Cracking and build a Propellant Cracker. The ship needs 12 to launch.',
    done: (s) => (s.ship?.fuel ?? 0) + s.res.fuel >= 12, progress: (s) => `${Math.floor((s.ship?.fuel ?? 0) + s.res.fuel)} / 12` },
  { id: 'launch', title: 'Leave Veyrath', hint: 'Board the ship (E at the pad) and hold Space to climb out of the atmosphere.', done: (s) => s.space.found.includes('orbit') },
  { id: 'explore', title: 'Investigate the signal', hint: 'Something in orbit is transmitting. Select it with Tab and fly to it.', done: (s) => s.space.found.includes('warden') || s.space.found.includes('kestrel') },
  { id: 'home', title: 'Come home', hint: 'Fly back to Veyrath, press E to begin entry and land on the Launch Complex pad.', done: (s) => !!s.flags.docked || s.space.flights > 1 },
];

export function expeditionActive(s: GameState): boolean {
  return s.prestige.rebirths > 0 && s.space.track < EXPEDITION.length;
}

export function updateExpedition(s: GameState): boolean {
  if (s.prestige.rebirths === 0) return false;
  const start = s.space.track;
  while (s.space.track < EXPEDITION.length && EXPEDITION[s.space.track].done(s)) s.space.track++;
  return s.space.track !== start;
}
