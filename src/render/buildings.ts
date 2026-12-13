import { BUILDINGS } from '../data/buildings';
import type { Building, GameState } from '../core/state';
import { TILE } from '../core/state';
import { tierDef } from '../sim/economy';
import { PAL } from './palette';

type G = CanvasRenderingContext2D;

export interface DrawCtx {
  t: number;
  /** Shadow direction per unit height. */
  sx: number;
  sy: number;
  sun: number;
  energyFrac: number;
  state: GameState;
}

// ---------- primitives ----------
function shadowBox(g: G, x: number, y: number, w: number, d: number, h: number, c: DrawCtx, a = 0.32) {
  const ox = c.sx * h, oy = c.sy * h;
  g.fillStyle = `rgba(6,4,16,${a * (0.4 + 0.6 * c.sun)})`;
  g.beginPath();
  const pts: [number, number][] = [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
  // hull of base and offset base (rect hull = octagon-ish): draw both + connecting quads
  g.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts) g.lineTo(p[0], p[1]);
  g.closePath();
  g.moveTo(x + ox, y + oy); g.lineTo(x + w + ox, y + oy); g.lineTo(x + w + ox, y + d + oy); g.lineTo(x + ox, y + d + oy); g.closePath();
  g.fill();
  g.beginPath();
  g.moveTo(x, y + d); g.lineTo(x + w, y + d); g.lineTo(x + w + ox, y + d + oy); g.lineTo(x + ox, y + d + oy); g.closePath();
  g.moveTo(x + w, y); g.lineTo(x + w, y + d); g.lineTo(x + w + ox, y + d + oy); g.lineTo(x + w + ox, y + oy); g.closePath();
  g.moveTo(x, y); g.lineTo(x, y + d); g.lineTo(x + ox, y + d + oy); g.lineTo(x + ox, y + oy); g.closePath();
  g.moveTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w + ox, y + oy); g.lineTo(x + ox, y + oy); g.closePath();
  g.fill();
}

function shadowEllipse(g: G, cx: number, cy: number, rx: number, ry: number, h: number, c: DrawCtx, a = 0.3) {
  g.fillStyle = `rgba(6,4,16,${a * (0.4 + 0.6 * c.sun)})`;
  g.beginPath(); g.ellipse(cx + c.sx * h * 0.6, cy + c.sy * h * 0.6, rx + Math.abs(c.sx) * h * 0.4, ry + Math.abs(c.sy) * h * 0.3, 0, 0, 7); g.fill();
}

/** Oblique box: ground rect (x,y,w,d), extruded h px upward. */
function box(g: G, x: number, y: number, w: number, d: number, h: number, top: string, front: string, edge = 'rgba(255,255,255,0.18)') {
  g.fillStyle = front;
  g.fillRect(x, y + d - h, w, h);
  g.fillStyle = top;
  g.fillRect(x, y - h, w, d);
  g.fillStyle = edge;
  g.fillRect(x, y + d - h - 1, w, 1.2);
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(x, y + d - 2, w, 2);
}

function cylinder(g: G, cx: number, base: number, r: number, h: number, light: string, dark: string, top: string, ry = 0.45) {
  const gr = g.createLinearGradient(cx - r, 0, cx + r, 0);
  gr.addColorStop(0, dark); gr.addColorStop(0.35, light); gr.addColorStop(1, dark);
  g.fillStyle = gr;
  g.beginPath();
  g.ellipse(cx, base, r, r * ry, 0, 0, Math.PI);
  g.lineTo(cx - r, base - h);
  g.ellipse(cx, base - h, r, r * ry, 0, Math.PI, 0, true);
  g.closePath(); g.fill();
  g.fillStyle = top;
  g.beginPath(); g.ellipse(cx, base - h, r, r * ry, 0, 0, 7); g.fill();
}

function light(g: G, x: number, y: number, color: string, on = true, r = 2) {
  g.fillStyle = on ? color : 'rgba(40,40,50,0.9)';
  g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
}

function pad(g: G, x: number, y: number, w: number, d: number, tier: number) {
  g.fillStyle = tier >= 3 ? 'rgba(70,74,88,0.92)' : tier === 2 ? 'rgba(84,82,94,0.85)' : 'rgba(74,66,62,0.6)';
  g.fillRect(x + 2, y + 2, w - 4, d - 4);
  g.strokeStyle = tier >= 2 ? 'rgba(255,179,90,0.35)' : 'rgba(0,0,0,0.25)';
  g.lineWidth = 1;
  g.strokeRect(x + 3.5, y + 3.5, w - 7, d - 7);
  if (tier >= 2) {
    g.fillStyle = 'rgba(255,179,90,0.4)';
    for (let i = 0; i < 4; i++) { g.fillRect(x + 6 + i * 7, y + d - 7, 4, 2); }
  }
}

