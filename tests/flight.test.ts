import { describe, expect, it } from 'vitest';
import { newGameState } from '../src/core/state';
import { BODY_BY_ID, POI_BY_ID, poiPos, poiVel } from '../src/data/system';
import {
  autoSpace, type FlightInput, newFlight, NO_INPUT, stepFlight, type Surface, tryEntry,
} from '../src/flight/physics';
import { canInstall, canLaunch, installModule, LAUNCH_FUEL, newShip, refuel, shipStats, unload } from '../src/sim/ship';
import { migrate } from '../src/save/save';

const surf: Surface = { w: 4096, h: 4096, landingError: () => null, pad: { x: 2000, y: 2000 } };
const skiff = () => { const s = newShip(); s.modules = { frame: 'skiff', engine: 'chem', tank: 'tankS' }; return s; };

describe('ship assembly', () => {
  it('sums module stats and needs frame+engine+tank', () => {
    const s = newShip();
    expect(shipStats(s).flightReady).toBe(false);
    const st = shipStats(skiff());
    expect(st.flightReady).toBe(true);
    expect(st.fuelCap).toBe(60);
    expect(st.accel).toBeGreaterThan(3);
  });

  it('install gates on research, frame and cost; refuel and unload only when docked', () => {
    const g = newGameState();
    g.res.alloy = 1000; g.res.crystal = 500; g.res.ore = 500;
    expect(canInstall(g, 'skiff')).toBe('research');
    g.research.push('astronautics');
    expect(canInstall(g, 'chem')).toBe('noframe');
    expect(installModule(g, 'skiff')).toBe(true);
    expect(installModule(g, 'chem')).toBe(true);
    expect(installModule(g, 'tankS')).toBe(true);
    expect(canLaunch(g)).toBe('fuel');
    g.res.fuel = 100;
    expect(refuel(g)).toBe(60);
    expect(canLaunch(g)).toBe('ok');
    g.ship!.cargo = { ore: 50 };
    const before = g.res.ore;
    unload(g);
    expect(g.res.ore).toBe(before + 50);
    expect(canInstall(g, 'ion')).toBe('research');
  });
});

