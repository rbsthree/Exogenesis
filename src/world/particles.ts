export interface Particle {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; max: number;
  size: number;
  color: string;
  kind: 0 | 1 | 2 | 3; // 0 dot, 1 glow (additive), 2 smoke, 3 ring
  drag: number;
  grav: number;
  tx?: number; ty?: number; // homing target
}

export class Particles {
  list: Particle[] = [];
  private pool: Particle[] = [];
  max = 1800;
  reduced = false;

  spawn(p: Partial<Particle> & { x: number; y: number }): Particle | null {
    if (this.list.length >= this.max) return null;
    const q = this.pool.pop() ?? ({} as Particle);
    q.x = p.x; q.y = p.y; q.z = p.z ?? 0;
    q.vx = p.vx ?? 0; q.vy = p.vy ?? 0; q.vz = p.vz ?? 0;
    q.life = p.max ?? 1; q.max = p.max ?? 1;
    q.size = p.size ?? 2; q.color = p.color ?? '#fff';
    q.kind = p.kind ?? 0; q.drag = p.drag ?? 1.5; q.grav = p.grav ?? 0;
    q.tx = p.tx; q.ty = p.ty;
    this.list.push(q);
    return q;
  }

  burst(x: number, y: number, n: number, color: string, speed = 60, opts: Partial<Particle> = {}) {
    if (this.reduced) n = Math.ceil(n / 2);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
      this.spawn({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.6, vz: 30 + Math.random() * 50, max: 0.5 + Math.random() * 0.6, size: 1.5 + Math.random() * 1.5, color, kind: 1, grav: 120, drag: 2, ...opts });
    }
  }

  update(dt: number) {
    const L = this.list;
    for (let i = L.length - 1; i >= 0; i--) {
      const p = L[i];
      p.life -= dt;
      if (p.life <= 0) { L[i] = L[L.length - 1]; L.pop(); this.pool.push(p); continue; }
      if (p.tx !== undefined && p.ty !== undefined) {
        const dx = p.tx - p.x, dy = p.ty - p.y;
        const d = Math.hypot(dx, dy) || 1;
        const k = 600 * dt;
        p.vx += (dx / d) * k; p.vy += (dy / d) * k;
        if (d < 10) { p.life = Math.min(p.life, 0.05); }
      }
      const dr = Math.exp(-p.drag * dt);
      p.vx *= dr; p.vy *= dr;
      p.vz -= p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.z < 0 && p.grav > 0) { p.z = 0; p.vz *= -0.3; p.vx *= 0.6; p.vy *= 0.6; }
    }
  }
}