// ---------- building drawers ----------
type Drawer = (g: G, x: number, y: number, W: number, H: number, b: Building, c: DrawCtx) => void;

const pod: Drawer = (g, x, y, W, H, _b, c) => {
  // scorch
  const gr = g.createRadialGradient(x + W / 2, y + H * 0.6, 4, x + W / 2, y + H * 0.6, W * 0.75);
  gr.addColorStop(0, 'rgba(10,8,8,0.55)'); gr.addColorStop(1, 'rgba(10,8,8,0)');
  g.fillStyle = gr; g.fillRect(x - 30, y - 20, W + 60, H + 50);
  shadowEllipse(g, x + W / 2, y + H * 0.72, W * 0.48, H * 0.22, 26, c, 0.4);
  // hull capsule lying tilted
  g.save();
  g.translate(x + W / 2, y + H * 0.62);
  g.rotate(-0.18);
  const hullG = g.createLinearGradient(0, -30, 0, 18);
  hullG.addColorStop(0, '#f1ede4'); hullG.addColorStop(0.45, PAL.hull); hullG.addColorStop(1, '#7b776f');
  g.fillStyle = hullG;
  g.beginPath(); g.ellipse(0, -6, 46, 22, 0, 0, 7); g.fill();
  // panel lines
  g.strokeStyle = 'rgba(60,56,52,0.45)'; g.lineWidth = 1;
  for (const px of [-26, -6, 14, 30]) { g.beginPath(); g.moveTo(px, -27); g.quadraticCurveTo(px + 3, -6, px, 15); g.stroke(); }
  // scorched nose
  const nose = g.createRadialGradient(42, -4, 2, 40, -4, 22);
  nose.addColorStop(0, 'rgba(30,20,16,0.85)'); nose.addColorStop(1, 'rgba(30,20,16,0)');
  g.fillStyle = nose; g.beginPath(); g.ellipse(32, -6, 18, 20, 0, 0, 7); g.fill();
  // hatch (open, warm light)
  g.fillStyle = '#2a2420';
  g.beginPath(); g.ellipse(-10, 2, 13, 9, 0, 0, 7); g.fill();
  const hatch = g.createRadialGradient(-10, 3, 1, -10, 3, 12);
  hatch.addColorStop(0, 'rgba(255,214,150,1)'); hatch.addColorStop(1, 'rgba(255,150,70,0.2)');
  g.fillStyle = hatch; g.beginPath(); g.ellipse(-10, 3, 10, 6.5, 0, 0, 7); g.fill();
  // stripe
  g.fillStyle = PAL.amber; g.fillRect(-46, -10, 8, 3);
  g.restore();
  // antenna with blinking beacon
  g.strokeStyle = '#8a877f'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(x + W * 0.32, y + H * 0.42); g.lineTo(x + W * 0.26, y + H * 0.02); g.stroke();
  light(g, x + W * 0.26, y + H * 0.02, '#ff6a50', Math.sin(c.t * 3) > 0.3, 2.5);
  // debris + crate
  box(g, x + W * 0.78, y + H * 0.8, 14, 10, 9, '#8a8478', '#5d584f');
  g.fillStyle = '#6c6860';
  g.save(); g.translate(x + 8, y + H * 0.9); g.rotate(0.6); g.fillRect(0, 0, 18, 4); g.restore();
};

