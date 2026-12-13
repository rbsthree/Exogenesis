import type { Game } from '../game';
import { easeInOutCubic, smoothstep } from '../core/math';
import type { Building } from '../core/state';
import { centerOf } from '../world/world';

/**
 * The Rebirth sequence (≈11 s):
 *  0.0  reactor ignites · camera pulls back
 *  1.4  an energy wave spreads across the colony; machines dissolve into light that streams to the core
 *  4.0  the sky darkens · a gravitational vortex forms
 *  5.8  singularity · Quantum Shards accumulate
 *  8.4  collapse (state reset happens here, under the flash)
 *  9–11 fade into the Quantum Lattice
 */
export class RebirthFX {
  t = 0;
  private dissolved = new Set<number>();
  private collapsed = false;
  private done = false;
  private maxR: number;
  private shardsShown = 0;
  private lastShardSfx = 0;
  readonly COLLAPSE = 8.4;
  readonly END = 10.6;

  constructor(private game: Game, public center: { x: number; y: number }, public gained: number, private reducedFlash: boolean,
    private onCollapse: () => void, private onDone: () => void) {
    let m = 300;
    for (const b of game.s.buildings) { const c = centerOf(b); m = Math.max(m, Math.hypot(c.x - center.x, c.y - center.y)); }
    this.maxR = m + 120;
  }

  isDissolved(b: Building) { return this.collapsed || this.dissolved.has(b.id); }

  zoom() { return this.t < 1.4 ? 1.1 : this.t < 5 ? 0.85 : 1.25; }

  skip() {
    if (!this.collapsed) { this.collapsed = true; this.onCollapse(); }
    this.t = Math.max(this.t, this.COLLAPSE + 0.6);
  }

  update(dt: number) {
    const game = this.game, fx = game.fx;
    this.t += dt;
    const t = this.t;
    const c = this.center;
    const coreX = c.x, coreY = c.y - 34;
    // wave dissolve
    if (t > 1.4 && t < 4.2) {
      const r = ((t - 1.4) / 2.6) * this.maxR;
      for (const b of game.s.buildings) {
        if (b.type === 'reactor' || this.dissolved.has(b.id)) continue;
        const bc = centerOf(b);
        if (Math.hypot(bc.x - c.x, bc.y - c.y) < r) {
          this.dissolved.add(b.id);
          const n = fx.reduced ? 18 : 40;
          for (let i = 0; i < n; i++) {
            fx.spawn({ x: bc.x + (Math.random() - 0.5) * 50, y: bc.y + (Math.random() - 0.5) * 40, z: Math.random() * 30,
              vx: (Math.random() - 0.5) * 120, vy: (Math.random() - 0.5) * 120, vz: 40, max: 2.5 + Math.random(), size: 2 + Math.random() * 2,
              color: Math.random() < 0.5 ? '#d2b8ff' : '#f2cf7a', kind: 1, drag: 1.2, tx: coreX, ty: coreY });
          }
        }
      }
    }
    // vortex swirl
    if (t > 3.8 && t < this.COLLAPSE) {
      const k = fx.reduced ? 2 : 5;
      for (let i = 0; i < k; i++) {
        const a = Math.random() * Math.PI * 2, r = 200 + Math.random() * 300;
        fx.spawn({ x: coreX + Math.cos(a) * r, y: coreY + Math.sin(a) * r * 0.6, vx: -Math.sin(a) * 260, vy: Math.cos(a) * 160, max: 1.6, size: 1.5 + Math.random() * 2, color: Math.random() < 0.3 ? '#ffffff' : '#b48cff', kind: 1, drag: 0.6, tx: coreX, ty: coreY });
      }
    }
    // shards accumulate
    if (t > 5.8 && t < this.COLLAPSE) {
      const k = Math.min(1, (t - 5.8) / 2.2);
      const target = Math.floor(easeInOutCubic(k) * this.gained);
      if (target > this.shardsShown) {
        this.shardsShown = target;
        if (t - this.lastShardSfx > 0.08) { game.audio.play('shard'); this.lastShardSfx = t; }
      }
    }
    if (!this.collapsed && t >= this.COLLAPSE) { this.collapsed = true; this.shardsShown = this.gained; this.onCollapse(); }
    if (!this.done && t >= this.END) { this.done = true; this.onDone(); }
  }

