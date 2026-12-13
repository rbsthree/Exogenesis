/** Scannable categories. First scan of each kind yields data; named discoveries also give a log. */
export interface ScanKind {
  id: string;
  name: string;
  data: number;
  note: string;
}

export const SCAN_KINDS: Record<string, ScanKind> = {
  ore: { id: 'ore', name: 'Ferrite Vein', data: 3, note: 'Magnetite with traces of an unknown catalyst.' },
  crystal: { id: 'crystal', name: 'Lumen Cluster', data: 3, note: 'Crystal stores light and re-emits it for hours.' },
  bulb: { id: 'bulb', name: 'Glowcap', data: 2, note: 'A bioluminescent fungus feeding on crystal dust.' },
  frond: { id: 'frond', name: 'Veilfern', data: 2, note: 'Its fronds turn to follow the crystal lattice, not the sun.' },
  spire: { id: 'spire', name: 'Crystal Spire', data: 2, note: 'Tall lattice growth. Hums at 41 Hz.' },
  pool: { id: 'pool', name: 'Lumen Pool', data: 3, note: 'Water saturated with dissolved crystal. Glows faintly.' },
  rock: { id: 'rock', name: 'Basalt Outcrop', data: 1, note: 'Ordinary rock. Comforting, almost.' },
  boulder: { id: 'boulder', name: 'Basalt Boulder', data: 1, note: 'Ordinary rock, flecked with crystal. Comforting, almost.' },
  grass: { id: 'grass', name: 'Lumen Moss', data: 1, note: 'Thread-thin stalks that store a little light each day.' },
  monolith: { id: 'monolith', name: 'Monolith', data: 6, note: 'Carved by the builders.' },
  probe: { id: 'probe', name: 'Derelict Probe', data: 10, note: 'Built by neither you nor them.' },
  ruin: { id: 'ruin', name: 'Collapsed Pylon', data: 5, note: 'Builder architecture.' },
  geode: { id: 'geode', name: 'Rich Deposit', data: 4, note: 'A dense deposit — extractors here yield double.' },
  bloom: { id: 'bloom', name: 'Quantum Bloom', data: 8, note: 'Crystal that grew back with a memory of being cut.' },
};