const rig: Drawer = (g, x, y, W, H, b, c) => {
  const t = c.t, tier = b.tier;
  const def = tierDef(b);
  const fill = def.buffer ? b.buffer / def.buffer : 0;
  const working = b.status === 'Operating' || b.status === 'Underpowered';
  const cx = x + W * 0.42, base = y + H * 0.7;
  pad(g, x, y, W, H, tier);
  if (tier === 1) {
    shadowBox(g, cx - 14, base - 6, 28, 12, 46, c, 0.25);
    // tripod derrick
    g.strokeStyle = '#7a5a3e'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(cx - 16, base + 4); g.lineTo(cx, base - 46); g.lineTo(cx + 16, base + 4); g.moveTo(cx, base - 46); g.lineTo(cx + 4, base + 8); g.stroke();
    g.strokeStyle = '#5a4230'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(cx - 10, base - 14); g.lineTo(cx + 10, base - 14); g.moveTo(cx - 6, base - 28); g.lineTo(cx + 6, base - 28); g.stroke();
    // piston hammer
    const stroke = working ? Math.abs(Math.sin(t * 5)) : 0.2;
    const hy = base - 36 + stroke * 26;
    g.fillStyle = '#4a4e58'; g.fillRect(cx - 1.5, base - 44, 3, hy - (base - 44));
    g.fillStyle = '#9aa0ad'; g.fillRect(cx - 6, hy, 12, 9);
    g.fillStyle = '#c8cbd2'; g.fillRect(cx - 6, hy, 12, 2);
    // flywheel
    g.save(); g.translate(cx + 8, base - 40); g.rotate(working ? t * 5 : 0);
    g.strokeStyle = '#8f8a80'; g.lineWidth = 1.5; g.beginPath(); g.arc(0, 0, 6, 0, 7); g.moveTo(-6, 0); g.lineTo(6, 0); g.moveTo(0, -6); g.lineTo(0, 6); g.stroke();
    g.restore();
  } else if (tier === 2) {
    shadowBox(g, x + 8, y + 18, W - 26, 26, 30, c);
    box(g, x + 8, y + 22, W - 26, 22, 22, '#7a8291', PAL.steel);
    g.fillStyle = PAL.amber; g.fillRect(x + 10, y + 36, W - 30, 3);
    cylinder(g, cx, y + 18, 11, 18, '#a4abba', '#555c6a', '#bfc6d2');
    // spinning drill head ring
    g.save(); g.translate(cx, y); g.strokeStyle = '#2a2e38'; g.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const a = (working ? t * 6 : 0) + (i * Math.PI) / 2;
      g.beginPath(); g.moveTo(Math.cos(a) * 3, Math.sin(a) * 1.4); g.lineTo(Math.cos(a) * 10, Math.sin(a) * 4.5); g.stroke();
    }
    g.restore();
    g.strokeStyle = '#6b7384'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(x + 14, y + 16); g.lineTo(x + 14, y + 2); g.lineTo(cx - 8, y + 2); g.stroke();
    light(g, x + W - 22, y + 4, PAL.cyan, working);
  } else {
    shadowBox(g, x + 6, y + 10, W - 22, 30, 60, c);
    box(g, x + 6, y + 24, W - 22, 20, 18, '#5d6576', '#2f3440');
    // bore tower
    const tw = 18;
    const tg = g.createLinearGradient(cx - tw / 2, 0, cx + tw / 2, 0);
    tg.addColorStop(0, '#3a404c'); tg.addColorStop(0.4, '#c8ced8'); tg.addColorStop(1, '#3a404c');
    g.fillStyle = tg; g.fillRect(cx - tw / 2, y - 36, tw, 60);
    for (let i = 0; i < 3; i++) {
      const ry = y - 28 + i * 18 + (working ? (t * 20) % 18 : 0);
      g.strokeStyle = `rgba(127,243,255,${0.4 + 0.4 * Math.sin(t * 4 + i)})`; g.lineWidth = 2;
      g.beginPath(); g.ellipse(cx, Math.min(ry, y + 18), tw * 0.75, 4, 0, 0, 7); g.stroke();
    }
    g.fillStyle = '#e8ecf2'; g.fillRect(cx - tw / 2 - 2, y - 40, tw + 4, 5);
    light(g, cx, y - 44, '#ff6a50', Math.sin(t * 2) > 0, 2.5);
  }
  // hopper with visible ore load
  const hx = x + W - 22, hy = y + H - 26;
  box(g, hx, hy + 6, 18, 12, 10, '#3a3430', tier >= 2 ? '#4a505c' : '#6a5038');
  if (fill > 0.02) {
    g.fillStyle = PAL.ore;
    g.beginPath(); g.ellipse(hx + 9, hy - 3 + 10 * (1 - fill) * 0.3, 8 * Math.min(1, fill * 1.5), 2 + fill * 4, 0, Math.PI, 0); g.fill();
    g.fillStyle = PAL.oreFleck; g.fillRect(hx + 6, hy - 4, 2, 1.5);
  }
  if (fill >= 0.999) light(g, hx + 16, hy - 2, PAL.amber, Math.sin(t * 6) > 0, 2);
};

