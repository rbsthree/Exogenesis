import type { Game } from '../game';
import { TILE } from '../core/state';
import { RESOURCES, type ResId } from '../data/resources';
import { BODIES, BODY_BY_ID, POIS, poiPos, poiVel } from '../data/system';
import { cargoTotal, canLaunch, LAUNCH_MSG, refuel, shipStats, type ShipStats, unload } from '../sim/ship';
import { centerOf } from '../world/world';
import { Terrain, WORLD_H, WORLD_W } from '../world/worldgen';
import {
  autoSpace, entryRange, type FlightEvent, type FlightInput, type FlightState, newFlight, NO_INPUT, PAD_RADIUS, stepFlight, type Surface, tryEntry,
} from './physics';
import { SpaceScene } from './space3d';

export interface NavTarget {
  id: string;
  name: string;
  kind: 'planet' | 'moon' | 'satellite' | 'derelict' | 'field' | 'signal';
  x: number; y: number; z: number;
  r: number;
  dist: number;
}

/** What the player can do right now in space. */
export interface SpaceAction { key: 'E' | 'Q'; label: string; progress?: number }

const CHANNEL_TIME: Record<string, number> = { warden: 2.5, kestrel: 3.2, echo: 2.2 };
const MINE_RATE = 9;

export class FlightDirector {
  f: FlightState | null = null;
  space: SpaceScene;
  stats!: ShipStats;
  targetIdx = 0;
  hold: string | null = null;
  /** System clock: orbits and asteroid drift advance only while the flight is running. */
  clock = 0;
  sinceOrbit = 99;
  mining: number | null = null;
  channel: { id: string; t: number } | null = null;
  action: SpaceAction | null = null;
  fade = { a: 0, color: '#000', text: '' };
  private fadeAnim: { t: number; dur: number; from: number; to: number; then?: () => void } | null = null;
  launchSite: { x: number; y: number } | null = null;
  private recallHint = false;
  private turbulence = 0;
  scanFlash = 0;

  constructor(private game: Game, spaceCanvas: HTMLCanvasElement) {
    this.space = new SpaceScene(spaceCanvas);
  }

  get active() { return this.game.mode === 'flight' && !!this.f; }
  is3D() { return !!this.f && (this.f.phase === 'space' || this.f.phase === 'entry'); }

  surface(): Surface {
    const g = this.game, w = g.world;
    const pad = g.s.buildings.find((b) => b.type === 'shipyard' && b.build >= 1);
    const pc = pad ? centerOf(pad) : null;
    return {
      w: WORLD_W * TILE, h: WORLD_H * TILE,
      pad: pc ? { x: pc.x + 2, y: pc.y + 12 } : null,
      landingError: (x, y) => {
        if (pc && Math.hypot(x - pc.x - 2, y - pc.y - 12) < PAD_RADIUS) return null;
        const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
        for (let dy = -1; dy <= 0; dy++) for (let dx = -1; dx <= 1; dx++) {
          const t = w.terrainAt(tx + dx, ty + dy);
          if (t === Terrain.Pool) return 'Water below — no safe footing';
          if (t === Terrain.Cliff || t === Terrain.Rock) return 'Broken rock — too uneven';
          const id = w.occ[(ty + dy) * WORLD_W + tx + dx];
          if (id) return 'Structure below — clear the area';
        }
        return null;
      },
    };
  }

  // ---------------------------------------------------------------- boarding
  board() {
    const g = this.game, s = g.s;
    const chk = canLaunch(s);
    if (chk !== 'ok') { g.ui.toast(LAUNCH_MSG[chk], 'warn'); g.audio.play('error'); return; }
    const ship = s.ship!;
    if (!ship.site) { refuel(s); }
    const surf = this.surface();
    const at = ship.site ?? surf.pad;
    if (!at) { g.ui.toast('Your ship has nowhere to launch from.', 'warn'); return; }
    g.saves.backup(s);
    g.inspectId = null; g.buildType = null; g.ui.closeModals();
    g.audio.play('hatch');
    this.fadeTo(1, 0.35, '#05040a', 'Sealing hatch', () => {
      // heavy one-time preparation happens behind the fade
      g.renderer.ensureFarMap(true);
      this.space.init(g.settings.quality);
      this.space.setShip(ship.modules);
      this.launchSite = { ...at };
      this.f = newFlight(at.x, at.y);
      this.stats = shipStats(ship);
      this.targetIdx = 0; this.hold = null; this.sinceOrbit = 99; this.mining = null; this.channel = null; this.recallHint = false;
      g.mode = 'flight';
      g.cam.zoom = 1.25;
      g.ui.flightStart();
      this.fadeTo(0, 0.6, '#05040a', '');
    });
  }

