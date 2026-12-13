import { type GameState, newGameState, SAVE_VERSION } from '../core/state';

/**
 * Save strategy (browser build):
 *  - Two rotating slots (A/B). Each write goes to the slot NOT holding the newest valid save,
 *    so an interrupted write can never corrupt the last good save.
 *  - Every record carries a version, timestamp and checksum; corrupt records are ignored on load.
 *  - A rolling "backup" copy is written every 5 minutes and before each Rebirth.
 *  - Export/import as a portable text string.
 * Desktop builds should swap the storage backend for atomic file writes (write temp → fsync → rename).
 */
const PREFIX = 'exogenesis.save.';
const SLOTS = ['A', 'B'] as const;

interface Envelope { v: number; ts: number; seq?: number; sum: string; data: string }

/** Negative if a is older than b. Sequence numbers break timestamp ties. */
function order(a: Envelope, b: Envelope): number {
  return a.ts - b.ts || (a.seq ?? 0) - (b.seq ?? 0);
}

function checksum(str: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export interface Storage { get(k: string): string | null; set(k: string, v: string): void; del(k: string): void }
export const browserStorage: Storage = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => localStorage.setItem(k, v),
  del: (k) => { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

function readSlot(store: Storage, key: string): { env: Envelope; state: GameState } | null {
  const raw = store.get(key);
  if (!raw) return null;
  try {
    const env = JSON.parse(raw) as Envelope;
    if (checksum(env.data) !== env.sum) return null;
    const state = migrate(JSON.parse(env.data));
    return state ? { env, state } : null;
  } catch { return null; }
}

/** Upgrade older save formats. Unknown future versions are refused rather than mangled. */
export function migrate(obj: unknown): GameState | null {
  if (!obj || typeof obj !== 'object') return null;
  const s = obj as Partial<GameState> & { version?: number };
  if (typeof s.version !== 'number' || s.version > SAVE_VERSION) return null;
  const base = newGameState(s.seed ?? 7319);
  // v1 is current; future migrations chain here: if (s.version < 2) {...}
  const merged: GameState = {
    ...base, ...s,
    res: { ...base.res, ...(s.res ?? {}) },
    prestige: { ...base.prestige, ...(s.prestige ?? {}), upgrades: { ...(s.prestige?.upgrades ?? {}) } },
    run: { ...base.run, ...(s.run ?? {}), produced: { ...base.run.produced, ...(s.run?.produced ?? {}) } },
    flags: { ...(s.flags ?? {}) },
    // v2: spacecraft + persistent space knowledge
    ship: s.ship ? { ...s.ship, cargo: { ...(s.ship.cargo ?? {}) }, modules: { ...(s.ship.modules ?? {}) } } : null,
    space: { ...base.space, ...(s.space ?? {}), mined: { ...(s.space?.mined ?? {}) } },
    version: SAVE_VERSION,
  };
  for (const k of Object.keys(merged.res) as (keyof GameState['res'])[]) if (!isFinite(merged.res[k])) merged.res[k] = 0;
  return merged;
}

export class SaveManager {
  constructor(private store: Storage = browserStorage) {}
  private lastBackup = 0;

  write(s: GameState): boolean {
    s.lastSave = Date.now();
    const data = JSON.stringify(s);
    const a = readSlot(this.store, PREFIX + 'A'), b = readSlot(this.store, PREFIX + 'B');
    const seq = Math.max(a?.env.seq ?? 0, b?.env.seq ?? 0) + 1;
    const env: Envelope = { v: SAVE_VERSION, ts: s.lastSave, seq, sum: checksum(data), data };
    // write to the older (or invalid) slot, never over the newest good save
    const target = !a ? 'A' : !b ? 'B' : order(a.env, b.env) <= 0 ? 'A' : 'B';
    try {
      this.store.set(PREFIX + target, JSON.stringify(env));
      if (Date.now() - this.lastBackup > 5 * 60_000) this.backup(s);
      return true;
    } catch {
      return false;
    }
  }

  backup(s: GameState) {
    const data = JSON.stringify(s);
    try { this.store.set(PREFIX + 'backup', JSON.stringify({ v: SAVE_VERSION, ts: Date.now(), sum: checksum(data), data })); this.lastBackup = Date.now(); } catch { /* ignore */ }
  }

  /** Newest valid save across slots and backup. */
  load(): GameState | null {
    const cands = [...SLOTS.map((k) => readSlot(this.store, PREFIX + k)), readSlot(this.store, PREFIX + 'backup')].filter(Boolean) as { env: Envelope; state: GameState }[];
    if (!cands.length) return null;
    cands.sort((x, y) => order(y.env, x.env));
    return cands[0].state;
  }

  hasSave(): boolean { return this.load() !== null; }

  wipe() {
    // keep one safety backup of the wiped game
    const cur = this.load();
    if (cur) { const d = JSON.stringify(cur); this.store.set(PREFIX + 'wiped', JSON.stringify({ v: SAVE_VERSION, ts: Date.now(), sum: checksum(d), data: d })); }
    for (const k of [...SLOTS, 'backup']) this.store.del(PREFIX + k);
  }

  exportString(s: GameState): string {
    const data = JSON.stringify(s);
    return 'EXO1:' + btoa(unescape(encodeURIComponent(JSON.stringify({ sum: checksum(data), data }))));
  }

  importString(str: string): GameState | null {
    try {
      const t = str.trim();
      if (!t.startsWith('EXO1:')) return null;
      const env = JSON.parse(decodeURIComponent(escape(atob(t.slice(5)))));
      if (checksum(env.data) !== env.sum) return null;
      return migrate(JSON.parse(env.data));
    } catch { return null; }
  }
}