  drawWorld(g: CanvasRenderingContext2D) {
    const t = this.t, c = this.center;
    const coreX = c.x, coreY = c.y - 34;
    // energy wave
    if (t > 1.4 && t < 4.6) {
      const r = ((t - 1.4) / 2.6) * this.maxR;
      const a = 1 - smoothstep(3.6, 4.6, t);
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = `rgba(200,170,255,${0.7 * a})`; g.lineWidth = 6;
      g.beginPath(); g.ellipse(c.x, c.y, r, r * 0.55, 0, 0, 7); g.stroke();
      g.strokeStyle = `rgba(255,240,200,${0.5 * a})`; g.lineWidth = 2;
      g.beginPath(); g.ellipse(c.x, c.y, r * 0.96, r * 0.53, 0, 0, 7); g.stroke();
      g.restore();
    }
    // reactor ignition column
    if (t < this.COLLAPSE) {
      const ign = smoothstep(0, 1.4, t);
      g.save(); g.globalCompositeOperation = 'lighter';
      const gr = g.createLinearGradient(0, coreY - 600, 0, coreY);
      gr.addColorStop(0, 'rgba(200,170,255,0)'); gr.addColorStop(1, `rgba(220,200,255,${0.5 * ign})`);
      g.fillStyle = gr; g.fillRect(coreX - 8 - ign * 6, coreY - 600, 16 + ign * 12, 600);
      g.restore();
    }
  }

  drawScreen(g: CanvasRenderingContext2D, w: number, h: number) {
    const t = this.t;
    const [cx, cy] = this.game.renderer.toScreen(this.center.x, this.center.y - 34);
    // darkening sky
    const darkA = smoothstep(3.8, 5.6, t) * 0.88 * (1 - smoothstep(this.COLLAPSE, this.COLLAPSE + 0.2, t));
    if (darkA > 0) { g.fillStyle = `rgba(6,2,16,${darkA})`; g.fillRect(0, 0, w, h); }
    // singularity
    if (t > 3.8 && t < this.COLLAPSE + 0.2) {
      const grow = smoothstep(3.8, 6, t), shrink = smoothstep(7.6, this.COLLAPSE, t);
      const r = (30 + grow * 70) * (1 - shrink * 0.85);
      g.save(); g.globalCompositeOperation = 'lighter';
      const halo = g.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 3.2);
      halo.addColorStop(0, 'rgba(230,210,255,0.9)'); halo.addColorStop(0.3, 'rgba(160,110,255,0.45)'); halo.addColorStop(1, 'rgba(60,20,120,0)');
      g.fillStyle = halo; g.fillRect(cx - r * 3.2, cy - r * 3.2, r * 6.4, r * 6.4);
      // accretion ring
      g.strokeStyle = 'rgba(255,230,180,0.8)'; g.lineWidth = 2;
      g.beginPath(); g.ellipse(cx, cy, r * 1.8, r * 0.45, -0.25, 0, 7); g.stroke();
      g.restore();
      // event horizon
      g.fillStyle = '#000';
      g.beginPath(); g.arc(cx, cy, r * 0.55, 0, 7); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 1.5;
      g.beginPath(); g.arc(cx, cy, r * 0.57, 0, 7); g.stroke();
    }
    // shard counter
    if (t > 5.8) {
      const a = Math.min(1, (t - 5.8) / 0.6) * (1 - smoothstep(this.END - 0.8, this.END, t));
      g.save();
      g.globalAlpha = a;
      g.textAlign = 'center';
      g.fillStyle = '#f4ecff';
      g.font = '600 64px "Chakra Petch", sans-serif';
      g.fillText(`+${this.shardsShown}`, w / 2, h * 0.78);
      g.font = '500 15px "IBM Plex Sans", sans-serif';
      g.fillStyle = 'rgba(220,205,255,0.85)';
      g.fillText('QUANTUM SHARDS', w / 2, h * 0.78 + 30);
      g.restore();
    }
    // collapse flash
    if (t > this.COLLAPSE - 0.15) {
      const peak = this.reducedFlash ? 0.45 : 1;
      const up = smoothstep(this.COLLAPSE - 0.15, this.COLLAPSE + (this.reducedFlash ? 0.5 : 0.05), t);
      const down = smoothstep(this.COLLAPSE + 0.3, this.END, t);
      const a = peak * up * (1 - down * 0.0);
      const col = t < this.COLLAPSE + 0.6 ? '255,250,255' : '24,10,48';
      g.fillStyle = `rgba(${col},${t < this.COLLAPSE + 0.6 ? a : Math.min(1, up)})`;
      g.fillRect(0, 0, w, h);
    }
    // letterbox
    const lb = smoothstep(0, 1, t) * 0.08 * (1 - smoothstep(this.COLLAPSE, this.COLLAPSE + 0.5, t));
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h * lb); g.fillRect(0, h * (1 - lb), w, h * lb);
    if (t < 3) {
      g.save(); g.globalAlpha = smoothstep(0.3, 1, t) * (1 - smoothstep(2.4, 3, t));
      g.textAlign = 'center'; g.fillStyle = '#e8e0ff'; g.font = '500 13px "IBM Plex Sans", sans-serif';
      g.fillText('R E B I R T H', w / 2, h * 0.12);
      g.restore();
    }
    if (t < this.COLLAPSE) {
      g.save(); g.textAlign = 'right'; g.fillStyle = 'rgba(255,255,255,0.4)'; g.font = '12px "IBM Plex Sans", sans-serif';
      g.fillText('Esc / Space — skip', w - 20, h - 18); g.restore();
    }
  }
}