  // ---------------------------------------------------------------- frame
  update(dt: number) {
    this.tickFade(dt);
    const g = this.game, s = g.s, f = this.f;
    if (!f || g.mode !== 'flight' || !s.ship) return;
    const ship = s.ship;
    this.stats = shipStats(ship);
    // reading a record or the shipyard pauses the flight itself (the colony keeps working)
    if (g.ui.modalOpen()) { g.audio.flight(0, 0, 0, 0, false); return; }
    const inp = this.readInput();
    this.clock += dt;
    const fuel = { v: ship.fuel };

    if (f.phase === 'space') this.spaceInteract(dt, inp);
    if (f.phase === 'space' && f.autopilot) this.autopilotSpace();
    this.keepStation(inp, dt);

    const before = f.phase;
    const ev = stepFlight(f, inp, this.stats, fuel, this.surface(), dt);
    ship.fuel = fuel.v;
    this.sinceOrbit += dt;
    this.turbulence = 0;
    for (const e of ev) this.onEvent(e);
    if (before !== f.phase && f.phase === 'descent') this.beginDescent();

    // audio mix
    const atmo = f.phase === 'ascent' || f.phase === 'descent' ? Math.max(0, 1 - f.alt) : 0;
    const thr = f.phase === 'space' ? Math.max(0, f.sthrottle) : f.phase === 'entry' ? 0.2 : f.throttle;
    const plasma = f.phase === 'entry' ? 0.5 + f.heat * 0.5 : f.phase === 'descent' && f.alt > 0.8 ? (f.alt - 0.8) * 4 : 0;
    g.audio.space = f.phase === 'space' || f.phase === 'entry' ? 1 : Math.min(1, Math.max(0, (f.alt - 0.5) * 2));
    g.audio.flight(thr, atmo, Math.max(this.turbulence, f.phase === 'entry' ? 0.7 : 0), plasma, this.stats.maxSpeed > 100);
    if (f.phase === 'entry' && f.heat > 0.6) g.audio.play('alarm');
    if (f.phase === 'ascent' || f.phase === 'descent') {
      const shake = g.settings.reducedMotion ? 0 : f.throttle * (f.alt < 0.08 ? 3.5 : 1) + this.turbulence * 4;
      g.cam.shake = Math.max(g.cam.shake, shake);
      if (f.throttle > 0.3 && f.alt < 0.06 && !g.settings.reducedMotion) this.dust();
    }
    if (f.phase === 'landed') this.finishLanding();
  }

  private readInput(): FlightInput {
    const inp = this.game.input, f = this.f!;
    const [mx, my] = inp.axis();
    const engine = inp.down.has('Space') || inp.gp.a;
    if (inp.key('KeyP') && this.stats.autopilot) this.toggleAutopilot();
    if (inp.key('Tab')) this.cycleTarget();
    if (inp.key('KeyR') && f.phase === 'space' && ship0(this.game).fuel <= 0) this.recall();
    return {
      engine, mx, my,
      thrust: (inp.is('up') ? 1 : 0) - (inp.is('down') ? 1 : 0) || (inp.gp.y < -0.3 ? 1 : inp.gp.y > 0.3 ? -1 : 0),
      turn: (inp.is('right') ? 1 : 0) - (inp.is('left') ? 1 : 0) || (Math.abs(inp.gp.x) > 0.2 ? inp.gp.x : 0),
      boost: inp.is('dash'),
      pitch: (inp.is('up') ? 1 : 0) - (inp.is('down') ? 1 : 0),
    };
  }

