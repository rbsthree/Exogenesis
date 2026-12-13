export interface LogEntry {
  id: string;
  title: string;
  source: string;
  body: string;
}

export const LOGS: Record<string, LogEntry> = {
  wake: {
    id: 'wake', title: 'Pod Log — Hour Zero', source: 'Crash Pod, emergency core',
    body: 'Hull breach. Primary vessel lost. Long-range comms: no carrier.\n\nLocation: unresolved. No catalogued star matches the sky. Estimated distance to home: beyond the instrument\'s range.\n\nOne extraction drone responsive. Fabricator at 4% capacity. Atmosphere breathable with filtration.\n\nBeneath the crystal crust, something is emitting energy at a frequency the sensors refuse to classify.',
  },
  monolithA: {
    id: 'monolithA', title: 'Monolith — The Listening Glass', source: 'Engraved basalt, partial translation',
    body: '...the lattice sings beneath the glass. We learned first to listen, and then to answer.\n\nEvery crystal on this world is one voice in a single chord. Cut one, and the chord remembers the shape of the wound.',
  },
  monolithB: {
    id: 'monolithB', title: 'Monolith — The Second Hand', source: 'Engraved basalt, weathered',
    body: 'We built our machines in pairs: one to make, one to remember the making.\n\nWhen a thing is remembered precisely enough, it no longer needs to exist in order to be rebuilt.',
  },
  probe: {
    id: 'probe', title: 'Derelict Probe', source: 'Unknown origin — not human, not theirs',
    body: 'A survey probe, older than the ruins around it and built by neither. Its memory core holds a single repeated image: this planet, from orbit, wrapped in a faint violet shell.\n\nThe shell is not visible from the surface. Its timestamp is impossible — it records a date that has not happened yet.',
  },
  ruin: {
    id: 'ruin', title: 'Collapsed Pylon', source: 'Ancient structure',
    body: 'Fluted metal, warm to the touch after ten thousand years. The pylon is aligned, with absurd precision, toward a point north-east of your crash site.\n\nWhatever they were pointing at, they wanted to find it again.',
  },
  anomaly: {
    id: 'anomaly', title: 'The Anomaly', source: 'Deep Resonance Scan',
    body: 'The echo returned wrong. Thirty metres beneath the north-eastern plain, the lattice folds in on itself around an object that the scan describes as "larger on the inside".\n\nThe energy signature you detected on landing is coming from there. It has been waiting.',
  },
  artifact: {
    id: 'artifact', title: 'The Veil Shard', source: 'Recovered from the anomaly',
    body: 'A blade of something like glass and something like light. It weighs nothing until you try to put it down.\n\nInside it, a structure of impossible density: a lattice folded upon itself billions of times. The drone\'s analysis loop crashes three times before reporting a single word it can render: VEIL.',
  },
  decoding: {
    id: 'decoding', title: 'Translation — Veil Shard', source: 'Relic Decoding',
    body: 'It is a manual.\n\nThe builders called themselves nothing at all; the shard calls them "the ones who remained behind the veil". They learned to fold matter into memory and unfold it again — faster, finer, better each time.\n\nThe instructions end with a schematic for a device and a single line: "Do not be afraid to lose what you have built. You will build it again, and you will build it better."',
  },
  quantum: {
    id: 'quantum', title: 'The Reactor Schematic', source: 'Quantum Field Theory',
    body: 'The Quantum Reactor does not destroy. It collapses. Every machine, every bolt, every gram of refined alloy is folded into a quantum state and stored inside the Shard.\n\nWhat comes back out is not the colony. It is knowledge of the colony — and a fraction of the energy that built it, crystallised into shards.',
  },
  rebirth1: {
    id: 'rebirth1', title: 'Monolith — You Have Been Here', source: 'A monolith that was not here before',
    body: 'This stone was not here before the collapse. Its engraving is fresh, and the hand is familiar.\n\nIt reads: "Cycle two. The Shard is warmer. The lattice recognised me." The handwriting is yours.',
  },
  rebirth2: {
    id: 'rebirth2', title: 'Monolith — The Shell', source: 'A second new monolith',
    body: 'The violet shell from the probe\'s memory is real. Every collapse adds a layer to it.\n\nThe builders did not vanish. They kept collapsing, cycle after cycle, until the shell around their world was thick enough to step through.\n\nBeyond it: the sky. Other worlds. A route the Shard has been trying to show you all along.',
  },
};
