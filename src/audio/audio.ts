/**
 * Procedural audio — every sound is synthesised at runtime, so there are no licensing concerns.
 * Buses: master → { music, ambient, sfx }.
 */
const PENTA = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22];
const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);

export class AudioEngine {
  ctx: AudioContext | null = null;
  master!: GainNode; music!: GainNode; ambient!: GainNode; sfx!: GainNode;
  private noise!: AudioBuffer;
  private wind!: BiquadFilterNode; private windGain!: GainNode;
  private hum!: GainNode; private humOsc: OscillatorNode[] = [];
  private nextChime = 0; private nextChord = 0; private nextNote = 0;
  private chord = 0;
  night = 0;
  intensity = 0; // musical intensity 0..1 (colony size)
  private lastSfx = new Map<string, number>();
  // flight
  private eng: { rumble: GainNode; roarF: BiquadFilterNode; roar: GainNode; whine: OscillatorNode; whineG: GainNode; air: GainNode; airF: BiquadFilterNode; plasma: GainNode } | null = null;
  /** 0 = surface ambience, 1 = vacuum (wind and birdsong-like chimes fade out). */
  space = 0;

  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.music = ctx.createGain(); this.ambient = ctx.createGain(); this.sfx = ctx.createGain();
    // shared reverb for space
    const verb = ctx.createConvolver();
    verb.buffer = this.impulse(3.2);
    const verbGain = ctx.createGain(); verbGain.gain.value = 0.55;
    verb.connect(verbGain).connect(this.master);
    for (const b of [this.music, this.ambient, this.sfx]) { b.connect(this.master); }
    this.music.connect(verb); this.ambient.connect(verb);
    const sfxSend = ctx.createGain(); sfxSend.gain.value = 0.25; this.sfx.connect(sfxSend).connect(verb);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }

    // wind bed
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    this.wind = ctx.createBiquadFilter(); this.wind.type = 'bandpass'; this.wind.frequency.value = 400; this.wind.Q.value = 0.6;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0.35;
    src.connect(this.wind).connect(this.windGain).connect(this.ambient);
    src.start();
    // low drone
    for (const f of [55, 82.4]) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const g = ctx.createGain(); g.gain.value = 0.05;
      o.connect(g).connect(this.ambient); o.start();
    }
    // machinery hum (scaled by nearby buildings)
    this.hum = ctx.createGain(); this.hum.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 300;
    for (const f of [60, 120.5, 181]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
      const g = ctx.createGain(); g.gain.value = 0.03;
      o.connect(g).connect(lp); o.start(); this.humOsc.push(o);
    }
    lp.connect(this.hum).connect(this.ambient);
  }

  /** Lazily build the flight sound graph (kept silent when not flying). */
  private ensureEngine() {
    if (this.eng || !this.ctx) return;
    const ctx = this.ctx;
    const mk = (type: BiquadFilterType, f: number, q: number) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const src = () => { const s = ctx.createBufferSource(); s.buffer = this.noise; s.loop = true; s.start(0, Math.random() * 1.5); return s; };
    const rumble = ctx.createGain(); rumble.gain.value = 0;
    src().connect(mk('lowpass', 90, 0.7)).connect(rumble).connect(this.sfx);
    const roarF = mk('bandpass', 500, 0.5); const roar = ctx.createGain(); roar.gain.value = 0;
    src().connect(roarF).connect(roar).connect(this.sfx);
    const whine = ctx.createOscillator(); whine.type = 'sawtooth'; whine.frequency.value = 180;
    const whineG = ctx.createGain(); whineG.gain.value = 0;
    whine.connect(mk('lowpass', 900, 1)).connect(whineG).connect(this.sfx); whine.start();
    const airF = mk('bandpass', 700, 0.8); const air = ctx.createGain(); air.gain.value = 0;
    src().connect(airF).connect(air).connect(this.ambient);
    const plasma = ctx.createGain(); plasma.gain.value = 0;
    src().connect(mk('highpass', 1800, 0.6)).connect(plasma).connect(this.sfx);
    this.eng = { rumble, roarF, roar, whine, whineG, air, airF, plasma };
  }

  /**
   * Continuous flight mix. throttle 0..1, atmo = air density 0..1 (1 at the ground, 0 in space),
   * turbulence 0..1, plasma 0..1 (re-entry), ion = soft electric drive.
   */
  flight(throttle: number, atmo: number, turbulence: number, plasma: number, ion: boolean) {
    if (!this.ctx) return;
    this.ensureEngine();
    const e = this.eng!, t = this.ctx.currentTime;
    // in vacuum you hear the engine through the hull: muffled, low
    const inAir = 0.35 + 0.65 * atmo;
    e.rumble.gain.setTargetAtTime(throttle * (ion ? 0.25 : 0.9) * (0.6 + 0.4 * atmo), t, 0.08);
    e.roar.gain.setTargetAtTime(throttle * (ion ? 0.05 : 0.5) * inAir, t, 0.08);
    e.roarF.frequency.setTargetAtTime(250 + 900 * atmo * throttle + 120 * Math.random(), t, 0.1);
    e.whineG.gain.setTargetAtTime(ion ? throttle * 0.05 : throttle * 0.012, t, 0.15);
    e.whine.frequency.setTargetAtTime((ion ? 320 : 120) + throttle * (ion ? 380 : 90), t, 0.2);
    e.air.gain.setTargetAtTime(Math.min(1.2, turbulence * 0.9 + atmo * 0.08 * throttle), t, 0.15);
    e.airF.frequency.setTargetAtTime(400 + turbulence * 900 + Math.random() * 200, t, 0.1);
    e.plasma.gain.setTargetAtTime(plasma * 0.55, t, 0.1);
  }

  flightOff() {
    if (!this.eng || !this.ctx) return;
    const t = this.ctx.currentTime;
    for (const g of [this.eng.rumble, this.eng.roar, this.eng.whineG, this.eng.air, this.eng.plasma]) g.gain.setTargetAtTime(0, t, 0.3);
  }

  private impulse(sec: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = ctx.sampleRate * sec;
    const b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2.6;
    }
    return b;
  }

  setVolumes(master: number, music: number, ambient: number, sfx: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(master, t, 0.1);
    this.music.gain.setTargetAtTime(music * 0.5, t, 0.1);
    this.ambient.gain.setTargetAtTime(ambient * 0.6, t, 0.1);
    this.sfx.gain.setTargetAtTime(sfx * 0.7, t, 0.1);
  }

  /** Called every frame: evolves ambience and generative score. */
  update(machineProximity: number, muted: boolean) {
    const ctx = this.ctx;
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    this.wind.frequency.setTargetAtTime(400 + 220 * Math.sin(t * 0.13) + 110 * Math.sin(t * 0.41), t, 0.5);
    this.windGain.gain.setTargetAtTime((0.25 + 0.15 * Math.sin(t * 0.07) + this.night * 0.1) * (1 - this.space), t, 0.8);
    this.hum.gain.setTargetAtTime(Math.min(0.5, machineProximity * 0.12), t, 0.3);
    if (t > this.nextChime && this.space < 0.5) {
      this.nextChime = t + 2.5 + Math.random() * 6;
      this.bell(midi(84 + PENTA[Math.floor(Math.random() * 6)]), 0.03 + Math.random() * 0.03, this.ambient, 4);
    }
    if (t > this.nextChord) {
      this.nextChord = t + 9;
      const roots = this.space > 0.5 ? [38, 43, 36, 41] : this.night > 0.5 ? [45, 41, 43, 40] : [50, 46, 48, 45];
      const r = roots[this.chord++ % roots.length];
      for (const iv of [0, 7, 12, 15 + (this.chord % 2 ? 2 : 0)]) this.pad(midi(r + iv), 10, 0.022);
    }
    if (t > this.nextNote && this.intensity > 0.05) {
      this.nextNote = t + (this.intensity > 0.5 ? 1.1 : 2.2) + Math.random() * 1.5;
      if (Math.random() < 0.7) this.bell(midi(69 + PENTA[Math.floor(Math.random() * PENTA.length)] - (this.night > 0.5 ? 12 : 0)), 0.035, this.music, 2.5);
    }
  }

  private pad(freq: number, dur: number, vol: number) {
    const ctx = this.ctx!, t = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 3); g.gain.linearRampToValueAtTime(0, t + dur);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    for (const det of [-6, 6]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = freq; o.detune.value = det;
      o.connect(lp); o.start(t); o.stop(t + dur + 0.1);
    }
    lp.connect(g).connect(this.music);
  }

  private bell(freq: number, vol: number, bus: GainNode, decay = 2) {
    const ctx = this.ctx!, t = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = freq;
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = freq * 2.76;
    const g2 = ctx.createGain(); g2.gain.value = 0.3;
    o.connect(g); o2.connect(g2).connect(g); g.connect(bus);
    o.start(t); o2.start(t); o.stop(t + decay); o2.stop(t + decay);
  }

  private tone(freq: number, dur: number, vol: number, type: OscillatorType = 'sine', slideTo?: number, delay = 0) {
    const ctx = this.ctx!, t = ctx.currentTime + delay;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.sfx); o.start(t); o.stop(t + dur + 0.05);
  }

  private noiseHit(dur: number, vol: number, freq: number, q = 1, delay = 0, type: BiquadFilterType = 'bandpass') {
    const ctx = this.ctx!, t = ctx.currentTime + delay;
    const s = ctx.createBufferSource(); s.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.sfx); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }

  /** Rate-limited sound effects. */
  play(name: string) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const min: Record<string, number> = { mine: 0.09, collect: 0.06, step: 0.2, deliver: 0.15, laser: 0.08, beep: 0.15, alarm: 0.9, channel: 0.4 };
    if (now - (this.lastSfx.get(name) ?? -9) < (min[name] ?? 0.03)) return;
    this.lastSfx.set(name, now);
    switch (name) {
      case 'mine': this.noiseHit(0.08, 0.25, 1800 + Math.random() * 800, 3); this.tone(1200 + Math.random() * 300, 0.12, 0.05, 'triangle'); break;
      case 'mineCrystal': this.bell(midi(88 + PENTA[Math.floor(Math.random() * 5)]), 0.06, this.sfx, 1.2); this.noiseHit(0.05, 0.15, 5000, 4); break;
      case 'collect': this.tone(660, 0.12, 0.08, 'sine', 990); break;
      case 'deliver': this.tone(520, 0.08, 0.025, 'sine', 780); break;
      case 'place': this.noiseHit(0.25, 0.4, 200, 1, 0, 'lowpass'); this.tone(110, 0.25, 0.15, 'sine', 70); break;
      case 'built': [0, 4, 7, 12].forEach((n, i) => this.tone(midi(72 + n), 0.5, 0.06, 'triangle', undefined, i * 0.07)); break;
      case 'scan': this.tone(300, 0.6, 0.06, 'sine', 1400); this.tone(305, 0.6, 0.04, 'sine', 1410, 0.05); break;
      case 'discover': [0, 7, 12, 19].forEach((n, i) => this.bell(midi(76 + n), 0.07, this.sfx, 2.5 + i * 0.3)); break;
      case 'research': [0, 5, 7, 12, 17].forEach((n, i) => this.tone(midi(67 + n), 0.7, 0.06, 'triangle', undefined, i * 0.08)); break;
      case 'breakthrough': [0, 7, 12, 16, 19, 24].forEach((n, i) => this.bell(midi(60 + n), 0.09, this.sfx, 4)); this.tone(55, 2.5, 0.2, 'sine', 40); break;
      case 'error': this.tone(140, 0.18, 0.12, 'square', 110); break;
      case 'click': this.tone(1800, 0.04, 0.035, 'sine'); break;
      case 'hover': this.tone(2400, 0.025, 0.012, 'sine'); break;
      case 'dash': this.noiseHit(0.3, 0.3, 1200, 0.7); this.tone(400, 0.25, 0.05, 'sine', 1200); break;
      case 'upgrade': [0, 3, 7, 10, 14].forEach((n, i) => this.tone(midi(62 + n), 0.4, 0.06, 'sawtooth', undefined, i * 0.05)); break;
      case 'shard': this.bell(midi(91 + PENTA[Math.floor(Math.random() * 6)]), 0.05, this.sfx, 1.5); break;
      case 'riser': {
        const ctx = this.ctx, t = ctx.currentTime;
        const s = ctx.createBufferSource(); s.buffer = this.noise; s.loop = true;
        const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2; f.frequency.setValueAtTime(200, t); f.frequency.exponentialRampToValueAtTime(5000, t + 7);
        const g = ctx.createGain(); g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 7); g.gain.exponentialRampToValueAtTime(0.0001, t + 7.6);
        s.connect(f).connect(g).connect(this.sfx); s.start(t); s.stop(t + 8);
        this.tone(40, 8, 0.25, 'sine', 120);
        break;
      }
      case 'ignite': this.noiseHit(1.4, 0.9, 120, 0.7, 0, 'lowpass'); this.tone(48, 1.2, 0.35, 'sine', 32); this.noiseHit(0.25, 0.4, 2400, 1); break;
      case 'hatch': this.noiseHit(0.5, 0.35, 300, 1.2, 0, 'lowpass'); this.tone(90, 0.4, 0.15, 'square', 60); this.tone(1400, 0.06, 0.04, 'sine', undefined, 0.45); break;
      case 'beep': this.tone(1320, 0.07, 0.05, 'sine'); this.tone(1760, 0.07, 0.04, 'sine', undefined, 0.09); break;
      case 'alarm': this.tone(880, 0.16, 0.07, 'square', 660); this.tone(880, 0.16, 0.07, 'square', 660, 0.25); break;
      case 'thump': this.noiseHit(0.5, 0.8, 90, 0.8, 0, 'lowpass'); this.tone(60, 0.4, 0.3, 'sine', 35); break;
      case 'orbit': [0, 7, 14, 19, 24].forEach((n, i) => this.bell(midi(57 + n), 0.07, this.music, 6 + i)); this.tone(36, 4, 0.18, 'sine', 30); break;
      case 'laser': this.tone(2200 + Math.random() * 300, 0.09, 0.02, 'sawtooth', 1800); break;
      case 'channel': this.tone(220, 0.5, 0.05, 'sine', 440); this.bell(midi(81), 0.03, this.sfx, 1); break;
      case 'collapse': this.noiseHit(3, 0.8, 80, 0.5, 0, 'lowpass'); this.tone(80, 3, 0.4, 'sine', 25); [0, 7, 12, 19, 24, 31].forEach((n, i) => this.bell(midi(72 + n), 0.07, this.sfx, 6)); break;
    }
  }
}
