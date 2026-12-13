import type { Game } from '../game';
import { clamp, damp, smoothstep } from '../core/math';
import { Rng } from '../core/rng';
import { type Building, TILE } from '../core/state';
import { BUILDINGS } from '../data/buildings';
import { energyCap, sunLevel, tierDef } from '../sim/economy';
import { centerOf } from '../world/world';
import { type Prop, type ResourceNode, Terrain, WORLD_H, WORLD_W } from '../world/worldgen';
import { drawCompanion, drawHauler, drawPlayer } from './actors';
import { drawBuilding, drawGhost, type DrawCtx } from './buildings';
import { CHUNK, GroundCache } from './ground';
import { type Light, Lighting } from './lighting';
import { drawNode, drawProp, GLOW } from './sprites';

interface Spore { x: number; y: number; z: number; vx: number; vy: number; ph: number; c: number }
interface Drawable { y: number; draw: () => void }

export class Renderer {
  g: CanvasRenderingContext2D;
  w = 0; h = 0; dpr = 1;
  ground!: GroundCache;
  lighting = new Lighting();
  spores: Spore[] = [];
  conduits: [number, number, number, number][] = [];
  minimapBase: HTMLCanvasElement | null = null;
  pulses: { x: number; y: number; t: number }[] = [];
  private props: Prop[] = [];
  private shakeX = 0; private shakeY = 0;

  constructor(private game: Game, private canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d', { alpha: false })!;
    window.addEventListener('resize', () => this.resize());
    this.resize();
    const rng = new Rng(5);
    for (let i = 0; i < 90; i++) this.spores.push({ x: rng.range(-800, 800), y: rng.range(-500, 500), z: rng.range(4, 60), vx: rng.range(-6, 6), vy: rng.range(-4, 2), ph: rng.range(0, 6), c: rng.int(0, 2) });
  }

  resize() {
    const q = this.game.settings.quality;
    this.dpr = q === 'low' ? 1 : Math.min(2, window.devicePixelRatio || 1);
    this.w = window.innerWidth; this.h = window.innerHeight;
    this.canvas.width = Math.floor(this.w * this.dpr);
    this.canvas.height = Math.floor(this.h * this.dpr);
    this.canvas.style.width = this.w + 'px';
    this.canvas.style.height = this.h + 'px';
    this.lighting.scale = q === 'low' ? 0.35 : 0.5;
    this.lighting.resize(this.w, this.h);
  }

  onWorldChanged() {
    const world = this.game.world;
    this.ground = new GroundCache(world.data.seed, (tx, ty) => world.terrainAt(tx, ty), world.data.clearings, 56);
    this.buildMinimapBase();
    this.onBuildingsChanged();
  }

  /** Power conduits: each building links to its nearest earlier neighbour (a growing spanning tree). */
  onBuildingsChanged() {
    const bs = this.game.s.buildings.filter((b) => b.type !== 'excavator' || true);
    this.conduits = [];
    const placed: Building[] = [];
    for (const b of [...bs].sort((a, c) => a.id - c.id)) {
      if (placed.length) {
        const c = centerOf(b);
        let best = placed[0], bd = Infinity;
        for (const p of placed) { const pc = centerOf(p); const d = Math.hypot(pc.x - c.x, pc.y - c.y); if (d < bd) { bd = d; best = p; } }
        const pc = centerOf(best);
        if (bd < 700) this.conduits.push([pc.x, pc.y + 8, c.x, c.y + 8]);
      }
      placed.push(b);
    }
  }

