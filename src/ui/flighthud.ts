import type { Game } from '../game';
import { RESOURCES, type ResId } from '../data/resources';
import { BODY_BY_ID } from '../data/system';
import { corridorWidth, ENTRY_TIME } from '../flight/physics';
import { cargoTotal } from '../sim/ship';

const $ = (id: string) => document.getElementById(id)!;

const PHASE_TITLE: Record<string, [string, string]> = {
  ascent: ['Ascent', 'Veyrath · lower atmosphere'],
  space: ['Orbit', 'Veyrath system'],
  entry: ['Atmospheric entry', 'Hold the corridor'],
  descent: ['Descent', 'Choose a landing site'],
  landed: ['Touchdown', ''],
};

/** The cockpit instrument layer. A different layout per phase; nothing shared with the colony HUD. */
export class FlightHUD {
  private root = $('flight-hud');
  private tick = 0;
  private built = '';

  constructor(private game: Game) {}

  show(on: boolean) { this.root.classList.toggle('show', on); this.built = ''; }

  private build(phase: string) {
    this.built = phase;
    const [title, sub] = PHASE_TITLE[phase] ?? ['', ''];
    const surface = phase === 'ascent' || phase === 'descent';
    this.root.dataset.phase = phase;
    this.root.innerHTML = `
      <div class="fh-title"><div class="t">${title}</div><div class="s" id="fh-sub">${sub}</div></div>
      <div class="fh-tape" id="fh-tape">
        <div class="label">${surface ? 'Altitude' : phase === 'entry' ? 'Altitude' : 'Velocity'}</div>
        <div class="big mono" id="fh-big">0</div>
        <div class="unit" id="fh-unit">${surface || phase === 'entry' ? 'km' : 'm/s'}</div>
        <div class="label" style="margin-top:.8em">${surface ? 'Vertical' : phase === 'space' ? 'Heading' : 'Speed'}</div>
        <div class="mono mid" id="fh-v">0</div>
        ${surface ? '<div class="alt-scale"><i id="fh-altmark"></i><span style="top:0">80</span><span style="top:50%">40</span><span style="top:100%">0</span><b class="cloud" title="cloud deck"></b></div>' : ''}
      </div>
      <div class="fh-cluster">
        <div class="g"><div class="label">Propellant</div><div class="bar"><i id="fh-fuel"></i></div><div class="mono n" id="fh-fueln"></div></div>
        <div class="g"><div class="label">Hull</div><div class="bar hull"><i id="fh-hull"></i></div><div class="mono n" id="fh-hulln"></div></div>
        <div class="g" id="fh-cargo-g"><div class="label">Cargo</div><div class="bar cargo"><i id="fh-cargo"></i></div><div class="mono n" id="fh-cargon"></div></div>
        <div class="g thr"><div class="label">Throttle</div><div class="thr-arc"><i id="fh-thr"></i></div></div>
      </div>
      ${phase === 'space' ? '<div class="fh-nav" id="fh-nav"></div><div class="fh-bracket" id="fh-bracket"><div class="br"></div><div class="nm" id="fh-bname"></div></div>' : ''}
      ${phase === 'entry' ? '<div class="fh-corr"><div class="label">Entry corridor</div><div class="track"><i class="band" id="fh-band"></i><i class="mark" id="fh-mark"></i></div><div class="label" style="margin-top:.6em">Heat</div><div class="bar heat"><i id="fh-heat"></i></div><div class="label" style="margin-top:.6em">Progress</div><div class="bar"><i id="fh-prog"></i></div></div>' : ''}
      ${phase === 'descent' ? '<div class="fh-land" id="fh-land"></div>' : ''}
      <div class="fh-action" id="fh-action"></div>
      <div class="fh-keys" id="fh-keys"></div>`;
  }