  // ---------------------------------------------------------------- events
  private onEvent(e: FlightEvent) {
    const g = this.game, s = g.s;
    switch (e.e) {
      case 'liftoff':
        g.audio.play('ignite');
        g.ui.toast('Liftoff. Hold <kbd>Space</kbd> to climb — WASD to drift.', 'dim');
        break;
      case 'turbulence': this.turbulence = Math.max(this.turbulence, e.k); break;
      case 'orbit': {
        this.sinceOrbit = 0;
        s.space.flights++;
        g.audio.play('orbit');
        this.flash('#cfefff', 0.05, 0.9);
        if (!s.space.found.includes('orbit')) { s.space.found.push('orbit'); g.unlockLog('orbit', false); }
        g.ui.banner('Orbit', 'Veyrath, from above');
        break;
      }
      case 'entryStart': break;
      case 'entryAbort':
        g.audio.play('thump');
        g.ui.toast('Too steep — the ship skipped off the atmosphere. Hull damaged. Line up and try again.', 'warn');
        this.applyDamage();
        break;
      case 'entryDone':
        this.flash('#ffd8a8', 0.05, 1.1);
        g.audio.play('beep');
        break;
      case 'noFuel':
        g.audio.play('alarm');
        g.ui.toast('Propellant exhausted. Press <kbd>R</kbd> for emergency recall — the Warden-band beacon can tow you home.', 'warn');
        this.recallHint = true;
        break;
      case 'touchdown':
        g.audio.play('thump');
        if (e.hard) g.ui.toast('Hard landing — hull damaged. Repairs at the Launch Complex.', 'warn');
        this.applyDamage();
        break;
    }
  }

  private applyDamage() {
    const f = this.f!, ship = this.game.s.ship!;
    if (f.hullDamage > 0) { ship.hull = Math.max(0.05, ship.hull - f.hullDamage); f.hullDamage = 0; }
  }

  private beginDescent() {
    const f = this.f!, surf = this.surface();
    // come in over the colony from the dawn side so the pad is a short steer away
    const home = surf.pad ?? this.launchSite ?? { x: 2048, y: 2048 };
    f.x = Math.max(200, Math.min(WORLD_W * TILE - 200, home.x - 700));
    f.y = Math.max(200, Math.min(WORLD_H * TILE - 200, home.y - 520));
    this.game.cam.x = f.x; this.game.cam.y = f.y;
    this.game.ui.toast('Entry complete. Steer with WASD to a landing site, <kbd>Space</kbd> to brake. The pad marker guides you home.', 'dim');
  }

  private finishLanding() {
    const g = this.game, s = g.s, f = this.f!, ship = s.ship!;
    const at = f.landedAt!;
    ship.site = at.docked ? null : { x: at.x, y: at.y };
    let msg = at.docked ? 'Docked at the Launch Complex.' : 'Landed.';
    if (at.docked) {
      const got = unload(s);
      const parts = (Object.entries(got) as [ResId, number][]).filter(([, v]) => v > 0).map(([r, v]) => `+${Math.floor(v)} ${RESOURCES[r].name}`);
      if (parts.length) msg += ' Cargo unloaded: ' + parts.join(', ') + '.';
      const fu = refuel(s);
      if (fu > 0) msg += ` Refuelled (${Math.floor(fu)}).`;
      s.flags.docked = true;
    } else msg += ' Return to the pad to unload cargo and refuel.';
    g.ui.toast(msg, 'good');
    g.audio.flightOff();
    g.audio.space = 0;
    g.player.x = at.x + 34; g.player.y = at.y + 30;
    g.companion.x = g.player.x - 20; g.companion.y = g.player.y - 30;
    this.f = null;
    g.mode = 'play';
    g.cam.target = 1.4;
    g.ui.flightEnd();
    g.save();
  }