  buildMinimapBase() {
    const world = this.game.world;
    const c = document.createElement('canvas');
    c.width = WORLD_W; c.height = WORLD_H;
    const g = c.getContext('2d')!;
    const img = g.createImageData(WORLD_W, WORLD_H);
    for (let i = 0; i < WORLD_W * WORLD_H; i++) {
      const t = world.data.terrain[i], m = world.data.moisture[i], h = world.data.height[i];
      let col: number[];
      if (t === Terrain.Pool) col = [30, 110, 120];
      else if (t === Terrain.Rock) col = [70, 66, 92];
      else if (t === Terrain.Cliff) col = [12, 10, 20];
      else col = m > 0.45 ? [40, 78, 74] : [84, 80, 108];
      const k = 0.85 + h * 0.3;
      img.data[i * 4] = col[0] * k; img.data[i * 4 + 1] = col[1] * k; img.data[i * 4 + 2] = col[2] * k; img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    this.minimapBase = c;
  }

  pulse(x: number, y: number) { this.pulses.push({ x, y, t: 0 }); }

  toScreen = (x: number, y: number): [number, number] => {
    const cam = this.game.cam;
    return [(x - cam.x) * cam.zoom + this.w / 2 + this.shakeX, (y - cam.y) * cam.zoom + this.h / 2 + this.shakeY];
  };

  toWorld(sx: number, sy: number): [number, number] {
    const cam = this.game.cam;
    return [(sx - this.w / 2) / cam.zoom + cam.x, (sy - this.h / 2) / cam.zoom + cam.y];
  }

  render(dt: number) {
    const game = this.game, s = game.s, g = this.g, cam = game.cam;
    const t = game.time;
    // camera
    if (game.mode === 'play') {
      const look = game.buildType ? 0 : 1;
      cam.x = damp(cam.x, game.player.x + game.player.vx * 0.25 * look, game.settings.cameraSmooth, dt);
      cam.y = damp(cam.y, game.player.y - 16 + game.player.vy * 0.2 * look, game.settings.cameraSmooth, dt);
      cam.zoom = damp(cam.zoom, cam.target, 8, dt);
    }
    const viewW = this.w / cam.zoom, viewH = this.h / cam.zoom;
    cam.x = clamp(cam.x, viewW / 2, WORLD_W * TILE - viewW / 2);
    cam.y = clamp(cam.y, viewH / 2, WORLD_H * TILE - viewH / 2);
    cam.shake = Math.max(0, cam.shake - dt * 10);
    this.shakeX = (Math.random() - 0.5) * cam.shake; this.shakeY = (Math.random() - 0.5) * cam.shake;

    const sun = sunLevel(s.clock);
    const dark = game.rebirth ? Math.max(0, (1 - sun) * 0.68) : (1 - sun) * 0.68;
    // shadow direction from sun position across the sky
    const dayT = (s.clock % 360) / 360;
    const sa = (dayT - 0.5) * Math.PI;
    const sxDir = -Math.sin(sa) * 0.9, syDir = 0.35 + (1 - sun) * 0.2;

    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = '#07060d';
    g.fillRect(0, 0, this.w, this.h);
    g.save();
    g.translate(this.w / 2 + this.shakeX, this.h / 2 + this.shakeY);
    g.scale(cam.zoom, cam.zoom);
    g.translate(-cam.x, -cam.y);

    const x0 = cam.x - viewW / 2 - 64, y0 = cam.y - viewH / 2 - 64, x1 = cam.x + viewW / 2 + 64, y1 = cam.y + viewH / 2 + 140;

    // ground chunks
    const c0x = Math.max(0, Math.floor(x0 / CHUNK)), c1x = Math.min(Math.ceil((WORLD_W * TILE) / CHUNK) - 1, Math.floor(x1 / CHUNK));
    const c0y = Math.max(0, Math.floor(y0 / CHUNK)), c1y = Math.min(Math.ceil((WORLD_H * TILE) / CHUNK) - 1, Math.floor(y1 / CHUNK));
    for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) g.drawImage(this.ground.get(cx, cy), cx * CHUNK, cy * CHUNK, CHUNK + 0.5, CHUNK + 0.5);

    this.drawWater(g, x0, y0, x1, y1, t);
    this.drawRelicSite(g, t);

    // conduits
    g.lineCap = 'round';
    for (const [ax, ay, bx, by] of this.conduits) {
      if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(ay, by) < y0 || Math.min(ay, by) > y1) continue;
      g.strokeStyle = 'rgba(16,14,22,0.55)'; g.lineWidth = 4;
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
      g.strokeStyle = 'rgba(96,100,116,0.9)'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
      const len = Math.hypot(bx - ax, by - ay);
      const n = Math.max(1, Math.floor(len / 70));
      for (let i = 0; i < n; i++) {
        const k = ((t * 0.35 + i / n) % 1);
        g.fillStyle = 'rgba(127,243,255,0.85)';
        g.fillRect(ax + (bx - ax) * k - 1.5, ay + (by - ay) * k - 1.5, 3, 3);
      }
    }

