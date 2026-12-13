import { fbm } from '../core/noise';
import { Rng } from '../core/rng';
import { smoothstep } from '../core/math';
import { TILE } from '../core/state';
import { type Clearing, shapedFields, WORLD_H, WORLD_W } from '../world/worldgen';
import { mix, PAL } from './palette';

export const CHUNK = 512; // px
const RES = 4; // px per sample


export class GroundCache {
  private cache = new Map<number, HTMLCanvasElement>();
  private order: number[] = [];
  constructor(private seed: number, private isPoolOk: (tx: number, ty: number) => number, private clearings: Clearing[], private max = 48) {}

  get(cx: number, cy: number): HTMLCanvasElement {
    const key = cy * 1000 + cx;
    let c = this.cache.get(key);
    if (c) return c;
    c = this.render(cx, cy);
    this.cache.set(key, c);
    this.order.push(key);
    if (this.order.length > this.max) { const old = this.order.shift()!; this.cache.delete(old); }
    return c;
  }

  clear() { this.cache.clear(); this.order = []; }

  private render(cx: number, cy: number): HTMLCanvasElement {
    const seed = this.seed;
    const n = CHUNK / RES;
    const low = document.createElement('canvas');
    low.width = n; low.height = n;
    const lctx = low.getContext('2d')!;
    const img = lctx.createImageData(n, n);
    const ox = (cx * CHUNK) / TILE, oy = (cy * CHUNK) / TILE; // tile coords of chunk origin
    const step = RES / TILE;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        // field coordinates offset by -0.5 so tile centres line up with worldgen's integer samples
        const tx = ox + i * step - 0.5, ty = oy + j * step - 0.5;
        const ttx = Math.floor(tx + 0.5), tty = Math.floor(ty + 0.5);
        const { h, m } = shapedFields(seed, tx, ty, this.clearings);
        const tileKind = this.isPoolOk(ttx, tty);
        // Continuous classification → smooth shorelines and plateau edges.
        const kind = tileKind === 3 ? 3 : m > 0.66 ? 1 : h > 0.67 ? 2 : 0;
        const grain = (fbm(tx * 3.1, ty * 3.1, seed + 5, 2) - 0.5) * 0.14;
        let c: [number, number, number];
        // base ground
        const mossT = smoothstep(0.36, 0.56, m);
        c = mix(PAL.mineral, PAL.moss, mossT);
        c = mix(c, PAL.mossLight, smoothstep(0.5, 0.62, m) * 0.5);
        c = mix(c, PAL.sand, smoothstep(0.33, 0.22, m) * 0.7);
        c = mix(c, PAL.mineralLight, smoothstep(0.5, 0.64, h) * (1 - mossT) * 0.6);
        // hillshade from light in upper-left
        const hx = shapedFields(seed, tx - 0.35, ty - 0.35, this.clearings).h - shapedFields(seed, tx + 0.35, ty + 0.35, this.clearings).h;
        // shadow cast by a rock plateau just above this point
        const above = kind === 0 ? shapedFields(seed, tx, ty - 0.45, this.clearings).h : 0;
        let shade = 1 + hx * 5 + grain;
        if (kind === 0 && above > 0.67) shade *= 0.55 + 0.45 * smoothstep(0.69, 0.67, above);
        if (kind === 2 || (kind === 0 && h > 0.655)) {
          const top = smoothstep(0.665, 0.69, h);
          c = mix(mix(PAL.rock, [30, 28, 42], 0.5), PAL.rockTop, top);
          shade = 1 + hx * 9 + grain * 1.5;
          if (kind !== 2) c = mix(c, mix(PAL.mineral, PAL.moss, mossT), 0.4);
        }
        if (kind === 1 || m > 0.652) {
          const depth = smoothstep(0.66, 0.74, m);
          const shore = 1 - smoothstep(0.652, 0.672, m);
          let w = mix(PAL.water, PAL.waterDeep, depth);
          w = mix(w, PAL.shore, shore * 0.55);
          c = kind === 1 ? w : mix(c, w, 0.6);
          shade = 1 + grain * 0.4;
        }
        if (kind === 3) {
          c = mix(PAL.cliff, [40, 30, 64], grain + 0.2);
          shade = 1;
        }
        const k = (j * n + i) * 4;
        img.data[k] = Math.min(255, c[0] * shade);
        img.data[k + 1] = Math.min(255, c[1] * shade);
        img.data[k + 2] = Math.min(255, c[2] * shade);
        img.data[k + 3] = 255;
      }
    }
    lctx.putImageData(img, 0, 0);
    const out = document.createElement('canvas');
    out.width = CHUNK; out.height = CHUNK;
    const ctx = out.getContext('2d')!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(low, 0, 0, CHUNK, CHUNK);
    this.details(ctx, cx, cy);
    return out;
  }

  /** Fine detail: flecks, pebbles, crystal glints, moss strands, cliff-edge lips. */
  private details(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
    const rng = new Rng(this.seed * 31 + cx * 977 + cy * 7919);
    const ox = cx * CHUNK, oy = cy * CHUNK;
    for (let i = 0; i < 1400; i++) {
      const x = rng.float() * CHUNK, y = rng.float() * CHUNK;
      const tx = Math.floor((ox + x) / TILE), ty = Math.floor((oy + y) / TILE);
      const kind = this.isPoolOk(tx, ty);
      if (kind === 1 || kind === 3) continue;
      const r = rng.float();
      if (r < 0.55) {
        ctx.fillStyle = rng.chance(0.5) ? 'rgba(0,0,0,0.13)' : 'rgba(255,255,255,0.06)';
        ctx.fillRect(x, y, rng.range(1, 2.5), rng.range(1, 2));
      } else if (r < 0.8) {
        // pebble with highlight
        const s = rng.range(1.5, 3.5);
        ctx.fillStyle = 'rgba(10,8,20,0.25)';
        ctx.beginPath(); ctx.ellipse(x + 0.8, y + 1, s, s * 0.7, 0, 0, 7); ctx.fill();
        ctx.fillStyle = kind === 2 ? 'rgba(130,126,160,0.5)' : 'rgba(120,116,146,0.45)';
        ctx.beginPath(); ctx.ellipse(x, y, s, s * 0.7, 0, 0, 7); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.15)';
        ctx.fillRect(x - s * 0.4, y - s * 0.4, s * 0.5, s * 0.3);
      } else if (r < 0.92) {
        // crystal glint
        ctx.fillStyle = 'rgba(160,255,250,0.35)';
        ctx.fillRect(x, y, 1.5, 1.5);
      } else {
        // moss strand / crack
        ctx.strokeStyle = kind === 2 ? 'rgba(10,8,20,0.35)' : 'rgba(20,40,40,0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, y);
        let px = x, py = y;
        for (let k = 0; k < 3; k++) { px += rng.range(-6, 6); py += rng.range(-4, 4); ctx.lineTo(px, py); }
        ctx.stroke();
      }
    }

  }
}

export { WORLD_W, WORLD_H };