describe('flight model', () => {
  it('a basic skiff reaches orbit on one launch allowance of propellant', () => {
    const f = newFlight(1000, 1000);
    const st = shipStats(skiff());
    const fuel = { v: LAUNCH_FUEL };
    const inp: FlightInput = { ...NO_INPUT, engine: true };
    let t = 0;
    while (f.phase === 'ascent' && t < 60) { stepFlight(f, inp, st, fuel, surf, 1 / 60); t += 1 / 60; }
    expect(f.phase).toBe('space');
    expect(t).toBeGreaterThan(5);
    expect(t).toBeLessThan(18);
    expect(fuel.v).toBeGreaterThan(0);
  });

  it('a fully kitted ship is slower but still climbs', () => {
    const ship = skiff();
    ship.modules = { frame: 'skiff', engine: 'chem', tank: 'tankL', cargo: 'cargoS', shield: 'ceramic', scanner: 'scanner', avionics: 'autopilot' };
    ship.fuel = 170;
    const st = shipStats(ship);
    const f = newFlight(1000, 1000);
    const fuel = { v: 170 };
    let t = 0;
    while (f.phase === 'ascent' && t < 90) { stepFlight(f, { ...NO_INPUT, engine: true }, st, fuel, surf, 1 / 60); t += 1 / 60; }
    expect(f.phase).toBe('space');
    expect(t).toBeLessThan(40);
  });

  it('cutting the engine low drops you back to the ground without leaving it', () => {
    const f = newFlight(1000, 1000);
    const st = shipStats(skiff());
    const fuel = { v: 60 };
    for (let i = 0; i < 90; i++) stepFlight(f, { ...NO_INPUT, engine: true }, st, fuel, surf, 1 / 60);
    let ev: string[] = [];
    for (let i = 0; i < 60 * 30 && f.phase === 'ascent'; i++) ev = ev.concat(stepFlight(f, NO_INPUT, st, fuel, surf, 1 / 60).map((e) => e.e));
    expect(f.phase).toBe('landed');
    expect(ev).toContain('touchdown');
  });

  it('autopilot flies to a point in space and stops', () => {
    const f = newFlight(0, 0);
    f.phase = 'space'; f.px = 200; f.pz = 0;
    const st = shipStats(skiff());
    const tg = POI_BY_ID.kestrel;
    f.autopilot = true; f.autoTarget = { x: tg.x, z: tg.z, r: tg.r };
    const fuel = { v: 60 };
    let arrived = false;
    for (let i = 0; i < 60 * 120 && !arrived; i++) {
      stepFlight(f, NO_INPUT, st, fuel, surf, 1 / 60);
      arrived = autoSpace(f, st, f.autoTarget!).arrived;
    }
    expect(arrived).toBe(true);
    expect(fuel.v).toBeGreaterThan(0);
  });

  it('space autopilot catches the orbiting Warden and matches its motion', () => {
    const f = newFlight(0, 0);
    f.phase = 'space'; f.px = 81; f.pz = -54;
    const st = shipStats(skiff());
    const w = POI_BY_ID.warden;
    const fuel = { v: 60 };
    let arrived = false, t = 0;
    for (let i = 0; i < 60 * 150 && !arrived; i++) {
      const p = poiPos(w, t), v = poiVel(w, t);
      f.autopilot = true; f.autoTarget = { x: p.x, z: p.z, r: w.r + 6, vx: v.x, vz: v.z };
      stepFlight(f, NO_INPUT, st, fuel, surf, 1 / 60);
      t += 1 / 60;
      arrived = autoSpace(f, st, f.autoTarget).arrived;
    }
    expect(arrived).toBe(true);
    const p = poiPos(w, t);
    expect(Math.hypot(f.px - p.x, f.pz - p.z)).toBeLessThan(w.r * 1.8);
  });

  it('entry: autopilot rides the corridor; doing nothing without a shield skips off', () => {
    const st = shipStats(skiff());
    const fuel = { v: 60 };
    const v = BODY_BY_ID.veyrath;
    const a = newFlight(0, 0); a.phase = 'space'; a.px = v.radius * 1.4; a.pz = 0;
    expect(tryEntry(a, st)).toBeNull();
    a.autopilot = true;
    for (let i = 0; i < 60 * 12 && (a.phase as string) === 'entry'; i++) stepFlight(a, NO_INPUT, st, fuel, surf, 1 / 60);
    expect(a.phase).toBe('descent');
    const b = newFlight(0, 0); b.phase = 'space'; b.px = v.radius * 1.4; b.pz = 0;
    tryEntry(b, st);
    const evs: string[] = [];
    for (let i = 0; i < 60 * 12 && (b.phase as string) === 'entry'; i++) evs.push(...stepFlight(b, NO_INPUT, st, fuel, surf, 1 / 60).map((e) => e.e));
    expect(evs).toContain('entryAbort');
    expect(b.phase).toBe('space');
    expect(b.hullDamage).toBeGreaterThan(0);
  });

  it('Ignaros refuses entry without refractory shielding', () => {
    const st = shipStats(skiff());
    const ig = BODY_BY_ID.ignaros;
    const f = newFlight(0, 0); f.phase = 'space'; f.px = ig.x + ig.radius * 1.3; f.pz = ig.z;
    expect(tryEntry(f, st)).toMatch(/Refractory/);
    expect(f.phase).toBe('space');
  });

  it('autopilot descent lands softly on the pad', () => {
    const st = shipStats(skiff());
    const f = newFlight(0, 0);
    f.phase = 'descent'; f.alt = 0.92; f.vAlt = -0.09; f.x = 1200; f.y = 1300; f.autopilot = true;
    const fuel = { v: 40 };
    const evs: { e: string; hard?: boolean; docked?: boolean }[] = [];
    for (let i = 0; i < 60 * 120 && f.phase === 'descent'; i++) evs.push(...stepFlight(f, NO_INPUT, st, fuel, surf, 1 / 60));
    const td = evs.find((e) => e.e === 'touchdown');
    expect(td).toBeTruthy();
    expect(td!.hard).toBe(false);
    expect(td!.docked).toBe(true);
  });

  it('manual descent with no braking is a hard (but survivable) landing', () => {
    const st = shipStats(skiff());
    const f = newFlight(0, 0);
    f.phase = 'descent'; f.alt = 0.92; f.vAlt = -0.09; f.x = 1200; f.y = 1300;
    const fuel = { v: 40 };
    const evs: { e: string; hard?: boolean }[] = [];
    for (let i = 0; i < 60 * 120 && f.phase === 'descent'; i++) evs.push(...stepFlight(f, NO_INPUT, st, fuel, surf, 1 / 60));
    expect(evs.find((e) => e.e === 'touchdown')?.hard).toBe(true);
    expect(f.hullDamage).toBeLessThan(0.5);
  });
});

describe('save migration v1 → v2', () => {
  it('adds ship and space defaults and the new resource', () => {
    const old = newGameState() as unknown as Record<string, unknown>;
    old.version = 1; delete old.ship; delete old.space;
    (old.res as Record<string, number>).fuel = undefined as unknown as number;
    const m = migrate(JSON.parse(JSON.stringify(old)))!;
    expect(m.version).toBe(2);
    expect(m.ship).toBeNull();
    expect(m.space.found).toEqual([]);
    expect(m.res.fuel).toBe(0);
  });
});
