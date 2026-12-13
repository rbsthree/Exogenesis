import type { Cost, ResId } from './resources';

export type BuildingType =
  | 'pod' | 'rig' | 'harvester' | 'solar' | 'battery' | 'smelter' | 'lab' | 'dronebay' | 'excavator' | 'reactor' | 'refinery' | 'shipyard';

export interface TierDef {
  name: string;
  /** Resource produced per second (extractors) or output of conversion. */
  output?: { res: ResId; rate: number };
  /** Inputs consumed per second (converters). */
  input?: Partial<Record<ResId, number>>;
  /** Power drawn (+) by consumers; generators use `power` < 0 meaning supply. */
  power: number;
  /** Output buffer (hopper) capacity for extractors. */
  buffer?: number;
  /** Capacitor storage. */
  storage?: number;
  /** Hauler drones hosted. */
  drones?: number;
  /** Cost to reach this tier (tier 1 = build cost). */
  cost: Cost;
  /** Research required for this tier. */
  requires?: string;
  desc: string;
}

export interface BuildingDef {
  type: BuildingType;
  name: string;
  /** Footprint in tiles. */
  w: number;
  h: number;
  /** Placement rule. */
  placement: 'free' | 'ore' | 'crystal' | 'relic';
  unlock?: string; // research id
  hotkey?: number;
  /** Cost growth per existing building of this type. */
  costGrowth: number;
  /** Limit per run. */
  max?: number;
  tiers: TierDef[];
  role: string;
}

