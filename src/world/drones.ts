import { BUILDINGS } from '../data/buildings';
import type { Building, GameState } from '../core/state';
import { DRONE_CAPACITY, DRONE_LOAD_TIME, deliver, droneCount, droneSpeed, tierDef } from '../sim/economy';
import { centerOf, type World } from './world';
import type { Particles } from './particles';

export interface Hauler {
  x: number; y: number; z: number;
  state: 'idle' | 'out' | 'load' | 'back';
  target: number; // building id
  home: number; // building id
  load: number;
  res: string;
  timer: number;
  bob: number;
  angle: number;
}

/** Visible hauler swarm. Each drone physically flies to a hopper and back; this is the real logistics model online. */
export class DroneSwarm {
  drones: Hauler[] = [];

  sync(s: GameState) {
    const want = droneCount(s);
    const homes = s.buildings.filter((b) => (b.type === 'dronebay' && b.build >= 1 && b.enabled) || b.type === 'pod');
    while (this.drones.length < want) {
      const h = homes[this.drones.length % Math.max(1, homes.length)];
      const c = h ? centerOf(h) : { x: 0, y: 0 };
      this.drones.push({ x: c.x, y: c.y, z: 0, state: 'idle', target: 0, home: h?.id ?? 0, load: 0, res: 'ore', timer: Math.random(), bob: Math.random() * 6, angle: 0 });
    }
    if (this.drones.length > want) this.drones.length = want;
    // reassign homes to available bays
    const bays = homes.filter((b) => b.type === 'dronebay');
    this.drones.forEach((d, i) => {
      if (!s.buildings.some((b) => b.id === d.home)) d.home = (bays[i % Math.max(1, bays.length)] ?? homes[0])?.id ?? 0;
    });
  }

  update(dt: number, s: GameState, world: World, fx: Particles, onDeliver: (res: string, amt: number, x: number, y: number) => void) {
    const speed = droneSpeed(s);
    const byId = new Map(s.buildings.map((b) => [b.id, b] as const));
    const claimed = new Map<number, number>();
    for (const d of this.drones) if (d.state === 'out' || d.state === 'load') claimed.set(d.target, (claimed.get(d.target) ?? 0) + DRONE_CAPACITY);

    for (const d of this.drones) {
      d.bob += dt * 3;
      const home = byId.get(d.home) ?? s.buildings.find((b) => b.type === 'pod');
      const hc = home ? centerOf(home) : world.podCenter();
      if (d.state === 'idle') {
        d.z = Math.max(0, d.z - dt * 30);
        d.timer -= dt;
        if (d.timer <= 0) {
          d.timer = 0.4;
          let best: Building | null = null, score = 0;
          for (const b of s.buildings) {
            if (b.build < 1) continue;
            const t = tierDef(b);
            if (t.buffer === undefined) continue;
            const avail = b.buffer - (claimed.get(b.id) ?? 0);
            if (avail < Math.min(DRONE_CAPACITY * 0.5, t.buffer * 0.3)) continue;
            const c = centerOf(b);
            const dist = Math.hypot(c.x - d.x, c.y - d.y);
            const sc = (avail / t.buffer + 0.2) / (1 + dist / 600);
            if (sc > score) { score = sc; best = b; }
          }
          if (best) { d.state = 'out'; d.target = best.id; claimed.set(best.id, (claimed.get(best.id) ?? 0) + DRONE_CAPACITY); }
        }
        // idle hover around home
        d.x += (hc.x + Math.cos(d.bob * 0.3) * 14 - d.x) * Math.min(1, dt * 2);
        d.y += (hc.y - 6 + Math.sin(d.bob * 0.3) * 8 - d.y) * Math.min(1, dt * 2);
        continue;
      }
      const tb = byId.get(d.target);
      if (d.state === 'out') {
        if (!tb) { d.state = 'back'; continue; }
        const c = centerOf(tb);
        if (this.fly(d, c.x, c.y - 10, speed, dt)) { d.state = 'load'; d.timer = DRONE_LOAD_TIME; }
      } else if (d.state === 'load') {
        d.timer -= dt;
        if (Math.random() < dt * 20 && tb) fx.spawn({ x: d.x + (Math.random() - 0.5) * 6, y: d.y, z: 10, vz: 30, max: 0.4, size: 1.5, color: tb.type === 'rig' ? '#e0b48c' : '#8fe3e0', kind: 1, grav: -10 });
        if (d.timer <= 0) {
          if (tb) {
            const take = Math.min(DRONE_CAPACITY, tb.buffer);
            tb.buffer -= take;
            d.load = take;
            d.res = tierDef(tb).output?.res ?? 'ore';
          }
          d.state = 'back';
        }
      } else if (d.state === 'back') {
        if (this.fly(d, hc.x, hc.y - 8, speed, dt)) {
          if (d.load > 0) {
            // credit storage via the economy helper (fake building with matching output)
            const fake = { buffer: d.load, type: d.res === 'ore' ? 'rig' : 'harvester', tier: 1 } as Building;
            const got = deliver(s, fake, d.load);
            onDeliver(d.res, got, d.x, d.y);
          }
          d.load = 0; d.state = 'idle'; d.timer = 0.2 + Math.random() * 0.3;
        }
      }
    }
  }

  private fly(d: Hauler, tx: number, ty: number, speed: number, dt: number): boolean {
    const dx = tx - d.x, dy = ty - d.y;
    const dist = Math.hypot(dx, dy);
    d.z = Math.min(26, d.z + dt * 40);
    if (dist < 4) return true;
    const step = Math.min(dist, speed * dt);
    d.x += (dx / dist) * step; d.y += (dy / dist) * step;
    d.angle = Math.atan2(dy, dx);
    return false;
  }
}

/** The explorer's personal drone: mining beam and construction welder. */
export class Companion {
  x = 0; y = 0; z = 20;
  task: { x: number; y: number; kind: 'mine' | 'build' | 'scan' } | null = null;
  t = 0;
  update(dt: number, px: number, py: number) {
    this.t += dt;
    let tx: number, ty: number;
    if (this.task) {
      tx = this.task.x + Math.cos(this.t * 2) * 10;
      ty = this.task.y - 20 + Math.sin(this.t * 2.6) * 5;
    } else {
      tx = px - 18 + Math.cos(this.t * 0.9) * 6;
      ty = py - 26 + Math.sin(this.t * 1.3) * 4;
    }
    const k = 1 - Math.exp(-dt * (this.task ? 6 : 4));
    this.x += (tx - this.x) * k;
    this.y += (ty - this.y) * k;
  }
}

export { BUILDINGS };
