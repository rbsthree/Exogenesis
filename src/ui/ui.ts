import type { Game } from '../game';
import { fmt, fmtRate, fmtTime } from '../core/format';
import { ACTION_LABELS, type Action, defaultSettings, keyLabel } from '../core/settings';
import { hasResearch, TILE, upg } from '../core/state';
import { BUILD_ORDER, BUILDINGS, type BuildingType } from '../data/buildings';
import { LOGS } from '../data/logs';
import { RESEARCH, RESEARCH_BY_ID } from '../data/research';
import { type Cost, RES_ORDER, RESOURCES, type ResId } from '../data/resources';
import { LATTICE, LATTICE_BY_ID } from '../data/upgrades';
import { renderIcon } from '../render/buildings';
import {
  buildCost, canAfford, computePower, energyCap, isUnlocked, netRates, nextShardHint, powerSnapshot, researchState,
  shardPreview, sunLevel, tierDef, upgradeCost,
} from '../sim/economy';
import { EXPEDITION, expeditionActive, OBJECTIVES } from '../sim/objectives';
import { MODULES, MODULE_BY_ID, SLOT_INFO, SLOTS } from '../data/ship';
import { canInstall, canLaunch, cargoTotal, LAUNCH_FUEL, LAUNCH_MSG, moduleIn, repairCost, shipStats } from '../sim/ship';
import { drawShip2D } from '../render/ship2d';
import { FlightHUD } from './flighthud';
import { centerOf } from '../world/world';

const $ = (id: string) => document.getElementById(id)!;
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));

