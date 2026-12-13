# Balance & formulas (Phase 1–2: Veyrath, Rebirth)

## Core formulas

| Quantity | Formula |
|---|---|
| Sun level (0..1) | `clamp(1.3·(0.5 − 0.5·cos 2πt) − 0.15)`, t = time of day; day = 360 s |
| Solar output | `peak · (0.15 + 0.85·sun)` |
| Power satisfaction | if supply ≥ demand: 1 (surplus charges capacitors). Otherwise drain storage, then `(supply + stored/dt) / demand` |
| Extractor | `rate · nodeRichness · prodMult · (powered ? satisfaction : 1)` into a hopper (capacity per tier) |
| Converter | `rate · prodMult · satisfaction · min(1, available inputs / needed)` |
| Build cost | `base · growth^count` (rig 1.18, solar 1.15, smelter 1.2, lab 1.25, bay 1.35) |
| prodMult | `1.5^HarmonicYield` |
| Manual extraction | one stroke every 0.42 s (÷3 with Resonant Hands); yield = deposit richness |
| **Quantum Shards** | `floor((√(alloy/150) + √(data/300) + 0.5·rebirths) · (1 + 0.3·ShardLens))`, minimum 1 |

The shard formula uses *alloy and data refined this cycle*. Square roots give diminishing returns, so waiting longer always pays a little more without making Rebirth pointless. The reactor shows the live yield and how much alloy the next shard needs.

## Pacing — bot results (`npm test`, tests/pacing.test.ts)

The bot plays the real economy with a sensible greedy strategy. It walks between deposits, collects hoppers by hand before drones, pauses labs to save Lumen, and buys Lattice nodes in the order Memory → Hands → Swarm → Yield → Echo → Stride → Sight → Lens → Recall.

| Milestone | Target (spec) | Bot |
|---|---|---|
| First automated miner | 1–2 min | ~0.5 min (bot is optimistic; humans ≈ 1–1.5 min including walking and learning) |
| First meaningful boost (smelter / alloy) | ~5 min | ~2 min |
| First Rebirth | 20–30 min | **26 min** |
| Cycle II / III / IV / V | faster each time | **17 / 15 / 13 / 9 min** |

Shards per Rebirth: about 7–9. The first Lattice purchases (1–2 shards each) are capability changes rather than multipliers.

## Known balance levers

- The late cycle is alloy-gated by the reactor (300 alloy, 120 Lumen). If playtests show a dull wait, lower the reactor cost or add an alloy-focused research node.
- Labs compete with the excavator and reactor for Lumen. This is intentional (the inspector shows "Waiting for Lumen Crystal"), but watch for frustration.
- Offline progress is capped at 8 h. Lattice nodes that raise the cap are planned.

## Spaceflight (Phase 3)

| Quantity | Value / formula |
|---|---|
| Ship mass | Σ module mass + fuel × 0.01 + cargo × 0.006 (tonnes) |
| Acceleration | Σ thrust / mass |
| Launch minimum | 12 propellant (`LAUNCH_FUEL`) |
| Skiff + chemical thruster + saddle tank | orbit in about 5–18 s on 60 propellant (tested) |
| Propellant Refinery T1/T2/T3 | 0.8 → 0.6, 2 → 1.8, 5 → 5 crystal → fuel per s |
| Mining in space | 9 units/s into cargo while E is held |
| Entry corridor half-width | 0.16 + 0.14 × heat rating |
| Failed entry | +0.25 hull damage, ship skips back to space |
| Hard landing (over 40 m/s) | min(0.35, excess × 4 + 0.1) hull damage |
| Hull repair | 80 alloy per full hull |
| Emergency recall | loses half the cargo, −10% hull |
| Rewards | Warden +150 data · Derelict up to 150 alloy + ion blueprint · Veil Echo +2 Quantum Shards · surveys +60/+120 data |
