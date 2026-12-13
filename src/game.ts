import { AudioEngine } from './audio/audio';
import { clamp, damp } from './core/math';
import { setNotation } from './core/format';
import { loadSettings, saveSettings, type Settings } from './core/settings';
import { type Building, type GameState, newGameState, TILE, upg } from './core/state';
import { BUILDINGS, type BuildingType } from './data/buildings';
import { SCAN_KINDS } from './data/discoveries';
import { LOGS } from './data/logs';
import { RESEARCH_BY_ID } from './data/research';
import type { ResId } from './data/resources';
import { LATTICE_BY_ID } from './data/upgrades';
import { Input } from './input/input';
import { FlightDirector } from './flight/director';
import { canLaunch, installModule, refuel, repair } from './sim/ship';
import { Renderer } from './render/renderer';
import { RebirthFX } from './render/rebirth';
import { SaveManager } from './save/save';
import {
  buildCost, canAfford, droneCount, econTick, manualMult, pay, refund, researchState, shardPreview, tierDef, upgradeCost,
} from './sim/economy';
import { updateObjectives } from './sim/objectives';
import { applyCycleStart, performRebirth, type RebirthSummary } from './sim/prestige';
import { UI } from './ui/ui';
import { Companion, DroneSwarm } from './world/drones';
import { Particles } from './world/particles';
import { Player } from './world/player';
import { centerOf, World } from './world/world';
import { type Prop, type ResourceNode, WORLD_H, WORLD_W } from './world/worldgen';

export type Mode = 'title' | 'play' | 'rebirth' | 'lattice' | 'flight';

export interface Interactable {
  kind: 'node' | 'building' | 'prop' | 'ship';
  x: number; y: number;
  node?: ResourceNode;
  building?: Building;
  prop?: Prop;
  scanKey?: string; // scan id if scannable & unscanned
  label: string;
  action?: string; // E action text
}

const SIM_STEP = 0.1;
const BUILD_TIME = 1.4;

export class Game {
  settings: Settings = loadSettings();
  s: GameState = newGameState();
  world!: World;
  player = new Player();
  companion = new Companion();
  swarm = new DroneSwarm();
  fx = new Particles();
  audio = new AudioEngine();
  saves = new SaveManager();
  input: Input;
  renderer: Renderer;
  ui: UI;
  director: FlightDirector;
  rebirth: RebirthFX | null = null;
  mode: Mode = 'title';
  cam = { x: 0, y: 0, zoom: 1.4, target: 1.4, shake: 0 };
  buildType: BuildingType | null = null;
  ghost = { tx: 0, ty: 0, err: null as string | null };
  inspectId: number | null = null;
  near: Interactable | null = null;
  mining = { t: 0, active: false };
  scan = { t: 0, target: null as Interactable | null };
  explored = new Uint8Array(WORLD_W * WORLD_H);
  exploredDirty = 0;
  time = 0;
  private acc = 0;
  private saveTimer = 0;
  private last = performance.now();
  paused = false;
  lastRebirth: RebirthSummary | null = null;

  constructor(public canvas: HTMLCanvasElement) {
    this.input = new Input(canvas, () => this.settings);
    this.renderer = new Renderer(this, canvas);
    this.director = new FlightDirector(this, document.getElementById('space') as HTMLCanvasElement);
    window.addEventListener('resize', () => this.director.space.resize());
    this.ui = new UI(this);
    setNotation(this.settings.notation);
    this.fx.reduced = this.settings.reducedMotion;
    const saved = this.saves.load();
    if (saved) this.s = saved;
    this.loadWorld();
    this.cam.x = this.player.x + 120; this.cam.y = this.player.y - 230;
    this.ui.showTitle(!!saved);
    window.addEventListener('beforeunload', () => { if (this.mode === 'play' || this.mode === 'flight') this.save(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && (this.mode === 'play' || this.mode === 'flight')) this.save(); });
    requestAnimationFrame(this.frame);
  }

  // ---------------- lifecycle ----------------
  /** (Re)create the world for the current cycle and place the player. */
  loadWorld() {
    this.world = new World(this.s.seed, this.s.prestige.rebirths);
    if (!this.s.buildings.some((b) => b.type === 'pod')) this.addBuilding('pod', 63, 63, true);
    this.world.rebuildOccupancy(this.s);
    this.renderer.onWorldChanged();
    if (this.s.player.x === 0) { const pc = this.world.podCenter(); this.s.player = { x: pc.x, y: pc.y + 64 }; }
    this.player.x = this.s.player.x; this.player.y = this.s.player.y;
    this.companion.x = this.player.x - 20; this.companion.y = this.player.y - 30;
    this.swarm.drones = [];
    this.swarm.sync(this.s);
    this.decodeExplored();
    if (upg(this.s, 'sight')) this.explored.fill(1);
  }

