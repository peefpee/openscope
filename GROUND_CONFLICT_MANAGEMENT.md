# Ground Conflict Management Architecture

`GroundConflictManager` and `GroundGeometryHelpers` provide orientation-sensitive surface separation and deadlock management.

- **Oriented Bounding Boxes (OBB)**: `computeAircraftOBB()` and `obbsOverlap()` (2D SAT) use aircraft-specific `wingspanM`, `lengthM`, heading, and ICAO wingtip clearance margins.
- **Route-Based Lookahead**: `_predictPositionAlongRoute()` walks upcoming `assignedRoute.waypoints` over configurable `lookaheadSec` (default `8s`) so turns are predicted accurately.
- **Conflict Types**: `PROXIMITY`, `PREDICTED_CONFLICT`, `HEAD_ON`, `CROSSING_CONFLICT`, `PUSHBACK_CONFLICT`, `BLOCKED_TAXIWAY` (queue following), `RUNWAY_INCURSION`, `CIRCULAR_GIVEWAY`.
- **Training vs Realistic**: `TRAINING` auto-breaks circular give-way deadlocks and yields lower-priority traffic; `REALISTIC` flags conflicts/deadlocks while preserving controller responsibility.
