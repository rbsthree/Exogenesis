# Architecture

## Engine decision

**TypeScript + Vite, custom Canvas 2D renderer for planetary play; Three.js for 3D spaceflight.**

Why:
- *Visual control.* Every sprite (terrain, flora, machinery, actors) is drawn procedurally at load time or per frame, so art direction, tier-based building evolution and lighting are fully under our control, with no licensing risk. A lighting pass (darkness layer with light cut-outs plus additive bloom), colour grading, particles and weather run on top.
- *Hybrid path.* Three.js (MIT) slots into the same TypeScript codebase for the spaceflight scenes. The planet renderer and simulation stay as they are.
- *Distribution.* It runs in any browser today and can be wrapped by Tauri or Electron for desktop (Steam) later with no rewrite. There are no engine royalties or fees.
- *Testability.* The simulation has no DOM dependency, so the economy, saves and prestige are unit-tested and a headless bot plays the real economy for pacing (see BALANCE.md).

Godot was considered. It would be the better fit for a large 3D game, but it would slow iteration on a 2D/2.5D-first incremental game and make headless visual QA harder here.

## Layout

```
src/
  core/      state model, settings, RNG, noise, maths, number formatting
  data/      DATA-DRIVEN definitions: resources, buildings (+tiers), research, lattice, logs, scan kinds
  sim/       economy tick (power, extraction, conversion, hauling), objectives, prestige
  world/     world generation, runtime world (occupancy, collision, placement rules), player, drones, particles
  render/    ground chunk cache, sprites, building drawers, actors, lighting, renderer, Rebirth cinematic
  ui/        DOM HUD, panels, modals, styles
  audio/     procedural WebAudio engine (ambience, generative score, SFX)
  save/      versioned, checksummed, rotating-slot saves + import/export
  input/     keyboard / mouse / gamepad, rebindable actions
  flight/    physics.ts (pure flight model, unit-tested), director.ts (flight orchestration), space3d.ts (Three.js scene),
             shipmesh.ts (modular 3D ship), textures.ts (procedural planet/nebula maps)
  game.ts    orchestration: loop, interaction, construction, research, rebirth flow
tests/       unit tests + pacing bot
```

## Simulation vs rendering

- The economy runs on a **fixed 10 Hz step** (`SIM_STEP`), separate from the render frame rate.
- `econTick` is deterministic and frame-independent. The same function drives live play and **offline catch-up**, which uses large steps, aggregate hauling and day/night variation, capped at 8 h. Tests check that coarse and fine stepping agree to within 5%.
- Hauler drones are simulated individually while you play, so you can watch them fly. Offline, they collapse into a throughput model based on round-trip distance.
- Rendering only touches visible chunks and props. Props use a spatial grid. Ground chunks are rendered once into an LRU cache.

## Flight

- `flight/physics.ts` has no DOM or Three.js dependency. It steps one `FlightState` through ascent → space → entry → descent → landed and emits events. Tests fly real routes: orbit on launch fuel, autopilot to a fixed and to an orbiting target, an entry corridor, and soft and hard landings.
- **Ascent and descent** reuse the 2D planet renderer. Zoom follows altitude (`altZoom`). A progressively built `FarMap` (a 1024² map of the world plus margins, with a feathered edge, over a 512² whole-disc texture) stands in for the ground chunks once zoomed out.
- **Space and entry** render in a separate WebGL canvas. The 2D canvas is idle while the 3D scene is active.
- The director keeps its own system clock, so orbits and asteroid drift freeze while the flight is paused.

## Adding content

- **A building:** add an entry to `data/buildings.ts` (tiers, costs, IO, power) and a drawer in `render/buildings.ts`. Placement, costs, inspector, build bar and economy pick it up automatically.
- **A research node:** add it to `data/research.ts`. The Datapad lays it out from `pos`.
- **A ship module:** add it to `data/ship.ts` (slot, stats, cost, required research or blueprint). Stats, the shipyard, the 2D sprite (`render/ship2d.ts`) and the 3D mesh (`flight/shipmesh.ts`) read the module ids.
- **A space destination:** add it to `BODIES` or `POIS` in `data/system.ts` and handle its completion in `director.completePoi`.
- **A Lattice node:** add it to `data/upgrades.ts` and read it with `upg(state, id)` wherever it applies.
- **A planet:** `worldgen.ts` takes a seed and a palette and returns `WorldData`. Planets are designed to become a `PlanetDef` (palette, field shaping, nodes, props, hazards) in Phase 4.

## Saves

The browser build stores saves in localStorage with two rotating slots. A write never overwrites the newest valid save. Each save carries a checksum and a sequence number, and a periodic backup is kept, plus one taken before every Rebirth. Export and import use a portable string. Save files are versioned (`SAVE_VERSION`), and `migrate()` upgrades old saves and refuses unknown future versions. Desktop builds should replace the storage backend with atomic file writes (write temp → fsync → rename).

## Large numbers

Values are JS doubles (up to about 1.8e308), and the formatter handles any notation. The economy reads values only through helpers (`pay`, `canAfford`, `deliver`, `econTick`), so the number type can be swapped for a break_eternity-style representation before the late-game layers (Galactic Collapse and beyond) need it.