  startPlaying(fresh: boolean) {
    this.audio.start();
    this.applyAudioSettings();
    if (fresh) {
      this.saves.wipe();
      this.s = newGameState();
      this.loadWorld();
      this.mode = 'play';
      this.ui.cinematicIntro();
      this.unlockLog('wake', false);
      this.save();
    } else {
      this.mode = 'play';
      this.offlineCatchup();
    }
    this.cam.x = this.player.x; this.cam.y = this.player.y;
    this.ui.refreshAll();
  }

  applyAudioSettings() {
    const st = this.settings;
    this.audio.setVolumes(st.master, st.music, st.ambient, st.sfx);
  }

  saveSettings() {
    saveSettings(this.settings);
    setNotation(this.settings.notation);
    this.fx.reduced = this.settings.reducedMotion;
    this.applyAudioSettings();
    this.renderer.resize();
    this.ui.applyScale();
  }

  save() {
    this.s.player = { x: this.player.x, y: this.player.y };
    this.encodeExplored();
    const ok = this.saves.write(this.s);
    if (!ok) this.ui.toast('Save failed — storage full or unavailable. Export your save from the menu.', 'warn');
    return ok;
  }

  // ---------------- offline ----------------
  offlineCatchup() {
    const elapsed = (Date.now() - this.s.lastSave) / 1000;
    if (elapsed < 30) return;
    const capped = Math.min(elapsed, 8 * 3600);
    const before = { ...this.s.res };
    const ctx = this.world.econContext(this.s);
    const steps = Math.min(2000, Math.ceil(capped / 2));
    const dt = capped / steps;
    for (let i = 0; i < steps; i++) {
      this.s.clock += dt;
      const ev = econTick(this.s, dt, ctx, { aggregateHauling: true });
      for (const e of ev) this.onEconEvent(e, true);
    }
    const gains: Partial<Record<ResId, number>> = {};
    for (const k of Object.keys(before) as ResId[]) gains[k] = this.s.res[k] - before[k];
    if (Object.values(gains).some((v) => (v ?? 0) > 0.5)) this.ui.offlineSummary(elapsed, capped, gains);
  }

  // ---------------- main loop ----------------
  frame = (now: number) => {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    this.input.pollGamepad();
    if (!this.paused) this.update(dt);
    const in3D = this.mode === 'flight' && this.director.is3D() && this.director.space.ready;
    document.body.classList.toggle('in-space', in3D);
    if (in3D) this.director.render3D(dt); else this.renderer.render(dt);
    this.ui.update(dt);
    this.input.endFrame();
    requestAnimationFrame(this.frame);
  };

  update(dt: number) {
    const s = this.s;
    if (this.mode === 'title') {
      // slow cinematic drift over the landscape
      this.cam.x += Math.cos(this.time * 0.05) * 12 * dt;
      this.cam.y += Math.sin(this.time * 0.04) * 8 * dt;
      s.clock += dt * 2;
      this.fx.update(dt);
      return;
    }
    if (this.mode === 'rebirth' && this.rebirth) {
      const fx = this.rebirth;
      fx.update(dt);
      this.fx.update(dt);
      const c = fx.center;
      this.cam.x = damp(this.cam.x, c.x, 2, dt); this.cam.y = damp(this.cam.y, c.y - 20, 2, dt);
      this.cam.zoom = damp(this.cam.zoom, fx.zoom(), 1.5, dt);
      if (this.input.hit('cancel') || this.input.key('Space') || this.input.mouse.clicked) fx.skip();
      return;
    }
    if (this.mode === 'flight') {
      s.played += dt; s.runTime += dt; s.clock += dt;
      if (this.input.hit('cancel')) this.ui.escape();
      else if (this.input.hit('archive') && !this.ui.modalOpen()) this.ui.openArchive();
      this.director.update(dt);
      this.simEconomy(dt);
      this.swarm.sync(s);
      this.swarm.update(dt, s, this.world, this.fx, () => {});
      this.fx.update(dt);
      if (updateObjectives(s)) this.ui.objectiveChanged();
      this.saveTimer += dt;
      if (this.saveTimer > this.settings.autosaveSec) { this.saveTimer = 0; this.save(); }
      return;
    }
    this.director.update(dt); // fades only
    if (this.mode !== 'play') return;

    s.played += dt; s.runTime += dt;
    s.clock += dt;
    this.handleInput(dt);
    this.simEconomy(dt);

    // construction
    for (const b of s.buildings) {
      if (b.build < 1) {
        b.build = Math.min(1, b.build + dt / BUILD_TIME);
        const c = centerOf(b);
        this.companion.task = { x: c.x, y: c.y, kind: 'build' };
        if (Math.random() < dt * 30) this.fx.burst(c.x + (Math.random() - 0.5) * 40, c.y + 10 - Math.random() * 30, 2, '#ffd08a', 50);
        if (b.build >= 1) this.onBuilt(b);
      }
    }

    this.swarm.sync(s);
    this.swarm.update(dt, s, this.world, this.fx, (_res, amt, x, y) => {
      if (amt > 0) { this.audio.play('deliver'); this.fx.spawn({ x, y, z: 20, vz: 20, max: 0.6, size: 3, color: '#ffffff', kind: 3, drag: 0 }); }
    });
    this.autoCollect(dt);
    this.companion.update(dt, this.player.x, this.player.y);
    if (!this.mining.active && this.scan.t <= 0 && !s.buildings.some((b) => b.build < 1)) this.companion.task = null;
    this.fx.update(dt);
    this.reveal();

    if (updateObjectives(s)) this.ui.objectiveChanged();

    this.saveTimer += dt;
    if (this.saveTimer > this.settings.autosaveSec) { this.saveTimer = 0; this.save(); }
  }

