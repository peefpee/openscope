# Ground & Tower AI Controllers

`GroundControllerDelegation` supports `COMBINED`, `GROUND_ONLY` (AI Tower), and `TOWER_ONLY` (AI Ground) modes.

- **AI Tower**: Enforces runway availability, wake turbulence separation, arrival final protection (`arrivalProtectionKm`), anti-rapid-fire spacing (`10s`), and departure starvation prevention (`maxDepartureWaitSec = 150s`) with configurable policies (`BALANCED`, `ARRIVAL_PRIORITY`, `DEPARTURE_PRIORITY`).
- **AI Ground**: Issues `START`, `PUSHSTART`, `TAXI`, arrival stand assignment, `REQCROSS`, `CROSS` (only after Tower approval), and `GIVEWAY` for head-on conflicts via `session.execute()`.