  update(dt: number) {
    const g = this.game, d = g.director, f = d.f;
    const fade = $('fade');
    fade.style.opacity = String(d.fade.a);
    fade.style.background = d.fade.color;
    fade.style.pointerEvents = d.fade.a > 0.5 ? 'auto' : 'none';
    ($('fade-text')).textContent = d.fade.text;
    if (!f || g.mode !== 'flight' || !g.s.ship) return;
    if (this.built !== f.phase) this.build(f.phase);
    const ship = g.s.ship, st = d.stats;
    const surface = f.phase === 'ascent' || f.phase === 'descent';
    // per-frame: bracket + corridor
    if (f.phase === 'space') this.bracket();
    if (f.phase === 'entry') {
      const w = corridorWidth(st.heat);
      const band = $('fh-band'), mark = $('fh-mark');
      const toPct = (v: number) => (1 - (v + 1) / 2) * 100;
      band.style.top = toPct(f.corridor + w) + '%';
      band.style.height = w * 100 + '%';
      mark.style.top = toPct(f.pitch) + '%';
      mark.classList.toggle('out', Math.abs(f.pitch - f.corridor) > w);
      ($('fh-heat') as HTMLElement).style.width = Math.min(100, f.heat * 100) + '%';
      ($('fh-prog') as HTMLElement).style.width = Math.min(100, (f.entryT / ENTRY_TIME) * 100) + '%';
    }
    this.tick += dt;
    if (this.tick < 1 / 15) return;
    this.tick = 0;
    const big = $('fh-big'), v = $('fh-v');
    if (surface) {
      big.textContent = (f.alt * 80).toFixed(f.alt < 0.125 ? 2 : 1);
      v.textContent = `${f.vAlt >= 0 ? '+' : ''}${(f.vAlt * 800).toFixed(0)} m/s`;
      v.className = 'mono mid ' + (f.phase === 'descent' && f.alt < 0.15 && -f.vAlt > 0.05 ? 'bad' : '');
      const m = document.getElementById('fh-altmark'); if (m) m.style.top = (100 - Math.min(1, f.alt) * 100) + '%';
    } else if (f.phase === 'space') {
      const sp = Math.hypot(f.svx, f.svz);
      big.textContent = (sp * 110).toFixed(0);
      const hd = ((f.heading * 180 / Math.PI) % 360 + 360) % 360;
      v.textContent = `${hd.toFixed(0).padStart(3, '0')}°`;
    } else if (f.phase === 'entry') {
      big.textContent = (80 + (1 - f.entryT / ENTRY_TIME) * 40).toFixed(0);
      v.textContent = `${(7.4 - (f.entryT / ENTRY_TIME) * 5).toFixed(1)} km/s`;
    }
    ($('fh-fuel') as HTMLElement).style.width = (st.fuelCap ? (ship.fuel / st.fuelCap) * 100 : 0) + '%';
    $('fh-fueln').textContent = `${Math.floor(ship.fuel)} / ${st.fuelCap}`;
    ($('fh-fuel').parentElement as HTMLElement).classList.toggle('low', ship.fuel < st.fuelCap * 0.2);
    ($('fh-hull') as HTMLElement).style.width = ship.hull * 100 + '%';
    $('fh-hulln').textContent = `${Math.round(ship.hull * 100)}%`;
    const cargoG = $('fh-cargo-g');
    cargoG.style.display = st.cargoCap ? '' : 'none';
    if (st.cargoCap) {
      const ct = cargoTotal(ship);
      ($('fh-cargo') as HTMLElement).style.width = (ct / st.cargoCap) * 100 + '%';
      const parts = (Object.entries(ship.cargo) as [ResId, number][]).filter(([, n]) => n >= 1).map(([r, n]) => `<span style="color:${RESOURCES[r].color}">${Math.floor(n)}</span>`).join(' · ');
      $('fh-cargon').innerHTML = parts || `0 / ${st.cargoCap}`;
    }
    const thr = f.phase === 'space' ? Math.max(0, f.sthrottle) : f.throttle;
    ($('fh-thr') as HTMLElement).style.height = thr * 100 + '%';
    const sub = $('fh-sub');
    if (f.phase === 'space') {
      const near = Object.values(BODY_BY_ID).map((b) => ({ b, dd: Math.hypot(f.px - b.x, f.pz - b.z) - b.radius })).sort((a, c) => a.dd - c.dd)[0];
      sub.textContent = `${near.dd < near.b.radius * 2 ? 'Near ' + near.b.name : 'Deep space'} · Veyrath system${f.autopilot ? ' · AUTOPILOT' : ''}`;
      this.nav();
    } else if (f.phase === 'descent') {
      const err = d.surface().landingError(f.x, f.y);
      const pad = d.surface().pad;
      const dist = pad ? Math.hypot(pad.x - f.x, pad.y - f.y) : 0;
      $('fh-land').innerHTML = `<div class="label">Landing computer</div>
        <div class="st ${err ? 'bad' : 'ok'}">${err ?? (pad && dist < 46 ? 'On the pad — dock and refuel' : 'Surface acceptable')}</div>
        <div class="sm">${f.alt < 0.15 && -f.vAlt > 0.05 ? '<span class="bad">Sink rate high — brake with Space</span>' : f.hoverReason ? 'Holding hover — move to clear ground' : `Touchdown limit ${(0.05 * 800).toFixed(0)} m/s`}</div>
        ${f.autopilot ? '<div class="sm" style="color:var(--cyan)">Autopilot landing at the pad</div>' : ''}`;
      sub.textContent = f.autopilot ? 'Autopilot · returning to the pad' : 'Choose a landing site';
    }
    // action prompt
    const act = $('fh-action');
    const a = d.action;
    if (f.phase === 'space' && (a || d.recallAvailable)) {
      const p = a?.progress ?? 0;
      act.innerHTML = d.recallAvailable ? '<kbd>R</kbd> Emergency recall' : `<kbd>${a!.key}</kbd> ${a!.label}${p > 0 ? `<div class="pbar"><i style="width:${p * 100}%"></i></div>` : ''}`;
      act.classList.add('show');
    } else if (f.phase === 'ascent' && f.alt < 0.003 && f.throttle < 0.1) {
      act.innerHTML = '<kbd>Space</kbd> hold to ignite and climb'; act.classList.add('show');
    } else act.classList.remove('show');
    // controls
    const k = $('fh-keys');
    const ap = st.autopilot ? `<span><kbd>P</kbd> autopilot${f.autopilot ? ' (on)' : ''}</span>` : '';
    k.innerHTML = f.phase === 'space'
      ? `<span><kbd>W</kbd><kbd>S</kbd> thrust · brake</span><span><kbd>A</kbd><kbd>D</kbd> turn</span><span><kbd>Shift</kbd> boost</span><span><kbd>Tab</kbd> target</span>${ap}`
      : f.phase === 'entry' ? '<span><kbd>W</kbd><kbd>S</kbd> keep the nose inside the corridor</span>'
      : `<span><kbd>Space</kbd> ${f.phase === 'ascent' ? 'main engine' : 'brake'}</span><span><kbd>WASD</kbd> translate</span>${f.phase === 'descent' ? ap : ''}`;
  }