  /** Fixed-step colony economy. Keeps running while the player is away flying. */
  simEconomy(dt: number) {
    this.acc += dt;
    const ctx = this.world.econContext(this.s);
    while (this.acc >= SIM_STEP) {
      this.acc -= SIM_STEP;
      const ev = econTick(this.s, SIM_STEP, ctx, { aggregateHauling: false });
      for (const e of ev) this.onEconEvent(e, false);
    }
  }

  // ---------------- input & interaction ----------------
  speed(): number { return 118 * (upg(this.s, 'stride') ? 1.35 : 1); }

  handleInput(dt: number) {
    const inp = this.input;
    const modal = this.ui.modalOpen();
    let [ix, iy] = modal ? [0, 0] : inp.axis();
    if (!modal && upg(this.s, 'stride') && inp.hit('dash') && this.player.dash(ix, iy)) {
      this.audio.play('dash');
      for (let i = 0; i < 14; i++) this.fx.spawn({ x: this.player.x, y: this.player.y - 10, z: 4, vx: (Math.random() - 0.5) * 40, vy: (Math.random() - 0.5) * 40, max: 0.5, size: 2.5, color: '#c8a8ff', kind: 1 });
    }
    this.player.update(dt, ix, iy, this.speed(), this.world, this.s);

    // zoom
    if (inp.mouse.wheel && !modal) this.cam.target = clamp(this.cam.target * (inp.mouse.wheel > 0 ? 0.9 : 1.1), 0.7, 2.4);
    if (inp.key('Equal') || inp.key('NumpadAdd')) this.cam.target = clamp(this.cam.target * 1.15, 0.7, 2.4);
    if (inp.key('Minus') || inp.key('NumpadSubtract')) this.cam.target = clamp(this.cam.target / 1.15, 0.7, 2.4);

    if (inp.hit('cancel')) {
      if (this.buildType) this.setBuild(null);
      else if (this.inspectId !== null) this.inspectId = null;
      else this.ui.escape();
    }
    if (modal) { this.mining.active = false; return; }

    if (inp.hit('build')) this.ui.toggleBuildHint();
    if (inp.hit('research')) this.ui.openResearch();
    if (inp.hit('archive')) this.ui.openArchive();
    if (inp.hit('lattice') && this.s.prestige.rebirths > 0) this.ui.openLattice(false);
    if (inp.hit('map')) this.ui.toggleMinimap();
    for (let d = 1; d <= 9; d++) if (inp.key('Digit' + d) || inp.key('Numpad' + d)) this.ui.hotkey(d);

    // world-space mouse
    const [wx, wy] = this.renderer.toWorld(inp.mouse.x, inp.mouse.y);
    if (this.buildType) {
      const def = BUILDINGS[this.buildType];
      let tx = Math.floor(wx / TILE - def.w / 2 + 0.5), ty = Math.floor(wy / TILE - def.h / 2 + 0.5);
      ({ tx, ty } = this.world.snap(this.buildType, tx, ty));
      this.ghost.tx = tx; this.ghost.ty = ty;
      this.ghost.err = this.world.placementError(this.s, this.buildType, tx, ty);
      if (inp.mouse.clicked && !inp.mouse.overUI) this.tryPlace();
      if (inp.mouse.right) this.setBuild(null);
    } else if (inp.mouse.clicked && !inp.mouse.overUI) {
      const tx = Math.floor(wx / TILE), ty = Math.floor(wy / TILE);
      const id = tx >= 0 && ty >= 0 && tx < WORLD_W && ty < WORLD_H ? this.world.occ[ty * WORLD_W + tx] : 0;
      // also allow clicking the visual body which extends above the footprint
      const id2 = id || (ty + 1 < WORLD_H ? this.world.occ[(ty + 1) * WORLD_W + tx] : 0);
      if (id2) { this.inspectId = id2; this.audio.play('click'); }
      else this.inspectId = null;
    }

    this.near = this.findInteractable();
    const holdE = inp.is('interact') || this.input.gp.a;
    const tapE = inp.hit('interact') || this.input.gp.aPressed;
    this.mining.active = false;
    if (this.near) {
      const n = this.near;
      if (n.kind === 'node' && n.action && holdE) this.mineTick(dt, n);
      else if (n.kind === 'ship' && tapE) this.director.board();
      else if (n.kind === 'building' && tapE) {
        const b = n.building!;
        if (b.type === 'shipyard') {
          if (this.s.ship && !this.s.ship.site && canLaunch(this.s) === 'ok') this.director.board();
          else this.ui.openShipyard();
        } else if (tierDef(b).buffer !== undefined && b.buffer >= 1) this.collectFrom(b, 9999);
        else this.inspectId = b.id;
      } else if (n.kind === 'prop' && tapE && n.prop?.discovery && this.s.logs.includes(this.logIdFor(n.prop.discovery))) {
        this.ui.openLog(this.logIdFor(n.prop.discovery));
      }
    }
    if (!this.mining.active) this.mining.t = 0;
    if (inp.hit('scan') || this.input.gp.xPressed) this.startScan();
    if (this.scan.t > 0) {
      this.scan.t -= dt;
      const tgt = this.scan.target;
      if (tgt) this.companion.task = { x: tgt.x, y: tgt.y, kind: 'scan' };
      if (this.scan.t <= 0 && tgt) this.finishScan(tgt);
    }
  }

