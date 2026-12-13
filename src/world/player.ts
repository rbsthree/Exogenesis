import { TILE } from '../core/state';
import type { GameState } from '../core/state';
import { damp } from '../core/math';
import type { World } from './world';

export class Player {
  x = 0; y = 0;
  vx = 0; vy = 0;
  facing = 1; // -1 left, 1 right
  dir: 'down' | 'up' | 'side' = 'down';
  walk = 0;
  moving = false;
  dashT = 0;
  dashCd = 0;
  radius = 9;

  update(dt: number, ix: number, iy: number, speed: number, world: World, s: GameState) {
    const len = Math.hypot(ix, iy);
    if (len > 1) { ix /= len; iy /= len; }
    const tvx = ix * speed, tvy = iy * speed;
    const boost = this.dashT > 0 ? 3.2 : 1;
    this.vx = damp(this.vx, tvx * boost, this.dashT > 0 ? 30 : 14, dt);
    this.vy = damp(this.vy, tvy * boost, this.dashT > 0 ? 30 : 14, dt);
    this.dashT = Math.max(0, this.dashT - dt);
    this.dashCd = Math.max(0, this.dashCd - dt);
    this.moving = Math.hypot(this.vx, this.vy) > 12;
    if (this.moving) {
      this.walk += dt * Math.hypot(this.vx, this.vy) * 0.055;
      if (Math.abs(this.vx) > Math.abs(this.vy) * 0.8) { this.dir = 'side'; this.facing = this.vx > 0 ? 1 : -1; }
      else this.dir = this.vy > 0 ? 'down' : 'up';
    }
    // axis-separated collision
    const nx = this.x + this.vx * dt;
    if (!this.blocked(nx, this.y, world, s)) this.x = nx; else this.vx = 0;
    const ny = this.y + this.vy * dt;
    if (!this.blocked(this.x, ny, world, s)) this.y = ny; else this.vy = 0;
  }

  dash(ix: number, iy: number) {
    if (this.dashCd > 0) return false;
    if (Math.hypot(ix, iy) < 0.1) return false;
    this.dashT = 0.18; this.dashCd = 0.9;
    return true;
  }

  private blocked(x: number, y: number, w: World, s: GameState) {
    const r = this.radius;
    const pts = [[x - r, y], [x + r, y], [x, y - r * 0.5], [x, y + r * 0.6]];
    for (const [px, py] of pts) if (w.solidAt(px, py, s)) return true;
    return w.collidesProps(x, y, r * 0.8);
  }

  tile() { return { tx: Math.floor(this.x / TILE), ty: Math.floor(this.y / TILE) }; }
}
