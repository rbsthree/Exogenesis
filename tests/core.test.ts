import { describe, expect, it } from 'vitest';
import { newGameState, type GameState, type Building } from '../src/core/state';
import { SaveManager, type Storage } from '../src/save/save';
import { econTick, shardPreview, buildCost } from '../src/sim/economy';
import { performRebirth, applyCycleStart } from '../src/sim/prestige';
import { World } from '../src/world/world';
import { fmt } from '../src/core/format';

function memStore(): Storage & { m: Map<string, string> } {
  const m = new Map<string, string>();
  return { m, get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v), del: (k) => void m.delete(k) };
}

function colony(): { s: GameState; w: World } {
  const s = newGameState();
  const w = new World(s.seed, 0);
  let id = 1;
  const add = (type: Building['type'], tx: number, ty: number) => {
    const b: Building = { id: id++, type, tx, ty, tier: 1, buffer: 0, build: 1, enabled: true, progress: 0, nodeId: w.nodeAt(tx, ty, type === 'rig' ? 'ore' : 'crystal', 2)?.id };
    s.buildings.push(b); w.stamp(b); return b;
  };
  add('pod', 63, 63);
  const ore = w.data.nodes.filter((n) => n.kind === 'ore').slice(0, 2);
  for (const n of ore) add('rig', n.tx, n.ty);
  s.research.push('photovoltaics', 'metallurgy', 'haulers');
  for (const t of ['solar', 'solar', 'smelter', 'dronebay'] as const) {
    let done = false;
    for (let r = 3; r < 12 && !done; r++) for (let a = 0; a < 16 && !done; a++) {
      const tx = Math.round(63 + Math.cos(a / 16 * 6.283) * r), ty = Math.round(63 + Math.sin(a / 16 * 6.283) * r);
      if (!w.placementError(s, t, tx, ty, true)) { add(t, tx, ty); done = true; }
    }
    expect(done).toBe(true);
  }
  s.nextId = id;
  return { s, w };
}

describe('save system', () => {
  it('round-trips, alternates slots and survives a corrupted slot', () => {
    const st = memStore();
    const sm = new SaveManager(st);
    const s = newGameState();
    s.res.ore = 123;
    sm.write(s);
    s.res.ore = 456;
    sm.write(s);
    expect(st.m.has('exogenesis.save.A') && st.m.has('exogenesis.save.B')).toBe(true);
    expect(sm.load()!.res.ore).toBe(456);
    // corrupt newest slot → falls back to older valid one
    const newest = JSON.parse(st.m.get('exogenesis.save.B')!).ts >= JSON.parse(st.m.get('exogenesis.save.A')!).ts ? 'B' : 'A';
    st.m.set('exogenesis.save.' + newest, st.m.get('exogenesis.save.' + newest)!.slice(0, 50));
    expect(sm.load()!.res.ore).toBe(123);
  });
  it('rejects tampered or future saves and imports exports', () => {
    const sm = new SaveManager(memStore());
    const s = newGameState();
    s.prestige.shards = 9;
    const str = sm.exportString(s);
    expect(sm.importString(str)!.prestige.shards).toBe(9);
    expect(sm.importString(str.slice(0, -4) + 'AAAA')).toBeNull();
    expect(sm.importString('garbage')).toBeNull();
  });
  it('handles huge values', () => {
    const sm = new SaveManager(memStore());
    const s = newGameState();
    s.res.alloy = 1e300;
    sm.write(s);
    expect(sm.load()!.res.alloy).toBe(1e300);
    expect(fmt(1e300)).toMatch(/e300/);
  });
});

describe('economy', () => {
  it('never produces negative resources and respects hopper capacity', () => {
    const { s, w } = colony();
    const ctx = w.econContext(s);
    for (let i = 0; i < 3000; i++) {
      s.clock += 0.1;
      econTick(s, 0.1, ctx, { aggregateHauling: true });
      for (const v of Object.values(s.res)) expect(v).toBeGreaterThanOrEqual(-1e-9);
      for (const b of s.buildings) expect(b.buffer).toBeLessThanOrEqual(30 + 1e-9);
    }
    expect(s.res.alloy).toBeGreaterThan(10);
  });
  it('offline catch-up in large steps approximates the fine-grained simulation', () => {
    const a = colony(), b = colony();
    const ca = a.w.econContext(a.s), cb = b.w.econContext(b.s);
    for (let i = 0; i < 6000; i++) { a.s.clock += 0.1; econTick(a.s, 0.1, ca, { aggregateHauling: true }); }
    for (let i = 0; i < 300; i++) { b.s.clock += 2; econTick(b.s, 2, cb, { aggregateHauling: true }); }
    expect(Math.abs(a.s.res.alloy - b.s.res.alloy) / a.s.res.alloy).toBeLessThan(0.05);
  });
  it('cost scaling grows with count', () => {
    const { s } = colony();
    const c = buildCost(s, 'rig');
    expect((c.ore ?? 0)).toBeGreaterThan(15);
  });
});

describe('prestige', () => {
  it('rebirth grants shards, resets the cycle and remembers echo blueprints', () => {
    const { s } = colony();
    s.run.produced.alloy = 2000; s.run.produced.data = 3000;
    const pv = shardPreview(s);
    const r = performRebirth(s);
    expect(r.gained).toBe(pv);
    expect(s.prestige.shards).toBe(pv);
    expect(s.buildings.length).toBe(0);
    expect(s.res.alloy).toBe(0);
    expect(s.prestige.echo.length).toBeGreaterThan(0);
    s.prestige.upgrades.memory = 1;
    applyCycleStart(s);
    expect(s.research).toContain('haulers');
  });
});
