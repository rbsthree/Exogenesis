# EXOGENESIS: Beyond the Veil — Game Design Document (living)

The master creative direction is the project brief. This document records what has been **built** and the **decisions** made while building it.

## Status

| Phase | State |
|---|---|
| 1 — Foundational experience (Veyrath) | **Playable** |
| 2 — Rebirth & industrial progression | **Playable** (first prestige layer complete) |
| 3 — Spacecraft & spaceflight | Next |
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

## Next: Phase 3 (spacecraft & spaceflight)

- Launchpad and Ship Assembly Bay buildings (engines, tanks, hull, heat shield, cargo, scanner), modular and visible.
- A Three.js flight scene: boarding → liftoff (dust, exhaust, colony shrinking) → atmospheric escape (clouds, sky darkening, curvature) → orbit with derelicts and asteroids → entry and landing.
- Ignaros as the first destination (Phase 4), and a `PlanetDef` abstraction for palettes, field shaping, hazards and resources.