  logIdFor(discovery: string) { return discovery.startsWith('ruin') ? 'ruin' : discovery; }

  findInteractable(): Interactable | null {
    const px = this.player.x, py = this.player.y;
    const range = 54;
    // Things you can act on (extract, collect, read) always win over things you can only scan.
    let best: Interactable | null = null, bd = range * range;
    let scanBest: Interactable | null = null, sd = range * range;
    const consider = (it: Interactable) => {
      const d = (it.x - px) ** 2 + (it.y - py) ** 2;
      if (it.action) { if (d < bd) { bd = d; best = it; } }
      else if (d < sd) { sd = d; scanBest = it; }
    };
    for (const n of this.world.data.nodes) {
      if (n.kind === 'relic') continue;
      const x = (n.tx + 1) * TILE, y = (n.ty + 1.2) * TILE;
      if (Math.abs(x - px) > 90 || Math.abs(y - py) > 90) continue;
      const covered = this.world.nodeOccupied(n);
      if (covered) continue;
      const scanKey = this.unscanned(n.rich > 1 ? (n.bloom ? 'bloom' : 'geode') : n.kind);
      consider({ kind: 'node', x, y, node: n, scanKey, label: n.bloom ? 'Quantum Bloom' : n.kind === 'ore' ? (n.rich > 1 ? 'Rich Ferrite Vein' : 'Ferrite Vein') : (n.rich > 1 ? 'Rich Lumen Cluster' : 'Lumen Cluster'), action: n.kind === 'ore' ? 'Extract Ferrite' : 'Extract Lumen' });
    }
    for (const b of this.s.buildings) {
      const c = centerOf(b);
      const def = BUILDINGS[b.type];
      const r = (def.w * TILE) / 2 + 22;
      const d = Math.hypot(c.x - px, c.y - py);
      if (d > r + 10) continue;
      let action = tierDef(b).buffer !== undefined && b.buffer >= 1 ? `Collect hopper (${Math.floor(b.buffer)})` : 'Inspect';
      if (b.type === 'shipyard' && b.build >= 1) action = this.s.ship && !this.s.ship.site && canLaunch(this.s) === 'ok' ? 'Board ship' : 'Open shipyard';
      const it: Interactable = { kind: 'building', x: c.x, y: c.y, building: b, label: tierDef(b).name, action };
      const dd = Math.max(0, d - r + range * 0.6) ** 2;
      if (dd < bd) { bd = dd; best = it; }
    }
    const site = this.s.ship?.site;
    if (site) {
      const d = (site.x - px) ** 2 + (site.y - 20 - py) ** 2;
      if (d < 70 * 70) { bd = 0; best = { kind: 'ship', x: site.x, y: site.y, label: 'EX-1', action: 'Board ship' }; }
    }
    const props: Prop[] = [];
    this.world.propsIn(px - 90, py - 90, px + 90, py + 90, props, this.s);
    for (const p of props) {
      if (p.kind === 'stone') continue;
      const key = p.discovery ?? p.kind;
      const scanKey = this.unscanned(p.discovery ? key : p.kind);
      const isDiscovery = !!p.discovery;
      if (!scanKey && !isDiscovery) continue;
      const def = SCAN_KINDS[p.discovery ? p.kind : p.kind];
      const logId = p.discovery ? this.logIdFor(p.discovery) : '';
      consider({ kind: 'prop', x: p.x, y: p.y - 10, prop: p, scanKey, label: def?.name ?? p.kind,
        action: isDiscovery && this.s.logs.includes(logId) ? 'Read log' : undefined });
    }
    return best ?? scanBest;
  }

