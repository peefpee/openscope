# Ground & Tower Wake Turbulence Separation

`GroundWakeTurbulence.js` implements time-based wake turbulence separation separate from ICAO parking wingspan codes (`A–F`).

- **Categories**: `SUPER` (`A388`), `HEAVY` (`B748`, `B744`, `B77W`, `A359`, `A333`, `B789`, `B763`, `B752`, `C17`, `KC30`), `MEDIUM`, `LIGHT`.
- **References**: ICAO Doc 4444 (PANS-ATM) §5.8 and CASA Australia AIP ENR 1.4 / MOS Part 172.
- **Profiles**: `AUSTRALIAN_CASA` (default) and `ICAO_STANDARD`.
- **Operations**: Departure-after-departure, arrival-after-arrival, departure-after-arrival, intermediate intersection departure penalty (`180s` minimum behind `SUPER`/`HEAVY`), and intersecting runway wake protection.
- **Inspection**: `WAKESTATUS [RWY]` command and live Coordination Panel display.
