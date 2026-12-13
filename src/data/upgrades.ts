/** Quantum Lattice — permanent Rebirth upgrades purchased with Quantum Shards. */
export interface LatticeNode {
  id: string;
  name: string;
  desc: string;
  /** Cost of level n (0-based current level). */
  cost: (level: number) => number;
  maxLevel: number;
  requires: string[];
  pos: [number, number];
  kind: 'capability' | 'multiplier' | 'automation' | 'knowledge';
}

export const LATTICE: LatticeNode[] = [
  { id: 'hands', name: 'Resonant Hands', kind: 'capability', maxLevel: 1, cost: () => 1, requires: [], pos: [0, 0],
    desc: 'Manual extraction ×3. Hopper pickup radius doubled. Your touch remembers the lattice.' },
  { id: 'memory', name: 'Quantum Memory', kind: 'knowledge', maxLevel: 1, cost: () => 1, requires: [], pos: [0, 2],
    desc: 'Begin each cycle already knowing Photovoltaics, Metallurgy, Haulers, Field Lab, Resonance and Capacitors.' },
  { id: 'yield', name: 'Harmonic Yield', kind: 'multiplier', maxLevel: 8, cost: (l) => Math.round(2 * 1.7 ** l), requires: ['hands'], pos: [1, -1],
    desc: 'All machine production ×1.5 per level (multiplicative).' },
  { id: 'stride', name: 'Phase Stride', kind: 'capability', maxLevel: 1, cost: () => 2, requires: ['hands'], pos: [1, 1],
    desc: 'Move 35% faster. Press Shift to phase-dash through space.' },
  { id: 'echo', name: 'Echo Blueprints', kind: 'automation', maxLevel: 1, cost: () => 3, requires: ['memory'], pos: [1, 3],
    desc: 'Up to 8 of your machines re-materialise at the start of each cycle, where you left them.' },
  { id: 'swarm', name: 'Autonomous Swarm', kind: 'automation', maxLevel: 1, cost: () => 2, requires: ['memory'], pos: [1, 2],
    desc: 'The Crash Pod launches 2 hauler drones from the first moment — no Drone Bay needed.' },
  { id: 'sight', name: 'Veil Sight', kind: 'capability', maxLevel: 1, cost: () => 2, requires: ['stride'], pos: [2, 1],
    desc: 'The whole map is revealed. Scan range ×2 and scan data ×2.' },
  { id: 'lens', name: 'Shard Lens', kind: 'multiplier', maxLevel: 5, cost: (l) => 3 + l * 2, requires: ['yield'], pos: [2, -1],
    desc: '+30% Quantum Shards from each Rebirth, per level.' },
  { id: 'recall', name: 'Deep Recall', kind: 'knowledge', maxLevel: 1, cost: () => 4, requires: ['echo', 'sight'], pos: [3, 2],
    desc: 'The anomaly is known from the start; excavation is 3× faster; the Reactor costs 40% less.' },
  { id: 'drydock', name: 'Drydock Memory', kind: 'automation', maxLevel: 1, cost: () => 3, requires: ['echo'], pos: [2, 3],
    desc: 'Your spacecraft survives Rebirth. The Launch Complex re-forms around it, and Astronautics and Propellant Cracking are remembered.' },
];

export const LATTICE_BY_ID: Record<string, LatticeNode> = Object.fromEntries(LATTICE.map((n) => [n.id, n]));
