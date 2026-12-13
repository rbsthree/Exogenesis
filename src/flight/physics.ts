/**
 * Flight model — pure and deterministic given inputs, independent of rendering.
 *
 * Phases:
 *   ascent  — top-down over Veyrath. Space = main engine, WASD = translation thrusters.
 *             Altitude is normalised: 0 = ground, 1 = top of the atmosphere (≈ 80 km).
 *   space   — 3D scene, flight on the ecliptic plane. W/S thrust, A/D yaw, Shift boost.
 *   entry   — keep the nose inside a wandering safe corridor (W/S); heat builds outside it.
 *   descent — back over the surface; steer to a landing site, Space to brake.
 */
import { BODY_BY_ID, type Body } from '../data/system';
import type { ShipStats } from '../sim/ship';

export type Phase = 'ascent' | 'space' | 'entry' | 'descent' | 'landed';

export interface FlightInput {
  engine: boolean;   // Space (surface phases)
  mx: number; my: number; // translation (surface phases), -1..1
  thrust: number;    // W/S in space, -1..1
  turn: number;      // A/D in space, -1..1
  boost: boolean;
  pitch: number;     // W/S during entry, -1..1
}

export const NO_INPUT: FlightInput = { engine: false, mx: 0, my: 0, thrust: 0, turn: 0, boost: false, pitch: 0 };

export interface Surface {
  /** World size in px. */
  w: number; h: number;
  /** Can the ship set down here? null = yes, otherwise a reason. */
  landingError(x: number, y: number): string | null;
  /** Launch Complex pad centre, if any. */
  pad: { x: number; y: number } | null;
}

export const GRAVITY = 0.02;      // alt units / s²
export const ASCENT_K = 0.016;   // accel (thrust/mass) → alt units / s²
export const SAFE_TOUCHDOWN = 0.05;
export const ENTRY_TIME = 9;
export const SPACE_ACCEL = 4;     // thrust/mass → units / s²
export const PAD_RADIUS = 46;

export interface FlightState {
  phase: Phase;
  t: number;
  // surface
  x: number; y: number; alt: number; vAlt: number; vx: number; vy: number;
  throttle: number;
  // space
  px: number; pz: number; heading: number; svx: number; svz: number; sthrottle: number;
  // entry
  entryBody: string; pitch: number; corridor: number; heat: number; entryT: number;
  hullDamage: number;
  fuelUsed: number;
  /** Seconds the landing computer has refused a site. */
  hoverHold: number;
  hoverReason: string | null;
  autopilot: boolean;
  /** Autopilot destination in space. */
  autoTarget: AutoTarget | null;
  /** Internal latches. */
  lifted: boolean;
  noFuelWarned: boolean;
  landedAt: { x: number; y: number; docked: boolean } | null;
}

export type FlightEvent =
  | { e: 'liftoff' } | { e: 'orbit' } | { e: 'entryStart'; body: string } | { e: 'entryAbort' } | { e: 'entryDone' }
  | { e: 'touchdown'; hard: boolean; docked: boolean } | { e: 'noFuel' } | { e: 'turbulence'; k: number };

export function newFlight(x: number, y: number): FlightState {
  return {
    phase: 'ascent', t: 0, x, y, alt: 0, vAlt: 0, vx: 0, vy: 0, throttle: 0,
    px: 0, pz: 0, heading: 0, svx: 0, svz: 0, sthrottle: 0,
    entryBody: 'veyrath', pitch: 0, corridor: 0, heat: 0, entryT: 0,
    hullDamage: 0, fuelUsed: 0, hoverHold: 0, hoverReason: null, autopilot: false, autoTarget: null, lifted: false, noFuelWarned: false, landedAt: null,
  };
}

/** Where the ship appears in space after leaving the atmosphere: just above Veyrath, heading prograde. */
export function enterSpace(f: FlightState) {
  const v = BODY_BY_ID.veyrath;
  const ang = -0.6;
  f.phase = 'space'; f.t = 0;
  f.px = v.x + Math.cos(ang) * v.radius * 1.35;
  f.pz = v.z + Math.sin(ang) * v.radius * 1.35;
  f.heading = ang + Math.PI / 2 * 0.6;
  f.svx = Math.cos(f.heading) * 14; f.svz = Math.sin(f.heading) * 14;
}

