# Ground & Tower Operations Architecture (Stage 2.1)

## Core Subsystems

1. **Aircraft Characteristics & Performance** (`GroundAircraftCharacteristics.js`, `GroundAircraftPerformance.js`):
   - Separates physical aircraft dimensions (`wingspanM`, `lengthM`, `widthCode` A–F via `classifyWingspanCode()`, `footprintRadiusKm`, `equipmentCategory`, `operationProfiles`) from movement performance categories (`HEAVY`, `MEDIUM`, `REGIONAL`, `BIZJET`, `LIGHT`, `MILITARY`).
   - Unknown aircraft types (`provenance: 'UNKNOWN'`, `isUnknown: true`, `widthCode: null`) are rejected conservatively by parking compatibility rather than defaulting to Code C `MEDIUM`.

2. **Canonical Parking Stand Model & Compatibility** (`GroundParkingManager.js`, `GroundParkingConfigStore.js`):
   - Each stand is keyed by immutable `standId` (`feature.id`) with `originalIdentifier`, `operationType` (`GA`, `COMMERCIAL`, `MILITARY`, `MIXED`, `UNCLASSIFIED`), `allowedOperationCategories`, `maxWidthCode` (A–F), `departureProcedure` (`STARTUP_ONLY`, `PUSH_AND_START`, `UNCLASSIFIED`), `sourceMetadata`, `metadataProvenance`, and `userOverrides`.
   - `validateCompatibility(stand, aircraft, context)` enforces availability, occupancy, reservations, connectivity, operation classification, ICAO wingspan code, explicit dimension limits, equipment categories, airline restrictions, departure procedure validity, and access edge size across all spawn, arrival, taxi, and reassignment paths.

3. **Traffic Generation** (`GroundTrafficGenerator.js`):
   - Generates coherent operation profiles (`COMMERCIAL`, `HEAVY`, `CARGO`, `GA`, `BIZJET`, `MILITARY`) pairing airline/registration/military callsigns with compatible aircraft, runways, and stands using bounded retries.

4. **Two-Procedure Departure State Machine** (`GroundAircraftModel.js`, `GroundMovementEngine.js`, `GroundTrafficSession.js`):
   - `STARTUP_ONLY`: `PARKED -> REQUESTING_STARTUP -> STARTING -> READY_TO_TAXI -> TAXIING`.
   - `PUSH_AND_START`: `PARKED -> REQUESTING_PUSHSTART -> PUSHING_BACK_AND_STARTING -> READY_TO_TAXI -> TAXIING` (requires both `pushbackCompleted` and `engineState === RUNNING`).
   - Stand occupancy is released only when the aircraft footprint clears the stand.

5. **Runway Ownership & Ground–Tower Coordination** (`GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundControllerDelegation.js`):
   - Ownership states (`TOWER`, `RELEASE_PENDING`, `GROUND_RELEASED`, `RETURN_PENDING`) are stored per physical runway (shared by reciprocal designators).
   - `GroundTowerCoordinationManager` manages crossing requests (`PENDING -> STANDBY -> APPROVED -> IN_PROGRESS -> COMPLETED`, plus `EXPIRED`/`CANCELLED`/`DENIED`) bound to `routeRevision` and `crossingOccurrenceIndex`.
   - `GroundRoutePlanner` and `GroundRoutingGraph` support `TAXI ... VIA ... RWY <R>` along `GROUND_RELEASED` runways while preserving crossing protection at intersecting `TOWER` runways.

6. **UI & Persistence** (`GroundParkingEditorPanel.js`, `GroundCoordinationPanel.js`, `GroundRadarCanvas.js`, `GroundStripBoard.js`, `GroundSimulator.js`):
   - Graphical Parking Stand Editor with map click selection, search, multi-select bulk editing, and JSON export/import.
   - Ground–Tower Coordination Panel with live runway ownership, crossing request controls, and coordination message log.
