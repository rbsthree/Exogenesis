export type Notation = 'standard' | 'scientific' | 'engineering';
let notation: Notation = 'standard';
export function setNotation(n: Notation) { notation = n; }

const SUFFIXES = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];

/** Human-readable number. Small values keep one decimal so early growth is visible. */
export function fmt(v: number, digits = 1): string {
  if (!isFinite(v)) return '∞';
  const sign = v < 0 ? '-' : '';
  v = Math.abs(v);
  if (v < 1000) {
    if (v === 0) return '0';
    if (v < 10 && digits > 0 && v % 1 !== 0) return sign + v.toFixed(digits);
    return sign + Math.floor(v).toString();
  }
  const exp = Math.floor(Math.log10(v));
  if (notation === 'scientific') return `${sign}${(v / 10 ** exp).toFixed(2)}e${exp}`;
  if (notation === 'engineering') {
    const e3 = exp - (exp % 3);
    return `${sign}${(v / 10 ** e3).toFixed(2)}e${e3}`;
  }
  const tier = Math.floor(exp / 3);
  if (tier >= SUFFIXES.length) return `${sign}${(v / 10 ** exp).toFixed(2)}e${exp}`;
  const scaled = v / 10 ** (tier * 3);
  return sign + scaled.toFixed(scaled < 10 ? 2 : scaled < 100 ? 1 : 0) + SUFFIXES[tier];
}

export function fmtRate(v: number): string {
  if (Math.abs(v) < 0.005) return '0/s';
  return (v > 0 ? '+' : '') + (Math.abs(v) < 10 ? v.toFixed(1) : fmt(v)) + '/s';
}

export function fmtTime(sec: number): string {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s.toString().padStart(2, '0')}s`;
  return `${s}s`;
}
