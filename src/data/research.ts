import type { Cost } from './resources';

export interface ResearchDef {
  id: string;
  name: string;
  branch: 'energy' | 'industry' | 'logistics' | 'science' | 'relic' | 'space';
  cost: Cost;
  requires: string[];
  /** Additional condition shown to the player. */
  /** Extra condition: a per-cycle flag, a number of Rebirths, or a persistent discovery in space. */
  gate?: { flag?: string; rebirths?: number; found?: string; text: string };
  desc: string;
  unlocks: string;
  /** Grid position in the datapad (col,row). */
  pos: [number, number];
  major?: boolean;
}

export const RESEARCH: ResearchDef[] = [
  { id: 'photovoltaics', name: 'Photovoltaics', branch: 'energy', cost: { data: 6 }, requires: [], pos: [0, 1],
    desc: 'Lumen crystal converts starlight efficiently when sliced thin.', unlocks: 'Solar Array' },
  { id: 'metallurgy', name: 'Arc Metallurgy', branch: 'industry', cost: { data: 10, ore: 15 }, requires: ['photovoltaics'], pos: [1, 1],
    desc: 'Electric arcs can refine ferrite into a strong alloy.', unlocks: 'Arc Smelter · Alloy' },
  { id: 'haulers', name: 'Hauler Drones', branch: 'logistics', cost: { data: 20, alloy: 10 }, requires: ['metallurgy'], pos: [2, 0],
    desc: 'Repurpose the pod\'s repair-drone firmware for cargo duty.', unlocks: 'Drone Bay · automatic hopper collection', major: true },
  { id: 'fieldlab', name: 'Field Laboratory', branch: 'science', cost: { data: 12, alloy: 8 }, requires: ['metallurgy'], pos: [2, 2],
    desc: 'Spectrographic analysis of crystal produces data continuously.', unlocks: 'Field Lab' },
  { id: 'resonance', name: 'Crystal Resonance', branch: 'industry', cost: { data: 30, alloy: 15 }, requires: ['fieldlab'], pos: [3, 2],
    desc: 'Crystals fracture cleanly at their resonant frequency.', unlocks: 'Resonance Harvester' },
  { id: 'capacitors', name: 'Capacitor Banks', branch: 'energy', cost: { data: 30, alloy: 20 }, requires: ['fieldlab'], pos: [3, 3],
    desc: 'Store the day for the night.', unlocks: 'Capacitor Bank' },
  { id: 'tier2', name: 'Hardened Machinery', branch: 'industry', cost: { data: 70, alloy: 60 }, requires: ['fieldlab', 'haulers'], pos: [3, 1],
    desc: 'Sealed bearings, powered motors, real fabrication tolerances.', unlocks: 'Tier II upgrades for all machines', major: true },
  { id: 'swarm', name: 'Swarm Coordination', branch: 'logistics', cost: { data: 110, alloy: 90 }, requires: ['tier2'], pos: [4, 0],
    desc: 'Drones share routes and stop colliding with each other.', unlocks: '+1 drone per bay · drones fly 50% faster' },
  { id: 'gpr', name: 'Deep Resonance Scan', branch: 'relic', cost: { data: 110 }, requires: ['resonance'], pos: [4, 2],
    desc: 'Ping the planet\'s crystal lattice and listen to the echo.', unlocks: 'Locate the anomaly · Relic Excavator', major: true },
  { id: 'tier3', name: 'Advanced Fabrication', branch: 'industry', cost: { data: 320, alloy: 320 }, requires: ['tier2', 'capacitors'], pos: [4, 3],
    desc: 'Plasma tooling and resonant composites.', unlocks: 'Tier III upgrades for all machines', major: true },
  { id: 'decoding', name: 'Relic Decoding', branch: 'relic', cost: { data: 160 }, requires: ['gpr'], pos: [5, 2],
    gate: { flag: 'artifactFound', text: 'Requires the unearthed artifact' },
    desc: 'The artifact\'s inner lattice is a message. Or a manual.', unlocks: 'Translation of the Veil Shard' },
  { id: 'quantum', name: 'Quantum Field Theory', branch: 'relic', cost: { data: 250, alloy: 150 }, requires: ['decoding'], pos: [6, 2],
    desc: 'Matter is a remembered pattern. Patterns can be stored.', unlocks: 'Quantum Reactor · Rebirth', major: true },
  { id: 'astronautics', name: 'Astronautics', branch: 'space', cost: { data: 120, alloy: 100 }, requires: ['tier2'], pos: [4, 4],
    gate: { rebirths: 1, text: 'Requires one Rebirth' },
    desc: 'The collapse left something behind in quantum memory: the shape of a ship.', unlocks: 'Launch Complex · Skiff Frame · Chemical Thruster · Saddle Tank · Cargo Pod', major: true },
  { id: 'propellant', name: 'Propellant Cracking', branch: 'space', cost: { data: 50, alloy: 40 }, requires: ['astronautics'], pos: [5, 4],
    desc: 'Lumen crystal, cracked under current, releases a violently energetic vapour.', unlocks: 'Propellant Cracker · Propellant' },
  { id: 'thermalshield', name: 'Ceramic Shielding', branch: 'space', cost: { data: 90, alloy: 60 }, requires: ['astronautics'], pos: [5, 5],
    desc: 'Fired Lumen tiles shed heat as light.', unlocks: 'Ceramic Heat Shield' },
  { id: 'cryotanks', name: 'Insulated Tankage', branch: 'space', cost: { data: 140, alloy: 120 }, requires: ['propellant'], pos: [6, 4],
    desc: 'Keep the propellant cold and you can carry far more of it.', unlocks: 'Long-Range Tank' },
  { id: 'avionics', name: 'Warden Avionics', branch: 'space', cost: { data: 160, alloy: 80 }, requires: ['astronautics'], pos: [6, 5],
    gate: { found: 'warden', text: 'Requires contact with the orbiting satellite' },
    desc: 'The Warden\'s navigation lattice can be copied, if not understood.', unlocks: 'Deep Scanner · Warden Autopilot', major: true },
  { id: 'iondrive', name: 'Lattice Ion Drive', branch: 'space', cost: { data: 220, alloy: 160 }, requires: ['avionics'], pos: [7, 5],
    gate: { found: 'kestrel', text: 'Requires salvage from the derelict' },
    desc: 'The derelict\'s drive is your own design, refined by someone who had a great deal more time.', unlocks: 'Lattice Ion Drive', major: true },
];

export const RESEARCH_BY_ID: Record<string, ResearchDef> = Object.fromEntries(RESEARCH.map((r) => [r.id, r]));
/** Research retained by the Quantum Memory lattice node. */
export const MEMORY_RESEARCH = ['photovoltaics', 'metallurgy', 'haulers', 'fieldlab', 'resonance', 'capacitors'];
/** Research retained by the Drydock lattice node. */
export const DRYDOCK_RESEARCH = ['astronautics', 'propellant'];
