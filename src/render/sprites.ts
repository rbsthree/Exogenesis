import { Rng } from '../core/rng';
import type { Prop, PropKind, ResourceNode } from '../world/worldgen';
import { PAL } from './palette';

/** Offscreen sprite with an anchor at its base. */
export interface Sprite { c: HTMLCanvasElement; ax: number; ay: number }

const mk = (w: number, h: number, ax: number, ay: number, draw: (g: CanvasRenderingContext2D) => void): Sprite => {
  const c = document.createElement('canvas');
  c.width = w * 2; c.height = h * 2;
  const g = c.getContext('2d')!;
  g.scale(2, 2);
  draw(g);
  return { c, ax, ay };
};

function bulb(v: number): Sprite {
  const hues = [['#9cf5c8', '#3fa58f'], ['#f2b8ff', '#9a5bc2'], ['#ffe6a0', '#c08a3a']][v];
  return mk(40, 48, 20, 44, (g) => {
    const rng = new Rng(v * 13 + 1);
    const stalks = 2 + v;
    for (let i = 0; i < stalks; i++) {
      const bx = 20 + (i - stalks / 2) * 6 + rng.range(-2, 2);
      const top = rng.range(10, 24);
      g.strokeStyle = '#2b4a48'; g.lineWidth = 2.2;
      g.beginPath(); g.moveTo(20, 44); g.quadraticCurveTo(bx, 30, bx, top + 6); g.stroke();
      const r = rng.range(4, 7);
      const gr = g.createRadialGradient(bx - r * 0.3, top + 4, 1, bx, top + 6, r * 1.2);
      gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.35, hues[0]); gr.addColorStop(1, hues[1]);
      g.fillStyle = gr;
      g.beginPath(); g.ellipse(bx, top + 6, r, r * 0.8, 0, Math.PI, 0); g.closePath(); g.fill();
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.beginPath(); g.ellipse(bx, top + 6, r, r * 0.3, 0, 0, Math.PI); g.fill();
    }
  });
}

function frond(v: number): Sprite {
  return mk(56, 52, 28, 48, (g) => {
    const rng = new Rng(v * 17 + 3);
    const n = 5 + v * 2;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (i / (n - 1) - 0.5) * 2.2 + rng.range(-0.1, 0.1);
      const len = rng.range(22, 36);
      const ex = 28 + Math.cos(a) * len, ey = 48 + Math.sin(a) * len * 0.9;
      const cxp = 28 + Math.cos(a + 0.35) * len * 0.6, cyp = 48 + Math.sin(a + 0.35) * len * 0.5;
      const grd = g.createLinearGradient(28, 48, ex, ey);
      grd.addColorStop(0, '#1d3d3b'); grd.addColorStop(0.6, '#2f7a6c'); grd.addColorStop(1, '#7ef0cf');
      g.fillStyle = grd;
      g.beginPath(); g.moveTo(28, 48); g.quadraticCurveTo(cxp - 4, cyp, ex, ey); g.quadraticCurveTo(cxp + 4, cyp + 3, 28, 48); g.fill();
      g.strokeStyle = 'rgba(180,255,235,0.35)'; g.lineWidth = 0.7;
      g.beginPath(); g.moveTo(28, 48); g.quadraticCurveTo(cxp, cyp + 1, ex, ey); g.stroke();
    }
  });
}

function spire(v: number): Sprite {
  return mk(36, 84, 18, 80, (g) => {
    const rng = new Rng(v * 7 + 11);
    const shards = 2 + v;
    for (let i = 0; i < shards; i++) {
      const x = 18 + (i - (shards - 1) / 2) * 7 + rng.range(-2, 2);
      const hgt = i === Math.floor(shards / 2) ? rng.range(58, 74) : rng.range(26, 46);
      const w = rng.range(4, 7);
      const lean = rng.range(-5, 5);
      const gr = g.createLinearGradient(x - w, 0, x + w, 0);
      gr.addColorStop(0, '#2b6f86'); gr.addColorStop(0.45, '#9ff0f0'); gr.addColorStop(0.55, '#e8fffd'); gr.addColorStop(1, '#3a8aa0');
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(x - w, 80); g.lineTo(x - w * 0.8 + lean, 80 - hgt * 0.85); g.lineTo(x + lean, 80 - hgt);
      g.lineTo(x + w * 0.8 + lean, 80 - hgt * 0.85); g.lineTo(x + w, 80); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(230,255,255,0.5)'; g.lineWidth = 0.8;
      g.beginPath(); g.moveTo(x + lean * 0.2, 80); g.lineTo(x + lean, 80 - hgt); g.stroke();
    }
  });
}

