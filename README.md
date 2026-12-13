# EXOGENESIS: Beyond the Veil

A stranded explorer transforms an alien world. Exploration, automation, colony building and layered prestige, starting on the crystal world **Veyrath**.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # economy, save, prestige tests + pacing bot
npm run build      # static build in dist/
npm run build:single   # one self-contained HTML file in dist-single/
```

## Controls

| Action | Default |
|---|---|
| Move | WASD / arrows / gamepad left stick |
| Extract (hold) · collect · read | E / gamepad A |
| Scan | Q / gamepad X |
| Build | 1–9 or click the build bar · right-click/Esc cancels |
| Inspect a machine | click it |
| Datapad (research) | R |
| Quantum Lattice | L (after the first Rebirth) |
| Archive (logs) | J |
| Phase dash | Shift (after Phase Stride) |
| Zoom | mouse wheel, + / − |
| Menu | Esc |

**Spaceflight** (after the first Rebirth → Astronautics → Launch Complex):

| Action | Default |
|---|---|
| Board ship | E at the pad |
| Climb / brake (surface) · drift | Space · WASD |
| Thrust · brake · turn (space) | W · S · A/D |
| Boost | Shift |
| Interact (mine, interface, begin entry) | hold E |
| Scan a body | Q |
| Cycle target · autopilot | Tab · P |
| Entry corridor | W/S |
| Emergency recall (out of fuel) | R |

All keys are rebindable in Settings.

## Docs

- [docs/GDD.md](docs/GDD.md) — game design document (living)
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — engine decision and code structure
- [docs/BALANCE.md](docs/BALANCE.md) — formulas, numbers and pacing results
- [docs/LICENSES.md](docs/LICENSES.md) — third-party licences and asset provenance