export function entryRange(b: Body) { return b.radius * 1.55; }

/** The corridor centre wanders like turbulence; deterministic in time. */
export function corridorAt(t: number): number {
  return 0.42 * Math.sin(t * 0.85) + 0.22 * Math.sin(t * 2.1 + 1.3);
}
export function corridorWidth(heatRating: number): number {
  return 0.16 + 0.14 * heatRating;
}

/** Step the flight. `fuel` is a mutable box so the caller owns the tank. */
export function stepFlight(f: FlightState, inp: FlightInput, st: ShipStats, fuel: { v: number }, surf: Surface, dt: number): FlightEvent[] {
  const ev: FlightEvent[] = [];
  f.t += dt;
  const burnFuel = (rate: number) => {
    const use = Math.min(fuel.v, rate * dt);
    fuel.v -= use; f.fuelUsed += use;
    return fuel.v > 0;
  };

  if (f.phase === 'ascent' || f.phase === 'descent') {
    let engine = inp.engine;
    let mx = inp.mx, my = inp.my;
    if (f.autopilot && f.phase === 'descent') ({ engine, mx, my } = autoDescent(f, st, surf));
    const hasFuel = fuel.v > 0;
    f.throttle += ((engine && hasFuel ? 1 : 0) - f.throttle) * Math.min(1, dt * 6);
    if (f.throttle > 0.02) burnFuel(st.burn * 1.2 * f.throttle);
    const lift = st.accel * ASCENT_K * f.throttle;
    // thinning air: drag strongest near the ground
    const drag = 0.9 * (1 - f.alt * 0.85);
    f.vAlt += (lift - GRAVITY) * dt;
    f.vAlt -= f.vAlt * drag * dt * 0.25;
    if (f.alt <= 0 && f.vAlt < 0 && f.phase === 'ascent' && f.throttle < 0.5) f.vAlt = 0;
    f.alt += f.vAlt * dt;
    // translation thrusters: world px/s; far stronger high up where the ground is small
    const lat = 70 + 1100 * f.alt * f.alt;
    const k = Math.min(1, dt * (f.phase === 'descent' ? 1.6 : 1.2));
    f.vx += (mx * lat - f.vx) * k;
    f.vy += (my * lat - f.vy) * k;
    if (f.alt < 0.002 && f.phase === 'ascent' && f.throttle < 0.5) { f.vx = 0; f.vy = 0; }
    f.x = Math.max(80, Math.min(surf.w - 80, f.x + f.vx * dt));
    f.y = Math.max(80, Math.min(surf.h - 80, f.y + f.vy * dt));
    if (f.phase === 'ascent') {
      if (f.alt > 0.01 && f.t > 0.2 && !f.lifted) { f.lifted = true; ev.push({ e: 'liftoff' }); }
      if (f.alt > 0.3 && f.alt < 0.62) ev.push({ e: 'turbulence', k: Math.sin((f.alt - 0.3) / 0.32 * Math.PI) });
      if (f.alt >= 1) { enterSpace(f); ev.push({ e: 'orbit' }); return ev; }
    } else if (f.alt > 0.3 && f.alt < 0.62) ev.push({ e: 'turbulence', k: Math.sin((f.alt - 0.3) / 0.32 * Math.PI) * 0.6 });
    // the landing computer refuses bad ground by holding a hover just above it
    if (f.alt < 0.07 && f.vAlt < 0) {
      const err = surf.landingError(f.x, f.y);
      if (err) {
        f.hoverReason = err; f.hoverHold += dt;
        if (fuel.v > 0) { f.vAlt = Math.max(f.vAlt, (0.07 - f.alt) * 2 - 0.02); if (f.alt < 0.04) f.vAlt = Math.max(f.vAlt, 0.01); burnFuel(st.burn * 0.6); }
      } else f.hoverReason = null;
    } else if (f.alt >= 0.07) f.hoverReason = null;
    if (f.alt <= 0 && (f.phase === 'descent' || f.t > 0.5)) {
      const climbed = f.phase === 'descent' || f.lifted;
      f.alt = 0;
      if (climbed) {
        const hard = -f.vAlt > SAFE_TOUCHDOWN;
        if (hard) f.hullDamage += Math.min(0.35, (-f.vAlt - SAFE_TOUCHDOWN) * 4 + 0.1);
        const docked = !!surf.pad && Math.hypot(f.x - surf.pad.x, f.y - surf.pad.y) < PAD_RADIUS;
        if (docked && surf.pad) { f.x = surf.pad.x; f.y = surf.pad.y; }
        f.vAlt = 0; f.vx = 0; f.vy = 0; f.throttle = 0;
        f.phase = 'landed';
        f.landedAt = { x: f.x, y: f.y, docked };
        ev.push({ e: 'touchdown', hard, docked });
      }
    }
    return ev;
  }

  if (f.phase === 'space') {
    let { thrust, turn, boost } = inp;
    if (f.autopilot && f.autoTarget) ({ thrust, turn, boost } = autoSpace(f, st, f.autoTarget));
    const hasFuel = fuel.v > 0;
    if (!hasFuel) { thrust = 0; boost = false; }
    const turnRate = 2.4 / Math.sqrt(Math.max(1, st.mass / 7));
    f.heading += turn * turnRate * dt;
    const a = st.accel * SPACE_ACCEL * (boost ? 1.9 : 1);
    const fx = Math.cos(f.heading), fz = Math.sin(f.heading);
    f.sthrottle += (thrust - f.sthrottle) * Math.min(1, dt * 5);
    if (thrust > 0) {
      f.svx += fx * a * thrust * dt; f.svz += fz * a * thrust * dt;
      burnFuel(st.burn * 0.5 * thrust * (boost ? 2.6 : 1));
    } else if (thrust < 0) {
      // retro: kill velocity
      const sp = Math.hypot(f.svx, f.svz);
      if (sp > 0.01) { const k = Math.max(0, sp - a * -thrust * 1.2 * dt) / sp; f.svx *= k; f.svz *= k; }
      burnFuel(st.burn * 0.35 * -thrust);
    } else {
      // gentle stabiliser drag keeps the craft controllable
      const k = Math.max(0, 1 - 0.12 * dt); f.svx *= k; f.svz *= k;
    }
    // side-slip damping: velocity slowly aligns with the nose (arcade handling)
    const sp = Math.hypot(f.svx, f.svz);
    if (sp > 0.5) {
      const al = Math.min(1, dt * 0.9);
      f.svx += (fx * sp - f.svx) * al * Math.max(0, thrust);
      f.svz += (fz * sp - f.svz) * al * Math.max(0, thrust);
    }
    const cap = st.maxSpeed * (boost ? 1.45 : 1);
    const sp2 = Math.hypot(f.svx, f.svz);
    if (sp2 > cap) { const k = Math.max(cap / sp2, 1 - dt * 1.5); f.svx *= k; f.svz *= k; }
    f.px += f.svx * dt; f.pz += f.svz * dt;
    // planets are solid
    for (const id of Object.keys(BODY_BY_ID)) {
      const b = BODY_BY_ID[id];
      const dx = f.px - b.x, dz = f.pz - b.z, d = Math.hypot(dx, dz), min = b.radius * 1.12;
      if (d < min) {
        const nx = dx / d, nz = dz / d;
        f.px = b.x + nx * min; f.pz = b.z + nz * min;
        const vn = f.svx * nx + f.svz * nz;
        if (vn < 0) { f.svx -= vn * nx * 1.4; f.svz -= vn * nz * 1.4; }
      }
    }
    if (!hasFuel && !f.noFuelWarned) { f.noFuelWarned = true; ev.push({ e: 'noFuel' }); }
    return ev;
  }

  if (f.phase === 'entry') {
    f.entryT += dt;
    const c = corridorAt(f.entryT);
    f.corridor = c;
    const w = corridorWidth(st.heat);
    const pitchIn = f.autopilot ? Math.max(-1, Math.min(1, (c - f.pitch) * 6)) : inp.pitch;
    f.pitch = Math.max(-1, Math.min(1, f.pitch + pitchIn * 1.5 * dt));
    const err = Math.abs(f.pitch - c) - w;
    if (err > 0) f.heat += (0.12 + err * 1.6) * dt;
    else f.heat = Math.max(0, f.heat - 0.08 * dt);
    if (f.heat >= 1) {
      // skipped off the atmosphere: back to orbit, dented
      f.heat = 0; f.hullDamage += 0.25;
      const b = BODY_BY_ID[f.entryBody];
      f.phase = 'space'; f.t = 0;
      const ang = Math.atan2(f.pz - b.z, f.px - b.x);
      f.px = b.x + Math.cos(ang) * b.radius * 1.7; f.pz = b.z + Math.sin(ang) * b.radius * 1.7;
      f.svx = Math.cos(ang) * 18; f.svz = Math.sin(ang) * 18;
      ev.push({ e: 'entryAbort' });
      return ev;
    }
    if (f.entryT >= ENTRY_TIME) {
      f.phase = 'descent'; f.t = 0;
      f.alt = 0.92; f.vAlt = -0.09; f.vx = 0; f.vy = 0; f.throttle = 0;
      ev.push({ e: 'entryDone' });
    }
    return ev;
  }
  return ev;
}