  unscanned(key: string): string | undefined {
    return this.s.scanned.includes(key) ? undefined : key;
  }

  mineTick(dt: number, n: Interactable) {
    this.mining.active = true;
    const node = n.node!;
    this.companion.task = { x: n.x, y: n.y - 10, kind: 'mine' };
    const interval = 0.42 / manualMult(this.s);
    this.mining.t += dt;
    if (Math.random() < dt * 25) this.fx.spawn({ x: n.x + (Math.random() - 0.5) * 30, y: n.y - 6, z: 8, vx: (Math.random() - 0.5) * 60, vy: -10, vz: 60, max: 0.5, size: 1.6, color: node.kind === 'ore' ? '#e0b48c' : '#bff8f5', kind: 1, grav: 160 });
    while (this.mining.t >= interval) {
      this.mining.t -= interval;
      const res: ResId = node.kind === 'ore' ? 'ore' : 'crystal';
      const amt = node.rich;
      this.s.res[res] += amt;
      this.s.run.produced[res] += amt;
      this.s.run.manualMined += res === 'ore' ? amt : 0;
      this.audio.play(res === 'ore' ? 'mine' : 'mineCrystal');
      this.cam.shake = Math.max(this.cam.shake, this.settings.reducedMotion ? 0 : 0.8);
      for (let i = 0; i < 4; i++) this.fx.spawn({ x: n.x + (Math.random() - 0.5) * 16, y: n.y - 4, z: 10, vx: (this.player.x - n.x) * 0.5 + (Math.random() - 0.5) * 40, vy: (this.player.y - n.y) * 0.5, vz: 80, max: 0.6, size: 2.5, color: res === 'ore' ? '#d39a6a' : '#8fe3e0', kind: 1, grav: 200, tx: this.player.x, ty: this.player.y - 14 });
      this.ui.floatText(`+${amt} ${res === 'ore' ? 'Ferrite' : 'Lumen'}`, n.x, n.y - 40, res === 'ore' ? '#e3b088' : '#9ff0ec');
    }
  }

  /** Walking near a hopper pulls its contents (the manual logistics phase). */
  autoCollect(dt: number) {
    const r = 46 * (upg(this.s, 'hands') ? 2 : 1);
    for (const b of this.s.buildings) {
      if (b.build < 1 || tierDef(b).buffer === undefined || b.buffer < 1) continue;
      const c = centerOf(b);
      if (Math.hypot(c.x - this.player.x, c.y - this.player.y) < r + 24) this.collectFrom(b, 40 * dt + 0.5);
    }
  }

  collectFrom(b: Building, amount: number) {
    const t = tierDef(b);
    const take = Math.min(amount, b.buffer);
    if (take <= 0 || !t.output) return;
    b.buffer -= take;
    this.s.res[t.output.res] += take;
    this.s.run.produced[t.output.res] += take;
    this.s.flags.collectedHopper = true;
    this.audio.play('collect');
    const c = centerOf(b);
    for (let i = 0; i < Math.min(8, Math.ceil(take)); i++) this.fx.spawn({ x: c.x + 16, y: c.y + 10, z: 14, vx: (Math.random() - 0.5) * 80, vy: (Math.random() - 0.5) * 80, vz: 40, max: 0.7, size: 2.4, color: t.output.res === 'ore' ? '#d39a6a' : '#8fe3e0', kind: 1, grav: 60, tx: this.player.x, ty: this.player.y - 14 });
  }