const harvester: Drawer = (g, x, y, W, H, b, c) => {
  const t = c.t, tier = b.tier;
  const def = tierDef(b);
  const fill = def.buffer ? b.buffer / def.buffer : 0;
  const working = b.status === 'Operating' || b.status === 'Underpowered';
  const cx = x + W / 2, cy = y + H * 0.62;
  pad(g, x, y, W, H, tier);
  // emitter pylons around the cluster
  const n = tier + 2;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.4;
    const px = cx + Math.cos(a) * 24, py = cy + Math.sin(a) * 12;
    const h = 18 + tier * 6;
    shadowBox(g, px - 3, py - 2, 6, 4, h, c, 0.2);
    g.fillStyle = tier >= 3 ? '#cfd5df' : tier === 2 ? '#8b93a3' : '#7a6650';
    g.fillRect(px - 2.5, py - h, 5, h);
    g.fillStyle = PAL.crystal;
    g.beginPath(); g.moveTo(px, py - h - 6); g.lineTo(px + 3.5, py - h); g.lineTo(px, py - h + 3); g.lineTo(px - 3.5, py - h); g.closePath(); g.fill();
  }
  // resonance pulse
  if (working) {
    const ph = (t * (0.8 + tier * 0.3)) % 1;
    g.strokeStyle = `rgba(143,227,224,${0.6 * (1 - ph)})`; g.lineWidth = 2;
    g.beginPath(); g.ellipse(cx, cy - 10, 8 + ph * 26, (8 + ph * 26) * 0.45, 0, 0, 7); g.stroke();
  }
  // collector tank
  const hx = x + W - 20, hy = y + H - 18;
  cylinder(g, hx, hy + 8, 7, 14, '#9aa3b2', '#4c5260', '#b9c1cd');
  g.fillStyle = `rgba(143,227,224,${0.3 + fill * 0.7})`;
  g.fillRect(hx - 2, hy + 6 - fill * 12, 4, fill * 12);
};

const solar: Drawer = (g, x, y, W, H, b, c) => {
  const tier = b.tier;
  pad(g, x, y, W, H, tier);
  const sunAng = (c.state.clock % 360) / 360;
  const panel = (px: number, py: number, pw: number, pd: number, h: number, tilt: number) => {
    shadowBox(g, px, py, pw, pd, h, c, 0.22);
    g.fillStyle = '#4a4e58'; g.fillRect(px + pw / 2 - 1.5, py + pd / 2 - h, 3, h);
    // panel face (parallelogram for tilt)
    const lift = h + 6;
    const gr = g.createLinearGradient(px, py - lift - pd * 0.5, px + pw, py - lift + pd * 0.5);
    gr.addColorStop(0, '#26407a'); gr.addColorStop(0.5 + 0.3 * Math.sin(c.t * 0.3 + px), '#4f7fd0'); gr.addColorStop(1, '#1a2a52');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(px + tilt, py - lift); g.lineTo(px + pw + tilt, py - lift); g.lineTo(px + pw - tilt, py - lift + pd); g.lineTo(px - tilt, py - lift + pd); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(160,200,255,0.35)'; g.lineWidth = 0.7;
    for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(px + (pw * i) / 4 + tilt, py - lift); g.lineTo(px + (pw * i) / 4 - tilt, py - lift + pd); g.stroke(); }
    g.beginPath(); g.moveTo(px, py - lift + pd / 2); g.lineTo(px + pw, py - lift + pd / 2); g.stroke();
    g.strokeStyle = '#c9ced8'; g.lineWidth = 1; g.strokeRect(px - Math.abs(tilt) * 0, py - lift, pw, pd);
  };
  if (tier === 1) {
    panel(x + 6, y + 10, 24, 18, 6, 2);
    panel(x + 34, y + 10, 24, 18, 6, 2);
    panel(x + 6, y + 36, 24, 18, 6, 2);
    panel(x + 34, y + 36, 24, 18, 6, 2);
  } else if (tier === 2) {
    const tilt = Math.cos(sunAng * Math.PI * 2) * 6;
    panel(x + 4, y + 12, 26, 20, 12, tilt);
    panel(x + 34, y + 12, 26, 20, 12, tilt);
    panel(x + 18, y + 40, 28, 18, 10, tilt);
  } else {
    // ring of mirrors focusing onto a crystal tower
    const cx = x + W / 2, cy = y + H * 0.58;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const mx = cx + Math.cos(a) * 24, my = cy + Math.sin(a) * 13;
      g.fillStyle = '#c7d6ff';
      g.save(); g.translate(mx, my - 6); g.rotate(a + Math.PI / 2);
      g.fillRect(-5, -2, 10, 4); g.restore();
      g.strokeStyle = `rgba(255,240,200,${0.15 * c.sun})`; g.lineWidth = 1;
      g.beginPath(); g.moveTo(mx, my - 6); g.lineTo(cx, cy - 36); g.stroke();
    }
    shadowBox(g, cx - 5, cy - 4, 10, 8, 40, c, 0.25);
    g.fillStyle = '#d4dbe6'; g.fillRect(cx - 4, cy - 34, 8, 34);
    const glow = 0.6 + 0.4 * c.sun;
    const gr = g.createRadialGradient(cx, cy - 40, 1, cx, cy - 40, 9);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.4, `rgba(143,227,224,${glow})`); gr.addColorStop(1, 'rgba(143,227,224,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy - 40, 9, 0, 7); g.fill();
  }
};

