import { describe, expect, it } from 'vitest';
import { LATTICE_BY_ID } from '../src/data/upgrades';
import { performRebirth } from '../src/sim/prestige';
import { fmt, runCycle } from './bot';
import type { GameState } from '../src/core/state';

/** A plausible lattice purchase order for a first-time player. */
const ORDER = ['memory', 'hands', 'swarm', 'yield', 'echo', 'stride', 'sight', 'lens', 'recall'];

function buy(s: GameState) {
  let bought = true;
  while (bought) {
    bought = false;
    for (const id of ORDER) {
      const n = LATTICE_BY_ID[id];
      const lvl = s.prestige.upgrades[id] ?? 0;
      if (lvl < n.maxLevel && s.prestige.shards >= n.cost(lvl) && n.requires.every((r) => (s.prestige.upgrades[r] ?? 0) > 0)) {
        s.prestige.shards -= n.cost(lvl); s.prestige.upgrades[id] = lvl + 1; bought = true;
      }
    }
  }
}

describe('pacing (bot playthrough)', () => {
  it('reaches milestones within the design targets and each cycle is faster', () => {
    const c1 = runCycle(null, 3600, true);
    const report: string[] = ['--- cycle I ---', ...c1.log];
    const times = [c1.milestones.end];
    let s = c1.state;
    for (let cyc = 2; cyc <= 5; cyc++) {
      performRebirth(s);
      buy(s);
      report.push(`--- cycle ${cyc} · upgrades ${JSON.stringify(s.prestige.upgrades)} · shards left ${s.prestige.shards} ---`);
      const c = runCycle(s, 3600, true);
      report.push(...c.log);
      times.push(c.milestones.end);
      s = c.state;
    }
    report.push('cycle times: ' + times.map(fmt).join(' → '));
    console.log(report.join('\n'));

    expect(c1.milestones['first rig']).toBeLessThan(150); // first automated miner: 1–2 min
    expect(c1.milestones['first smelter']).toBeLessThan(6 * 60); // first meaningful boost: ~5 min
    expect(times[0]).toBeGreaterThan(15 * 60);
    expect(times[0]).toBeLessThan(36 * 60); // first Rebirth: 20–30 min (+ tolerance)
    expect(times[1]).toBeLessThan(times[0]); // Rebirth must make the next cycle faster
    expect(times[4]).toBeLessThan(times[0] * 0.6); // and keep compounding
  });
});