  private nav() {
    const d = this.game.director;
    const list = d.navTargets();
    const sel = d.targetIdx % list.length;
    const fmtD = (u: number) => u < 1 ? 'here' : `${(u * 0.1).toFixed(u < 100 ? 1 : 0)} Mm`;
    const found = this.game.s.space.found;
    $('fh-nav').innerHTML = `<div class="label">Navigation <span style="float:right"><kbd>Tab</kbd></span></div>` + list.map((t, i) =>
      `<div class="nv ${i === sel ? 'sel' : ''}"><i class="k-${t.kind}"></i><span class="n">${t.name}${found.includes(t.id) ? '' : ' <em>new</em>'}</span><span class="mono d">${fmtD(t.dist)}</span></div>`).join('');
  }

  private bracket() {
    const d = this.game.director;
    const t = d.target();
    const el = document.getElementById('fh-bracket');
    if (!el || !t) return;
    const p = d.space.project(t.x, t.y, t.z);
    const W = window.innerWidth, H = window.innerHeight, m = 50;
    let x = p.x, y = p.y;
    const off = !p.on || x < m || x > W - m || y < m || y > H - m;
    if (off) {
      let dx = x - W / 2, dy = y - H / 2;
      if (!p.on) { dx = -dx; dy = -dy; }
      const k = Math.min((W / 2 - m) / Math.abs(dx || 1), (H / 2 - m) / Math.abs(dy || 1));
      x = W / 2 + dx * k; y = H / 2 + dy * k;
      el.style.setProperty('--ang', Math.atan2(dy, dx) + 'rad');
    }
    el.classList.toggle('off', off);
    el.style.left = x + 'px'; el.style.top = y + 'px';
    $('fh-bname').textContent = `${t.name} · ${t.dist < 1 ? 'here' : (t.dist * 0.1).toFixed(1) + ' Mm'}`;
  }
}