  /** Out of propellant: beacon tow home, half the cargo jettisoned to make weight. */
  recall() {
    const g = this.game, s = g.s, ship = s.ship!;
    this.fadeTo(1, 0.6, '#05040a', 'Emergency recall — the Warden tows you home', () => {
      for (const k of Object.keys(ship.cargo) as ResId[]) ship.cargo[k] = Math.floor((ship.cargo[k] ?? 0) / 2);
      ship.hull = Math.max(0.05, ship.hull - 0.1);
      const pad = this.surface().pad;
      const at = pad ?? this.launchSite!;
      this.f!.phase = 'landed';
      this.f!.landedAt = { x: at.x, y: at.y, docked: !!pad };
      this.finishLanding();
      this.fadeTo(0, 0.8, '#05040a', '');
    });
  }

  // ---------------------------------------------------------------- space
  navTargets(): NavTarget[] {
    const f = this.f!, t = this.clock, s = this.game.s;
    const out: NavTarget[] = [];
    for (const b of BODIES) out.push({ id: b.id, name: b.name, kind: b.kind, x: b.x, y: 0, z: b.z, r: b.radius, dist: Math.hypot(f.px - b.x, f.pz - b.z) - b.radius });
    for (const p of POIS) {
      if (p.hidden && !this.stats.scan && !s.space.found.includes(p.id)) continue;
      const pp = poiPos(p, t);
      out.push({ id: p.id, name: p.name, kind: p.kind, x: pp.x, y: p.id === 'warden' ? 6 : 0, z: pp.z, r: p.r, dist: Math.max(0, Math.hypot(f.px - pp.x, f.pz - pp.z) - (p.kind === 'field' ? p.r : 0)) });
    }
    return out;
  }

  target(): NavTarget | null {
    const list = this.navTargets();
    return list[this.targetIdx % list.length] ?? null;
  }

  cycleTarget() { this.targetIdx = (this.targetIdx + 1) % this.navTargets().length; this.game.audio.play('beep'); }

  toggleAutopilot() {
    const f = this.f!;
    f.autopilot = !f.autopilot;
    this.game.audio.play('beep');
    this.game.ui.toast(f.autopilot ? `Autopilot engaged → ${this.target()?.name ?? ''}` : 'Autopilot disengaged — manual control.', 'dim');
  }

  private targetVel(id: string) {
    const p = POIS.find((q) => q.id === id);
    return p ? poiVel(p, this.clock) : { x: 0, z: 0 };
  }

  /** Station-keeping: ride along with an orbiting target until manual input. */
  private keepStation(inp: FlightInput, dt: number) {
    const f = this.f!;
    if (!this.hold || f.phase !== 'space') { this.hold = null; return; }
    if (f.autopilot || inp.thrust || inp.turn || this.target()?.id !== this.hold) { this.hold = null; return; }
    const tv = this.targetVel(this.hold);
    // cancel the stabiliser's pull toward rest so relative position is kept exactly
    f.svx = tv.x; f.svz = tv.z;
    void dt;
  }

  private autopilotSpace() {
    const f = this.f!, tg = this.target();
    if (!tg) return;
    const isVey = tg.id === 'veyrath';
    const r = isVey ? entryRange(BODY_BY_ID.veyrath) * 0.85 : tg.kind === 'field' ? 40 : tg.r + (tg.kind === 'planet' || tg.kind === 'moon' ? tg.r * 0.6 : 6);
    const tv = this.targetVel(tg.id);
    f.autoTarget = { x: tg.x, z: tg.z, r, vx: tv.x, vz: tv.z };
    const st = autoSpace(f, this.stats, f.autoTarget);
    if (st.arrived) {
      if (isVey) {
        const err = tryEntry(f, this.stats);
        if (!err) this.game.ui.toast('Autopilot: beginning atmospheric entry.', 'dim');
      } else if (tv.x || tv.z) {
        // an orbiting target: match its motion and keep station until the pilot takes the stick
        f.autopilot = false; this.hold = tg.id;
        f.svx = tv.x; f.svz = tv.z;
        this.game.ui.toast(`Autopilot: holding station with ${tg.name}.`, 'dim');
      } else { f.autopilot = false; this.game.ui.toast(`Autopilot: arrived at ${tg.name}.`, 'dim'); }
    }
  }