export const BUILDINGS: Record<BuildingType, BuildingDef> = {
  pod: {
    type: 'pod', name: 'Crash Pod', w: 3, h: 3, placement: 'free', costGrowth: 1, max: 1, role: 'Colony core · storage · fabricator',
    tiers: [{ name: 'Crash Pod', power: -2, cost: {}, desc: 'What remains of your ship. Its fabricator still works, and its cells trickle a little power.' }],
  },
  rig: {
    type: 'rig', name: 'Extraction Rig', w: 2, h: 2, placement: 'ore', hotkey: 1, costGrowth: 1.18, role: 'Ferrite extractor',
    tiers: [
      { name: 'Extraction Rig', output: { res: 'ore', rate: 1.0 }, power: 0, buffer: 30, cost: { ore: 15, crystal: 6 }, desc: 'A clockwork percussion drill. Needs no power, fills a small hopper.' },
      { name: 'Ferrite Drill', output: { res: 'ore', rate: 2.6 }, power: 3, buffer: 80, cost: { ore: 60, alloy: 25 }, requires: 'tier2', desc: 'Powered rotary drill with a sealed hopper.' },
      { name: 'Deep Bore', output: { res: 'ore', rate: 7.5 }, power: 8, buffer: 200, cost: { alloy: 220, crystal: 80 }, requires: 'tier3', desc: 'A pressurised bore that reaches the vein\'s mother lode.' },
    ],
  },
  solar: {
    type: 'solar', name: 'Solar Array', w: 2, h: 2, placement: 'free', unlock: 'photovoltaics', hotkey: 2, costGrowth: 1.15, role: 'Power generation',
    tiers: [
      { name: 'Solar Array', power: -5, cost: { ore: 15, crystal: 8 }, desc: 'Lumen-doped panels. Output follows Veyrath\'s sun; a trickle at night from crystal afterglow.' },
      { name: 'Tracking Array', power: -13, cost: { alloy: 40, crystal: 30 }, requires: 'tier2', desc: 'Motorised panels that follow the sun across the sky.' },
      { name: 'Lumen Concentrator', power: -32, cost: { alloy: 180, crystal: 140 }, requires: 'tier3', desc: 'Mirrored crystal lens focusing light into a resonant core.' },
    ],
  },
  smelter: {
    type: 'smelter', name: 'Arc Smelter', w: 2, h: 2, placement: 'free', unlock: 'metallurgy', hotkey: 3, costGrowth: 1.2, role: 'Ferrite → Alloy',
    tiers: [
      { name: 'Arc Smelter', input: { ore: 1.6 }, output: { res: 'alloy', rate: 0.8 }, power: 4, cost: { ore: 30, crystal: 10 }, desc: 'Electric arc furnace. Feeds directly into the colony network.' },
      { name: 'Induction Foundry', input: { ore: 5 }, output: { res: 'alloy', rate: 2.6 }, power: 9, cost: { ore: 150, alloy: 60 }, requires: 'tier2', desc: 'Induction coils melt ferrite cleanly and fast.' },
      { name: 'Plasma Forge', input: { ore: 13 }, output: { res: 'alloy', rate: 7 }, power: 20, cost: { alloy: 300, crystal: 120 }, requires: 'tier3', desc: 'A contained plasma column renders ore to its purest alloy.' },
    ],
  },
  dronebay: {
    type: 'dronebay', name: 'Drone Bay', w: 2, h: 2, placement: 'free', unlock: 'haulers', hotkey: 4, costGrowth: 1.35, role: 'Hauler drones · logistics',
    tiers: [
      { name: 'Drone Bay', power: 1, drones: 2, cost: { alloy: 18, crystal: 10 }, desc: 'Launches hauler drones that empty extractor hoppers automatically.' },
      { name: 'Drone Hangar', power: 2, drones: 4, cost: { alloy: 90, crystal: 40 }, requires: 'tier2', desc: 'Larger hangar, faster turnaround.' },
      { name: 'Swarm Nest', power: 4, drones: 7, cost: { alloy: 280, crystal: 120 }, requires: 'tier3', desc: 'A nest for a coordinated hauler swarm.' },
    ],
  },
  lab: {
    type: 'lab', name: 'Field Lab', w: 2, h: 2, placement: 'free', unlock: 'fieldlab', hotkey: 5, costGrowth: 1.25, role: 'Lumen → Research Data',
    tiers: [
      { name: 'Field Lab', input: { crystal: 0.5 }, output: { res: 'data', rate: 0.7 }, power: 3, cost: { alloy: 15, crystal: 10 }, desc: 'Spectrographs analyse crystal lattices, producing research data.' },
      { name: 'Research Station', input: { crystal: 1.4 }, output: { res: 'data', rate: 2.4 }, power: 7, cost: { alloy: 100, crystal: 60 }, requires: 'tier2', desc: 'A proper laboratory with a resonance chamber.' },
      { name: 'Lattice Observatory', input: { crystal: 3.5 }, output: { res: 'data', rate: 7 }, power: 16, cost: { alloy: 320, crystal: 200 }, requires: 'tier3', desc: 'Listens to the planet-wide crystal lattice itself.' },
    ],
  },
  harvester: {
    type: 'harvester', name: 'Resonance Harvester', w: 2, h: 2, placement: 'crystal', unlock: 'resonance', hotkey: 6, costGrowth: 1.2, role: 'Lumen extractor',
    tiers: [
      { name: 'Resonance Harvester', output: { res: 'crystal', rate: 0.9 }, power: 2, buffer: 40, cost: { alloy: 25, ore: 20 }, desc: 'Shakes crystal loose with tuned acoustic pulses.' },
      { name: 'Harmonic Harvester', output: { res: 'crystal', rate: 2.8 }, power: 5, buffer: 100, cost: { alloy: 90, crystal: 30 }, requires: 'tier2', desc: 'Harmonic emitters coax crystal to grow as it is cut.' },
      { name: 'Lattice Siphon', output: { res: 'crystal', rate: 8 }, power: 12, buffer: 240, cost: { alloy: 260, crystal: 100 }, requires: 'tier3', desc: 'Draws crystal directly from the deep lattice.' },
    ],
  },
  battery: {
    type: 'battery', name: 'Capacitor Bank', w: 2, h: 2, placement: 'free', unlock: 'capacitors', hotkey: 7, costGrowth: 1.2, role: 'Energy storage',
    tiers: [
      { name: 'Capacitor Bank', power: 0, storage: 300, cost: { alloy: 30, crystal: 25 }, desc: 'Stores surplus energy for the night.' },
      { name: 'Crystal Cell', power: 0, storage: 1000, cost: { alloy: 90, crystal: 90 }, requires: 'tier2', desc: 'Lumen cells hold charge like stored daylight.' },
      { name: 'Resonant Accumulator', power: 0, storage: 3500, cost: { alloy: 260, crystal: 260 }, requires: 'tier3', desc: 'Massive resonant storage.' },
    ],
  },
  excavator: {
    type: 'excavator', name: 'Relic Excavator', w: 3, h: 3, placement: 'relic', unlock: 'gpr', hotkey: 8, costGrowth: 1, max: 1, role: 'Unearths the anomaly',
    tiers: [{ name: 'Relic Excavator', power: 6, cost: { alloy: 80, crystal: 40 }, desc: 'A careful, powered dig into the anomaly. Requires steady power.' }],
  },
  reactor: {
    type: 'reactor', name: 'Quantum Reactor', w: 3, h: 3, placement: 'free', unlock: 'quantum', hotkey: 9, costGrowth: 1, max: 1, role: 'Rebirth',
    tiers: [{ name: 'Quantum Reactor', power: 18, cost: { alloy: 300, crystal: 120, relic: 1 }, desc: 'Built around the Veil Shard. When charged, it collapses everything you have built into quantum memory.' }],
  },
  refinery: {
    type: 'refinery', name: 'Propellant Cracker', w: 2, h: 2, placement: 'free', unlock: 'propellant', costGrowth: 1.3, role: 'Lumen → Propellant',
    tiers: [
      { name: 'Propellant Cracker', input: { crystal: 0.8 }, output: { res: 'fuel', rate: 0.6 }, power: 5, cost: { alloy: 40, crystal: 30 }, desc: 'Cracks Lumen crystal under high current into a volatile propellant vapour, then chills it to liquid.' },
      { name: 'Fractional Column', input: { crystal: 2 }, output: { res: 'fuel', rate: 1.8 }, power: 10, cost: { alloy: 120, crystal: 60 }, requires: 'tier2', desc: 'A tall distillation column separates propellant by grade.' },
      { name: 'Resonant Cracker', input: { crystal: 5 }, output: { res: 'fuel', rate: 5 }, power: 22, cost: { alloy: 300, crystal: 150 }, requires: 'tier3', desc: 'Shatters crystal at its resonant frequency for near-perfect yield.' },
    ],
  },
  shipyard: {
    type: 'shipyard', name: 'Launch Complex', w: 4, h: 4, placement: 'free', unlock: 'astronautics', costGrowth: 1, max: 1, role: 'Spacecraft assembly · launch · refuelling',
    tiers: [{ name: 'Launch Complex', power: 3, cost: { alloy: 150, crystal: 60 }, desc: 'A blast pad, an assembly gantry and a fuel line. Your ship is built, refuelled, repaired and unloaded here.' }],
  },
};

export const BUILD_ORDER: BuildingType[] = ['rig', 'solar', 'smelter', 'dronebay', 'lab', 'harvester', 'battery', 'excavator', 'reactor', 'refinery', 'shipyard'];