    const dc: DrawCtx = { t, sx: sxDir, sy: syDir, sun, energyFrac: s.energy / Math.max(1, energyCap(s)), state: s };
    const items: Drawable[] = [];
    const rfx = game.rebirth;
    // nodes
    for (const n of game.world.data.nodes) {
      if (n.kind === 'relic') continue;
      const nx = n.tx * TILE, ny = n.ty * TILE;
      if (nx > x1 || nx + 64 < x0 || ny > y1 || ny + 64 < y0) continue;
      const covered = game.world.nodeOccupied(n);
      items.push({ y: ny + 44, draw: () => drawNode(g, n, t, covered) });
    }
    // props
    const wind = 0.6 + 0.4 * Math.sin(t * 0.21);
    game.world.propsIn(x0, y0, x1, y1, this.props, s);
    for (const p of this.props) items.push({ y: p.y, draw: () => drawProp(g, p, t, wind) });
    // buildings
    for (const b of s.buildings) {
      const def = BUILDINGS[b.type];
      const bx = b.tx * TILE, by = b.ty * TILE;
      if (bx > x1 + 60 || bx + def.w * TILE < x0 - 60 || by > y1 + 60 || by + def.h * TILE < y0 - 100) continue;
      if (rfx && rfx.isDissolved(b)) continue;
      items.push({ y: (b.ty + def.h) * TILE - 4, draw: () => {
        drawBuilding(g, b, dc);
        if (game.inspectId === b.id) this.selection(g, b, t);
      } });
    }
    if (game.mode !== 'rebirth' && game.mode !== 'lattice') items.push({ y: game.player.y, draw: () => drawPlayer(g, game.player, t, sxDir, syDir, sun) });
    items.sort((a, b) => a.y - b.y);
    for (const it of items) it.draw();

    // interaction highlight
    if (game.mode === 'play' && game.near && !game.buildType) this.highlight(g, game.near.x, game.near.y, t);

    // mining beam & scan beam
    const comp = game.companion;
    if (game.mining.active && game.near) this.beam(g, comp.x, comp.y, game.near.x, game.near.y - 8, '#ffcf9a', t);
    if (game.scan.t > 0 && game.scan.target) {
      const tg = game.scan.target;
      const k = 1 - game.scan.t / 1.1;
      this.beam(g, comp.x, comp.y, tg.x, tg.y, '#c4b6ff', t);
      g.strokeStyle = `rgba(196,182,255,${0.8 * (1 - k)})`; g.lineWidth = 2;
      g.beginPath(); g.ellipse(tg.x, tg.y + 6, 10 + k * 30, (10 + k * 30) * 0.45, 0, 0, 7); g.stroke();
    }
    for (const b of s.buildings) if (b.build < 1 && !rfx) {
      const c = centerOf(b);
      this.beam(g, comp.x, comp.y, c.x + Math.sin(t * 9) * 16, c.y - 10 + Math.cos(t * 7) * 10, '#ffd08a', t);
    }

    // particles (world)
    this.drawParticles(g, x0, y0, x1, y1);

    // air layer
    for (const d of game.swarm.drones) drawHauler(g, d, t);
    if (game.mode === 'play') drawCompanion(g, comp, t);

    // placement ghost
    if (game.buildType && game.mode === 'play') drawGhost(g, game.buildType, game.ghost.tx, game.ghost.ty, !game.ghost.err, dc);

    // scan pulses (deep resonance)
    for (const p of this.pulses) {
      p.t += dt;
      const r = p.t * 900;
      g.strokeStyle = `rgba(242,207,122,${Math.max(0, 0.8 - p.t * 0.35)})`; g.lineWidth = 3 / cam.zoom + 2;
      g.beginPath(); g.ellipse(p.x, p.y, r, r * 0.55, 0, 0, 7); g.stroke();
    }
    this.pulses = this.pulses.filter((p) => p.t < 2.5);

    // cloud shadows
    if (sun > 0.05 && game.settings.quality === 'high') {
      for (let i = 0; i < 5; i++) {
        const cx = ((t * 14 + i * 1300) % (WORLD_W * TILE + 1200)) - 600;
        const cy = (i * 977) % (WORLD_H * TILE);
        if (cx < x0 - 600 || cx > x1 + 600 || cy < y0 - 400 || cy > y1 + 400) continue;
        const gr = g.createRadialGradient(cx, cy, 20, cx, cy, 520);
        gr.addColorStop(0, `rgba(10,8,24,${0.16 * sun})`); gr.addColorStop(1, 'rgba(10,8,24,0)');
        g.fillStyle = gr;
        g.save(); g.translate(cx, cy); g.scale(1.6, 0.8); g.translate(-cx, -cy);
        g.fillRect(cx - 520, cy - 520, 1040, 1040);
        g.restore();
      }
    }