  private spaceInteract(dt: number, inp: FlightInput) {
    const g = this.game, s = g.s, f = this.f!, ship = s.ship!;
    const inpE = g.input.is('interact') || g.input.gp.a;
    const tapE = g.input.hit('interact') || g.input.gp.aPressed;
    const tapQ = g.input.hit('scan') || g.input.gp.xPressed;
    void inp;
    this.action = null;
    this.mining = null;
    const t = this.clock;
    // 1. asteroid mining
    const cap = this.stats.cargoCap;
    let bestA = -1, bd = Infinity;
    const shoal = POIS.find((p) => p.id === 'shoal')!;
    if (Math.hypot(f.px - shoal.x, f.pz - shoal.z) < shoal.r + 40) {
      for (let i = 0; i < this.space.asteroids.length; i++) {
        if (this.space.remaining(i, s.space.mined) <= 0) continue;
        const p = this.space.asteroidPos(i, t);
        const d = Math.hypot(p.x - f.px, p.y, p.z - f.pz) - this.space.asteroids[i].size;
        if (d < 16 && d < bd) { bd = d; bestA = i; }
      }
      if (!s.space.found.includes('shoal')) { s.space.found.push('shoal'); g.unlockLog('shoal', false); }
    }
    if (bestA >= 0) {
      const a = this.space.asteroids[bestA];
      if (!cap) this.action = { key: 'E', label: 'Mining needs a cargo pod' };
      else if (cargoTotal(ship) >= cap) this.action = { key: 'E', label: 'Cargo full — return to the pad' };
      else {
        this.action = { key: 'E', label: `Hold to mine ${a.res === 'ore' ? 'Ferrite' : 'Lumen'} (${Math.floor(this.space.remaining(bestA, s.space.mined))})` };
        if (inpE) {
          this.mining = bestA;
          const take = Math.min(MINE_RATE * dt, this.space.remaining(bestA, s.space.mined), cap - cargoTotal(ship));
          s.space.mined[bestA] = (s.space.mined[bestA] ?? 0) + take;
          ship.cargo[a.res] = (ship.cargo[a.res] ?? 0) + take;
          g.audio.play('laser');
        }
      }
      return;
    }
    // 2. points of interest
    for (const p of POIS) {
      if (p.kind === 'field') continue;
      if (p.hidden && !this.stats.scan) continue;
      const pp = poiPos(p, t);
      if (Math.hypot(pp.x - f.px, pp.z - f.pz) > p.r * 1.8) continue;
      if (s.space.found.includes(p.id)) { this.action = { key: 'E', label: `${p.name} — nothing more to learn here` }; this.channel = null; return; }
      const dur = CHANNEL_TIME[p.id] ?? 2.5;
      if (inpE) {
        this.channel = this.channel?.id === p.id ? this.channel : { id: p.id, t: 0 };
        this.channel.t += dt;
        g.audio.play('channel');
        if (this.channel.t >= dur) { this.completePoi(p.id); this.channel = null; }
      } else this.channel = null;
      this.action = { key: 'E', label: `Hold — ${p.action}: ${p.name}`, progress: this.channel ? this.channel.t / dur : 0 };
      return;
    }
    this.channel = null;
    // 3. planets: entry or scan
    for (const b of BODIES) {
      const d = Math.hypot(f.px - b.x, f.pz - b.z);
      if (b.landable && d < entryRange(b)) {
        this.action = { key: 'E', label: `Begin atmospheric entry — ${b.name}` };
        if (tapE) {
          const err = tryEntry(f, this.stats);
          if (err) g.ui.toast(err, 'warn'); else { g.audio.play('beep'); g.ui.toast('Entry: keep the nose inside the corridor with <kbd>W</kbd>/<kbd>S</kbd>.', 'dim'); }
        }
        return;
      }
      if (!b.landable && d < b.radius * 3.2) {
        if (!s.space.found.includes(b.id)) {
          this.action = { key: 'Q', label: `Scan ${b.name}` };
          if (tapQ) this.completeScan(b.id);
        } else if (b.heatRequired > this.stats.heat && d < entryRange(b)) {
          this.action = { key: 'E', label: `${b.name}: entry impossible — refractory shielding required` };
          if (tapE) { g.ui.toast(tryEntry(f, this.stats) ?? '', 'warn'); g.audio.play('error'); }
        }
        return;
      }
    }
  }

