# EXOGENESIS: Beyond the Veil — Game Design Document (living)

The master creative direction is the project brief. This document records what has been **built** and the **decisions** made while building it.

## Status

| Phase | State |
|---|---|
| 1 — Foundational experience (Veyrath) | **Playable** |
| 2 — Rebirth & industrial progression | **Playable** (first prestige layer complete) |
| 3 — Spacecraft & spaceflight | **Playable** (Veyrath orbit, round trip) |
| 4–8 | Planned |

## The first milestone, as built (brief §39)

1. **Awaken** — an intro card, then the crash pod in the morning light. The Hour Zero log arrives as a transmission, not a wall of text.
2. **Explore** — a 128×128-tile world (4096 px) with luminous moss, mineral flats, glowing pools, basalt plateaus, crystal spires, glowcaps and veilferns that sway in the wind. It has a day/night cycle with lighting, drifting spores, cloud shadows and a fog-of-war minimap.
3. **Extract** — hold E at a Ferrite vein or Lumen cluster. Your companion drone fires a mining beam and fragments fly to you.
4. **First automation** — the Extraction Rig is placed *on* a vein. It needs no power and fills a visible hopper that you empty by walking past.
5. **Watch it work** — hammers pound, drills spin, furnaces glow, panels track the sun, conduits pulse with energy and hauler drones fly loads home.
6. **Expand** — 9 building types, each with 3 tiers that look different (a scrap derrick becomes a rotary drill becomes a glowing deep bore). Placement rules come with clear reasons when a spot is invalid.
7. **Technology** — a 12-node Datapad across five branches. Breakthroughs get a banner and a chord.
8. **Ancient artifact** — scanning ruins points north-east. The Deep Resonance Scan pulses across the map and reveals the anomaly, where a powered excavator unearths the Veil Shard.
9. **Quantum Reactor** — decoding the Shard unlocks it. It charges with power and shows a live shard yield.
10. **Rebirth** — the reactor ignites, an energy wave dissolves the colony into streams of light, the sky darkens, a singularity forms, shards count up, the world collapses to white, and you arrive at the Lattice. The animation is skippable and respects reduced flashing.
11. **Permanent upgrades** — 9 Lattice nodes, most of them capability changes: retained research, echo blueprints that re-materialise your machines, an autonomous hauler swarm, phase dash, a revealed map, and the relic site known from the start.
12. **Accelerated return** — Veyrath remembers: new monoliths in your own handwriting and violet Quantum Blooms (×3 deposits) appear, and the bot's cycle time drops from 26 to 17 minutes.

## Design decisions

- **Manual → automated logistics.** Extractors fill hoppers, so early on you are the logistics network. Hauler drones (a visible, physical swarm) take over. Manual work then becomes optional rather than required.
- **Scanning is the early research source.** Exploration pays out data and lore, and the Field Lab later makes data continuous.
- **Power ties into the day cycle.** Solar sags at night, capacitors carry you through, and deficits degrade powered machines gracefully instead of destroying anything.
- **Prestige is narrative.** The Shard is literally a manual for folding a colony into memory. The Lattice is what you carry. The world changes after each collapse.
- **No punishment.** No combat, no decay, no destructive random events. Offline time is rewarded, with a summary.

## Phase 3, as built (spacecraft & spaceflight)

The ship unlocks in the second cycle: **Astronautics** research is gated behind the first Rebirth, so spaceflight arrives as a new chapter rather than in the first half hour.

1. **Build the Launch Complex** (4×4: pad, gantry, service arms, floodlights) and a **Propellant Refinery** that cracks Lumen into fuel.
2. **Assemble the ship** in the shipyard. A labelled blueprint shows the craft, with modules in seven slots: frame, engine, tank, cargo, heat shield, scanner and avionics. Acceleration is thrust divided by mass, so every module is a trade between speed, range, cargo and protection. Installed modules change the ship's silhouette on the pad, in flight and in 3D.
3. **Board and lift off.** Walk to the pad and press E. Hold Space to climb (or tap it to hover) and use WASD to drift. Dust, exhaust and shake are strongest at the pad, and the colony falls away beneath the ship.
4. **Leave the atmosphere.** The view zooms out continuously: terrain becomes a far map, haze thickens, you punch through the cloud deck in a brief whiteout, and the planet's limb and stars appear. The scene then cuts to 3D for a reveal shot of Veyrath in daylight.
5. **Fly in orbit** (Three.js, flight on a flat plane). W/S thrust and brake, A/D turn, Shift boosts. Destinations:
   - the Shoal asteroid river: mine Ferrite and Lumen into cargo;
   - the orbiting **Warden** satellite: unlocks avionics (scanner and autopilot) and a story beat;
   - the **Silent Derelict**: carries your own registry and gives an ion-drive blueprint;
   - Seren and Ignaros: survey scans;
   - the hidden **Veil Echo**: needs a scanner, and gives Quantum Shards.
6. **Autopilot** (P) flies to the Tab-selected target. It leads moving targets and holds station with the Warden.
7. **Atmospheric entry.** Keep the nose in a wandering corridor with W/S. A heat shield widens the corridor. Failing skips you back to space with hull damage, never loss of the ship. Ignaros refuses entry without refractory shielding (Phase 4).
8. **Landing.** The descent is a top-down approach with a pad beacon, a landing reticle and a landing computer that refuses water, rock and structures. Landing on the pad docks the ship: it unloads cargo and refuels from the colony store. Landing in the open parks the ship there, and you can board it again from that spot.
9. **Running out of fuel** offers an emergency recall (R) that costs half the cargo and some hull.

**Prestige tie-in.** The **Drydock Memory** Lattice node keeps the ship and the pad through a Rebirth. Space discoveries are permanent.

**Flight and the colony.** The colony keeps running during flight. Opening a log or the shipyard pauses the flight itself.

## Next: Phase 4 (Ignaros)

- A `PlanetDef` abstraction: palette, field shaping, hazards and resources.
- Landing on Ignaros: heat management, geothermal power and metallurgy.
- Interplanetary cargo, then automated routes.
