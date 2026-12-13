import type { Slot } from '../data/ship';
import { PAL } from './palette';

type G = CanvasRenderingContext2D;
export type Mods = Partial<Record<Slot, string>>;

export interface ShipDrawOpts {
  t: number;
  /** 0..1 engine output (flame). */
  throttle: number;
  /** 0 = legs folded, 1 = deployed. */
  legs: number;
  /** Heat glow from atmospheric entry, 0..1. */
  heat?: number;
}

/**
 * The ship in the game's oblique view: an upright lander standing on (cx, base).
 * Every installed module changes the silhouette, so upgrades are visible on the pad and in flight.
 */
export function drawShip2D(g: G, cx: number, base: number, m: Mods, o: ShipDrawOpts) {
  const H = 64; // fuselage height
  const bodyBase = base - 10 - o.legs * 4;
  const top = bodyBase - H;
  const ion = m.engine === 'ion';

  // ---- exhaust (behind everything, below the bell)
  if (o.throttle > 0.02 && m.engine) {
    const len = (26 + 60 * o.throttle) * (0.9 + 0.1 * Math.sin(o.t * 40));
    g.save();
    g.globalCompositeOperation = 'lighter';
    const fl = g.createLinearGradient(0, bodyBase, 0, bodyBase + len);
    if (ion) { fl.addColorStop(0, 'rgba(230,210,255,0.95)'); fl.addColorStop(0.3, 'rgba(170,130,255,0.7)'); fl.addColorStop(1, 'rgba(120,80,255,0)'); }
    else { fl.addColorStop(0, 'rgba(255,250,220,1)'); fl.addColorStop(0.25, 'rgba(255,190,90,0.85)'); fl.addColorStop(1, 'rgba(255,90,40,0)'); }
    g.fillStyle = fl;
    g.beginPath();
    g.moveTo(cx - 7, bodyBase + 4);
    g.quadraticCurveTo(cx - 9 - o.throttle * 4, bodyBase + len * 0.5, cx, bodyBase + len);
    g.quadraticCurveTo(cx + 9 + o.throttle * 4, bodyBase + len * 0.5, cx + 7, bodyBase + 4);
    g.fill();
    const core = g.createRadialGradient(cx, bodyBase + 6, 0, cx, bodyBase + 6, 16 + o.throttle * 10);
    core.addColorStop(0, ion ? 'rgba(220,200,255,0.9)' : 'rgba(255,240,200,0.9)'); core.addColorStop(1, 'rgba(255,160,80,0)');
    g.fillStyle = core; g.fillRect(cx - 30, bodyBase - 20, 60, 60);
    g.restore();
  }

  // ---- landing legs (three: left, right, front)
  if (m.frame) {
    const spread = 8 + o.legs * 16, drop = o.legs * 12;
    g.strokeStyle = PAL.steelLight; g.lineWidth = 2.2; g.lineCap = 'round';
    for (const s of [-1, 1]) {
      g.beginPath(); g.moveTo(cx + s * 9, bodyBase - 14); g.lineTo(cx + s * spread, bodyBase + drop - 6); g.stroke();
      g.fillStyle = PAL.steel; g.fillRect(cx + s * spread - 4, bodyBase + drop - 7, 8, 2.5);
    }
    if (o.legs > 0.5) { g.beginPath(); g.moveTo(cx, bodyBase - 8); g.lineTo(cx, bodyBase + drop - 2); g.stroke(); g.fillStyle = PAL.steel; g.fillRect(cx - 4, bodyBase + drop - 3, 8, 2.5); }
  }

  // ---- engine bell
  if (m.engine) {
    if (ion) {
      g.fillStyle = '#2b2838';
      g.beginPath(); g.ellipse(cx, bodyBase + 2, 10, 4.5, 0, 0, 7); g.fill();
      g.strokeStyle = `rgba(190,160,255,${0.5 + o.throttle * 0.5})`; g.lineWidth = 1.5;
      for (const r of [9, 6]) { g.beginPath(); g.ellipse(cx, bodyBase + 2, r, r * 0.42, 0, 0, 7); g.stroke(); }
      g.fillStyle = '#4a4560'; g.fillRect(cx - 9, bodyBase - 6, 18, 6);
      g.fillStyle = 'rgba(190,160,255,0.8)'; for (let i = 0; i < 3; i++) g.fillRect(cx - 8 + i * 6.5, bodyBase - 5, 3, 4);
    } else {
      const bell = g.createLinearGradient(cx - 9, 0, cx + 9, 0);
      bell.addColorStop(0, '#2a2420'); bell.addColorStop(0.4, '#6b5a4c'); bell.addColorStop(1, '#2a2420');
      g.fillStyle = bell;
      g.beginPath(); g.moveTo(cx - 5, bodyBase - 6); g.lineTo(cx + 5, bodyBase - 6); g.lineTo(cx + 9, bodyBase + 4); g.lineTo(cx - 9, bodyBase + 4); g.closePath(); g.fill();
      g.fillStyle = o.throttle > 0.05 ? 'rgba(255,200,120,0.95)' : '#1a1512';
      g.beginPath(); g.ellipse(cx, bodyBase + 4, 9, 3, 0, 0, 7); g.fill();
    }
  }

  // ---- side tanks (behind fuselage edges)
  if (m.tank === 'tankL') {
    for (const s of [-1, 1]) cyl(g, cx + s * 15, bodyBase - 6, 5.5, 44, '#d8d2c6', '#8d877b', '#ece8de');
    g.fillStyle = PAL.amber; for (const s of [-1, 1]) g.fillRect(cx + s * 15 - 5.5, bodyBase - 34, 11, 2);
  } else if (m.tank === 'tankS') {
    for (const s of [-1, 1]) {
      const gr = g.createRadialGradient(cx + s * 13 - 2, bodyBase - 22, 1, cx + s * 13, bodyBase - 20, 8);
      gr.addColorStop(0, '#f4f0e8'); gr.addColorStop(1, '#8d877b');
      g.fillStyle = gr; g.beginPath(); g.arc(cx + s * 13, bodyBase - 20, 7, 0, 7); g.fill();
    }
  }

  // ---- cargo pod (slung low on the right)
  if (m.cargo) {
    g.fillStyle = '#5d5a54'; g.fillRect(cx + 7, bodyBase - 30, 20, 20);
    g.fillStyle = '#7d796f'; g.fillRect(cx + 7, bodyBase - 34, 20, 5);
    g.fillStyle = PAL.amber; g.fillRect(cx + 9, bodyBase - 26, 16, 1.5); g.fillRect(cx + 9, bodyBase - 18, 16, 1.5);
    g.fillStyle = '#ff6a50'; g.beginPath(); g.arc(cx + 24, bodyBase - 13, 1.6, 0, 7); g.fill();
  }

  // ---- fuselage
  if (m.frame) {
    const hg = g.createLinearGradient(cx - 10, 0, cx + 10, 0);
    hg.addColorStop(0, '#8a857b'); hg.addColorStop(0.35, '#f3efe6'); hg.addColorStop(0.7, PAL.hull); hg.addColorStop(1, '#7a756c');
    g.fillStyle = hg;
    g.beginPath();
    g.moveTo(cx - 10, bodyBase - 4);
    g.lineTo(cx - 10, top + 20);
    g.quadraticCurveTo(cx - 10, top, cx, top - 4);
    g.quadraticCurveTo(cx + 10, top, cx + 10, top + 20);
    g.lineTo(cx + 10, bodyBase - 4);
    g.closePath(); g.fill();
    // panel lines + stripe
    g.strokeStyle = 'rgba(60,56,52,0.4)'; g.lineWidth = 0.8;
    for (const yy of [top + 26, top + 42, bodyBase - 14]) { g.beginPath(); g.moveTo(cx - 10, yy); g.lineTo(cx + 10, yy); g.stroke(); }
    g.fillStyle = PAL.amber; g.fillRect(cx - 10, top + 30, 20, 3);
    // cockpit band
    const cw = g.createLinearGradient(0, top + 9, 0, top + 18);
    cw.addColorStop(0, '#bff8ff'); cw.addColorStop(1, '#2f8f9e');
    g.fillStyle = cw;
    g.beginPath(); g.moveTo(cx - 8, top + 12); g.quadraticCurveTo(cx, top + 6, cx + 8, top + 12); g.lineTo(cx + 8, top + 18); g.quadraticCurveTo(cx, top + 14, cx - 8, top + 18); g.closePath(); g.fill();
    // registry glyph
    g.fillStyle = 'rgba(40,36,32,0.7)'; g.font = '600 5px "Chakra Petch", sans-serif'; g.textAlign = 'center';
    g.fillText('EX-1', cx, top + 40);
  } else {
    // bare assembly cradle: just the spine
    g.strokeStyle = 'rgba(180,176,166,0.8)'; g.lineWidth = 2;
    g.strokeRect(cx - 8, top + 10, 16, H - 14);
  }

  // ---- heat shield nose cap
  if (m.shield) {
    g.fillStyle = '#26232c';
    g.beginPath(); g.moveTo(cx - 10.5, top + 8); g.quadraticCurveTo(cx - 10, top - 1, cx, top - 5); g.quadraticCurveTo(cx + 10, top - 1, cx + 10.5, top + 8); g.quadraticCurveTo(cx, top + 4, cx - 10.5, top + 8); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 0.6;
    for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(cx + i * 3.5, top - 3 + Math.abs(i)); g.lineTo(cx + i * 4, top + 6); g.stroke(); }
  }
  // ---- scanner dish (left)
  if (m.scanner) {
    g.strokeStyle = PAL.steelLight; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(cx - 10, top + 24); g.lineTo(cx - 19, top + 16); g.stroke();
    g.fillStyle = '#d8d4cc';
    g.beginPath(); g.ellipse(cx - 21, top + 14, 6, 3, -0.6 + Math.sin(o.t * 0.7) * 0.25, 0, 7); g.fill();
    g.fillStyle = `rgba(182,164,255,${0.5 + 0.5 * Math.sin(o.t * 3)})`; g.beginPath(); g.arc(cx - 21, top + 14, 1.4, 0, 7); g.fill();
  }
  // ---- avionics fins + beacon
  if (m.avionics) {
    g.fillStyle = '#9a958b';
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(cx + s * 10, top + 34); g.lineTo(cx + s * 17, top + 46); g.lineTo(cx + s * 10, top + 46); g.closePath(); g.fill(); }
    g.fillStyle = Math.sin(o.t * 4) > 0.4 ? '#7ff3ff' : '#2f6f78';
    g.beginPath(); g.arc(cx, top - 4, 1.8, 0, 7); g.fill();
  }

  // ---- entry heat
  if (o.heat && o.heat > 0.01) {
    g.save(); g.globalCompositeOperation = 'lighter';
    const hgw = g.createRadialGradient(cx, top, 2, cx, top + 10, 40);
    hgw.addColorStop(0, `rgba(255,220,160,${o.heat})`); hgw.addColorStop(0.5, `rgba(255,110,50,${o.heat * 0.6})`); hgw.addColorStop(1, 'rgba(255,60,20,0)');
    g.fillStyle = hgw; g.fillRect(cx - 50, top - 40, 100, 100);
    g.restore();
  }
}