/** Begin entry if in range of a landable body. Returns a refusal reason or null. */
export function tryEntry(f: FlightState, st: ShipStats): string | null {
  for (const b of Object.values(BODY_BY_ID)) {
    if (Math.hypot(f.px - b.x, f.pz - b.z) > entryRange(b)) continue;
    if (b.heatRequired > st.heat) return `${b.name}: hull rating insufficient — entry would be fatal. Refractory shielding required.`;
    if (!b.landable) return `${b.name} has no atmosphere to enter.`;
    f.phase = 'entry'; f.entryBody = b.id; f.entryT = 0; f.heat = 0; f.pitch = 0; f.t = 0;
    return null;
  }
  return 'Too far from a planet to begin entry.';
}

// ---------------- autopilot ----------------

function wrap(a: number) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }

export interface AutoTarget { x: number; z: number; r: number; vx?: number; vz?: number }

export function autoSpace(f: FlightState, st: ShipStats, tg: AutoTarget) {
  const tvx = tg.vx ?? 0, tvz = tg.vz ?? 0, moving = Math.hypot(tvx, tvz);
  const sp = Math.hypot(f.svx, f.svz);
  const d0 = Math.hypot(tg.x - f.px, tg.z - f.pz);
  // lead a moving target: aim where it will be when we get there
  const lead = moving > 0 ? Math.min(8, d0 / Math.max(10, sp)) : 0;
  const dx = tg.x + tvx * lead - f.px, dz = tg.z + tvz * lead - f.pz, d = Math.hypot(dx, dz);
  const want = Math.atan2(dz, dx);
  const diff = wrap(want - f.heading);
  const turn = Math.max(-1, Math.min(1, diff * 2.5));
  const rel = Math.hypot(f.svx - tvx, f.svz - tvz);
  const stopDist = (sp * sp) / (2 * Math.max(1, st.accel * SPACE_ACCEL * 1.2)) + tg.r;
  let thrust = 0;
  if (d > stopDist + 6) thrust = Math.abs(diff) < 0.35 ? 1 : Math.abs(diff) < 1 ? 0.3 : 0;
  else if (sp > 2 + moving) thrust = -1;
  return { thrust, turn, boost: false, arrived: d0 < tg.r + 4 && rel < 4 + moving * 1.5 };
}

function autoDescent(f: FlightState, st: ShipStats, surf: Surface) {
  const tgt = surf.pad ?? { x: f.x, y: f.y };
  const dx = tgt.x - f.x, dy = tgt.y - f.y, d = Math.hypot(dx, dy);
  const lat = 70 + 1100 * f.alt * f.alt;
  const mx = d > 4 ? Math.max(-1, Math.min(1, (dx / lat) * 1.8)) : 0;
  const my = d > 4 ? Math.max(-1, Math.min(1, (dy / lat) * 1.8)) : 0;
  // hold altitude until roughly overhead, then descend on a gentle profile
  const wantV = d > 120 ? Math.max(-0.05, -(f.alt - 0.35) * 0.4) : -Math.max(0.025, f.alt * 0.22);
  const engine = f.vAlt < wantV && st.accel * ASCENT_K > GRAVITY * 0.5;
  return { engine, mx, my };
}
