# Ground & Tower Operations Architecture (Stage 2)

## Overview

Stage 2 extends Stage 1's airport data pipeline into a full, deterministic, standalone Ground and Tower ATC simulation under `src/assets/scripts/client/ground/sim/` and `GroundTrafficSession.js`, completely isolated from OpenScope's approach mode.

## Core Subsystems

1. **Simulation Clock (`GroundSimulationClock.js`)**:
   - Fixed `0.1s` (`FIXED_TICK_SEC`) deterministic sub-stepping.
   - Supports `1x`, `2x`, and `4x` time acceleration without skipping holding points or tunnelling through aircraft.
   - Supports `pause()`, `resume()`, `destroy()`, and seeded PRNG (`mulberry32`).

2. **Operational Routing Graph (`GroundRoutingGraph.js`)**:
   - Consumes `dataset.routingGraph` (apt.dat `1201`/`1202`, excluding `1206` vehicle roads) or constructs a topological centreline graph from OSM `taxiways`/`taxilanes`.
   - Detects runway protection corridors, intersecting runways, runway entry/exit nodes, holding points, and validated stand-to-taxiway access edges (checked against `terminalBuildings` obstacles and `widthCode` limits, tagged `derived: true`).
   - Emits `operationalReport` (`visualReady`, `hasTaxiRouting`, `connectedStandCount`, `runwayEntryCount`, `runwayExitCount`, `departureCapable`, `arrivalCapable`).

3. **Route Planner (`GroundRoutePlanner.js`)**:
   - State-space A* over `(nodeId, viaIndex)` enforcing ordered `VIA A B C` taxiway constraints, one-way edges, `widthCode` limits, closed taxiways, and heavy runway-crossing penalties.
   - Explicitly records every `runwayCrossings` segment and stopping boundary (`holdNodeId`, `holdWaypointIndex`, `exitWaypointIndex`).

4. **Aircraft Performance & Physics (`GroundAircraftPerformance.js`, `GroundMovementEngine.js`)**:
   - Five aircraft categories (`HEAVY`, `MEDIUM`, `REGIONAL`, `BIZJET`, `LIGHT`) with category-specific speeds, acceleration, braking, turn rates, rotation speeds, and footprint radii.
   - Continuous kinematics for startup, reverse pushback, taxiing, turn slowdown, holding short, give-way, following, runway crossing, line-up, takeoff roll, climbout, final approach, automatic go-around, landing roll, runway vacation, and stand parking/shutdown.

5. **Runway, Parking, Clearance & Conflict Managers**:
   - `GroundRunwayManager.js`: Physical runway occupancy & reservations shared across reciprocal designators, plus intersecting runway conflict checks.
   - `GroundParkingManager.js`: Authoritative stand occupancy & reservations, size compatibility, and ambiguous stand disambiguation.
   - `GroundClearanceManager.js`: Structured clearance records (`PENDING`, `ACTIVE`, `CONSUMED`, `COMPLETED`, `CANCELLED`) with crossing consumption.
   - `GroundConflictManager.js`: Footprint-based proximity, predictive lookahead conflicts, runway occupancy conflicts, and circular give-way deadlock detection.

6. **Traffic, Radio & Delegation**:
   - `GroundTrafficGenerator.js`: Seeded `OPERATIONAL` (auto departures/arrivals) and `SANDBOX` (manual `SPAWN`/`ARRIVE`) modes.
   - `GroundRadioManager.js`: Australian default + International phraseology, NATO phonetic taxiways, airline telephony, prioritised radio queue, optional Web Speech synthesis.
   - `GroundControllerDelegation.js`: `COMBINED`, `GROUND_ONLY` (automated Tower), and `TOWER_ONLY` (automated Ground) obeying all occupancy & routing rules.