const smelter: Drawer = (g, x, y, W, H, b, c) => {
  const t = c.t, tier = b.tier;
  const working = b.status === 'Operating';
  pad(g, x, y, W, H, tier);
  if (tier === 1) {
    shadowBox(g, x + 8, y + 18, 44, 30, 26, c);
    box(g, x + 8, y + 22, 44, 26, 24, '#8a6c5a', '#6a4e40');
    // brick lines
    g.strokeStyle = 'rgba(40,24,18,0.35)'; g.lineWidth = 1;
    for (let r = 0; r < 3; r++) { g.beginPath(); g.moveTo(x + 8, y + 32 + r * 6); g.lineTo(x + 52, y + 32 + r * 6); g.stroke(); }
    // furnace mouth
    const flick = working ? 0.75 + 0.25 * Math.sin(t * 13) * Math.sin(t * 7) : 0.15;
    const mg = g.createRadialGradient(x + 24, y + 42, 1, x + 24, y + 42, 10);
    mg.addColorStop(0, `rgba(255,240,180,${flick})`); mg.addColorStop(0.5, `rgba(255,140,50,${flick})`); mg.addColorStop(1, 'rgba(120,40,10,0.6)');
    g.fillStyle = mg; g.beginPath(); g.ellipse(x + 24, y + 42, 8, 6, 0, Math.PI, 0); g.fill();
    // chimney
    box(g, x + 40, y + 10, 8, 6, 30, '#3a302c', '#5a4a42');
  } else if (tier === 2) {
    shadowBox(g, x + 6, y + 14, 50, 34, 30, c);
    box(g, x + 6, y + 30, 50, 18, 12, '#6b7384', PAL.steel);
    for (let i = 0; i < 2; i++) {
      const vx = x + 18 + i * 24;
      cylinder(g, vx, y + 34, 9, 24, '#b5bcc9', '#596070', '#d0d6e0');
      const glow = working ? 0.6 + 0.4 * Math.sin(t * 6 + i) : 0.1;
      g.strokeStyle = `rgba(255,150,60,${glow})`; g.lineWidth = 2;
      for (let k = 0; k < 3; k++) { g.beginPath(); g.ellipse(vx, y + 28 - k * 6, 9.5, 4, 0, 0, Math.PI); g.stroke(); }
    }
    box(g, x + 46, y + 6, 6, 5, 34, '#2a2e38', '#4a505c');
  } else {
    shadowBox(g, x + 10, y + 12, 44, 36, 56, c);
    box(g, x + 6, y + 30, 52, 18, 14, '#5d6576', '#2f3440');
    const cx = x + W / 2;
    g.fillStyle = '#20232c'; g.fillRect(cx - 10, y - 26, 20, 56);
    const pg = g.createLinearGradient(cx - 6, 0, cx + 6, 0);
    const p = working ? 0.75 + 0.25 * Math.sin(t * 9) : 0.2;
    pg.addColorStop(0, `rgba(180,140,255,${p * 0.6})`); pg.addColorStop(0.5, `rgba(255,255,255,${p})`); pg.addColorStop(1, `rgba(180,140,255,${p * 0.6})`);
    g.fillStyle = pg; g.fillRect(cx - 5, y - 22, 10, 48);
    g.fillStyle = '#c8ced8'; g.fillRect(cx - 12, y - 30, 24, 5); g.fillRect(cx - 12, y + 26, 24, 4);
  }
};

const dronebay: Drawer = (g, x, y, W, H, b, c) => {
  const tier = b.tier;
  pad(g, x, y, W, H, tier);
  // landing circle
  const cx = x + W * 0.38, cy = y + H * 0.6;
  g.strokeStyle = 'rgba(255,179,90,0.75)'; g.lineWidth = 2;
  g.beginPath(); g.ellipse(cx, cy, 16, 9, 0, 0, 7); g.stroke();
  g.fillStyle = 'rgba(255,179,90,0.6)'; g.font = 'bold 9px sans-serif'; g.textAlign = 'center'; g.fillText('H', cx, cy + 3);
  // hangar
  const hw = 18 + tier * 4;
  shadowBox(g, x + W - hw - 4, y + 8, hw, 24, 20 + tier * 4, c);
  box(g, x + W - hw - 4, y + 12, hw, 22, 18 + tier * 4, tier >= 2 ? '#8b93a3' : '#9a948a', tier >= 2 ? PAL.steel : '#6d675e');
  g.fillStyle = '#1a1c22'; g.fillRect(x + W - hw + 1, y + 34 - 14, hw - 10, 13);
  for (let i = 0; i < tier + 1; i++) light(g, x + W - hw + 2 + i * 6, y + 34 - 16 - tier * 4, PAL.cyan, Math.sin(c.t * 4 + i) > -0.3, 1.5);
};

