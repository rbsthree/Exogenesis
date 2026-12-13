import { type GameState, hasResearch, type ShipState } from '../core/state';
import type { Cost, ResId } from '../data/resources';
import { MODULE_BY_ID, type ModuleDef, type Slot, SLOTS } from '../data/ship';
import { canAfford, pay, refund } from './economy';

export interface ShipStats {
  mass: number;
  thrust: number;
  accel: number;
  maxSpeed: number;
  burn: number;
  fuelCap: number;
  cargoCap: number;
  heat: number;
  scan: number;
  autopilot: boolean;
  /** Has the minimum set of modules to fly. */
  flightReady: boolean;
  missing: Slot[];
}

/** Propellant needed to climb out of Veyrath's gravity well. */
export const LAUNCH_FUEL = 12;
/** Alloy per 1.0 of hull repaired. */
export const REPAIR_COST = 80;

export function newShip(): ShipState {
  return { modules: {}, fuel: 0, cargo: {}, hull: 1, site: null };
}

export function moduleIn(ship: ShipState | null, slot: Slot): ModuleDef | null {
  const id = ship?.modules[slot];
  return id ? MODULE_BY_ID[id] ?? null : null;
}

export function shipStats(ship: ShipState | null): ShipStats {
  let mass = 0, thrust = 0, maxSpeed = 0, burn = 0, fuelCap = 0, cargoCap = 0, heat = 0, scan = 0, autopilot = false;
  const missing: Slot[] = [];
  for (const slot of SLOTS) {
    const m = moduleIn(ship, slot);
    if (!m) { if (slot === 'frame' || slot === 'engine' || slot === 'tank') missing.push(slot); continue; }
    mass += m.mass;
    thrust += m.thrust ?? 0;
    maxSpeed = Math.max(maxSpeed, m.maxSpeed ?? 0);
    burn += m.burn ?? 0;
    fuelCap += m.fuel ?? 0;
    cargoCap += m.cargo ?? 0;
    heat = Math.max(heat, m.heat ?? 0);
    scan = Math.max(scan, m.scan ?? 0);
    autopilot ||= !!m.autopilot;
  }
  // Fuel and cargo carried add mass, so a laden ship really is sluggish.
  const laden = ship ? ship.fuel * 0.01 + cargoTotal(ship) * 0.006 : 0;
  const total = Math.max(1, mass + laden);
  return { mass: total, thrust, accel: thrust / total, maxSpeed, burn, fuelCap, cargoCap, heat, scan, autopilot, flightReady: missing.length === 0, missing };
}

export function cargoTotal(ship: ShipState): number {
  let n = 0;
  for (const v of Object.values(ship.cargo)) n += v ?? 0;
  return n;
}

export type InstallCheck = 'ok' | 'research' | 'blueprint' | 'cost' | 'installed' | 'noframe' | 'away';

export function canInstall(s: GameState, id: string): InstallCheck {
  const m = MODULE_BY_ID[id];
  if (s.ship?.modules[m.slot] === id) return 'installed';
  if (m.slot !== 'frame' && !s.ship?.modules.frame) return 'noframe';
  if (s.ship && s.ship.site) return 'away';
  if (m.requires && !hasResearch(s, m.requires)) return 'research';
  if (m.blueprint && !s.space.found.includes(m.blueprint === 'ion' ? 'kestrel' : m.blueprint)) return 'blueprint';
  if (!canAfford(s, m.cost)) return 'cost';
  return 'ok';
}

/** Install a module, replacing (and half-refunding) whatever was in its slot. */
export function installModule(s: GameState, id: string): boolean {
  if (canInstall(s, id) !== 'ok') return false;
  const m = MODULE_BY_ID[id];
  if (!pay(s, m.cost)) return false;
  if (!s.ship) s.ship = newShip();
  const old = moduleIn(s.ship, m.slot);
  if (old) refund(s, old.cost, 0.5);
  s.ship.modules[m.slot] = id;
  // Never hold more propellant / cargo than the new layout allows.
  const st = shipStats(s.ship);
  if (s.ship.fuel > st.fuelCap) { s.res.fuel += s.ship.fuel - st.fuelCap; s.ship.fuel = st.fuelCap; }
  return true;
}

/** Top up the tank from colony stores (only while docked). Returns propellant moved. */
export function refuel(s: GameState): number {
  const ship = s.ship;
  if (!ship || ship.site) return 0;
  const cap = shipStats(ship).fuelCap;
  const take = Math.min(cap - ship.fuel, s.res.fuel);
  if (take <= 0) return 0;
  ship.fuel += take; s.res.fuel -= take;
  return take;
}

/** Move cargo into colony storage (only while docked). */
export function unload(s: GameState): Partial<Record<ResId, number>> {
  const ship = s.ship;
  const out: Partial<Record<ResId, number>> = {};
  if (!ship || ship.site) return out;
  for (const [r, v] of Object.entries(ship.cargo) as [ResId, number][]) {
    if (!v) continue;
    s.res[r] += v; s.run.produced[r] += v; out[r] = v;
  }
  ship.cargo = {};
  return out;
}

export function repairCost(ship: ShipState): Cost {
  return { alloy: Math.ceil((1 - ship.hull) * REPAIR_COST) };
}

export function repair(s: GameState): boolean {
  const ship = s.ship;
  if (!ship || ship.site || ship.hull >= 1) return false;
  if (!pay(s, repairCost(ship))) return false;
  ship.hull = 1;
  return true;
}

export type LaunchCheck = 'ok' | 'noship' | 'modules' | 'fuel' | 'hull';

export function canLaunch(s: GameState): LaunchCheck {
  const ship = s.ship;
  if (!ship) return 'noship';
  const st = shipStats(ship);
  if (!st.flightReady) return 'modules';
  if (ship.hull < 0.25) return 'hull';
  if (ship.fuel < LAUNCH_FUEL) return 'fuel';
  return 'ok';
}

export const LAUNCH_MSG: Record<LaunchCheck, string> = {
  ok: 'Ready for launch',
  noship: 'No spacecraft assembled',
  modules: 'Needs a frame, an engine and a tank',
  fuel: `Needs at least ${LAUNCH_FUEL} propellant`,
  hull: 'Hull too damaged — repair at the Launch Complex',
};