function boulder(v: number): Sprite {
  return mk(52, 40, 26, 34, (g) => {
    const rng = new Rng(v * 19 + 5);
    const pts: [number, number][] = [];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      pts.push([26 + Math.cos(a) * rng.range(16, 22), 22 + Math.sin(a) * rng.range(10, 14) - (Math.sin(a) < 0 ? 4 : 0)]);
    }
    g.fillStyle = 'rgba(8,6,16,0.35)';
    g.beginPath(); g.ellipse(28, 33, 22, 6, 0, 0, 7); g.fill();
    const gr = g.createLinearGradient(10, 6, 40, 36);
    gr.addColorStop(0, '#77749a'); gr.addColorStop(0.5, '#4a4764'); gr.addColorStop(1, '#2a283c');
    g.fillStyle = gr;
    g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(20,16,32,0.5)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(20, 12); g.lineTo(26, 22); g.lineTo(34, 26); g.stroke();
    g.fillStyle = 'rgba(140,240,235,0.6)';
    for (let i = 0; i < 3; i++) g.fillRect(rng.range(14, 38), rng.range(12, 28), 1.5, 1.5);
  });
}

function grass(v: number): Sprite {
  return mk(28, 22, 14, 20, (g) => {
    const rng = new Rng(v * 23 + 9);
    const n = 6 + v * 2;
    for (let i = 0; i < n; i++) {
      const x = 14 + rng.range(-8, 8);
      const h = rng.range(7, 16);
      g.strokeStyle = rng.chance(0.25) ? 'rgba(150,255,230,0.75)' : rng.chance(0.5) ? '#3c7d70' : '#2a5c57';
      g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(x, 20); g.quadraticCurveTo(x + rng.range(-3, 3), 20 - h * 0.6, x + rng.range(-4, 4), 20 - h); g.stroke();
    }
  });
}

function stone(v: number): Sprite {
  return mk(20, 14, 10, 11, (g) => {
    g.fillStyle = 'rgba(8,6,16,0.3)'; g.beginPath(); g.ellipse(11, 11, 8, 2.5, 0, 0, 7); g.fill();
    g.fillStyle = v ? '#5e5a7c' : '#4c4966';
    g.beginPath(); g.ellipse(10, 8, 7, 4.5, 0.2, 0, 7); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.15)'; g.beginPath(); g.ellipse(8, 6.5, 3, 1.5, 0.2, 0, 7); g.fill();
  });
}

const cache = new Map<string, Sprite>();
export function propSprite(kind: PropKind, v: number): Sprite | null {
  const key = kind + v;
  let s = cache.get(key);
  if (s) return s;
  switch (kind) {
    case 'bulb': s = bulb(v % 3); break;
    case 'frond': s = frond(v % 3); break;
    case 'spire': s = spire(v % 3); break;
    case 'boulder': s = boulder(v % 3); break;
    case 'grass': s = grass(v % 4); break;
    case 'stone': s = stone(v % 2); break;
    default: return null;
  }
  cache.set(key, s);
  return s;
}

export const GLOW: Partial<Record<PropKind, string[]>> = {
  bulb: ['rgba(140,255,200,', 'rgba(240,170,255,', 'rgba(255,220,140,'],
  spire: ['rgba(140,240,255,', 'rgba(140,240,255,', 'rgba(140,240,255,'],
};

/** Draw a prop with wind sway. */
export function drawProp(g: CanvasRenderingContext2D, p: Prop, t: number, wind: number) {
  if (p.kind === 'monolith') return drawMonolith(g, p, t);
  if (p.kind === 'probe') return drawProbe(g, p, t);
  if (p.kind === 'ruin') return drawRuin(g, p, t);
  const s = propSprite(p.kind, p.variant);
  if (!s) return;
  const sway = p.kind === 'frond' || p.kind === 'grass' || p.kind === 'bulb'
    ? Math.sin(t * 1.3 + p.phase + p.x * 0.01) * 0.08 * wind : 0;
  g.save();
  g.translate(p.x, p.y);
  g.scale(p.scale, p.scale);
  if (sway) g.transform(1, 0, sway, 1, 0, 0);
  g.drawImage(s.c, -s.ax, -s.ay, s.c.width / 2, s.c.height / 2);
  g.restore();
}