function cyl(g: G, cx: number, base: number, r: number, h: number, light: string, dark: string, topc: string) {
  const gr = g.createLinearGradient(cx - r, 0, cx + r, 0);
  gr.addColorStop(0, dark); gr.addColorStop(0.4, light); gr.addColorStop(1, dark);
  g.fillStyle = gr;
  g.beginPath(); g.ellipse(cx, base, r, r * 0.45, 0, 0, Math.PI); g.lineTo(cx - r, base - h); g.ellipse(cx, base - h, r, r * 0.45, 0, Math.PI, 0, true); g.closePath(); g.fill();
  g.fillStyle = topc; g.beginPath(); g.ellipse(cx, base - h, r, r * 0.45, 0, 0, 7); g.fill();
}

/** Ground shadow of the ship; spreads and fades with altitude (px). */
export function drawShipShadow(g: G, cx: number, base: number, altPx: number, sx: number, sy: number, sun: number) {
  const k = 1 + altPx / 120;
  const a = Math.max(0, 0.35 * (0.4 + 0.6 * sun) / k);
  g.fillStyle = `rgba(6,4,16,${a})`;
  g.beginPath(); g.ellipse(cx + sx * 30, base + sy * 10, 22 * k, 9 * k, 0, 0, 7); g.fill();
}