  startScan() {
    if (this.scan.t > 0) return;
    const range = 140 * (upg(this.s, 'sight') ? 2 : 1);
    let tgt: Interactable | null = null;
    if (this.near?.scanKey) tgt = this.near;
    else {
      // nearest unscanned thing within scan range
      let bd = range * range;
      const px = this.player.x, py = this.player.y;
      const props: Prop[] = [];
      this.world.propsIn(px - range, py - range, px + range, py + range, props, this.s);
      for (const p of props) {
        if (p.kind === 'stone') continue;
        const key = p.discovery ?? p.kind;
        if (this.s.scanned.includes(key)) continue;
        const d = (p.x - px) ** 2 + (p.y - py) ** 2;
        if (d < bd) { bd = d; tgt = { kind: 'prop', x: p.x, y: p.y - 10, prop: p, scanKey: key, label: SCAN_KINDS[p.kind]?.name ?? p.kind }; }
      }
      for (const n of this.world.data.nodes) {
        if (n.kind === 'relic') continue;
        const key = n.rich > 1 ? (n.bloom ? 'bloom' : 'geode') : n.kind;
        if (this.s.scanned.includes(key)) continue;
        const x = (n.tx + 1) * TILE, y = (n.ty + 1) * TILE;
        const d = (x - px) ** 2 + (y - py) ** 2;
        if (d < bd) { bd = d; tgt = { kind: 'node', x, y, node: n, scanKey: key, label: SCAN_KINDS[key].name }; }
      }
      // pools: scan if standing near water
      if (!tgt && !this.s.scanned.includes('pool')) {
        const ptx = Math.floor(px / TILE), pty = Math.floor(py / TILE);
        outer: for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) if (this.world.terrainAt(ptx + dx, pty + dy) === 1) {
          tgt = { kind: 'prop', x: (ptx + dx + 0.5) * TILE, y: (pty + dy + 0.5) * TILE, scanKey: 'pool', label: 'Lumen Pool' }; break outer;
        }
      }
    }
    if (!tgt) { this.ui.toast('Nothing new within scanner range.', 'dim'); this.audio.play('error'); return; }
    this.scan.t = 1.1; this.scan.target = tgt;
    this.audio.play('scan');
  }

  finishScan(tgt: Interactable) {
    const key = tgt.scanKey!;
    if (this.s.scanned.includes(key)) return;
    this.s.scanned.push(key);
    this.s.run.scans++;
    const kindKey = tgt.prop?.discovery ? tgt.prop.kind : key;
    const def = SCAN_KINDS[kindKey] ?? SCAN_KINDS[key];
    const data = (def?.data ?? 2) * (upg(this.s, 'sight') ? 2 : 1);
    this.s.res.data += data;
    this.s.run.produced.data += data;
    this.fx.burst(tgt.x, tgt.y, 18, '#b6a4ff', 70);
    this.fx.spawn({ x: tgt.x, y: tgt.y + 10, max: 0.8, size: 40, color: '#b6a4ff', kind: 3, drag: 0 });
    this.ui.floatText(`+${data} Data`, tgt.x, tgt.y - 40, '#c4b6ff');
    if (tgt.prop?.discovery) {
      const id = this.logIdFor(tgt.prop.discovery);
      this.audio.play('discover');
      if (LOGS[id]) this.unlockLog(id, false);
    } else {
      this.audio.play('research');
      this.ui.toast(`<b>${def?.name ?? key}</b> catalogued · ${def?.note ?? ''}`, 'scan');
    }
  }

  unlockLog(id: string, open: boolean) {
    if (!this.s.logs.includes(id)) this.s.logs.push(id);
    this.ui.transmission(id, open);
  }

  // ---------------- construction ----------------
  setBuild(t: BuildingType | null) {
    this.buildType = t;
    this.inspectId = null;
    this.ui.refreshBuildBar();
  }

  tryPlace() {
    const t = this.buildType!;
    const { tx, ty, err } = this.ghost;
    if (err) { this.ui.toast(err, 'warn'); this.audio.play('error'); return; }
    if (!pay(this.s, buildCost(this.s, t))) { this.audio.play('error'); return; }
    const b = this.addBuilding(t, tx, ty, false);
    this.audio.play('place');
    this.cam.shake = this.settings.reducedMotion ? 0 : 2;
    const c = centerOf(b);
    this.fx.burst(c.x, c.y + 20, 20, '#bba98f', 90, { kind: 2, size: 5, grav: 0, max: 1.2 });
    const def = BUILDINGS[t];
    if (def.max && this.s.buildings.filter((q) => q.type === t).length >= def.max) this.setBuild(null);
    else if (!canAfford(this.s, buildCost(this.s, t))) this.setBuild(null);
    this.ui.refreshBuildBar();
  }

  addBuilding(type: BuildingType, tx: number, ty: number, instant: boolean): Building {
    const def = BUILDINGS[type];
    let nodeId: number | undefined;
    if (def.placement !== 'free') nodeId = this.world?.nodeAt(tx, ty, def.placement, def.w)?.id;
    const b: Building = { id: this.s.nextId++, type, tx, ty, tier: 1, buffer: 0, build: instant ? 1 : 0, enabled: true, nodeId, progress: 0 };
    this.s.buildings.push(b);
    this.world?.stamp(b);
    this.renderer?.onBuildingsChanged();
    return b;
  }

  onBuilt(b: Building) {
    this.audio.play('built');
    const c = centerOf(b);
    this.fx.burst(c.x, c.y, 26, '#7ff3ff', 80);
    this.fx.spawn({ x: c.x, y: c.y + 14, max: 0.9, size: 60, color: '#7ff3ff', kind: 3, drag: 0 });
    this.ui.floatText(BUILDINGS[b.type].name + ' online', c.x, c.y - 60, '#bff8ff');
    this.renderer.onBuildingsChanged();
    if (b.type === 'dronebay' && !this.s.flags.firstDrones) { this.s.flags.firstDrones = true; this.ui.toast('Hauler drones launched. Hoppers will now be emptied automatically.', 'good'); }
  }

  upgrade(b: Building) {
    const cost = upgradeCost(b);
    if (!cost) return;
    const next = BUILDINGS[b.type].tiers[b.tier];
    if (next.requires && !this.s.research.includes(next.requires)) { this.ui.toast(`Requires ${RESEARCH_BY_ID[next.requires].name}`, 'warn'); this.audio.play('error'); return; }
    if (!pay(this.s, cost)) { this.audio.play('error'); return; }
    b.tier++;
    b.build = 0.35; // short rebuild animation
    this.audio.play('upgrade');
    const c = centerOf(b);
    this.fx.burst(c.x, c.y - 10, 40, '#ffd08a', 110);
    this.renderer.onBuildingsChanged();
  }

  deconstruct(b: Building) {
    if (b.type === 'pod' || b.type === 'excavator' || b.type === 'reactor' || b.type === 'shipyard') return;
    const def = BUILDINGS[b.type];
    this.world.unstamp(b);
    this.s.buildings = this.s.buildings.filter((q) => q !== b);
    refund(this.s, def.tiers[0].cost, 0.5);
    const c = centerOf(b);
    this.fx.burst(c.x, c.y, 30, '#bba98f', 90, { kind: 2, size: 4 });
    this.audio.play('place');
    this.inspectId = null;
    this.world.rebuildOccupancy(this.s);
    this.renderer.onBuildingsChanged();
  }

  // ---------------- spacecraft ----------------
  installModule(id: string): boolean {
    if (!installModule(this.s, id)) return false;
    this.audio.play('upgrade');
    const pad = this.s.buildings.find((b) => b.type === 'shipyard');
    if (pad) { const c = centerOf(pad); this.fx.burst(c.x, c.y - 30, 40, '#ffd08a', 110); }
    refuel(this.s);
    return true;
  }
  shipRefuel() { const n = refuel(this.s); if (n > 0) { this.audio.play('collect'); this.ui.toast(`Refuelled: +${Math.floor(n)} propellant.`, 'good'); } }
  shipRepair() { if (repair(this.s)) { this.audio.play('upgrade'); this.ui.toast('Hull repaired.', 'good'); } else this.audio.play('error'); }

  // ---------------- research ----------------
  doResearch(id: string) {
    const r = RESEARCH_BY_ID[id];
    if (researchState(this.s, id) !== 'available' || !pay(this.s, r.cost)) { this.audio.play('error'); return false; }
    this.s.research.push(id);
    this.audio.play(r.major ? 'breakthrough' : 'research');
    if (r.major) this.ui.breakthrough(r.name, r.unlocks);
    else this.ui.toast(`<b>${r.name}</b> researched · unlocks ${r.unlocks}`, 'good');
    if (id === 'gpr') this.revealAnomaly();
    if (id === 'decoding') this.unlockLog('decoding', true);
    if (id === 'quantum') this.unlockLog('quantum', false);
    this.ui.refreshBuildBar();
    return true;
  }

  revealAnomaly() {
    this.s.flags.relicKnown = true;
    const n = this.world.data.relic;
    const x = (n.tx + 1.5) * TILE, y = (n.ty + 1.5) * TILE;
    this.renderer.pulse(this.player.x, this.player.y);
    for (let dy = -6; dy <= 8; dy++) for (let dx = -6; dx <= 8; dx++) this.markExplored(n.tx + dx, n.ty + dy);
    this.unlockLog('anomaly', false);
    this.ui.toast('Anomaly located to the north-east. It is marked on your minimap.', 'good');
    void x; void y;
  }

  onEconEvent(e: string, offline: boolean) {
    if (e === 'artifactFound') {
      this.unlockLog('artifact', !offline);
      if (!offline) {
        this.audio.play('breakthrough');
        const ex = this.s.buildings.find((b) => b.type === 'excavator');
        if (ex) { const c = centerOf(ex); this.fx.burst(c.x, c.y, 60, '#f2cf7a', 140); }
      }
    }
    if (e === 'reactorCharged' && !offline) { this.ui.toast('The Quantum Reactor is fully charged. Inspect it to initiate Rebirth.', 'good'); this.audio.play('discover'); }
  }

  // ---------------- prestige ----------------
  beginRebirth() {
    const reactor = this.s.buildings.find((b) => b.type === 'reactor');
    if (!reactor || reactor.progress < 1) return;
    this.saves.backup(this.s);
    this.inspectId = null; this.buildType = null;
    this.ui.closeModals();
    const gained = shardPreview(this.s);
    this.mode = 'rebirth';
    this.rebirth = new RebirthFX(this, centerOf(reactor), gained, this.settings.reducedFlashing, () => this.collapse(), () => this.finishRebirth());
    this.audio.play('riser');
    if (this.settings.skipPrestigeAnim) this.rebirth.skip();
  }

  collapse() {
    this.lastRebirth = performRebirth(this.s);
    this.audio.play('collapse');
  }

  finishRebirth() {
    this.rebirth = null;
    this.mode = 'lattice';
    this.ui.openLattice(true);
  }

  buyLattice(id: string) {
    const n = LATTICE_BY_ID[id];
    const lvl = upg(this.s, id);
    const cost = n.cost(lvl);
    if (lvl >= n.maxLevel || this.s.prestige.shards < cost || !n.requires.every((r) => upg(this.s, r) > 0)) { this.audio.play('error'); return false; }
    this.s.prestige.shards -= cost;
    this.s.prestige.upgrades[id] = lvl + 1;
    this.audio.play('upgrade');
    this.save();
    return true;
  }

  /** Leave the lattice and start the next cycle on a transformed Veyrath. */
  beginCycle() {
    const s = this.s;
    s.buildings = []; s.player = { x: 0, y: 0 };
    applyCycleStart(s);
    this.loadWorld();
    // Echo Blueprints
    if (upg(s, 'echo')) {
      for (const e of s.prestige.echo) {
        if (!this.world.placementError(s, e.type, e.tx, e.ty, true)) {
          const b = this.addBuilding(e.type, e.tx, e.ty, false);
          b.build = 0.05;
        }
      }
    }
    // Drydock Memory: the Launch Complex re-forms around the surviving ship
    if (s.ship && s.space.padAt) {
      const { tx, ty } = s.space.padAt;
      if (!this.world.placementError(s, 'shipyard', tx, ty, true)) this.addBuilding('shipyard', tx, ty, true);
      else s.ship = null;
    }
    this.world.rebuildOccupancy(s);
    this.swarm.drones = []; this.swarm.sync(s);
    this.mode = 'play';
    this.cam.x = this.player.x; this.cam.y = this.player.y; this.cam.zoom = 0.9;
    this.ui.closeModals();
    this.ui.refreshAll();
    this.ui.cycleIntro(s.prestige.rebirths);
    this.save();
  }

  // ---------------- exploration ----------------
  markExplored(tx: number, ty: number) {
    if (tx < 0 || ty < 0 || tx >= WORLD_W || ty >= WORLD_H) return;
    const i = ty * WORLD_W + tx;
    if (!this.explored[i]) { this.explored[i] = 1; this.exploredDirty++; }
  }

  reveal() {
    const { tx, ty } = this.player.tile();
    const R = 9;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) if (dx * dx + dy * dy <= R * R) this.markExplored(tx + dx, ty + dy);
  }

  encodeExplored() {
    const bytes = new Uint8Array(Math.ceil(this.explored.length / 8));
    for (let i = 0; i < this.explored.length; i++) if (this.explored[i]) bytes[i >> 3] |= 1 << (i & 7);
    let str = '';
    for (const b of bytes) str += String.fromCharCode(b);
    this.s.explored = btoa(str);
  }

  decodeExplored() {
    this.explored.fill(0);
    if (!this.s.explored) return;
    try {
      const str = atob(this.s.explored);
      for (let i = 0; i < this.explored.length; i++) if (str.charCodeAt(i >> 3) & (1 << (i & 7))) this.explored[i] = 1;
    } catch { /* ignore */ }
  }

  droneTotal() { return droneCount(this.s); }
}