  private completePoi(id: string) {
    const g = this.game, s = g.s, ship = s.ship!;
    s.space.found.push(id);
    g.audio.play('discover');
    this.scanFlash = 1;
    if (id === 'warden') {
      s.res.data += 150; s.run.produced.data += 150;
      g.unlockLog('warden', true);
      g.ui.toast('+150 Data. Warden Avionics can now be researched.', 'good');
    } else if (id === 'kestrel') {
      const cap = this.stats.cargoCap;
      const take = cap ? Math.min(150, cap - cargoTotal(ship)) : 0;
      if (take > 0) ship.cargo.alloy = (ship.cargo.alloy ?? 0) + take;
      g.unlockLog('kestrel', true);
      g.ui.toast(`Ion drive schematics recovered${take > 0 ? ` · +${Math.floor(take)} salvaged alloy in the hold` : ''}. Research Lattice Ion Drive.`, 'good');
    } else if (id === 'echo') {
      s.prestige.shards += 2; s.prestige.totalShards += 2;
      g.unlockLog('echo', true);
      g.ui.toast('+2 Quantum Shards. They will still be yours after the next Rebirth.', 'good');
    }
  }

  private completeScan(id: string) {
    const g = this.game, s = g.s;
    s.space.found.push(id);
    const data = id === 'ignaros' ? 120 : 60;
    s.res.data += data; s.run.produced.data += data;
    g.audio.play('scan');
    setTimeout(() => g.audio.play('discover'), 500);
    this.scanFlash = 1;
    g.unlockLog(id, false);
    g.ui.toast(`<b>${BODY_BY_ID[id].name}</b> surveyed · +${data} Data`, 'scan');
  }

  // ---------------------------------------------------------------- render (3D)
  render3D(dt: number) {
    const f = this.f!, g = this.game;
    this.scanFlash = Math.max(0, this.scanFlash - dt);
    this.space.frame({
      f, t: this.clock, dt, scanner: !!this.stats.scan, mining: this.mining, mined: g.s.space.mined,
      reducedMotion: g.settings.reducedMotion, sinceOrbit: this.sinceOrbit, channel: this.channel?.id ?? null,
    });
  }

  // ---------------------------------------------------------------- fades
  fadeTo(to: number, dur: number, color: string, text: string, then?: () => void) {
    this.fade.color = color; if (text || to > 0) this.fade.text = text;
    this.fadeAnim = { t: 0, dur, from: this.fade.a, to, then };
    if (dur <= 0) { this.fade.a = to; this.fadeAnim = null; then?.(); }
  }
  private flash(color: string, inDur: number, outDur: number) {
    this.fadeTo(0.95, inDur, color, '', () => this.fadeTo(0, outDur, color, ''));
  }
  private tickFade(dt: number) {
    const a = this.fadeAnim;
    if (!a) return;
    a.t += dt;
    const k = Math.min(1, a.t / Math.max(1e-3, a.dur));
    this.fade.a = a.from + (a.to - a.from) * k;
    if (k >= 1) { this.fadeAnim = null; if (a.to === 0) this.fade.text = ''; a.then?.(); }
  }

  private dust() {
    const f = this.f!, fx = this.game.fx;
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * Math.PI * 2, sp = 120 + Math.random() * 160;
      fx.spawn({ x: f.x + Math.cos(a) * 20, y: f.y + Math.sin(a) * 10, z: 2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.55, max: 1.1, size: 7 + Math.random() * 8, color: '#b8ae9c', kind: 2, drag: 1.6 });
    }
  }

  get recallAvailable() { return this.recallHint && !!this.f && this.f.phase === 'space' && ship0(this.game).fuel <= 0; }
}

const ship0 = (g: Game) => g.s.ship!;
