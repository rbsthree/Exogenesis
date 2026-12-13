import type { Player } from '../world/player';
import type { Companion, Hauler } from '../world/drones';
import { PAL } from './palette';

type G = CanvasRenderingContext2D;

export function drawPlayer(g: G, p: Player, t: number, sx: number, sy: number, sun: number) {
  const x = p.x, y = p.y;
  const step = p.moving ? Math.sin(p.walk * 2) : 0;
  const bob = p.moving ? Math.abs(Math.cos(p.walk * 2)) * 1.5 : Math.sin(t * 2) * 0.4;
  // shadow follows sun
  g.fillStyle = `rgba(6,4,16,${0.25 + 0.2 * sun})`;
  g.beginPath(); g.ellipse(x + sx * 10, y + 1 + sy * 6, 8 + Math.abs(sx) * 6, 3.5, 0, 0, 7); g.fill();
  if (p.dashT > 0) {
    g.fillStyle = 'rgba(180,140,255,0.3)';
    g.beginPath(); g.ellipse(x - p.vx * 0.04, y - 12 - p.vy * 0.04, 8, 13, 0, 0, 7); g.fill();
  }
  const by = y - bob;
  const side = p.dir === 'side';
  const f = p.facing;
  // legs
  g.fillStyle = '#3b4250';
  if (side) {
    g.fillRect(x - 3 + step * 3, by - 9, 3.5, 9);
    g.fillRect(x - 1 - step * 3, by - 9, 3.5, 9);
  } else {
    g.fillRect(x - 4.5, by - 9 + Math.max(0, step) * 1.5, 3.5, 9 - Math.max(0, step) * 1.5);
    g.fillRect(x + 1, by - 9 + Math.max(0, -step) * 1.5, 3.5, 9 - Math.max(0, -step) * 1.5);
  }
  g.fillStyle = '#20242c';
  g.fillRect(x - 5 + (side ? step * 3 : 0), by - 1.5, 4.5, 2);
  g.fillRect(x + 0.5 - (side ? step * 3 : 0), by - 1.5, 4.5, 2);
  // backpack (visible when facing up or side)
  if (p.dir !== 'down') {
    g.fillStyle = '#5c6270';
    g.fillRect(x - 5 - (side ? f * 4 : 0), by - 21, 10, 11);
    g.fillStyle = `rgba(127,243,255,${0.6 + 0.4 * Math.sin(t * 3)})`;
    g.fillRect(x - 1 - (side ? f * 4 : 0), by - 19, 2, 6);
  }
  // torso suit
  const tg = g.createLinearGradient(x - 6, 0, x + 6, 0);
  tg.addColorStop(0, '#a9a59c'); tg.addColorStop(0.45, '#ebe7de'); tg.addColorStop(1, '#8f8b84');
  g.fillStyle = tg;
  g.beginPath(); g.roundRect(x - 6, by - 21, 12, 13, 3); g.fill();
  g.fillStyle = PAL.amber;
  g.fillRect(x - 6, by - 13, 12, 1.6);
  // arms
  g.fillStyle = '#cfcbc2';
  const sw = p.moving ? step * 2.5 : 0;
  if (side) g.fillRect(x - 1.5 - sw, by - 20, 3, 9);
  else { g.fillRect(x - 8, by - 20 + sw, 2.5, 8); g.fillRect(x + 5.5, by - 20 - sw, 2.5, 8); }
  // helmet
  const hg = g.createRadialGradient(x - 2, by - 28, 1, x, by - 26, 8);
  hg.addColorStop(0, '#ffffff'); hg.addColorStop(0.7, '#d7d3ca'); hg.addColorStop(1, '#8c887f');
  g.fillStyle = hg;
  g.beginPath(); g.arc(x, by - 26, 6.5, 0, 7); g.fill();
  // visor
  if (p.dir !== 'up') {
    const vx = side ? x + f * 2.5 : x;
    const vg = g.createLinearGradient(vx - 4, by - 29, vx + 4, by - 24);
    vg.addColorStop(0, '#1b4c5a'); vg.addColorStop(0.5, '#7ff3ff'); vg.addColorStop(1, '#14303c');
    g.fillStyle = vg;
    g.beginPath(); g.roundRect(vx - (side ? 3 : 4.5), by - 29, side ? 6 : 9, 5, 2); g.fill();
  }
  // helmet lamp
  g.fillStyle = 'rgba(255,240,200,0.95)';
  g.fillRect(x + (side ? f * 5 : 4), by - 31, 1.6, 1.6);
}

export function drawCompanion(g: G, c: Companion, t: number) {
  const x = c.x, y = c.y;
  g.fillStyle = 'rgba(6,4,16,0.22)';
  g.beginPath(); g.ellipse(x, y + 24, 6, 2.5, 0, 0, 7); g.fill();
  g.fillStyle = '#c9c5bc';
  g.beginPath(); g.ellipse(x, y, 6, 4, 0, 0, 7); g.fill();
  g.fillStyle = '#7b8090';
  g.fillRect(x - 9, y - 1, 18, 2);
  // rotors
  const r = (t * 40) % 6.28;
  g.strokeStyle = 'rgba(220,220,230,0.5)'; g.lineWidth = 1;
  for (const ox of [-9, 9]) { g.beginPath(); g.ellipse(x + ox, y - 2, 4, 1.2, r, 0, 7); g.stroke(); }
  g.fillStyle = PAL.cyan;
  g.beginPath(); g.arc(x, y + 1, 1.6, 0, 7); g.fill();
}

export function drawHauler(g: G, d: Hauler, t: number) {
  const x = d.x, y = d.y - d.z - Math.sin(d.bob) * 1.5;
  g.fillStyle = 'rgba(6,4,16,0.2)';
  g.beginPath(); g.ellipse(d.x, d.y + 2, 5, 2, 0, 0, 7); g.fill();
  g.save(); g.translate(x, y);
  g.fillStyle = '#9aa1ae';
  g.beginPath(); g.roundRect(-5, -3, 10, 6, 2); g.fill();
  g.fillStyle = '#5b616e'; g.fillRect(-7, -1, 14, 1.5);
  if (d.load > 0) {
    g.fillStyle = d.res === 'ore' ? PAL.ore : PAL.crystal;
    g.fillRect(-3, 3, 6, 3);
  }
  g.fillStyle = d.state === 'idle' ? 'rgba(255,179,90,0.9)' : 'rgba(127,243,255,0.95)';
  g.beginPath(); g.arc(0, 0, 1.2, 0, 7); g.fill();
  const r = (t * 50) % 6.28;
  g.strokeStyle = 'rgba(220,220,230,0.45)'; g.lineWidth = 0.8;
  for (const ox of [-7, 7]) { g.beginPath(); g.ellipse(ox, -2, 3, 1, r, 0, 7); g.stroke(); }
  g.restore();
}
