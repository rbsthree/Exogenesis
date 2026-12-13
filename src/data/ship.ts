import type { Cost } from './resources';

/**
 * Modular spacecraft. A ship is a frame plus one module per slot.
 * Stats are summed; acceleration = thrust / mass, so every module is a trade-off.
 */
export type Slot = 'frame' | 'engine' | 'tank' | 'cargo' | 'shield' | 'scanner' | 'avionics';

export const SLOTS: Slot[] = ['frame', 'engine', 'tank', 'cargo', 'shield', 'scanner', 'avionics'];

export const SLOT_INFO: Record<Slot, { name: string; required: boolean; desc: string }> = {
  frame: { name: 'Hull frame', required: true, desc: 'Structural spine. Every other module bolts onto it.' },
  engine: { name: 'Engine', required: true, desc: 'Thrust, top speed and how hungrily it burns propellant.' },
  tank: { name: 'Propellant tank', required: true, desc: 'How far you can go before you must come home.' },
  cargo: { name: 'Cargo bay', required: false, desc: 'Without one you cannot mine asteroids or salvage.' },
  shield: { name: 'Heat shield', required: false, desc: 'Widens the safe corridor during atmospheric entry.' },
  scanner: { name: 'Scanner', required: false, desc: 'Reveals hidden signals and extends target range.' },
  avionics: { name: 'Avionics', required: false, desc: 'Autopilot: flies to a target and lands at the pad for you.' },
};

export interface ModuleDef {
  id: string;
  slot: Slot;
  name: string;
  desc: string;
  cost: Cost;
  mass: number;
  /** Research needed before it can be installed. */
  requires?: string;
  /** Persistent blueprint (found in space) needed before it can be installed. */
  blueprint?: string;
  thrust?: number;
  maxSpeed?: number;
  /** Propellant per second at full throttle. */
  burn?: number;
  fuel?: number;
  cargo?: number;
  /** 0 = none; 1 = ceramic (Veyrath-class atmospheres); 2 = refractory (volcanic worlds). */
  heat?: number;
  scan?: number;
  autopilot?: boolean;
  hull?: number;
}

export const MODULES: ModuleDef[] = [
  { id: 'skiff', slot: 'frame', name: 'Skiff Frame', mass: 4, hull: 100, cost: { alloy: 120, crystal: 40 }, requires: 'astronautics',
    desc: 'A narrow alloy spine with a two-seat cockpit. Light, honest, and very small.' },
  { id: 'chem', slot: 'engine', name: 'Chemical Thruster', mass: 2, thrust: 30, maxSpeed: 62, burn: 0.9, cost: { alloy: 80, ore: 60 }, requires: 'astronautics',
    desc: 'A single bell burning cracked Lumen. Enough to reach orbit and a little more.' },
  { id: 'ion', slot: 'engine', name: 'Lattice Ion Drive', mass: 2.6, thrust: 22, maxSpeed: 120, burn: 0.32, cost: { alloy: 260, crystal: 120, data: 150 }, requires: 'iondrive', blueprint: 'ion',
    desc: 'Reverse-engineered from your own derelict. Gentle push, enormous range, twice the top speed.' },
  { id: 'tankS', slot: 'tank', name: 'Saddle Tank', mass: 1, fuel: 60, cost: { alloy: 40 }, requires: 'astronautics',
    desc: 'Two small tanks hugging the frame.' },
  { id: 'tankL', slot: 'tank', name: 'Long-Range Tank', mass: 2.6, fuel: 170, cost: { alloy: 150, crystal: 40 }, requires: 'cryotanks',
    desc: 'Insulated cylinders. Nearly three times the range, noticeably heavier.' },
  { id: 'cargoS', slot: 'cargo', name: 'Cargo Pod', mass: 1.2, cargo: 120, cost: { alloy: 60 }, requires: 'astronautics',
    desc: 'A pressurised pod with a mining laser on its chin.' },
  { id: 'ceramic', slot: 'shield', name: 'Ceramic Heat Shield', mass: 1.5, heat: 1, cost: { alloy: 70, crystal: 50 }, requires: 'thermalshield',
    desc: 'Lumen-fired tiles. Makes Veyrath entry forgiving; useless against a truly hot world.' },
  { id: 'scanner', slot: 'scanner', name: 'Deep Scanner', mass: 0.5, scan: 1, cost: { alloy: 50, crystal: 30, data: 60 }, requires: 'avionics',
    desc: 'Listens below the noise floor. Some things out there are only visible to it.' },
  { id: 'autopilot', slot: 'avionics', name: 'Warden Autopilot', mass: 0.5, autopilot: true, cost: { alloy: 90, data: 120 }, requires: 'avionics',
    desc: 'Navigation firmware patterned on the Warden satellite. Flies, enters and lands on its own.' },
];

export const MODULE_BY_ID: Record<string, ModuleDef> = Object.fromEntries(MODULES.map((m) => [m.id, m]));
