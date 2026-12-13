import type { Notation } from './format';

export type Action = 'up' | 'down' | 'left' | 'right' | 'interact' | 'scan' | 'build' | 'research' | 'lattice' | 'archive' | 'dash' | 'cancel' | 'map';

export interface Settings {
  master: number;
  music: number;
  ambient: number;
  sfx: number;
  reducedMotion: boolean;
  reducedFlashing: boolean;
  skipPrestigeAnim: boolean;
  notation: Notation;
  uiScale: number;
  quality: 'low' | 'high';
  tutorial: boolean;
  autosaveSec: number;
  cameraSmooth: number;
  keys: Record<Action, string[]>;
}

export const DEFAULT_KEYS: Record<Action, string[]> = {
  up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  interact: ['KeyE'], scan: ['KeyQ'], build: ['KeyB'], research: ['KeyR'], lattice: ['KeyL'], archive: ['KeyJ'],
  dash: ['ShiftLeft', 'ShiftRight'], cancel: ['Escape'], map: ['KeyM'],
};

export const ACTION_LABELS: Record<Action, string> = {
  up: 'Move up', down: 'Move down', left: 'Move left', right: 'Move right', interact: 'Interact / extract', scan: 'Scan',
  build: 'Build menu', research: 'Datapad (research)', lattice: 'Quantum Lattice', archive: 'Archive (logs)', dash: 'Phase dash',
  cancel: 'Cancel / menu', map: 'Toggle minimap',
};

export function defaultSettings(): Settings {
  const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {
    master: 0.8, music: 0.55, ambient: 0.7, sfx: 0.8,
    reducedMotion: reduce, reducedFlashing: reduce, skipPrestigeAnim: false,
    notation: 'standard', uiScale: 1, quality: 'high', tutorial: true, autosaveSec: 20, cameraSmooth: 6,
    keys: structuredClone(DEFAULT_KEYS),
  };
}

const KEY = 'exogenesis.settings';
export function loadSettings(): Settings {
  const d = defaultSettings();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const s = JSON.parse(raw); return { ...d, ...s, keys: { ...d.keys, ...(s.keys ?? {}) } }; }
  } catch { /* fall through to defaults */ }
  return d;
}
export function saveSettings(s: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage unavailable */ }
}

export function keyLabel(code: string): string {
  return code.replace(/^Key/, '').replace(/^Digit/, '').replace('Arrow', '').replace('Left', ' L').replace('Right', ' R').replace('Escape', 'Esc');
}