    // rebirth world-space effects
    if (rfx) rfx.drawWorld(g);
    g.restore();

    // ---------- screen space ----------
    const lights = this.collectLights(x0, y0, x1, y1, dark, t);
    const tint: [number, number, number] = [10, 10, 34];
    this.lighting.render(g, lights, dark, tint, this.toScreen, cam.zoom, this.w, this.h);
    this.drawSpores(g, dt, t, dark);
    this.grade(g, sun, dayT);
    if (rfx) rfx.drawScreen(g, this.w, this.h);
    game.audio.night = 1 - sun;
  }

  private drawWater(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, t: number) {
    const world = this.game.world;
    const tx0 = Math.max(0, Math.floor(x0 / TILE)), tx1 = Math.min(WORLD_W - 1, Math.floor(x1 / TILE));
    const ty0 = Math.max(0, Math.floor(y0 / TILE)), ty1 = Math.min(WORLD_H - 1, Math.floor(y1 / TILE));
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      if (world.data.terrain[ty * WORLD_W + tx] !== Terrain.Pool) continue;
      const h = (tx * 73856093) ^ (ty * 19349663);
      const ph = (h & 255) / 40;
      const a = 0.5 + 0.5 * Math.sin(t * 1.4 + ph);
      if (a > 0.75) {
        g.fillStyle = `rgba(160,255,245,${(a - 0.75) * 1.4})`;
        g.fillRect(tx * TILE + ((h >> 8) & 31), ty * TILE + ((h >> 13) & 31), 5, 1.2);
      }
      if (((h >> 4) & 7) === 0) {
        // slow caustic ring
        const k = (t * 0.25 + ph) % 1;
        g.strokeStyle = `rgba(140,240,230,${0.25 * (1 - k)})`; g.lineWidth = 1;
        g.beginPath(); g.ellipse(tx * TILE + 16, ty * TILE + 16, 3 + k * 14, (3 + k * 14) * 0.5, 0, 0, 7); g.stroke();
      }
    }
  }

  private drawRelicSite(g: CanvasRenderingContext2D, t: number) {
    const s = this.game.s;
    const n = this.game.world.data.relic;
    const cx = (n.tx + 1.5) * TILE, cy = (n.ty + 1.5) * TILE;
    // faint distortion always (a hint)
    const a = s.flags.relicKnown ? 1 : 0.25;
    g.save();
    g.strokeStyle = `rgba(242,207,122,${0.25 * a + 0.1 * Math.sin(t * 1.3)})`;
    g.lineWidth = 1.5;
    for (let i = 0; i < 3; i++) {
      const r = 22 + i * 14 + Math.sin(t * 0.8 + i) * 2;
      g.beginPath(); g.ellipse(cx, cy, r, r * 0.5, 0, 0, 7); g.stroke();
    }
    if (s.flags.relicKnown) {
      // glyph spokes
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2 + t * 0.1;
        g.strokeStyle = `rgba(242,207,122,${0.35 + 0.25 * Math.sin(t * 2 + i)})`;
        g.beginPath(); g.moveTo(cx + Math.cos(ang) * 30, cy + Math.sin(ang) * 15); g.lineTo(cx + Math.cos(ang) * 50, cy + Math.sin(ang) * 25); g.stroke();
      }
      if (!s.buildings.some((b) => b.type === 'excavator')) {
        // beacon pillar
        const gr = g.createLinearGradient(0, cy - 260, 0, cy);
        gr.addColorStop(0, 'rgba(242,207,122,0)'); gr.addColorStop(1, `rgba(242,207,122,${0.35 + 0.15 * Math.sin(t * 2)})`);
        g.fillStyle = gr; g.fillRect(cx - 5, cy - 260, 10, 260);
      }
    }
    g.restore();
  }

  private selection(g: CanvasRenderingContext2D, b: Building, t: number) {
    const def = BUILDINGS[b.type];
    const x = b.tx * TILE, y = b.ty * TILE, W = def.w * TILE, H = def.h * TILE;
    const a = 0.6 + 0.3 * Math.sin(t * 4);
    g.strokeStyle = `rgba(127,243,255,${a})`; g.lineWidth = 1.5;
    const k = 10;
    for (const [cx, cy, dx, dy] of [[x, y, 1, 1], [x + W, y, -1, 1], [x, y + H, 1, -1], [x + W, y + H, -1, -1]] as const) {
      g.beginPath(); g.moveTo(cx, cy + dy * k); g.lineTo(cx, cy); g.lineTo(cx + dx * k, cy); g.stroke();
    }
  }

  private highlight(g: CanvasRenderingContext2D, x: number, y: number, t: number) {
    const r = 18 + Math.sin(t * 4) * 2;
    g.strokeStyle = 'rgba(255,240,210,0.55)'; g.lineWidth = 1.2;
    g.setLineDash([5, 5]); g.lineDashOffset = -t * 12;
    g.beginPath(); g.ellipse(x, y + 8, r * 1.4, r * 0.6, 0, 0, 7); g.stroke();
    g.setLineDash([]);
  }

  private beam(g: CanvasRenderingContext2D, ax: number, ay: number, bx: number, by: number, color: string, t: number) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.strokeStyle = color; g.globalAlpha = 0.35 + 0.25 * Math.sin(t * 30); g.lineWidth = 3;
    g.beginPath(); g.moveTo(ax, ay + 2); g.lineTo(bx, by); g.stroke();
    g.globalAlpha = 0.9; g.lineWidth = 1; g.strokeStyle = '#ffffff';
    g.beginPath(); g.moveTo(ax, ay + 2); g.lineTo(bx, by); g.stroke();
    const gr = g.createRadialGradient(bx, by, 0, bx, by, 10);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(bx - 10, by - 10, 20, 20);
    g.restore();
  }

  private drawParticles(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) {
    const L = this.game.fx.list;
    g.save();
    for (const p of L) {
      if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue;
      const a = Math.min(1, p.life / p.max * 1.5);
      if (p.kind === 3) {
        const k = 1 - p.life / p.max;
        g.strokeStyle = p.color; g.globalAlpha = a * 0.7; g.lineWidth = 2;
        g.beginPath(); g.ellipse(p.x, p.y, p.size * k, p.size * k * 0.45, 0, 0, 7); g.stroke();
      } else if (p.kind === 2) {
        g.globalAlpha = a * 0.35; g.fillStyle = p.color;
        const r = p.size * (1.5 - p.life / p.max);
        g.beginPath(); g.arc(p.x, p.y - p.z, r, 0, 7); g.fill();
      } else {
        g.globalAlpha = a;
        g.globalCompositeOperation = p.kind === 1 ? 'lighter' : 'source-over';
        g.fillStyle = p.color;
        g.fillRect(p.x - p.size / 2, p.y - p.z - p.size / 2, p.size, p.size);
        g.globalCompositeOperation = 'source-over';
      }
    }
    g.restore();
  }

  private collectLights(x0: number, y0: number, x1: number, y1: number, dark: number, t: number): Light[] {
    const game = this.game, s = game.s;
    const L: Light[] = [];
    if (game.mode === 'play') {
      L.push({ x: game.player.x, y: game.player.y - 10, r: 170, color: 'rgba(255,236,200,', i: 0.95 });
      L.push({ x: game.companion.x, y: game.companion.y, r: 50, color: 'rgba(127,243,255,', i: 0.6 });
    }
    for (const b of s.buildings) {
      const c = centerOf(b);
      if (c.x < x0 - 200 || c.x > x1 + 200 || c.y < y0 - 200 || c.y > y1 + 200) continue;
      if (game.rebirth?.isDissolved(b)) continue;
      const on = b.build >= 1 && b.enabled;
      switch (b.type) {
        case 'pod': L.push({ x: c.x - 10, y: c.y + 10, r: 150, color: 'rgba(255,190,120,', i: 0.9 }); break;
        case 'smelter': if (on) L.push({ x: c.x - 6, y: c.y + 6, r: 90 + b.tier * 20, color: b.tier === 3 ? 'rgba(200,170,255,' : 'rgba(255,150,70,', i: b.status === 'Operating' ? 1 : 0.3 }); break;
        case 'lab': if (on) L.push({ x: c.x, y: c.y, r: 80 + b.tier * 15, color: 'rgba(182,164,255,', i: 0.8 }); break;
        case 'reactor': L.push({ x: c.x, y: c.y - 20, r: 140 + b.progress * 120, color: 'rgba(200,170,255,', i: 0.6 + b.progress * 0.4 }); break;
        case 'excavator': L.push({ x: c.x, y: c.y, r: 110, color: 'rgba(242,207,122,', i: s.flags.artifactFound ? 1 : 0.5 }); break;
        case 'harvester': if (on) L.push({ x: c.x, y: c.y, r: 70, color: 'rgba(143,227,224,', i: 0.7 }); break;
        case 'dronebay': L.push({ x: c.x, y: c.y, r: 70, color: 'rgba(255,190,120,', i: 0.6 }); break;
        case 'rig': L.push({ x: c.x, y: c.y, r: 50 + b.tier * 15, color: b.tier === 3 ? 'rgba(127,243,255,' : 'rgba(255,190,120,', i: 0.5 }); break;
        case 'solar': if (b.tier === 3) L.push({ x: c.x, y: c.y - 30, r: 80, color: 'rgba(143,227,224,', i: 0.7 }); break;
        case 'battery': L.push({ x: c.x, y: c.y, r: 50, color: 'rgba(127,243,255,', i: 0.4 }); break;
      }
    }
    for (const n of game.world.data.nodes) {
      if (n.kind !== 'crystal') continue;
      const x = (n.tx + 1) * TILE, y = (n.ty + 1) * TILE;
      if (x < x0 - 100 || x > x1 + 100 || y < y0 - 100 || y > y1 + 100) continue;
      L.push({ x, y, r: n.rich > 1 ? 120 : 90, color: n.bloom ? 'rgba(200,160,255,' : 'rgba(120,240,235,', i: 0.75 + 0.1 * Math.sin(t * 2 + n.id) });
    }
    if (s.flags.relicKnown) {
      const n = game.world.data.relic;
      L.push({ x: (n.tx + 1.5) * TILE, y: (n.ty + 1.5) * TILE, r: 120, color: 'rgba(242,207,122,', i: 0.6 });
    }
    if (dark > 0.08) {
      for (const p of this.props) {
        const glow = GLOW[p.kind];
        if (glow) L.push({ x: p.x, y: p.y - 14, r: p.kind === 'spire' ? 60 : 38, color: glow[p.variant % 3], i: 0.55 * Math.min(1, dark * 2) });
        else if (p.kind === 'monolith' || p.kind === 'ruin') L.push({ x: p.x, y: p.y - 30, r: 60, color: p.kind === 'ruin' ? 'rgba(242,207,122,' : 'rgba(130,240,235,', i: 0.5 });
      }
    }
    return L;
  }

  private drawSpores(g: CanvasRenderingContext2D, dt: number, t: number, dark: number) {
    if (this.game.settings.quality === 'low') return;
    const cam = this.game.cam;
    const cols = ['160,255,230', '220,190,255', '255,230,170'];
    g.save();
    g.globalCompositeOperation = 'lighter';
    const halfW = this.w / 2 / cam.zoom + 40, halfH = this.h / 2 / cam.zoom + 40;
    for (const sp of this.spores) {
      sp.x += (sp.vx + Math.sin(t * 0.5 + sp.ph) * 8) * dt;
      sp.y += (sp.vy + Math.cos(t * 0.4 + sp.ph) * 5) * dt;
      // wrap around camera
      let rx = sp.x - cam.x, ry = sp.y - cam.y;
      if (rx < -halfW) sp.x += halfW * 2; else if (rx > halfW) sp.x -= halfW * 2;
      if (ry < -halfH) sp.y += halfH * 2; else if (ry > halfH) sp.y -= halfH * 2;
      rx = sp.x - cam.x; ry = sp.y - cam.y;
      const [x, y] = this.toScreen(sp.x, sp.y - sp.z);
      const tw = 0.5 + 0.5 * Math.sin(t * 2 + sp.ph * 3);
      const a = (0.22 + dark * 0.45) * tw;
      const r = (0.8 + sp.z / 60) * cam.zoom;
      g.fillStyle = `rgba(${cols[sp.c]},${a})`;
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      if (dark > 0.3) {
        g.fillStyle = `rgba(${cols[sp.c]},${a * 0.06})`;
        g.beginPath(); g.arc(x, y, r * 3.2, 0, 7); g.fill();
      }
    }
    g.restore();
  }

  /** Colour grade + vignette: warm dawn/dusk, cool night, subtle atmospheric haze. */
  private grade(g: CanvasRenderingContext2D, sun: number, dayT: number) {
    const dusk = smoothstep(0.35, 0.05, Math.abs(sun - 0.25)) * 0.9;
    g.save();
    if (dusk > 0.02) {
      g.globalCompositeOperation = 'soft-light';
      const evening = dayT > 0.5;
      g.fillStyle = evening ? `rgba(255,110,80,${0.35 * dusk})` : `rgba(255,170,200,${0.3 * dusk})`;
      g.fillRect(0, 0, this.w, this.h);
    }
    g.globalCompositeOperation = 'source-over';
    // top haze (atmospheric depth)
    const hz = g.createLinearGradient(0, 0, 0, this.h * 0.35);
    hz.addColorStop(0, `rgba(150,140,200,${0.08 * sun})`); hz.addColorStop(1, 'rgba(150,140,200,0)');
    g.fillStyle = hz; g.fillRect(0, 0, this.w, this.h * 0.35);
    const vg = g.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.35, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(4,2,12,0.55)');
    g.fillStyle = vg; g.fillRect(0, 0, this.w, this.h);
    g.restore();
  }

  /** Minimap drawn by the UI into its own small canvas. */
  drawMinimap(mg: CanvasRenderingContext2D, size: number) {
    const game = this.game, s = game.s;
    if (!this.minimapBase) return;
    const k = size / WORLD_W;
    mg.clearRect(0, 0, size, size);
    mg.imageSmoothingEnabled = false;
    mg.drawImage(this.minimapBase, 0, 0, size, size);
    // fog
    mg.fillStyle = 'rgba(7,6,13,0.92)';
    const ex = game.explored;
    for (let ty = 0; ty < WORLD_H; ty += 2) for (let tx = 0; tx < WORLD_W; tx += 2) {
      if (!ex[ty * WORLD_W + tx]) mg.fillRect(tx * k, ty * k, k * 2 + 0.5, k * 2 + 0.5);
    }
    const seen = (tx: number, ty: number) => ex[Math.max(0, Math.min(WORLD_H - 1, ty)) * WORLD_W + Math.max(0, Math.min(WORLD_W - 1, tx))];
    for (const n of game.world.data.nodes) {
      if (n.kind === 'relic' || !seen(n.tx, n.ty)) continue;
      mg.fillStyle = n.kind === 'ore' ? '#d39a6a' : n.bloom ? '#c8a8ff' : '#8fe3e0';
      mg.fillRect(n.tx * k, n.ty * k, Math.max(2, k * 2), Math.max(2, k * 2));
    }
    for (const p of game.world.data.props) {
      if (!p.discovery || game.world.removed.has(p.idx)) continue;
      const tx = Math.floor(p.x / TILE), ty = Math.floor(p.y / TILE);
      if (!seen(tx, ty)) continue;
      const scanned = s.scanned.includes(p.discovery);
      mg.fillStyle = scanned ? 'rgba(200,200,220,0.6)' : '#ffffff';
      mg.beginPath(); mg.arc(tx * k, ty * k, scanned ? 1.5 : 2.5, 0, 7); mg.fill();
    }
    for (const b of s.buildings) {
      const def = BUILDINGS[b.type];
      mg.fillStyle = b.type === 'pod' ? '#ffb35a' : '#e8e4da';
      mg.fillRect(b.tx * k, b.ty * k, def.w * k, def.h * k);
    }
    if (s.flags.relicKnown) {
      const n = game.world.data.relic;
      const pulse = 3 + Math.sin(game.time * 4) * 1.5;
      mg.strokeStyle = '#f2cf7a'; mg.lineWidth = 1.5;
      mg.beginPath(); mg.arc((n.tx + 1.5) * k, (n.ty + 1.5) * k, pulse + 2, 0, 7); mg.stroke();
    }
    // view rect + player
    const cam = game.cam;
    mg.strokeStyle = 'rgba(255,255,255,0.35)'; mg.lineWidth = 1;
    mg.strokeRect((cam.x - this.w / 2 / cam.zoom) / TILE * k, (cam.y - this.h / 2 / cam.zoom) / TILE * k, this.w / cam.zoom / TILE * k, this.h / cam.zoom / TILE * k);
    mg.fillStyle = '#7ff3ff';
    mg.beginPath(); mg.arc(game.player.x / TILE * k, game.player.y / TILE * k, 2.5, 0, 7); mg.fill();
  }
}