const lab: Drawer = (g, x, y, W, H, b, c) => {
  const t = c.t, tier = b.tier;
  const working = b.status === 'Operating';
  pad(g, x, y, W, H, tier);
  if (tier === 1) {
    shadowEllipse(g, x + 26, y + 40, 20, 10, 20, c);
    // dome module
    const dg = g.createRadialGradient(x + 20, y + 24, 2, x + 26, y + 34, 24);
    dg.addColorStop(0, '#f6f3ec'); dg.addColorStop(1, '#8d8980');
    g.fillStyle = dg; g.beginPath(); g.ellipse(x + 26, y + 42, 20, 22, 0, Math.PI, 0); g.fill();
    g.fillStyle = '#5e5a54'; g.fillRect(x + 6, y + 40, 40, 4);
    g.fillStyle = working ? 'rgba(182,164,255,0.9)' : 'rgba(80,80,100,0.8)';
    g.fillRect(x + 20, y + 30, 12, 5);
  } else {
    shadowBox(g, x + 6, y + 16, 40, 30, 26 + tier * 6, c);
    box(g, x + 6, y + 22, 40, 24, 22 + tier * 4, tier === 3 ? '#e5e8ee' : '#b8bdc8', tier === 3 ? '#8a91a0' : '#666d7c');
    g.fillStyle = 'rgba(182,164,255,0.85)'; g.fillRect(x + 10, y + 38 - tier * 2, 32, 3);
    // hologram crystal
    const hx = x + 26, hy = y - 4 - tier * 6;
    g.save(); g.translate(hx, hy); g.rotate(working ? t * 1.2 : 0);
    g.strokeStyle = `rgba(182,164,255,${working ? 0.85 : 0.3})`; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 0); g.lineTo(0, 9); g.lineTo(-6, 0); g.closePath(); g.moveTo(-6, 0); g.lineTo(6, 0); g.stroke();
    g.restore();
    if (tier === 3) {
      g.strokeStyle = `rgba(182,164,255,${0.2 + 0.2 * Math.sin(t * 3)})`; g.lineWidth = 6;
      g.beginPath(); g.moveTo(hx, hy - 10); g.lineTo(hx, hy - 60); g.stroke();
    }
  }
  // dish
  const dx = x + W - 14, dy = y + 22;
  g.strokeStyle = '#7a7f8a'; g.lineWidth = 2; g.beginPath(); g.moveTo(dx, dy + 18); g.lineTo(dx, dy); g.stroke();
  const a = Math.sin(t * 0.5) * 0.8;
  g.fillStyle = '#d6d8dc';
  g.beginPath(); g.ellipse(dx, dy - 2, 9, 4 + Math.abs(Math.cos(a)) * 3, a * 0.4, 0, 7); g.fill();
  g.fillStyle = '#9da2ab'; g.beginPath(); g.ellipse(dx, dy - 2, 5, 2.5, a * 0.4, 0, 7); g.fill();
};

const battery: Drawer = (g, x, y, W, H, b, c) => {
  const tier = b.tier;
  pad(g, x, y, W, H, tier);
  const n = 2 + tier;
  for (let row = 0; row < 2; row++) for (let i = 0; i < n; i++) {
    const cx = x + 10 + i * ((W - 20) / Math.max(1, n - 1)), base = y + 26 + row * 24;
    const h = 14 + tier * 4;
    cylinder(g, cx, base, 6, h, tier === 3 ? '#e6eaf0' : '#a6adbb', '#4d5361', '#c6ccd6');
    const lit = c.energyFrac > (row * n + i) / (2 * n);
    g.fillStyle = lit ? PAL.cyan : '#2a2e38';
    g.fillRect(cx - 1.5, base - h + 4, 3, h - 7);
  }
};

