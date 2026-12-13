import type { BuildingType } from '../data/buildings';
import type { ResId } from '../data/resources';
import type { Slot } from '../data/ship';

export const SAVE_VERSION = 2;
export const TILE = 32;

export interface Building {
  id: number;
  type: BuildingType;
  tx: number;
  ty: number;
  tier: number; // 1-based
  /** Hopper contents (extractors). */
  buffer: number;
  /** 0..1 construction progress; < 1 means under construction. */
  build: number;
  enabled: boolean;
  /** Node this building sits on (extractors / excavator). */
  nodeId?: number;
  /** Generic progress (excavator dig, reactor charge). */
  progress: number;
  /** Last-tick status for diagnostics. */
  status?: string;
  /** Last effective production rate. */
  rate?: number;
}

export interface ShipState {
  modules: Partial<Record<Slot, string>>;
  fuel: number;
  cargo: Partial<Record<ResId, number>>;
  /** Hull integrity 0..1. Hard landings and failed entries dent it; repaired at the Launch Complex. */
  hull: number;
  /** World position when landed away from the pad; null = docked at the Launch Complex. */
  site: { x: number; y: number } | null;
}

/** Persistent knowledge of space (survives Rebirth). */
export interface SpaceState {
  /** Points of interest and bodies discovered/visited. */
  found: string[];
  flights: number;
  /** Highest milestone of the expedition objective track. */
  track: number;
  /** Asteroid index → amount mined this cycle (cleared on Rebirth). */
  mined: Record<number, number>;
  /** Where the Launch Complex stood (Drydock Memory rebuilds it there). */
  padAt?: { tx: number; ty: number };
}

export interface PrestigeState {
  shards: number;
  totalShards: number;
  rebirths: number;
  upgrades: Record<string, number>;
  /** Buildings remembered by Echo Blueprints. */
  echo: { type: BuildingType; tx: number; ty: number }[];
  bestRunTime: number;
}

export interface RunStats {
  produced: Record<ResId, number>;
  manualMined: number;
  scans: number;
}

export interface GameState {
  version: number;
  seed: number;
  /** Total real seconds played across all cycles. */
  played: number;
  /** Seconds in this cycle. */
  runTime: number;
  /** Seconds since world creation, drives the day cycle. */
  clock: number;
  res: Record<ResId, number>;
  energy: number; // stored energy in capacitors + pod cell
  buildings: Building[];
  nextId: number;
  research: string[];
  scanned: string[]; // scanned kinds + named discovery ids this cycle
  logs: string[]; // persistent archive across cycles
  nodeDepletion: Record<number, number>;
  player: { x: number; y: number };
  objective: number;
  flags: Record<string, boolean>;
  prestige: PrestigeState;
  run: RunStats;
  lastSave: number;
  /** Base64 bitset of explored tiles (persists across cycles). */
  explored?: string;
  /** The colony's spacecraft (null until a frame is assembled). Lost on Rebirth unless Drydock is owned. */
  ship: ShipState | null;
  space: SpaceState;
  /** Optional: Veil Shard text has been shown etc. */
  seenIntro?: boolean;
}

const zeroRes = (): Record<ResId, number> => ({ ore: 0, crystal: 0, alloy: 0, data: 0, relic: 0, fuel: 0 });

export function newPrestige(): PrestigeState {
  return { shards: 0, totalShards: 0, rebirths: 0, upgrades: {}, echo: [], bestRunTime: 0 };
}

export function newGameState(seed = 7319): GameState {
  return {
    version: SAVE_VERSION,
    seed,
    played: 0,
    runTime: 0,
    clock: 125, // start in clear morning light
    res: zeroRes(),
    energy: 0,
    buildings: [],
    nextId: 1,
    research: [],
    scanned: [],
    logs: [],
    nodeDepletion: {},
    player: { x: 0, y: 0 },
    objective: 0,
    flags: {},
    prestige: newPrestige(),
    run: { produced: zeroRes(), manualMined: 0, scans: 0 },
    lastSave: Date.now(),
    ship: null,
    space: newSpace(),
  };
}

export function newSpace(): SpaceState {
  return { found: [], flights: 0, track: 0, mined: {} };
}

export function upg(s: GameState, id: string): number {
  return s.prestige.upgrades[id] ?? 0;
}

export function hasResearch(s: GameState, id: string): boolean {
  return s.research.includes(id);
}

export { zeroRes };