function drawMonolith(g: CanvasRenderingContext2D, p: Prop, t: number) {
  const x = p.x, y = p.y;
  const fresh = p.discovery?.startsWith('rebirth');
  g.fillStyle = 'rgba(6,4,14,0.45)';
  g.beginPath(); g.ellipse(x + 6, y + 2, 20, 6, 0, 0, 7); g.fill();
  // slab: front face + top bevel
  const w = 22, h = 70;
  const gr = g.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
  gr.addColorStop(0, fresh ? '#2a2342' : '#1d1b28'); gr.addColorStop(0.5, fresh ? '#3d3260' : '#2c2a3c'); gr.addColorStop(1, '#141220');
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(x - w / 2, y); g.lineTo(x - w / 2 + 2, y - h); g.lineTo(x + 1, y - h - 6); g.lineTo(x + w / 2 - 1, y - h + 2); g.lineTo(x + w / 2, y);
  g.closePath(); g.fill();
  // glyphs
  const pulse = 0.55 + 0.45 * Math.sin(t * 1.6 + p.phase);
  g.strokeStyle = fresh ? `rgba(200,160,255,${0.5 + pulse * 0.5})` : `rgba(130,240,235,${0.35 + pulse * 0.5})`;
  g.lineWidth = 1.3;
  const rng = new Rng((p.discovery ?? 'm').length * 101 + p.variant);
  for (let i = 0; i < 6; i++) {
    const gy = y - h + 12 + i * 9;
    g.beginPath();
    g.moveTo(x - 6, gy);
    g.lineTo(x - 6 + rng.range(3, 12), gy);
    g.moveTo(x + rng.range(-2, 2), gy + 3);
    g.lineTo(x + rng.range(2, 6), gy + rng.range(-2, 4));
    g.stroke();
  }
}

function drawProbe(g: CanvasRenderingContext2D, p: Prop, t: number) {
  const x = p.x, y = p.y;
  g.fillStyle = 'rgba(30,20,10,0.35)';
  g.beginPath(); g.ellipse(x, y + 4, 40, 12, 0, 0, 7); g.fill();
  // furrow
  g.strokeStyle = 'rgba(20,14,24,0.45)'; g.lineWidth = 7;
  g.beginPath(); g.moveTo(x - 70, y - 16); g.quadraticCurveTo(x - 40, y - 2, x - 14, y); g.stroke();
  // fins
  g.fillStyle = '#6a5a4a';
  g.beginPath(); g.moveTo(x + 6, y - 12); g.lineTo(x + 36, y - 30); g.lineTo(x + 28, y - 6); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(x - 8, y - 6); g.lineTo(x - 30, y + 6); g.lineTo(x - 4, y + 4); g.closePath(); g.fill();
  // sphere
  const gr = g.createRadialGradient(x - 6, y - 22, 2, x, y - 14, 20);
  gr.addColorStop(0, '#d8c9b2'); gr.addColorStop(0.6, '#7d6c5a'); gr.addColorStop(1, '#3a3028');
  g.fillStyle = gr;
  g.beginPath(); g.arc(x, y - 14, 18, 0, 7); g.fill();
  g.strokeStyle = 'rgba(30,20,10,0.6)'; g.lineWidth = 1;
  g.beginPath(); g.ellipse(x, y - 14, 18, 6, 0.3, 0, 7); g.stroke();
  const blink = Math.sin(t * 2.3) > 0.85 ? 1 : 0.25;
  g.fillStyle = `rgba(255,120,90,${blink})`;
  g.beginPath(); g.arc(x + 7, y - 20, 2.2, 0, 7); g.fill();
}

function drawRuin(g: CanvasRenderingContext2D, p: Prop, t: number) {
  const x = p.x, y = p.y;
  g.fillStyle = 'rgba(6,4,14,0.4)';
  g.beginPath(); g.ellipse(x + 8, y + 2, 22, 6, 0, 0, 7); g.fill();
  // broken base
  g.fillStyle = '#5f5a52';
  g.fillRect(x - 14, y - 8, 28, 8);
  g.fillStyle = '#7d776c';
  g.fillRect(x - 14, y - 12, 28, 5);
  // fluted column, snapped
  const h = 40 + p.variant * 10;
  const gr = g.createLinearGradient(x - 9, 0, x + 9, 0);
  gr.addColorStop(0, '#5a554c'); gr.addColorStop(0.4, '#b3ab98'); gr.addColorStop(1, '#4a463f');
  g.fillStyle = gr;
  g.beginPath(); g.moveTo(x - 9, y - 12); g.lineTo(x - 8, y - 12 - h); g.lineTo(x - 2, y - 12 - h - 6); g.lineTo(x + 3, y - 12 - h + 3); g.lineTo(x + 9, y - 12 - h - 2); g.lineTo(x + 9, y - 12); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(40,36,30,0.5)'; g.lineWidth = 1;
  for (let i = -6; i <= 6; i += 4) { g.beginPath(); g.moveTo(x + i, y - 12); g.lineTo(x + i, y - 10 - h); g.stroke(); }
  const pulse = 0.5 + 0.5 * Math.sin(t * 1.2 + p.phase);
  g.fillStyle = `rgba(242,207,122,${0.4 + 0.5 * pulse})`;
  g.fillRect(x - 9, y - 12 - h * 0.55, 18, 2);
  // fallen segment
  g.save(); g.translate(x + 20, y - 2); g.rotate(0.35);
  g.fillStyle = '#8a8374'; g.fillRect(-4, -5, 22, 9);
  g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(-4, 2, 22, 2);
  g.restore();
}