const excavator: Drawer = (g, x, y, W, H, b, c) => {
  const t = c.t;
  const done = !!c.state.flags.artifactFound;
  const cx = x + W / 2, cy = y + H / 2 + 6;
  // pit deepening with progress
  const depth = done ? 1 : b.progress;
  const pg = g.createRadialGradient(cx, cy, 2, cx, cy, 34);
  pg.addColorStop(0, done ? 'rgba(255,220,140,0.9)' : `rgba(10,6,14,${0.4 + depth * 0.5})`);
  pg.addColorStop(0.5 + depth * 0.3, 'rgba(30,24,36,0.7)');
  pg.addColorStop(1, 'rgba(40,34,50,0)');
  g.fillStyle = pg; g.beginPath(); g.ellipse(cx, cy, 36, 22, 0, 0, 7); g.fill();
  if (!done && depth > 0.2) {
    g.fillStyle = `rgba(242,207,122,${depth * (0.5 + 0.5 * Math.sin(t * 3))})`;
    g.beginPath(); g.ellipse(cx, cy, 6 * depth, 3 * depth, 0, 0, 7); g.fill();
  }
  // gantry frame
  shadowBox(g, x + 6, y + 10, W - 12, H - 20, 46, c, 0.15);
  g.strokeStyle = '#c8a24a'; g.lineWidth = 3;
  const legs: [number, number][] = [[x + 8, y + H - 8], [x + W - 8, y + H - 8], [x + 8, y + 18], [x + W - 8, y + 18]];
  for (const [lx, ly] of legs) { g.beginPath(); g.moveTo(lx, ly); g.lineTo(lx, ly - 48); g.stroke(); }
  g.beginPath(); g.moveTo(x + 8, y + H - 56); g.lineTo(x + W - 8, y + H - 56); g.moveTo(x + 8, y - 30); g.lineTo(x + W - 8, y - 30); g.stroke();
  g.strokeStyle = '#8c7034'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(x + 8, y - 30); g.lineTo(x + W - 8, y + H - 56); g.moveTo(x + W - 8, y - 30); g.lineTo(x + 8, y + H - 56); g.stroke();
  // winch + cable
  const wy = y - 30 + 6 + (done ? 0 : Math.sin(t * 1.5) * 4);
  g.strokeStyle = '#aaa'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(cx, y - 30); g.lineTo(cx, cy - 4 + (done ? -20 : 0)); g.stroke();
  g.fillStyle = '#5a5e68'; g.fillRect(cx - 7, wy - 40, 14, 10);
  light(g, x + W - 8, y - 34, PAL.amber, Math.sin(t * 4) > 0);
};

const reactor: Drawer = (g, x, y, W, H, b, c) => {
  const t = c.t;
  const charge = b.progress;
  const cx = x + W / 2, cy = y + H * 0.58;
  // base platform
  shadowEllipse(g, cx, cy + 10, 44, 20, 30, c, 0.35);
  cylinder(g, cx, cy + 16, 42, 10, '#5a6070', '#262a33', '#3a3f4c', 0.42);
  g.strokeStyle = `rgba(180,140,255,${0.3 + charge * 0.6})`; g.lineWidth = 1.5;
  g.beginPath(); g.ellipse(cx, cy + 6, 34, 14, 0, 0, 7); g.stroke();
  // three pylons
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
    const px = cx + Math.cos(a) * 30, py = cy + 6 + Math.sin(a) * 12;
    const pg = g.createLinearGradient(px - 4, 0, px + 4, 0);
    pg.addColorStop(0, '#2a2e38'); pg.addColorStop(0.5, '#d0d6e0'); pg.addColorStop(1, '#2a2e38');
    g.fillStyle = pg;
    g.beginPath(); g.moveTo(px - 5, py); g.lineTo(px - 2, py - 52); g.lineTo(px + 2, py - 52); g.lineTo(px + 5, py); g.closePath(); g.fill();
    light(g, px, py - 54, `rgba(200,170,255,${0.4 + charge * 0.6})`, true, 2.5);
  }
  // counter-rotating rings around the floating core
  const coreY = cy - 30 + Math.sin(t * 1.4) * 3;
  const spin = t * (0.6 + charge * 3);
  for (let k = 0; k < 2; k++) {
    g.save(); g.translate(cx, coreY);
    g.rotate((k ? -1 : 1) * 0.5 + Math.sin(spin * (k ? -1 : 1)) * 0.2);
    g.strokeStyle = k ? 'rgba(242,207,122,0.85)' : 'rgba(200,180,255,0.85)'; g.lineWidth = 2;
    g.beginPath(); g.ellipse(0, 0, 22 + k * 6, (6 + k * 2) * (1 + 0.5 * Math.sin(spin + k)), 0, 0, 7); g.stroke();
    g.restore();
  }
  const r = 7 + charge * 6;
  const cg = g.createRadialGradient(cx, coreY, 1, cx, coreY, r * 2.2);
  cg.addColorStop(0, '#ffffff'); cg.addColorStop(0.3, `rgba(210,180,255,${0.7 + 0.3 * charge})`); cg.addColorStop(1, 'rgba(120,80,220,0)');
  g.fillStyle = cg; g.beginPath(); g.arc(cx, coreY, r * 2.2, 0, 7); g.fill();
  // the shard inside
  g.fillStyle = '#fff6dc';
  g.beginPath(); g.moveTo(cx, coreY - 7); g.lineTo(cx + 2.5, coreY); g.lineTo(cx, coreY + 7); g.lineTo(cx - 2.5, coreY); g.closePath(); g.fill();
  if (charge >= 1) {
    const ph = (t * 0.7) % 1;
    g.strokeStyle = `rgba(210,180,255,${0.7 * (1 - ph)})`; g.lineWidth = 2;
    g.beginPath(); g.ellipse(cx, cy + 6, 30 + ph * 50, (30 + ph * 50) * 0.42, 0, 0, 7); g.stroke();
  }
};