function costHtml(s: { res: Record<ResId, number> }, c: Cost): string {
  return '<div class="costs">' + Object.entries(c).map(([r, v]) => {
    const short = s.res[r as ResId] < (v as number);
    return `<span class="cost ${short ? 'short' : ''}"><i class="chip" style="background:${RESOURCES[r as ResId].color}"></i>${fmt(v as number)} ${RESOURCES[r as ResId].name}</span>`;
  }).join('') + '</div>';
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

interface Float { el: HTMLElement; x: number; y: number; t: number }

export class UI {
  private shown: Record<string, number> = {};
  private tick = 0;
  private floats: Float[] = [];
  private icons = new Map<string, HTMLCanvasElement>();
  private modal: string | null = null;
  private seenBuild = new Set<string>();
  private lastObjective = -1;
  private inspectKey = '';
  private mm: CanvasRenderingContext2D;
  private minimapOn = true;
  private transTimer = 0;
  private researchSel: string | null = null;
  private latticeSel: string | null = null;
  private latticeFromRebirth = false;
  private flightHud: FlightHUD;
  private shipyardTick = 0;
  private shipyardKey = '';

  constructor(private game: Game) {
    this.mm = ($('minimap') as HTMLCanvasElement).getContext('2d')!;
    this.flightHud = new FlightHUD(game);
    // Delegated actions survive innerHTML rebuilds (pointerdown so periodic refresh can't eat clicks).
    document.addEventListener('pointerdown', (e) => {
      const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!el || (el as HTMLButtonElement).disabled) return;
      e.preventDefault();
      this.act(el.dataset.act!, el.dataset.arg ?? '');
    });
    document.addEventListener('mouseover', (e) => {
      const el = (e.target as HTMLElement).closest('[data-hover]') as HTMLElement | null;
      if (el) this.hover(el.dataset.hover!, el.dataset.arg ?? '');
    });
    document.addEventListener('mouseout', (e) => {
      const el = (e.target as HTMLElement).closest('[data-hover="build"]');
      if (el) $('build-tip').classList.remove('show');
    });
    this.applyScale();
  }

  applyScale() {
    document.documentElement.style.setProperty('--ui-scale', String(this.game.settings.uiScale));
    document.body.classList.toggle('reduced-motion', this.game.settings.reducedMotion);
  }

  // ------------------------------------------------ actions
  private act(a: string, arg: string) {
    const g = this.game;
    if (a !== 'noop') g.audio.play('click');
    switch (a) {
      case 'continue': this.hideTitle(); g.startPlaying(false); break;
      case 'new':
        if (g.saves.hasSave() && arg !== 'confirm') { this.confirmNew(); return; }
        this.closeModals(); this.hideTitle(); g.startPlaying(true); break;
      case 'settings': this.openSettings(); break;
      case 'close': this.closeModals(); break;
      case 'build': {
        const t = arg as BuildingType;
        this.seenBuild.add(t);
        g.setBuild(g.buildType === t ? null : t);
        break;
      }
      case 'upgrade': { const b = g.s.buildings.find((q) => q.id === +arg); if (b) g.upgrade(b); this.inspectKey = ''; break; }
      case 'toggle': { const b = g.s.buildings.find((q) => q.id === +arg); if (b) b.enabled = !b.enabled; this.inspectKey = ''; break; }
      case 'decon': { const b = g.s.buildings.find((q) => q.id === +arg); if (b) g.deconstruct(b); break; }
      case 'collect': { const b = g.s.buildings.find((q) => q.id === +arg); if (b) g.collectFrom(b, 9999); break; }
      case 'closeInspect': g.inspectId = null; break;
      case 'rebirthConfirm': this.confirmRebirth(); break;
      case 'rebirthGo': g.beginRebirth(); break;
      case 'research': if (g.doResearch(arg)) this.openResearch(arg); break;
      case 'rsel': this.researchSel = arg; this.openResearch(arg); break;
      case 'openResearch': this.openResearch(); break;
      case 'openArchive': this.openArchive(); break;
      case 'openLattice': this.openLattice(false); break;
      case 'menu': this.openMenu(); break;
      case 'log': this.openArchive(arg); break;
      case 'trans': this.openArchive(arg); break;
      case 'lbuy':
        if (g.buyLattice(arg)) { this.latticeSel = arg; this.renderLattice(arg); }
        break;
      case 'lsel': this.latticeSel = arg; this.renderLatticeSide(); break;
      case 'beginCycle': g.beginCycle(); break;
      case 'saveNow': if (g.save()) this.toast('Game saved.', 'good'); break;
      case 'quitTitle': g.save(); this.closeModals(); g.mode = 'title'; $('hud').classList.add('hidden'); this.showTitle(true); break;
      case 'export': {
        const ta = document.getElementById('save-text') as HTMLTextAreaElement;
        ta.value = g.saves.exportString((g.save(), g.s));
        ta.select();
        navigator.clipboard?.writeText(ta.value).then(() => this.toast('Save copied to clipboard.', 'good'), () => {});
        break;
      }
      case 'import': {
        const ta = document.getElementById('save-text') as HTMLTextAreaElement;
        const st = g.saves.importString(ta.value);
        if (!st) { this.toast('That save string is invalid or corrupted.', 'warn'); g.audio.play('error'); return; }
        g.saves.backup(g.s);
        g.s = st; g.saves.write(st); g.loadWorld(); this.closeModals(); this.refreshAll();
        this.toast('Save imported. Your previous game was kept as a backup.', 'good');
        break;
      }
      case 'wipe':
        if (arg !== 'confirm') { (document.querySelector('[data-act="wipe"]') as HTMLElement).dataset.arg = 'confirm'; (document.querySelector('[data-act="wipe"]') as HTMLElement).textContent = 'Click again to erase'; return; }
        g.saves.wipe(); location.reload(); break;
      case 'set': this.setSetting(arg); break;
      case 'rebind': this.rebind(arg as Action); break;
      case 'resetKeys': g.settings.keys = defaultSettings().keys; g.saveSettings(); this.openSettings(); break;
      case 'skipIntro': this.endIntro(); break;
      case 'shipyard': this.openShipyard(); break;
      case 'install': {
        const id = arg;
        if (g.installModule(id)) { this.toast(`<b>${MODULE_BY_ID[id].name}</b> installed.`, 'good'); }
        else g.audio.play('error');
        this.openShipyard();
        break;
      }
      case 'refuel': g.shipRefuel(); this.openShipyard(); break;
      case 'repair': g.shipRepair(); this.openShipyard(); break;
      case 'launch': this.closeModals(); g.director.board(); break;
    }
  }

  private hover(kind: string, arg: string) {
    if (kind === 'build') this.showBuildTip(arg as BuildingType);
    if (kind === 'rnode' && this.modal === 'research') { this.researchSel = arg; this.renderResearchSide(); this.markSel(); }
    if (kind === 'lnode' && this.modal === 'lattice') { this.latticeSel = arg; this.renderLatticeSide(); }
  }

  // ------------------------------------------------ title & intro
  showTitle(hasSave: boolean) {
    const s = this.game.s;
    $('title').innerHTML = `
      <div class="logo">EXOGENESIS</div>
      <div class="tag">BEYOND THE VEIL</div>
      <div class="rule"></div>
      <div class="menu">
        ${hasSave ? `<button class="tbtn main" data-act="continue">Continue</button>` : ''}
        <button class="tbtn ${hasSave ? '' : 'main'}" data-act="new">New Expedition</button>
        <button class="tbtn" data-act="settings">Settings</button>
      </div>
      <div class="foot">${hasSave ? `Cycle ${ROMAN[s.prestige.rebirths + 1] ?? s.prestige.rebirths + 1} · ${fmtTime(s.played)} on Veyrath` : 'Headphones recommended'}</div>`;
  }

  hideTitle() { $('title').innerHTML = ''; $('hud').classList.remove('hidden'); }

  private confirmNew() {
    this.openModal('confirm', `<div class="modal" style="width:420px"><header><h2>New expedition?</h2><button class="x" data-act="close">×</button></header>
      <div class="body"><p style="color:var(--ink-dim);line-height:1.5">This replaces your current game, including Quantum Shards. A safety copy of the old save is kept, but only one.</p>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:1em"><button class="btn" data-act="close">Cancel</button><button class="btn danger" data-act="new" data-arg="confirm">Start over</button></div></div></div>`);
  }

  cinematicIntro() {
    const el = $('intro');
    const lines = [
      ['Nadir Galaxy · uncharted system', 'small'],
      ['Your ship is gone.', ''],
      ['One drone answers. The fabricator still hums.', ''],
      ['And beneath the crystal, something is calling.', ''],
    ];
    el.innerHTML = lines.map(([t, c]) => `<div class="line ${c}">${t}</div>`).join('') + '<div class="skip">click to skip</div>';
    el.classList.remove('fade');
    el.onclick = () => this.endIntro();
    const ls = el.querySelectorAll('.line');
    ls.forEach((l, i) => setTimeout(() => l.classList.add('on'), 400 + i * 1500));
    setTimeout(() => this.endIntro(), 400 + lines.length * 1500 + 1600);
  }

  private endIntro() {
    const el = $('intro');
    if (!el.innerHTML) return;
    el.classList.add('fade');
    setTimeout(() => { el.innerHTML = ''; el.classList.remove('fade'); }, 1700);
  }

  cycleIntro(n: number) {
    const el = $('intro');
    el.innerHTML = `<div class="line small">Cycle ${ROMAN[n + 1] ?? n + 1}</div><div class="line">Veyrath remembers.</div>`;
    el.style.background = 'rgba(6,3,16,1)';
    el.classList.remove('fade');
    el.querySelectorAll('.line').forEach((l, i) => setTimeout(() => l.classList.add('on'), 200 + i * 700));
    setTimeout(() => { el.classList.add('fade'); setTimeout(() => { el.innerHTML = ''; el.style.background = ''; el.classList.remove('fade'); }, 1700); }, 2600);
  }

  // ------------------------------------------------ per-frame
  update(dt: number) {
    const g = this.game;
    this.updateFloats(dt);
    this.flightHud.update(dt);
    $('hud').classList.toggle('cinematic', g.mode === 'rebirth');
    if (g.mode === 'flight') {
      this.tick += dt;
      if (this.tick >= 0.1) { this.tick = 0; if (this.transTimer > 0) { this.transTimer -= 0.1; if (this.transTimer <= 0) $('transmission').classList.remove('show'); } }
      return;
    }
    if (g.mode !== 'play') return;
    this.tick += dt;
    this.updatePrompt();
    this.positionInspect();
    if (this.tick < 0.1) return;
    this.tick = 0;
    this.updateResources();
    this.updatePower();
    this.updateClock();
    this.updateObjective();
    this.updateBuildAffordability();
    this.renderInspect();
    if (this.minimapOn) g.renderer.drawMinimap(this.mm, 336);
    if (this.modal === 'research') this.updateResearchAfford();
    if (this.modal === 'shipyard') { this.shipyardTick += 0.1; if (this.shipyardTick > 0.5) { this.shipyardTick = 0; this.openShipyard(true); } }
    this.updateMenuButtons();
    g.audio.update(this.machineProximity(), false);
    g.audio.intensity = Math.min(1, g.s.buildings.length / 20);
    if (this.transTimer > 0) { this.transTimer -= 0.1; if (this.transTimer <= 0) $('transmission').classList.remove('show'); }
  }

  private machineProximity(): number {
    const g = this.game;
    let v = 0;
    for (const b of g.s.buildings) {
      if (b.build < 1 || !b.enabled || b.type === 'solar' || b.type === 'battery') continue;
      const c = centerOf(b);
      const d = Math.hypot(c.x - g.player.x, c.y - g.player.y);
      v += Math.max(0, 1 - d / 320);
    }
    return Math.min(4, v);
  }

  refreshAll() {
    this.refreshBuildBar();
    this.lastObjective = -1;
    this.inspectKey = '';
    this.updateResources(true);
    this.updateMenuButtons(true);
  }

  private resVisible(r: ResId): boolean {
    const s = this.game.s;
    if (r === 'ore' || r === 'crystal') return true;
    if (r === 'alloy') return hasResearch(s, 'metallurgy') || s.res.alloy > 0;
    if (r === 'data') return s.res.data > 0 || s.research.length > 0 || s.run.scans > 0;
    if (r === 'relic') return s.res.relic > 0 || !!s.flags.artifactFound;
    if (r === 'fuel') return s.res.fuel > 0 || hasResearch(s, 'propellant');
    return false;
  }

  private updateResources(force = false) {
    const g = this.game, s = g.s;
    const strip = $('res-strip');
    const vis = RES_ORDER.filter((r) => this.resVisible(r));
    const key = vis.join(',');
    if (force || strip.dataset.key !== key) {
      strip.dataset.key = key;
      strip.innerHTML = vis.map((r) => `<div class="res" id="res-${r}"><div class="name label"><i class="chip" style="background:${RESOURCES[r].color}"></i>${RESOURCES[r].name}</div><div class="val"></div><div class="rate"></div></div>`).join('');
      for (const r of vis) this.shown[r] = s.res[r];
    }
    const rates = netRates(s, g.world.econContext(s));
    for (const r of vis) {
      const el = document.getElementById('res-' + r);
      if (!el) continue;
      const prev = this.shown[r] ?? 0;
      const target = s.res[r];
      const next = Math.abs(target - prev) < 0.05 ? target : prev + (target - prev) * 0.35;
      if (Math.floor(next) > Math.floor(prev) + 0.5 && target - prev > 3) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
      this.shown[r] = next;
      (el.children[1] as HTMLElement).textContent = fmt(next, r === 'relic' ? 0 : 1);
      const rate = rates[r];
      const rEl = el.children[2] as HTMLElement;
      rEl.textContent = r === 'relic' ? '' : fmtRate(rate);
      rEl.className = 'rate ' + (rate > 0.005 ? 'pos' : rate < -0.005 ? 'neg' : '');
    }
  }

  private updatePower() {
    const s = this.game.s;
    const el = $('power');
    const relevant = s.buildings.some((b) => b.type !== 'pod' && b.type !== 'rig') || s.buildings.some((b) => b.tier > 1);
    el.classList.toggle('hidden', !relevant);
    if (!relevant) return;
    const p = powerSnapshot();
    const full = computePower(s);
    const cap = energyCap(s);
    const deficit = p.satisfaction < 0.999;
    el.classList.toggle('deficit', deficit);
    const max = Math.max(full.supply, full.demand, 1);
    el.innerHTML = `<div class="row"><span class="label">Power grid</span><span class="mono state">${deficit ? `${Math.round(p.satisfaction * 100)}% · DEFICIT` : full.supply >= full.demand ? 'STABLE' : 'ON RESERVE'}</span></div>
      <div class="row" style="margin-top:.2em"><span class="mono" style="color:var(--cyan)">${full.supply.toFixed(1)} supply</span><span class="mono" style="color:var(--amber)">${full.demand.toFixed(1)} demand</span></div>
      <div class="bars"><div class="bar"><i style="width:${(full.supply / max) * 100}%"></i></div><div class="bar demand"><i style="width:${(full.demand / max) * 100}%"></i></div>
      <div class="bar store"><i style="width:${(s.energy / cap) * 100}%"></i></div></div>
      <div class="row" style="margin-top:.3em"><span class="label" style="font-size:.7em">Stored</span><span class="mono" style="color:var(--ink-dim);font-size:.85em">${fmt(s.energy)} / ${fmt(cap)}</span></div>`;
  }

  private updateClock() {
    const s = this.game.s;
    const day = Math.floor(s.clock / 360) + 1;
    const hours = ((s.clock % 360) / 360) * 24;
    const hh = Math.floor(hours), mm = Math.floor((hours - hh) * 60);
    const sun = sunLevel(s.clock);
    const ang = ((s.clock % 360) / 360) * Math.PI * 2 + Math.PI / 2;
    const sx = 13 + Math.cos(ang) * 8, sy = 13 + Math.sin(ang) * 8;
    $('clock').innerHTML = `<svg class="dial" viewBox="0 0 26 26"><circle cx="13" cy="13" r="11" fill="none" stroke="rgba(235,230,220,.18)"/>
      <path d="M2 13 A11 11 0 0 1 24 13" fill="${sun > 0 ? 'rgba(255,200,120,.08)' : 'rgba(120,130,255,.08)'}"/>
      <circle cx="${sx}" cy="${sy}" r="3" fill="${sun > 0.02 ? '#ffd08a' : '#c8d0ff'}"/></svg>
      <div><div class="planet">VEYRATH</div><div class="time">Day ${day} · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}${s.prestige.rebirths ? ` · Cycle ${ROMAN[s.prestige.rebirths + 1] ?? ''}` : ''}</div></div>`;
  }

  private updateMenuButtons(force = false) {
    const s = this.game.s;
    const avail = RESEARCH.some((r) => researchState(s, r.id) === 'available' && canAfford(s, r.cost));
    const key = `${avail}-${s.prestige.rebirths}-${s.prestige.shards}-${s.logs.length}`;
    const el = $('menu-buttons');
    if (!force && el.dataset.key === key) return;
    el.dataset.key = key;
    const k = this.game.settings.keys;
    el.innerHTML = `
      <button class="mbtn ${avail ? 'attn' : ''}" data-act="openResearch">Datapad<kbd>${keyLabel(k.research[0])}</kbd></button>
      ${s.prestige.rebirths > 0 ? `<button class="mbtn ${s.prestige.shards > 0 ? 'attn' : ''}" data-act="openLattice">Lattice<kbd>${keyLabel(k.lattice[0])}</kbd></button>` : ''}
      <button class="mbtn" data-act="openArchive">Archive<kbd>${keyLabel(k.archive[0])}</kbd></button>
      <button class="mbtn" data-act="menu">Menu<kbd>Esc</kbd></button>`;
  }

  objectiveChanged() { /* handled in updateObjective */ }

  private updateObjective() {
    const s = this.game.s;
    const el = $('objective');
    const o = OBJECTIVES[s.objective];
    if (!o || !this.game.settings.tutorial) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    const prog = o.progress?.(s) ?? '';
    if (this.lastObjective !== s.objective) {
      if (this.lastObjective >= 0) { this.game.audio.play('discover'); el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
      this.lastObjective = s.objective;
    }
    const hint = o.hint.replace(/\b([1-9]|E|Q|R|B|J|L)\b(?= |\)|,|\.|$)/g, (m) => (m.length === 1 && /[A-Z1-9]/.test(m) ? `<kbd>${m}</kbd>` : m));
    let exp = '';
    if (expeditionActive(s)) {
      const e = EXPEDITION[s.space.track];
      const ep = e.progress?.(s) ?? '';
      exp = `<div class="exp"><div class="label">Expedition</div><div class="title">${e.title}</div><div class="hint">${e.hint.replace(/\b(E|R|Tab|Space)\b/g, '<kbd>$1</kbd>')}</div>${ep ? `<div class="prog">${ep}</div>` : ''}</div>`;
    }
    const html = `<div class="label">Objective</div><div class="title">${o.title}</div><div class="hint">${hint}</div>${prog ? `<div class="prog">${prog}</div>` : ''}${exp}`;
    if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
  }

  toggleMinimap() { this.minimapOn = !this.minimapOn; $('minimap-wrap').classList.toggle('hidden', !this.minimapOn); }

  private updatePrompt() {
    const g = this.game;
    const el = $('prompt');
    if (g.buildType) {
      const def = BUILDINGS[g.buildType];
      const err = g.ghost.err;
      el.innerHTML = `<span class="what">${def.name}</span>${err ? `<span style="color:var(--bad)">${err}</span>` : '<span style="color:var(--good)">Click to place</span>'}<span class="act"><kbd>RMB</kbd>/<kbd>Esc</kbd> cancel</span>`;
      return;
    }
    const n = g.near;
    if (!n || this.modal) { el.innerHTML = ''; return; }
    const parts: string[] = [];
    const k = g.settings.keys;
    if (n.action) parts.push(`<kbd>${keyLabel(k.interact[0])}</kbd>${n.kind === 'node' ? ' hold to ' + n.action.toLowerCase() : ' ' + n.action}`);
    if (n.scanKey) parts.push(`<kbd>${keyLabel(k.scan[0])}</kbd> scan`);
    if (!parts.length) { el.innerHTML = ''; return; }
    el.innerHTML = `<span class="what">${n.label}</span>${parts.map((p) => `<span class="act">${p}</span>`).join('')}`;
  }

  // ------------------------------------------------ build bar
  refreshBuildBar() {
    const g = this.game, s = g.s;
    const unlocked = BUILD_ORDER.filter((t) => isUnlocked(s, t) && !(t === 'excavator' && !s.flags.relicKnown));
    $('buildbar').innerHTML = unlocked.map((t) => {
      const def = BUILDINGS[t];
      return `<div class="bb-slot ${g.buildType === t ? 'active' : ''}" data-act="build" data-arg="${t}" data-hover="build" id="bb-${t}">
        <span class="bb-key">${def.hotkey ?? ''}</span>${this.seenBuild.has(t) || t === 'rig' ? '' : '<i class="bb-new"></i>'}
        <span class="bb-name">${def.name.replace(' ', '<br>')}</span></div>`;
    }).join('');
    for (const t of unlocked) {
      let icon = this.icons.get(t);
      if (!icon) { icon = renderIcon(t, 56); this.icons.set(t, icon); }
      const slot = document.getElementById('bb-' + t)!;
      const c = document.createElement('canvas');
      c.width = icon.width; c.height = icon.height;
      c.getContext('2d')!.drawImage(icon, 0, 0);
      slot.prepend(c);
    }
    this.updateBuildAffordability();
  }

  private updateBuildAffordability() {
    const s = this.game.s;
    for (const t of BUILD_ORDER) {
      const el = document.getElementById('bb-' + t);
      if (!el) continue;
      const def = BUILDINGS[t];
      const maxed = def.max !== undefined && s.buildings.filter((b) => b.type === t).length >= def.max;
      el.classList.toggle('poor', maxed || !canAfford(s, buildCost(s, t)));
      el.classList.toggle('active', this.game.buildType === t);
    }
  }

  hotkey(d: number) {
    const t = BUILD_ORDER.find((q) => BUILDINGS[q].hotkey === d);
    if (!t) return;
    if (!isUnlocked(this.game.s, t) || (t === 'excavator' && !this.game.s.flags.relicKnown)) { this.toast(`${BUILDINGS[t].name} — not yet researched.`, 'dim'); return; }
    this.act('build', t);
  }

  toggleBuildHint() {
    const g = this.game;
    if (g.buildType) g.setBuild(null);
    else g.setBuild('rig');
  }

  private showBuildTip(t: BuildingType) {
    const s = this.game.s;
    const def = BUILDINGS[t];
    const tier = def.tiers[0];
    const el = $('build-tip');
    const stats: string[] = [];
    if (tier.output && tier.buffer) stats.push(`<dt>Output</dt><dd>${tier.output.rate}/s ${RESOURCES[tier.output.res].name}</dd><dt>Hopper</dt><dd>${tier.buffer}</dd>`);
    if (tier.input && tier.output) stats.push(`<dt>Converts</dt><dd>${Object.entries(tier.input).map(([r, v]) => `${v}/s ${RESOURCES[r as ResId].name}`).join(', ')} → ${tier.output.rate}/s ${RESOURCES[tier.output.res].name}</dd>`);
    if (tier.power > 0) stats.push(`<dt>Power</dt><dd>−${tier.power}</dd>`);
    if (tier.power < 0) stats.push(`<dt>Power</dt><dd>+${-tier.power} (peak sun)</dd>`);
    if (tier.storage) stats.push(`<dt>Storage</dt><dd>${tier.storage}</dd>`);
    if (tier.drones) stats.push(`<dt>Drones</dt><dd>${tier.drones}</dd>`);
    const place = def.placement === 'ore' ? 'Place on a Ferrite vein.' : def.placement === 'crystal' ? 'Place on a Lumen cluster.' : def.placement === 'relic' ? 'Place over the anomaly.' : '';
    el.innerHTML = `<h4>${def.name}</h4><div class="label" style="font-size:.7em">${def.role}</div><p>${tier.desc} ${place}</p>
      <dl class="stats">${stats.join('')}</dl><div style="margin-top:.6em">${costHtml(s, buildCost(s, t))}</div>`;
    const slot = document.getElementById('bb-' + t);
    if (slot) {
      const r = slot.getBoundingClientRect();
      el.style.left = r.left + r.width / 2 + 'px';
      el.style.bottom = window.innerHeight - r.top + 8 + 'px';
    }
    el.classList.add('show');
  }

  // ------------------------------------------------ inspect panel
  private renderInspect() {
    const g = this.game, s = g.s;
    const el = $('inspect');
    const b = g.inspectId !== null ? s.buildings.find((q) => q.id === g.inspectId) : null;
    if (!b || this.modal) { el.classList.remove('show'); this.inspectKey = ''; return; }
    el.classList.add('show');
    const def = BUILDINGS[b.type];
    const t = tierDef(b);
    const next = def.tiers[b.tier];
    const upCost = upgradeCost(b);
    const statusCls = !b.enabled ? 'off' : (b.status ?? '').includes('full') || (b.status ?? '').includes('Waiting') ? 'warn' : (b.status ?? '').includes('Under') && !(b.status ?? '').includes('construction') ? 'bad' : (b.status ?? '').includes('power') ? 'bad' : '';
    const rows: string[] = [];
    if (t.output && t.buffer !== undefined) {
      rows.push(`<dt>Output</dt><dd>${fmtRate(b.rate ?? 0)} ${RESOURCES[t.output.res].name}</dd>`);
      rows.push(`<dt>Hopper</dt><dd>${Math.floor(b.buffer)} / ${t.buffer}</dd>`);
      const rich = g.world.nodeById.get(b.nodeId ?? -1)?.rich ?? 1;
      if (rich > 1) rows.push(`<dt>Deposit</dt><dd style="color:var(--gold)">Rich ×${rich}</dd>`);
    } else if (t.input && t.output) {
      rows.push(`<dt>Output</dt><dd>${fmtRate(b.rate ?? 0)} ${RESOURCES[t.output.res].name}</dd>`);
      rows.push(`<dt>Consumes</dt><dd>${Object.entries(t.input).map(([r, v]) => `${v}/s ${RESOURCES[r as ResId].name}`).join(', ')}</dd>`);
    }
    if (t.power > 0) rows.push(`<dt>Power draw</dt><dd>${t.power}</dd>`);
    if (t.power < 0) rows.push(`<dt>Generating</dt><dd>${b.type === 'solar' ? (-t.power * (0.15 + 0.85 * sunLevel(s.clock))).toFixed(1) + ' / ' + -t.power : -t.power}</dd>`);
    if (t.storage) rows.push(`<dt>Capacity</dt><dd>${t.storage}</dd>`);
    if (t.drones) rows.push(`<dt>Haulers</dt><dd>${t.drones + (hasResearch(s, 'swarm') ? 1 : 0)}</dd>`);
    if (b.type === 'pod') rows.push(`<dt>Haulers</dt><dd>${upg(s, 'swarm') ? 2 : 0}</dd><dt>Cell</dt><dd>+2 power</dd>`);
    if (b.type === 'excavator') rows.push(`<dt>Excavated</dt><dd>${Math.floor(b.progress * 100)}%</dd>`);
    if (b.type === 'reactor') rows.push(`<dt>Charge</dt><dd>${Math.floor(b.progress * 100)}%</dd>`);

    let extra = '';
    if (b.type === 'reactor') {
      const pv = shardPreview(s);
      const hint = nextShardHint(s);
      extra = `<div class="section"><div class="label">Rebirth yield</div>
        <div style="display:flex;align-items:baseline;gap:.5em;margin-top:.3em"><span style="font-family:var(--display);font-size:2em;font-weight:600;color:#efe8ff">${pv}</span><span style="color:var(--ink-dim)">Quantum Shards</span></div>
        <div style="color:var(--ink-faint);font-size:.88em;line-height:1.45;margin-top:.2em">From ${fmt(s.run.produced.alloy)} alloy and ${fmt(s.run.produced.data)} data refined this cycle. ${hint > 0 ? `≈${fmt(hint)} more alloy for the next shard.` : ''}</div>
        <div class="actions"><button class="btn quantum" data-act="rebirthConfirm" ${b.progress < 1 ? 'disabled' : ''}>${b.progress < 1 ? `Charging… ${Math.floor(b.progress * 100)}%` : 'Initiate Rebirth…'}</button></div></div>`;
    }
    if (b.type === 'shipyard' && b.build >= 1) {
      const ship = s.ship;
      const st = shipStats(ship);
      extra = `<div class="section"><div class="label">Spacecraft</div>
        <div style="color:var(--ink-dim);margin-top:.3em;line-height:1.45">${!ship ? 'No frame assembled yet.' : ship.site ? 'Landed away from the pad.' : `${st.flightReady ? 'Flight-ready' : 'Incomplete'} · propellant ${Math.floor(ship.fuel)}/${st.fuelCap} · hull ${Math.round(ship.hull * 100)}%`}</div>
        <div class="actions"><button class="btn primary" data-act="shipyard">Open shipyard</button>${ship && !ship.site && canLaunch(s) === 'ok' ? '<button class="btn quantum" data-act="launch">Board &amp; launch</button>' : ''}</div></div>`;
    }
    let upg2 = '';
    if (next && upCost) {
      const gated = next.requires && !hasResearch(s, next.requires);
      upg2 = `<div class="section"><div class="upg-preview"><span class="label">Upgrade → ${next.name}</span><span class="mono" style="color:var(--ink-faint)">T${b.tier + 1}</span></div>
        ${gated ? `<div style="color:var(--amber);font-size:.9em">Requires research: ${RESEARCH_BY_ID[next.requires!].name}</div>` : costHtml(s, upCost)}
        <div class="desc">${next.desc}</div></div>`;
    }
    const canUp = !!(next && upCost && (!next.requires || hasResearch(s, next.requires)) && canAfford(s, upCost));
    const key = [b.id, b.tier, b.enabled, b.status, JSON.stringify(s.ship ?? 0).length, Math.floor(s.ship?.fuel ?? 0), Math.floor(b.buffer), Math.round((b.rate ?? 0) * 10), canUp, Math.floor(b.progress * 100), b.type === 'reactor' ? shardPreview(s) : 0, Math.floor(s.res.ore / 5), Math.floor(s.res.alloy / 5), Math.floor(s.res.crystal / 5)].join('|');
    if (key === this.inspectKey) return;
    this.inspectKey = key;
    el.innerHTML = `<div class="head"><h3>${t.name}</h3><span class="tier">TIER ${ROMAN[b.tier]}</span></div>
      <div class="role">${def.role}</div>
      <div class="status ${statusCls}"><i class="dot"></i>${b.status ?? 'Idle'}</div>
      <dl class="stats">${rows.join('')}</dl>
      ${b.type === 'pod' || b.type === 'excavator' || b.type === 'reactor' || b.type === 'shipyard' ? `<div class="desc">${t.desc}</div>` : ''}
      ${extra}${upg2}
      <div class="actions">
        ${next && upCost ? `<button class="btn primary" data-act="upgrade" data-arg="${b.id}" ${canUp ? '' : 'disabled'}>Upgrade</button>` : ''}
        ${t.buffer !== undefined && b.buffer >= 1 ? `<button class="btn" data-act="collect" data-arg="${b.id}">Collect</button>` : ''}
        ${b.type !== 'pod' ? `<button class="btn ghost" data-act="toggle" data-arg="${b.id}">${b.enabled ? 'Disable' : 'Enable'}</button>` : ''}
        ${!['pod', 'excavator', 'reactor', 'shipyard'].includes(b.type) ? `<button class="btn ghost danger" data-act="decon" data-arg="${b.id}" title="Refunds 50% of base cost">Dismantle</button>` : ''}
        <button class="btn ghost" data-act="closeInspect" style="margin-left:auto">Close</button>
      </div>`;
  }

  private positionInspect() {
    const g = this.game;
    const el = $('inspect');
    if (!el.classList.contains('show') || g.inspectId === null) return;
    const b = g.s.buildings.find((q) => q.id === g.inspectId);
    if (!b) return;
    const def = BUILDINGS[b.type];
    const [sx, sy] = g.renderer.toScreen((b.tx + def.w) * TILE + 16, b.ty * TILE - 30);
    const w = el.offsetWidth, h = el.offsetHeight;
    let x = sx, y = sy;
    if (x + w > window.innerWidth - 200) { const [lx] = g.renderer.toScreen(b.tx * TILE - 16, 0); x = lx - w; }
    y = Math.max(70, Math.min(window.innerHeight - h - 130, y));
    el.style.left = Math.max(10, x) + 'px';
    el.style.top = y + 'px';
  }

  // ------------------------------------------------ flight
  flightStart() { $('hud').classList.add('flying'); this.flightHud.show(true); this.closeModals(); }
  flightEnd() { $('hud').classList.remove('flying'); this.flightHud.show(false); this.refreshAll(); }

  banner(k: string, n: string, u = '') {
    const el = $('banner');
    el.innerHTML = `<div class="k">${esc(k.toUpperCase())}</div><div class="n">${esc(n)}</div><div class="line"></div>${u ? `<div class="u">${esc(u)}</div>` : ''}`;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  }

  // ------------------------------------------------ shipyard
  openShipyard(refresh = false) {
    const g = this.game, s = g.s;
    if (refresh && this.modal !== 'shipyard') return;
    const ship = s.ship;
    const st = shipStats(ship);
    const key = JSON.stringify([ship, Math.floor(s.res.alloy), Math.floor(s.res.crystal), Math.floor(s.res.ore), Math.floor(s.res.data), Math.floor(s.res.fuel), s.research.length]);
    if (refresh && key === this.shipyardKey) return;
    this.shipyardKey = key;
    const scroll = document.querySelector('.sy-slots')?.scrollTop ?? 0;
    const stat = (label: string, v: number, max: number, txt: string) => `<div class="sy-stat"><span class="label">${label}</span><div class="bar"><i style="width:${Math.min(100, (v / max) * 100)}%"></i></div><span class="mono">${txt}</span></div>`;
    const thrustSec = st.burn ? st.fuelCap / (st.burn * 0.5) : 0;
    const slots = SLOTS.map((slot) => {
      const cur = moduleIn(ship, slot);
      const opts = MODULES.filter((m) => m.slot === slot).map((m) => {
        const chk = canInstall(s, m.id);
        const chips: string[] = [];
        if (m.thrust) chips.push(`${m.thrust} kN`); if (m.maxSpeed) chips.push(`${(m.maxSpeed * 110 / 1000).toFixed(1)} km/s`); if (m.burn) chips.push(`burn ${m.burn}/s`);
        if (m.fuel) chips.push(`${m.fuel} propellant`); if (m.cargo) chips.push(`${m.cargo} cargo`); if (m.heat) chips.push(`heat rating ${m.heat}`);
        if (m.scan) chips.push('sub-noise band'); if (m.autopilot) chips.push('autopilot'); if (m.hull) chips.push(`hull ${m.hull}`);
        chips.push(`${m.mass} t`);
        const lockTxt = chk === 'research' ? `Requires research: ${RESEARCH_BY_ID[m.requires!]?.name ?? m.requires}` : chk === 'blueprint' ? 'Blueprint not found' : chk === 'noframe' ? 'Install a frame first' : chk === 'away' ? 'Ship must be docked here' : '';
        const btn = chk === 'installed' ? '<span class="inst">Installed</span>' : lockTxt ? `<span class="lock">${lockTxt}</span>` : `<button class="btn ${chk === 'ok' ? 'primary' : ''}" data-act="install" data-arg="${m.id}" ${chk === 'ok' ? '' : 'disabled'}>${cur ? 'Swap' : 'Install'}</button>`;
        return `<div class="mod ${chk === 'installed' ? 'on' : ''} ${lockTxt ? 'locked' : ''}"><div class="mh"><b>${m.name}</b>${btn}</div><div class="md">${m.desc}</div><div class="chips">${chips.map((c) => `<span>${c}</span>`).join('')}</div>${chk !== 'installed' && !lockTxt ? costHtml(s, m.cost) : ''}</div>`;
      }).join('');
      return `<div class="slot"><div class="sh"><span class="label">${SLOT_INFO[slot].name}${SLOT_INFO[slot].required ? ' <em>required</em>' : ''}</span><span class="sd">${SLOT_INFO[slot].desc}</span></div>${opts}</div>`;
    }).join('');
    const chk = canLaunch(s);
    const docked = !!ship && !ship.site;
    const html = `<div class="modal shipyard"><header><div><h2>Launch Complex</h2><div class="sub">Spacecraft EX-1 · ${!ship ? 'no frame' : ship.site ? 'landed elsewhere' : st.flightReady ? 'flight-ready' : 'assembly incomplete'}</div></div><button class="x" data-act="close">×</button></header>
      <div class="body sy-wrap">
        <div class="sy-left">
          <canvas id="sy-canvas" width="760" height="560"></canvas>
          <div class="sy-stats">
            ${stat('Acceleration', st.accel, 6, st.thrust ? (st.accel * 10).toFixed(1) + ' m/s²' : '—')}
            ${stat('Top speed', st.maxSpeed, 120, st.maxSpeed ? (st.maxSpeed * 110 / 1000).toFixed(1) + ' km/s' : '—')}
            ${stat('Endurance', thrustSec, 500, thrustSec ? Math.round(thrustSec) + ' s thrust' : '—')}
            ${stat('Cargo', st.cargoCap, 120, st.cargoCap ? String(st.cargoCap) : 'none')}
            ${stat('Heat rating', st.heat, 2, st.heat ? ['—', 'Ceramic', 'Refractory'][st.heat] : 'unshielded')}
            ${stat('Mass', st.mass, 16, ship ? st.mass.toFixed(1) + ' t' : '—')}
          </div>
        </div>
        <div class="sy-slots">${slots}</div>
      </div>
      <div class="sy-foot">
        <div class="g"><div class="label">Propellant</div><div class="bar fuel"><i style="width:${st.fuelCap && ship ? (ship.fuel / st.fuelCap) * 100 : 0}%"></i></div>
          <div class="sm mono">${ship ? Math.floor(ship.fuel) : 0} / ${st.fuelCap} · colony store ${Math.floor(s.res.fuel)}</div>
          <button class="btn" data-act="refuel" ${docked && s.res.fuel >= 1 && ship!.fuel < st.fuelCap ? '' : 'disabled'}>Refuel</button></div>
        <div class="g"><div class="label">Hull</div><div class="bar hull"><i style="width:${ship ? ship.hull * 100 : 0}%"></i></div>
          <div class="sm mono">${ship ? Math.round(ship.hull * 100) : 0}%${ship && ship.hull < 1 ? ` · repair ${repairCost(ship).alloy} alloy` : ''}</div>
          <button class="btn" data-act="repair" ${docked && ship!.hull < 1 && s.res.alloy >= (repairCost(ship!).alloy ?? 0) ? '' : 'disabled'}>Repair</button></div>
        <div class="g"><div class="label">Cargo</div><div class="sm mono" style="margin-top:.5em">${ship ? Math.floor(cargoTotal(ship)) : 0} / ${st.cargoCap}</div></div>
        <div class="launch"><div class="sm ${chk === 'ok' ? 'ok' : ''}">${LAUNCH_MSG[chk]}${chk === 'fuel' ? ` (have ${Math.floor(ship?.fuel ?? 0)})` : ''}</div>
          <button class="btn quantum big" data-act="launch" ${chk === 'ok' && docked ? '' : 'disabled'}>Board &amp; launch</button></div>
      </div></div>`;
    if (this.modal === 'shipyard') {
      const back = $('modal-root').firstElementChild as HTMLElement;
      back.innerHTML = html;
    } else this.openModal('shipyard', html);
    const sl = document.querySelector('.sy-slots'); if (sl) sl.scrollTop = scroll;
    this.drawBlueprint();
    void LAUNCH_FUEL;
  }

  private drawBlueprint() {
    const c = document.getElementById('sy-canvas') as HTMLCanvasElement | null;
    if (!c) return;
    const g = c.getContext('2d')!, s = this.game.s, W = c.width, H = c.height;
    g.fillStyle = '#071820'; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(127,243,255,0.07)'; g.lineWidth = 1;
    for (let x = 0; x < W; x += 20) { g.beginPath(); g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, H); g.stroke(); }
    for (let y = 0; y < H; y += 20) { g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(W, y + 0.5); g.stroke(); }
    g.strokeStyle = 'rgba(127,243,255,0.16)';
    for (let x = 0; x < W; x += 100) { g.beginPath(); g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, H); g.stroke(); }
    for (let y = 0; y < H; y += 100) { g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(W, y + 0.5); g.stroke(); }
    const mods = s.ship?.modules ?? {};
    const k = 4.4, cx = W * 0.5, base = H * 0.84;
    g.save(); g.translate(cx, base); g.scale(k, k);
    drawShip2D(g, 0, 0, mods, { t: this.game.time, throttle: 0, legs: 1 });
    g.restore();
    // callouts
    g.font = '500 13px "Chakra Petch", sans-serif';
    const call = (x: number, y: number, tx: number, ty: number, label: string, on: boolean) => {
      g.strokeStyle = on ? 'rgba(127,243,255,0.75)' : 'rgba(127,243,255,0.25)'; g.fillStyle = on ? '#bff8ff' : 'rgba(127,243,255,0.4)';
      g.beginPath(); g.moveTo(cx + x * k, base + y * k); g.lineTo(tx, ty); g.lineTo(tx + (tx < cx ? -14 : 14), ty); g.stroke();
      g.beginPath(); g.arc(cx + x * k, base + y * k, 3, 0, 7); g.fill();
      g.textAlign = tx < cx ? 'right' : 'left';
      g.fillText(label, tx + (tx < cx ? -18 : 18), ty + 4);
    };
    const nm = (slot: keyof typeof mods, empty: string) => (mods[slot] ? MODULE_BY_ID[mods[slot]!].name : empty);
    call(0, -70, W * 0.78, 70, nm('frame', 'FRAME — empty'), !!mods.frame);
    call(0, -82, W * 0.24, 50, nm('shield', 'heat shield — none'), !!mods.shield);
    call(-21, -64, W * 0.18, 130, nm('scanner', 'scanner — none'), !!mods.scanner);
    call(14, -32, W * 0.82, 200, nm('tank', 'TANK — empty'), !!mods.tank);
    call(17, -24, W * 0.84, 300, nm('cargo', 'cargo — none'), !!mods.cargo);
    call(-14, -30, W * 0.16, 260, nm('avionics', 'avionics — none'), !!mods.avionics);
    call(0, -8, W * 0.2, 400, nm('engine', 'ENGINE — empty'), !!mods.engine);
    g.textAlign = 'left'; g.fillStyle = 'rgba(127,243,255,0.5)'; g.font = '500 11px "IBM Plex Mono", monospace';
    g.fillText('EX-1 · GENERAL ARRANGEMENT · SIDE ELEVATION', 16, H - 16);
  }

  // ------------------------------------------------ toasts, floats, banner, transmissions
  toast(html: string, kind: 'good' | 'warn' | 'scan' | 'dim' | '' = '') {
    const box = $('toasts');
    const el = document.createElement('div');
    el.className = 'toast ' + kind;
    el.innerHTML = html;
    box.appendChild(el);
    while (box.children.length > 4) box.firstChild!.remove();
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 600); }, 5200);
  }

  floatText(text: string, x: number, y: number, color: string) {
    const el = document.createElement('div');
    el.className = 'float';
    el.textContent = text;
    el.style.color = color;
    $('floats').appendChild(el);
    this.floats.push({ el, x: x + (Math.random() - 0.5) * 16, y, t: 0 });
    if (this.floats.length > 24) { const f = this.floats.shift()!; f.el.remove(); }
  }

  private updateFloats(dt: number) {
    const r = this.game.renderer;
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.t += dt;
      if (f.t > 1.3) { f.el.remove(); this.floats.splice(i, 1); continue; }
      const [sx, sy] = r.toScreen(f.x, f.y - f.t * 30);
      f.el.style.left = sx + 'px';
      f.el.style.top = sy + 'px';
      f.el.style.opacity = String(Math.min(1, (1.3 - f.t) * 2.5));
    }
  }

  breakthrough(name: string, unlocks: string) {
    const el = $('banner');
    el.innerHTML = `<div class="k">BREAKTHROUGH</div><div class="n">${esc(name)}</div><div class="line"></div><div class="u">${esc(unlocks)}</div>`;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  }

  transmission(id: string, open: boolean) {
    const L = LOGS[id];
    if (!L) return;
    const el = $('transmission');
    const first = L.body.split('\n')[0];
    el.innerHTML = `<div class="src label">${esc(L.source)}</div><h4>${esc(L.title)}</h4><p>${esc(first.length > 170 ? first.slice(0, 167) + '…' : first)}</p><div class="more"><kbd>${keyLabel(this.game.settings.keys.archive[0])}</kbd> read in Archive</div>`;
    el.dataset.act = 'trans'; el.dataset.arg = id;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    this.transTimer = 12;
    if (open) setTimeout(() => this.openArchive(id), 600);
  }

  // ------------------------------------------------ modals
  modalOpen() { return this.modal !== null; }

  private openModal(name: string, html: string) {
    this.modal = name;
    $('modal-root').innerHTML = `<div class="modal-back" data-act-back="1">${html}</div>`;
    const back = $('modal-root').firstElementChild as HTMLElement;
    back.addEventListener('pointerdown', (e) => { if (e.target === back && name !== 'lattice') this.closeModals(); });
    $('build-tip').classList.remove('show');
  }

  closeModals() {
    if (this.modal === 'lattice' && this.game.mode === 'lattice') return; // must begin cycle
    this.modal = null;
    $('modal-root').innerHTML = '';
    this.game.input.capture = null;
  }

  escape() {
    if (this.modal) { this.closeModals(); return; }
    this.openMenu();
  }

  private openMenu() {
    this.openModal('menu', `<div class="modal" style="width:340px"><header><h2>Paused</h2><button class="x" data-act="close">×</button></header>
      <div class="body" style="display:flex;flex-direction:column;gap:8px">
        <button class="btn primary" data-act="close">Resume</button>
        <button class="btn" data-act="settings">Settings</button>
        <button class="btn" data-act="openArchive">Archive</button>
        <button class="btn" data-act="saveNow">Save now</button>
        <button class="btn ghost" data-act="quitTitle">Save &amp; return to title</button>
        <div style="color:var(--ink-faint);font-size:.85em;margin-top:.6em;line-height:1.5">Autosaves every ${this.game.settings.autosaveSec}s. Time on Veyrath: ${fmtTime(this.game.s.played)}.</div>
      </div></div>`);
  }

  offlineSummary(elapsed: number, capped: number, gains: Partial<Record<ResId, number>>) {
    const rows = RES_ORDER.filter((r) => (gains[r] ?? 0) > 0.5).map((r) => `<div class="gain"><span style="color:${RESOURCES[r].color}">${RESOURCES[r].name}</span><span>+${fmt(gains[r]!)}</span></div>`).join('');
    this.openModal('offline', `<div class="modal offline-modal"><header><h2>While you were away</h2><button class="x" data-act="close">×</button></header>
      <div class="body"><p style="color:var(--ink-dim);margin-top:0">${fmtTime(elapsed)} passed on Veyrath. Your colony kept working${capped < elapsed ? ` (offline production is capped at ${fmtTime(capped)})` : ''}.</p>${rows}
      <div style="text-align:right;margin-top:1em"><button class="btn primary" data-act="close">Continue</button></div></div></div>`);
  }

  // research datapad
  openResearch(sel?: string) {
    const s = this.game.s;
    if (sel) this.researchSel = sel;
    if (!this.researchSel) this.researchSel = RESEARCH.find((r) => researchState(s, r.id) === 'available')?.id ?? RESEARCH[0].id;
    const colW = 162, rowH = 96;
    const branchColor: Record<string, string> = { energy: '#7ff3ff', industry: '#d39a6a', logistics: '#ffb35a', science: '#b6a4ff', relic: '#f2cf7a', space: '#ff9a6a' };
    const nodes = RESEARCH.filter((r) => r.branch !== 'space' || s.prestige.rebirths > 0).map((r) => {
      const st = researchState(s, r.id);
      const x = r.pos[0] * colW + 8, y = r.pos[1] * rowH + 12;
      return `<div class="rnode ${st} ${r.major ? 'major' : ''}" id="rn-${r.id}" data-act="rsel" data-arg="${r.id}" data-hover="rnode" style="left:${x}px;top:${y}px">
        <i class="br" style="background:${branchColor[r.branch]}"></i><div class="rn">${r.name}</div>
        <div class="rc">${st === 'done' ? 'Complete' : st === 'gated' ? `<span style="color:var(--amber)">${r.gate!.text}</span>` : costHtml(s, r.cost)}</div></div>`;
    }).join('');
    const lines = RESEARCH.filter((r) => r.branch !== 'space' || s.prestige.rebirths > 0).flatMap((r) => r.requires.map((q) => {
      const a = RESEARCH_BY_ID[q];
      const x1 = a.pos[0] * colW + 8 + 140, y1 = a.pos[1] * rowH + 12 + 30, x2 = r.pos[0] * colW + 8, y2 = r.pos[1] * rowH + 12 + 30;
      const done = hasResearch(s, q);
      return `<path d="M${x1} ${y1} C ${x1 + 14} ${y1}, ${x2 - 14} ${y2}, ${x2} ${y2}" fill="none" stroke="${done ? 'rgba(235,230,220,.38)' : 'rgba(235,230,220,.12)'}" stroke-width="1.2"/>`;
    })).join('');
    const vis = RESEARCH.filter((r) => r.branch !== 'space' || s.prestige.rebirths > 0);
    const W = (Math.max(...vis.map((r) => r.pos[0])) + 1) * colW + 20, H = (Math.max(...vis.map((r) => r.pos[1])) + 1) * rowH + 30;
    this.openModal('research', `<div class="modal datapad"><header><div><h2>Datapad</h2><div class="sub">Research · ${s.research.length} / ${RESEARCH.length} complete · <span style="color:var(--data)">${fmt(s.res.data)} data</span></div></div><button class="x" data-act="close">×</button></header>
      <div class="body"><div class="dp-wrap"><div class="dp-tree" style="min-width:${W}px;height:${H}px"><svg width="${W}" height="${H}">${lines}</svg>${nodes}</div>
      <div class="dp-side" id="dp-side"></div></div>
      <div class="dp-legend"><span style="color:#7ff3ff">Energy</span><span style="color:#d39a6a">Industry</span><span style="color:#ffb35a">Logistics</span><span style="color:#b6a4ff">Science</span><span style="color:#f2cf7a">Relic</span>${s.prestige.rebirths > 0 ? '<span style="color:#ff9a6a">Space</span>' : ''}<span style="color:var(--violet)">◆ Breakthrough</span></div></div></div>`);
    this.renderResearchSide();
    this.markSel();
    this.updateResearchAfford();
  }

  private markSel() {
    document.querySelectorAll('.rnode').forEach((n) => n.classList.toggle('sel', n.id === 'rn-' + this.researchSel));
  }

  private renderResearchSide() {
    const s = this.game.s;
    const el = document.getElementById('dp-side');
    if (!el || !this.researchSel) return;
    const r = RESEARCH_BY_ID[this.researchSel];
    const st = researchState(s, r.id);
    const missing = r.requires.filter((q) => !hasResearch(s, q)).map((q) => RESEARCH_BY_ID[q].name);
    el.innerHTML = `<div class="label">${r.branch}${r.major ? ' · breakthrough' : ''}</div><h3>${r.name}</h3>
      <div class="quote">“${r.desc}”</div>
      <div class="label" style="font-size:.7em">Unlocks</div><div class="unl">${r.unlocks}</div>
      ${st === 'done' ? '<div style="color:var(--good);margin-top:1em">Researched.</div>' : `
        <div style="margin-top:1em" class="label">Cost</div><div style="margin-top:.3em">${costHtml(s, r.cost)}</div>
        ${missing.length ? `<div class="gate">Requires: ${missing.join(', ')}</div>` : ''}
        ${st === 'gated' ? `<div class="gate">${r.gate!.text}</div>` : ''}
        <div style="margin-top:1em"><button class="btn primary" id="rbuy" data-act="research" data-arg="${r.id}" ${st === 'available' && canAfford(s, r.cost) ? '' : 'disabled'}>Research</button></div>`}`;
  }

  private updateResearchAfford() {
    const s = this.game.s;
    for (const r of RESEARCH) {
      const el = document.getElementById('rn-' + r.id);
      if (el) el.classList.toggle('afford', canAfford(s, r.cost));
    }
    const b = document.getElementById('rbuy') as HTMLButtonElement | null;
    if (b && this.researchSel) b.disabled = !(researchState(s, this.researchSel) === 'available' && canAfford(s, RESEARCH_BY_ID[this.researchSel].cost));
  }

  // archive
  openArchive(sel?: string) {
    const s = this.game.s;
    const ids = s.logs.filter((id) => LOGS[id]);
    const cur = sel && LOGS[sel] ? sel : ids[ids.length - 1];
    const L = cur ? LOGS[cur] : null;
    this.openModal('archive', `<div class="modal archive"><header><div><h2>Archive</h2><div class="sub">${ids.length} recovered record${ids.length === 1 ? '' : 's'}</div></div><button class="x" data-act="close">×</button></header>
      <div class="body" style="flex:1;overflow:hidden"><div class="arch-wrap">
        <div class="arch-list">${ids.map((id) => `<div class="arch-item ${id === cur ? 'sel' : ''}" data-act="log" data-arg="${id}"><div>${LOGS[id].title}</div><div class="s">${LOGS[id].source}</div></div>`).join('') || '<div style="color:var(--ink-faint)">Nothing recovered yet.</div>'}</div>
        <div class="arch-body">${L ? `<div class="src label">${esc(L.source)}</div><h3>${esc(L.title)}</h3>${L.body.split('\n').filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join('')}` : ''}</div>
      </div></div></div>`);
  }

  openLog(id: string) { this.openArchive(id); }

  // settings
  openSettings() {
    const st = this.game.settings;
    const slider = (k: string, label: string, v: number) => `<div class="set-row"><label>${label}</label><input type="range" min="0" max="1" step="0.05" value="${v}" data-set="${k}"></div>`;
    const tog = (k: string, label: string, v: boolean) => `<div class="set-row"><label>${label}</label><button class="toggle ${v ? 'on' : ''}" data-act="set" data-arg="${k}"></button></div>`;
    const keys = (Object.keys(ACTION_LABELS) as Action[]).map((a) => `<div class="set-row"><label>${ACTION_LABELS[a]}</label><button class="btn keybtn" id="kb-${a}" data-act="rebind" data-arg="${a}">${st.keys[a].map(keyLabel).join(' / ')}</button></div>`).join('');
    const inPlay = this.game.mode === 'play';
    this.openModal('settings', `<div class="modal settings"><header><h2>Settings</h2><button class="x" data-act="close">×</button></header>
      <div class="body"><div class="set-grid">
        <div class="set-group"><h4 class="label">Audio</h4>${slider('master', 'Master', st.master)}${slider('music', 'Music', st.music)}${slider('ambient', 'Environment', st.ambient)}${slider('sfx', 'Effects', st.sfx)}
          <h4 class="label" style="margin-top:1.4em">Display</h4>
          <div class="set-row"><label>Graphics quality</label><select data-set="quality"><option value="high" ${st.quality === 'high' ? 'selected' : ''}>High</option><option value="low" ${st.quality === 'low' ? 'selected' : ''}>Low (battery saver)</option></select></div>
          <div class="set-row"><label>Interface scale</label><select data-set="uiScale">${[0.85, 1, 1.15, 1.3].map((v) => `<option value="${v}" ${st.uiScale === v ? 'selected' : ''}>${Math.round(v * 100)}%</option>`).join('')}</select></div>
          <div class="set-row"><label>Number notation</label><select data-set="notation">${['standard', 'scientific', 'engineering'].map((v) => `<option value="${v}" ${st.notation === v ? 'selected' : ''}>${v[0].toUpperCase() + v.slice(1)}</option>`).join('')}</select></div>
          <div class="set-row"><label>Camera smoothing</label><input type="range" min="2" max="14" step="1" value="${st.cameraSmooth}" data-set="cameraSmooth"></div>
        </div>
        <div class="set-group"><h4 class="label">Accessibility &amp; play</h4>${tog('reducedMotion', 'Reduced motion', st.reducedMotion)}${tog('reducedFlashing', 'Reduced flashing', st.reducedFlashing)}${tog('skipPrestigeAnim', 'Skip Rebirth animation', st.skipPrestigeAnim)}${tog('tutorial', 'Objective guidance', st.tutorial)}
          <div class="set-row"><label>Autosave</label><select data-set="autosaveSec">${[10, 20, 60, 120].map((v) => `<option value="${v}" ${st.autosaveSec === v ? 'selected' : ''}>Every ${v}s</option>`).join('')}</select></div>
          <h4 class="label" style="margin-top:1.4em">Controls</h4>${keys}<div style="margin-top:.5em"><button class="btn ghost" data-act="resetKeys">Reset to defaults</button></div>
        </div>
      </div>
      ${inPlay ? `<h4 class="label" style="margin-top:1.6em">Save data</h4>
        <textarea class="save-text" id="save-text" placeholder="Export creates a portable save string. Paste one here and Import to restore it."></textarea>
        <div style="display:flex;gap:8px;margin-top:8px"><button class="btn" data-act="saveNow">Save now</button><button class="btn" data-act="export">Export</button><button class="btn" data-act="import">Import</button><span style="flex:1"></span><button class="btn danger" data-act="wipe">Erase save</button></div>` : ''}
      </div></div>`);
    document.querySelectorAll('[data-set]').forEach((el) => el.addEventListener('input', (e) => {
      const t = e.target as HTMLInputElement;
      const k = t.dataset.set!;
      const settings = this.game.settings as unknown as Record<string, unknown>;
      const num = Number(t.value);
      settings[k] = t.tagName === 'SELECT' && isNaN(num) ? t.value : num;
      this.game.saveSettings();
    }));
  }

  private setSetting(k: string) {
    const st = this.game.settings as unknown as Record<string, unknown>;
    st[k] = !st[k];
    this.game.saveSettings();
    const el = document.querySelector(`[data-act="set"][data-arg="${k}"]`);
    el?.classList.toggle('on', !!st[k]);
  }

  private rebind(a: Action) {
    const el = document.getElementById('kb-' + a)!;
    el.textContent = 'press a key…';
    el.classList.add('wait');
    this.game.input.capture = (code) => {
      if (code !== 'Escape') { this.game.settings.keys[a] = [code]; this.game.saveSettings(); }
      el.classList.remove('wait');
      el.textContent = this.game.settings.keys[a].map(keyLabel).join(' / ');
      this.updateMenuButtons(true);
    };
  }

  // rebirth confirmation
  private confirmRebirth() {
    const s = this.game.s;
    const pv = shardPreview(s);
    const newly = LATTICE.filter((n) => upg(s, n.id) < n.maxLevel && n.cost(upg(s, n.id)) <= s.prestige.shards + pv).slice(0, 4).map((n) => n.name);
    this.openModal('rebirth', `<div class="modal rebirth-modal"><header><div><h2>Initiate Rebirth</h2><div class="sub">Collapse the colony into the Veil Shard.</div></div><button class="x" data-act="close">×</button></header>
      <div class="body">
        <div class="rb-gain"><div class="big">+${pv}</div><div class="label">Quantum Shards</div></div>
        <div class="rb-cols">
          <div><h4 class="label" style="color:var(--bad)">Collapses</h4><ul><li>All ${s.buildings.length - 1} machines and the excavation</li><li>All Ferrite, Lumen, Alloy and Data</li><li>Research${upg(s, 'memory') ? ' (except what Quantum Memory retains)' : ''}</li></ul></div>
          <div><h4 class="label" style="color:var(--good)">Endures</h4><ul><li>Quantum Shards and the Lattice</li><li>Every log in your Archive</li><li>Your map of Veyrath</li>${upg(s, 'echo') ? '<li>Echo Blueprints of up to 8 machines</li>' : ''}</ul></div>
          <div><h4 class="label" style="color:var(--violet)">Becomes possible</h4><ul>${newly.length ? newly.map((n) => `<li>${n}</li>`).join('') : '<li>Further Lattice upgrades</li>'}</ul></div>
          <div><h4 class="label" style="color:var(--gold)">The next cycle</h4><ul><li>Veyrath will be subtly different. Things that were not there before.</li><li>Faster: the Lattice reshapes your start.</li></ul></div>
        </div>
        <div class="rb-foot"><span style="color:var(--ink-faint);font-size:.9em;max-width:42ch;line-height:1.45">Waiting longer refines more alloy and data and yields more shards. ${nextShardHint(s) > 0 ? `About ${fmt(nextShardHint(s))} more alloy for +1.` : ''}</span>
          <span style="display:flex;gap:8px"><button class="btn" data-act="close">Not yet</button><button class="btn quantum" data-act="rebirthGo">Collapse</button></span></div>
      </div></div>`);
  }

  // lattice
  openLattice(fromRebirth: boolean) {
    this.latticeFromRebirth = fromRebirth;
    this.renderLattice();
  }

  private renderLattice(bought?: string) {
    const g = this.game, s = g.s;
    const p = s.prestige;
    const pos = (n: { pos: [number, number] }) => ({ x: 12 + n.pos[0] * 24, y: 22 + (n.pos[1] + 1) * 16 });
    const lines = LATTICE.flatMap((n) => n.requires.map((r) => {
      const a = pos(LATTICE_BY_ID[r]), b = pos(n);
      const lit = upg(s, r) > 0 && upg(s, n.id) > 0;
      return `<line x1="${a.x}%" y1="${a.y}%" x2="${b.x}%" y2="${b.y}%" stroke="${lit ? 'rgba(220,200,255,.75)' : 'rgba(200,170,255,.18)'}" stroke-width="${lit ? 2 : 1}"/>`;
    })).join('');
    const nodes = LATTICE.map((n) => {
      const lvl = upg(s, n.id);
      const owned = lvl >= n.maxLevel;
      const reqOk = n.requires.every((r) => upg(s, r) > 0);
      const can = !owned && reqOk && p.shards >= n.cost(lvl);
      const q = pos(n);
      return `<div class="lnode ${owned ? 'owned' : can ? 'can' : reqOk ? '' : 'locked'} ${bought === n.id ? 'bought' : ''}" style="left:${q.x}%;top:${q.y}%" data-act="lbuy" data-arg="${n.id}" data-hover="lnode">
        <div class="ln">${n.name}</div><div class="lc">${owned ? (n.maxLevel > 1 ? `MAX ${lvl}` : 'OWNED') : `${n.cost(lvl)} ◆${n.maxLevel > 1 ? ` · ${lvl}/${n.maxLevel}` : ''}`}</div></div>`;
    }).join('');
    const fromR = this.latticeFromRebirth;
    this.openModal('lattice', `<div class="lattice"><canvas class="stars" id="lat-stars"></canvas>
      <div class="lat-head"><div><h2>QUANTUM LATTICE</h2><div class="sub">${fromR && g.lastRebirth ? `The colony is folded into the Shard. ${g.lastRebirth.buildingsCollapsed} machines remembered. What will you carry into the next cycle?` : 'Permanent knowledge, carried through every collapse.'}</div></div>
        <div class="lat-shards"><div class="label" style="color:rgba(220,205,255,.7)">Quantum Shards</div><div class="n">${p.shards}</div></div></div>
      <div class="lat-main"><div class="lat-tree"><svg>${lines}</svg>${nodes}</div><div class="lat-side" id="lat-side"></div></div>
      <div class="lat-foot"><span class="stat">Rebirths: ${p.rebirths} · Lifetime shards: ${p.totalShards}${p.bestRunTime ? ` · Fastest cycle: ${fmtTime(p.bestRunTime)}` : ''}</span>
        ${fromR ? `<button class="btn quantum" data-act="beginCycle" style="padding:.7em 1.6em">Begin Cycle ${ROMAN[p.rebirths + 1] ?? p.rebirths + 1} →</button>` : `<button class="btn" data-act="close">Close</button>`}</div></div>`);
    this.modal = fromR ? 'lattice' : 'lattice-view';
    this.renderLatticeSide();
    this.animateStars();
  }

  private renderLatticeSide() {
    const s = this.game.s;
    const el = document.getElementById('lat-side');
    if (!el) return;
    const id = this.latticeSel ?? LATTICE.find((n) => upg(s, n.id) < n.maxLevel && n.requires.every((r) => upg(s, r) > 0))?.id ?? LATTICE[0].id;
    const n = LATTICE_BY_ID[id];
    const lvl = upg(s, id);
    const owned = lvl >= n.maxLevel;
    const reqOk = n.requires.every((r) => upg(s, r) > 0);
    el.innerHTML = `<div class="card"><div class="label kind">${n.kind}</div><h3>${n.name}</h3><p>${n.desc}</p>
      ${n.maxLevel > 1 ? `<p class="mono" style="color:rgba(220,205,255,.6)">Level ${lvl} / ${n.maxLevel}</p>` : ''}
      ${!reqOk ? `<p style="color:var(--amber)">Requires ${n.requires.map((r) => LATTICE_BY_ID[r].name).join(' and ')}</p>` : ''}
      ${owned ? '<p style="color:var(--gold)">Woven into the lattice.</p>' : `<button class="btn quantum" data-act="lbuy" data-arg="${id}" ${reqOk && s.prestige.shards >= n.cost(lvl) ? '' : 'disabled'}>Weave · ${n.cost(lvl)} shard${n.cost(lvl) === 1 ? '' : 's'}</button>`}</div>`;
  }

  private animateStars() {
    const c = document.getElementById('lat-stars') as HTMLCanvasElement | null;
    if (!c) return;
    const g = c.getContext('2d')!;
    c.width = window.innerWidth; c.height = window.innerHeight;
    const stars = Array.from({ length: 260 }, () => ({ x: Math.random() * c.width, y: Math.random() * c.height, z: Math.random(), p: Math.random() * 6 }));
    let t = 0;
    const loop = () => {
      if (!document.getElementById('lat-stars')) return;
      t += 0.016;
      g.fillStyle = '#06040e'; g.fillRect(0, 0, c.width, c.height);
      const gr = g.createRadialGradient(c.width * 0.4, c.height * 0.55, 10, c.width * 0.4, c.height * 0.55, c.width * 0.6);
      gr.addColorStop(0, 'rgba(90,50,170,0.28)'); gr.addColorStop(1, 'rgba(10,4,30,0)');
      g.fillStyle = gr; g.fillRect(0, 0, c.width, c.height);
      for (const s of stars) {
        const a = 0.3 + 0.7 * s.z * (0.6 + 0.4 * Math.sin(t * 2 + s.p));
        g.fillStyle = `rgba(230,220,255,${a})`;
        const x = (s.x + t * 6 * s.z) % c.width;
        g.fillRect(x, s.y, 1 + s.z, 1 + s.z);
      }
      requestAnimationFrame(loop);
    };
    loop();
  }
}