/** Resource node visuals drawn as part of the depth-sorted scene. */
export function drawNode(g: CanvasRenderingContext2D, n: ResourceNode, t: number, covered: boolean) {
  const T = 32;
  const x = n.tx * T, y = n.ty * T;
  if (n.kind === 'relic') return; // relic site drawn separately (ground-level glyph)
  const rng = new Rng(n.id * 977);
  if (n.kind === 'ore') {
    g.fillStyle = 'rgba(30,14,8,0.35)';
    g.beginPath(); g.ellipse(x + 32, y + 40, 30, 14, 0, 0, 7); g.fill();
    if (covered) return;
    const count = n.rich > 1 ? 7 : 5;
    const rocks: { x: number; y: number; r: number }[] = [];
    for (let i = 0; i < count; i++) rocks.push({ x: x + 32 + rng.range(-18, 18), y: y + 36 + rng.range(-12, 10), r: rng.range(8, 14) * (n.rich > 1 ? 1.15 : 1) });
    rocks.sort((a, b) => a.y - b.y);
    for (const r of rocks) {
      const gr = g.createLinearGradient(r.x - r.r, r.y - r.r * 1.4, r.x + r.r, r.y);
      gr.addColorStop(0, '#c9875a'); gr.addColorStop(0.5, PAL.ore); gr.addColorStop(1, PAL.oreDark);
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(r.x - r.r, r.y);
      g.lineTo(r.x - r.r * 0.7, r.y - r.r * 1.1);
      g.lineTo(r.x + r.r * 0.2, r.y - r.r * 1.5);
      g.lineTo(r.x + r.r, r.y - r.r * 0.6);
      g.lineTo(r.x + r.r * 0.8, r.y + r.r * 0.2);
      g.closePath(); g.fill();
      g.fillStyle = n.rich > 1 ? '#ffe2a0' : PAL.oreFleck;
      for (let k = 0; k < 3; k++) g.fillRect(r.x + rng.range(-r.r * 0.6, r.r * 0.5), r.y - rng.range(2, r.r), 2, 1.5);
    }
    return;
  }
  // crystal cluster
  const bloom = n.bloom;
  g.fillStyle = bloom ? 'rgba(80,40,120,0.35)' : 'rgba(20,60,70,0.35)';
  g.beginPath(); g.ellipse(x + 32, y + 42, 30, 12, 0, 0, 7); g.fill();
  if (covered) return;
  const count = n.rich > 1 ? 8 : 6;
  const shards: { x: number; h: number; w: number; lean: number; y: number }[] = [];
  for (let i = 0; i < count; i++) shards.push({ x: x + 32 + rng.range(-20, 20), y: y + 40 + rng.range(-10, 8), h: rng.range(16, 40) * (n.rich > 1 ? 1.2 : 1), w: rng.range(4, 8), lean: rng.range(-8, 8) });
  shards.sort((a, b) => a.y - b.y);
  const pulse = 0.85 + 0.15 * Math.sin(t * 2 + n.id);
  for (const s of shards) {
    const gr = g.createLinearGradient(s.x - s.w, 0, s.x + s.w, 0);
    if (bloom) { gr.addColorStop(0, '#5b3a9a'); gr.addColorStop(0.5, '#e4ccff'); gr.addColorStop(1, '#6d48b0'); }
    else { gr.addColorStop(0, PAL.crystalDeep); gr.addColorStop(0.48, PAL.crystal); gr.addColorStop(0.55, PAL.crystalCore); gr.addColorStop(1, '#3c9fb0'); }
    g.globalAlpha = pulse;
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(s.x - s.w, s.y); g.lineTo(s.x - s.w * 0.7 + s.lean, s.y - s.h * 0.8); g.lineTo(s.x + s.lean, s.y - s.h);
    g.lineTo(s.x + s.w * 0.7 + s.lean, s.y - s.h * 0.8); g.lineTo(s.x + s.w, s.y); g.closePath(); g.fill();
    g.globalAlpha = 1;
    g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(s.x, s.y); g.lineTo(s.x + s.lean, s.y - s.h); g.stroke();
  }
}