const DRAWERS: Record<string, Drawer> = { pod, rig, harvester, solar, smelter, dronebay, lab, battery, excavator, reactor };

export function drawBuilding(g: G, b: Building, c: DrawCtx, alpha = 1) {
  const def = BUILDINGS[b.type];
  const x = b.tx * TILE, y = b.ty * TILE, W = def.w * TILE, H = def.h * TILE;
  const d = DRAWERS[b.type];
  if (b.build < 1) {
    // construction: scaffold + rising body clipped from the ground up
    pad(g, x, y, W, H, 1);
    g.save();
    const rise = b.build;
    g.beginPath(); g.rect(x - 40, y + H - (H + 90) * rise, W + 80, (H + 90) * rise + 10); g.clip();
    g.globalAlpha = 0.5 + 0.5 * rise;
    d(g, x, y, W, H, b, c);
    g.restore();
    g.strokeStyle = 'rgba(255,179,90,0.8)'; g.lineWidth = 1;
    g.setLineDash([4, 3]);
    g.strokeRect(x + 2, y - 20, W - 4, H + 18);
    g.setLineDash([]);
    return;
  }
  if (alpha < 1) { g.save(); g.globalAlpha = alpha; d(g, x, y, W, H, b, c); g.restore(); }
  else d(g, x, y, W, H, b, c);
}

/** Ghost preview for placement. */
export function drawGhost(g: G, type: Building['type'], tx: number, ty: number, ok: boolean, c: DrawCtx) {
  const def = BUILDINGS[type];
  const x = tx * TILE, y = ty * TILE, W = def.w * TILE, H = def.h * TILE;
  g.fillStyle = ok ? 'rgba(127,243,255,0.12)' : 'rgba(255,90,70,0.16)';
  g.fillRect(x, y, W, H);
  g.strokeStyle = ok ? 'rgba(127,243,255,0.85)' : 'rgba(255,110,90,0.9)';
  g.lineWidth = 1.5;
  g.strokeRect(x + 0.5, y + 0.5, W - 1, H - 1);
  // corner ticks
  g.lineWidth = 3;
  for (const [cx, cy, dx, dy] of [[x, y, 1, 1], [x + W, y, -1, 1], [x, y + H, 1, -1], [x + W, y + H, -1, -1]] as const) {
    g.beginPath(); g.moveTo(cx, cy + dy * 8); g.lineTo(cx, cy); g.lineTo(cx + dx * 8, cy); g.stroke();
  }
  const fake: Building = { id: -1, type, tx, ty, tier: 1, buffer: 0, build: 1, enabled: true, progress: 0, status: 'Idle' };
  g.save(); g.globalAlpha = 0.55;
  DRAWERS[type](g, x, y, W, H, fake, c);
  g.restore();
}

/** Small icon rendering for UI (build bar). */
export function renderIcon(type: Building['type'], size = 56): HTMLCanvasElement {
  const def = BUILDINGS[type];
  const c = document.createElement('canvas');
  c.width = size * 2; c.height = size * 2;
  const g = c.getContext('2d')!;
  const W = def.w * TILE, H = def.h * TILE;
  const span = Math.max(W, H + 40);
  const k = (size * 2) / span * 0.95;
  g.scale(k, k);
  g.translate((span - W) / 2, (span - H) / 2 + 30);
  const fake: Building = { id: -1, type, tx: 0, ty: 0, tier: 1, buffer: 0, build: 1, enabled: true, progress: 0.6, status: 'Operating' };
  const dc: DrawCtx = { t: 1.3, sx: 0.4, sy: 0.25, sun: 1, energyFrac: 0.7, state: { clock: 180, flags: {} } as unknown as GameState };
  DRAWERS[type](g, 0, 0, W, H, fake, dc);
  return c;
}
