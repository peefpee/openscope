# OpenScope Stage 2.1 — 9Router Delegation Log

Model used: `"1"` via `9router/router_chat` (development-time assistant only; not integrated into OpenScope runtime).

---

## Phase A — Repository & Architecture Review

- **Delegated Task**: Initial architecture & defect review of `GroundParkingManager.js`, `GroundAircraftPerformance.js`, `GroundTrafficGenerator.js`, `GroundRunwayManager.js`, `GroundControllerDelegation.js`, `GroundClearanceManager.js`, `GroundCommandParser.js`, and `AptDatParser.js`.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/sim/GroundParkingManager.js`
  - `src/assets/scripts/client/ground/sim/GroundAircraftPerformance.js`
  - `src/assets/scripts/client/ground/sim/GroundTrafficGenerator.js`
  - `src/assets/scripts/client/ground/sim/GroundRunwayManager.js`
  - `src/assets/scripts/client/ground/sim/GroundControllerDelegation.js`
  - `src/assets/scripts/client/ground/providers/AptDatParser.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Decouple physical aircraft characteristics (`PhysicalProfile`) from movement performance (`FlightProfile`) so A388/B748/B763/DH8D do not inherit wrong wingspan codes.
  - Eliminate silent `MEDIUM` fallback for unknown aircraft types.
  - Apply conservative defaults when stand metadata is missing rather than granting unrestricted access.
  - Tie stand occupancy release to physical clearance of the stand footprint/envelope rather than startup/pushback initiation.
  - Replace open-loop `_automateTower` auto-crossing with explicit request/approval coordination.
- **Identified Defects Confirmed**:
  - `isCompatible` only checks `widthCode` and `unavailable`.
  - `A388`/`B748` mapped to Code E; `B763` mapped to Code E; `DH8D` mapped to Code B; unknown types default to `MEDIUM` (Code C).
  - `GroundTrafficGenerator` pairs airline callsigns with GA light aircraft.
  - `GroundControllerDelegation` auto-clears crossings and issues standalone `PUSH`.
- **Recommendations Accepted**:
  - Separate physical aircraft catalogue from movement performance categories.
  - Conservative validation for unknown aircraft and unclassified stands.
  - Physical stand footprint clearance before releasing stand occupancy.
  - Explicit Ground-to-Tower coordination state machine.
- **Recommendations Rejected & Why**:
  - *Throw errors in `AptDatParser` on missing width codes*: Rejected because real X-Plane Scenery Gateway `apt.dat` files often have incomplete metadata on some ramp starts; throwing would break airport loading. Missing metadata is instead marked unclassified/conservative.
  - *Use Promises in `RunwayManager.requestCrossing`*: Rejected because OpenScope's simulation loop is synchronous tick-based (`simTimeSec`); coordination uses synchronous state records instead.
- **Resulting Code Changes**: Baseline review complete; informs Phases B–H.
- **Verification Results**: Baseline test suite (`npx ava test/ground/*.spec.js`) passed 109/109 tests.

---

## Phase B — Aircraft Characteristics Catalogue

- **Delegated Task**: Review wingspan classification boundaries, unknown aircraft handling (`ZZZZ`), footprint radius calculation, and separation from movement performance.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/sim/GroundAircraftCharacteristics.js`
  - `src/assets/scripts/client/ground/sim/GroundAircraftPerformance.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Derive `widthCode` from `wingspanM` via `classifyWingspanCode()` rather than hardcoding strings.
  - Compute `footprintRadiusKm` from half the bounding rectangle diagonal (`Math.hypot(wingspanM, lengthM) / 2000`).
  - Handle `isAircraftSizeCompatible(null, null)` vs `isAircraftSizeCompatible(null, 'C')` explicitly using `WIDTH_CODE_ORDER`.
  - Ensure `getAircraftPerformance` returns a fresh spread object so frozen `PERFORMANCE_PROFILES` are never mutated.
- **Identified Defects**:
  - Previously A388/B748/B763/DH8D inherited inaccurate category width codes and unknown aircraft silently became Code C MEDIUM.
- **Recommendations Accepted**:
  - `classifyWingspanCode(wingspanM)` helper, `computeFootprintRadiusKm(wingspanM, lengthM)`, conservative `UNKNOWN` profile (`widthCode: null`, `operationProfiles: []`, `isUnknown: true`), and fresh object spread in `getAircraftPerformance`.
- **Recommendations Rejected & Why**:
  - *Assign Code F / COMMERCIAL to unknown aircraft*: Rejected because an unknown aircraft should fail conservative parking compatibility checks rather than pretending to be a Code F commercial airliner; movement physics still gets a safe fallback.
- **Resulting Code Changes**: Created `GroundAircraftCharacteristics.js`; refactored `GroundAircraftPerformance.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.



---

## Phase H — Coordination UI, Radar Indicators & Strip Updates

- **Delegated Task**: Review UI/state synchronization between `GroundCoordinationPanel`, `GroundRadarCanvas`, and `GroundStripBoard`.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/GroundCoordinationPanel.js`
  - `src/assets/scripts/client/ground/GroundRadarCanvas.js`
  - `src/assets/scripts/client/ground/GroundStripBoard.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
  - `src/assets/scripts/client/ground/GroundSimulator.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Route all panel button actions through `session.execute(...)` rather than mutating local UI state optimistically.
  - Guard DOM re-renders with snapshot equality checks in `GroundCoordinationPanel` and `GroundStripBoard`.
- **Resulting Code Changes**: Created `GroundCoordinationPanel.js`; updated `GroundRadarCanvas.js`, `GroundStripBoard.js`, `GroundTrafficSession.js`, `GroundSimulator.js`, and `test/ground/GroundModeUI.spec.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.




---

## Phase F & G — Ground-to-Tower Coordination & Runway Ownership

- **Delegated Task**: Review runway ownership state transitions (`TOWER`, `RELEASE_PENDING`, `GROUND_RELEASED`, `RETURN_PENDING`), crossing request lifecycle, mid-crossing expiration, route amendment invalidation, and intersecting Tower runway protection.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/sim/GroundRunwayManager.js`
  - `src/assets/scripts/client/ground/sim/GroundTowerCoordinationManager.js`
  - `src/assets/scripts/client/ground/sim/GroundRoutingGraph.js`
  - `src/assets/scripts/client/ground/sim/GroundRoutePlanner.js`
  - `src/assets/scripts/client/ground/sim/GroundMovementEngine.js`
  - `src/assets/scripts/client/ground/sim/GroundControllerDelegation.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Promote approved crossing requests to `IN_PROGRESS` once crossing begins so expiration timers cannot expire mid-runway.
  - Bind crossing requests to `routeRevision` and cancel/invalidate stale requests on `TAXI` route amendments.
  - Detect intersecting Tower-controlled runway crossings even on `isRunwayEdge` segments when taxiing along a `GROUND_RELEASED` runway.
  - Enforce `RETURN_PENDING` as a hard no-entry block for new Ground traffic while allowing existing occupants to vacate.
- **Recommendations Accepted**:
  - All 4 guardrails implemented across `GroundTowerCoordinationManager`, `GroundRunwayManager`, `GroundRoutingGraph`, `GroundRoutePlanner`, `GroundMovementEngine`, and `GroundTrafficSession`.
- **Resulting Code Changes**: Created `GroundTowerCoordinationManager.js`; updated `GroundRunwayManager.js`, `GroundRoutingGraph.js`, `GroundRoutePlanner.js`, `GroundMovementEngine.js`, `GroundControllerDelegation.js`, `GroundAircraftModel.js`, `GroundCommandParser.js`, `GroundTrafficSession.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.



---

## Phase H — Coordination UI, Radar Indicators & Strip Updates

- **Delegated Task**: Review UI/state synchronization between `GroundCoordinationPanel`, `GroundRadarCanvas`, and `GroundStripBoard`.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/GroundCoordinationPanel.js`
  - `src/assets/scripts/client/ground/GroundRadarCanvas.js`
  - `src/assets/scripts/client/ground/GroundStripBoard.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
  - `src/assets/scripts/client/ground/GroundSimulator.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Route all panel button actions through `session.execute(...)` rather than mutating local UI state optimistically.
  - Guard DOM re-renders with snapshot equality checks in `GroundCoordinationPanel` and `GroundStripBoard`.
- **Resulting Code Changes**: Created `GroundCoordinationPanel.js`; updated `GroundRadarCanvas.js`, `GroundStripBoard.js`, `GroundTrafficSession.js`, `GroundSimulator.js`, and `test/ground/GroundModeUI.spec.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.





---

## Phase E — Parking Editor & Persistence

- **Delegated Task**: Review per-airport persistent override storage, legacy procedure migration, duplicate display name handling, and occupied stand edits.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/sim/GroundParkingConfigStore.js`
  - `src/assets/scripts/client/ground/GroundParkingEditorPanel.js`
  - `src/assets/scripts/client/ground/GroundCommandParser.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
  - `src/assets/scripts/client/ground/GroundRadarCanvas.js`
  - `src/assets/scripts/client/ground/GroundSimulator.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Key overrides in `localStorage` under `openscope.ground.parkingOverrides.v1` by `ICAO:provider` and immutable `standId`.
  - Report unmatched overrides when scenery changes rather than applying them to unrelated stands with similar display names.
  - Migrate legacy procedures (`START_ONLY`, `PUSHSTART`, `PUSH_ONLY`, `EITHER`) on load/import.
  - Enforce `resolveStand` ambiguity checks on `SETBAY` and validate occupied/reserved stands.
- **Recommendations Accepted**:
  - `GroundParkingConfigStore` with `standId`-keyed overrides, JSON export/import, legacy migration, unmatched override reporting, `BAYINFO`/`SETBAY`/`RESETBAY` commands, and `GroundParkingEditorPanel` with single/bulk editing and map click selection.
- **Resulting Code Changes**: Created `GroundParkingConfigStore.js` and `GroundParkingEditorPanel.js`; updated `GroundCommandParser.js`, `GroundTrafficSession.js`, `GroundRadarCanvas.js`, `GroundSimulator.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.



---

## Phase H — Coordination UI, Radar Indicators & Strip Updates

- **Delegated Task**: Review UI/state synchronization between `GroundCoordinationPanel`, `GroundRadarCanvas`, and `GroundStripBoard`.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/GroundCoordinationPanel.js`
  - `src/assets/scripts/client/ground/GroundRadarCanvas.js`
  - `src/assets/scripts/client/ground/GroundStripBoard.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
  - `src/assets/scripts/client/ground/GroundSimulator.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Route all panel button actions through `session.execute(...)` rather than mutating local UI state optimistically.
  - Guard DOM re-renders with snapshot equality checks in `GroundCoordinationPanel` and `GroundStripBoard`.
- **Resulting Code Changes**: Created `GroundCoordinationPanel.js`; updated `GroundRadarCanvas.js`, `GroundStripBoard.js`, `GroundTrafficSession.js`, `GroundSimulator.js`, and `test/ground/GroundModeUI.spec.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.




---

## Phase F & G — Ground-to-Tower Coordination & Runway Ownership

- **Delegated Task**: Review runway ownership state transitions (`TOWER`, `RELEASE_PENDING`, `GROUND_RELEASED`, `RETURN_PENDING`), crossing request lifecycle, mid-crossing expiration, route amendment invalidation, and intersecting Tower runway protection.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/sim/GroundRunwayManager.js`
  - `src/assets/scripts/client/ground/sim/GroundTowerCoordinationManager.js`
  - `src/assets/scripts/client/ground/sim/GroundRoutingGraph.js`
  - `src/assets/scripts/client/ground/sim/GroundRoutePlanner.js`
  - `src/assets/scripts/client/ground/sim/GroundMovementEngine.js`
  - `src/assets/scripts/client/ground/sim/GroundControllerDelegation.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Promote approved crossing requests to `IN_PROGRESS` once crossing begins so expiration timers cannot expire mid-runway.
  - Bind crossing requests to `routeRevision` and cancel/invalidate stale requests on `TAXI` route amendments.
  - Detect intersecting Tower-controlled runway crossings even on `isRunwayEdge` segments when taxiing along a `GROUND_RELEASED` runway.
  - Enforce `RETURN_PENDING` as a hard no-entry block for new Ground traffic while allowing existing occupants to vacate.
- **Recommendations Accepted**:
  - All 4 guardrails implemented across `GroundTowerCoordinationManager`, `GroundRunwayManager`, `GroundRoutingGraph`, `GroundRoutePlanner`, `GroundMovementEngine`, and `GroundTrafficSession`.
- **Resulting Code Changes**: Created `GroundTowerCoordinationManager.js`; updated `GroundRunwayManager.js`, `GroundRoutingGraph.js`, `GroundRoutePlanner.js`, `GroundMovementEngine.js`, `GroundControllerDelegation.js`, `GroundAircraftModel.js`, `GroundCommandParser.js`, `GroundTrafficSession.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.



---

## Phase H — Coordination UI, Radar Indicators & Strip Updates

- **Delegated Task**: Review UI/state synchronization between `GroundCoordinationPanel`, `GroundRadarCanvas`, and `GroundStripBoard`.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/GroundCoordinationPanel.js`
  - `src/assets/scripts/client/ground/GroundRadarCanvas.js`
  - `src/assets/scripts/client/ground/GroundStripBoard.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
  - `src/assets/scripts/client/ground/GroundSimulator.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Route all panel button actions through `session.execute(...)` rather than mutating local UI state optimistically.
  - Guard DOM re-renders with snapshot equality checks in `GroundCoordinationPanel` and `GroundStripBoard`.
- **Resulting Code Changes**: Created `GroundCoordinationPanel.js`; updated `GroundRadarCanvas.js`, `GroundStripBoard.js`, `GroundTrafficSession.js`, `GroundSimulator.js`, and `test/ground/GroundModeUI.spec.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.






---

## Phase D — Departure Procedures & State Machine

- **Delegated Task**: Review `STARTUP_ONLY` vs `PUSH_AND_START` state machine, concurrent pushback/startup completion flags, turnaround handling, and removal of standalone pushback.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/GroundAircraftModel.js`
  - `src/assets/scripts/client/ground/GroundCommandParser.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
  - `src/assets/scripts/client/ground/sim/GroundMovementEngine.js`
  - `src/assets/scripts/client/ground/sim/GroundControllerDelegation.js`
  - `src/assets/scripts/client/ground/sim/GroundRadioManager.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Track `pushbackCompleted` and `engineState === ENGINE_STATE.RUNNING` independently so `PUSHING_BACK_AND_STARTING` transitions to `READY_TO_TAXI` only when both complete.
  - Enforce stand `departureProcedure` in `_cmdStartup` and `_cmdPushstart` before mutating state.
  - Maintain stand occupancy until the aircraft footprint clears the stand (for both `STARTUP_ONLY` forward taxi and `PUSH_AND_START` reverse pushback).
- **Identified Defects**:
  - Previously `_stepTaxi` never released `occupiedStandId` for `STARTUP_ONLY` aircraft, and Scenario C in `GroundStage2Scenarios.spec.js` had been issuing `TAXI` mid-pushback before `READY_TO_TAXI`.
- **Recommendations Accepted**:
  - Independent `pushbackCompleted` + `engineState` checks, explicit `STARTUP_ONLY` / `PUSH_AND_START` command rejection, footprint-based stand release in `_stepTaxi` and `_stepPushbackAndStart`, and explicit rejection message for legacy `PUSH`/`PUSHBACK`.
- **Resulting Code Changes**: Updated `GroundAircraftModel.js`, `GroundCommandParser.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundControllerDelegation.js`, `GroundRadioManager.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.



---

## Phase H — Coordination UI, Radar Indicators & Strip Updates

- **Delegated Task**: Review UI/state synchronization between `GroundCoordinationPanel`, `GroundRadarCanvas`, and `GroundStripBoard`.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/GroundCoordinationPanel.js`
  - `src/assets/scripts/client/ground/GroundRadarCanvas.js`
  - `src/assets/scripts/client/ground/GroundStripBoard.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
  - `src/assets/scripts/client/ground/GroundSimulator.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Route all panel button actions through `session.execute(...)` rather than mutating local UI state optimistically.
  - Guard DOM re-renders with snapshot equality checks in `GroundCoordinationPanel` and `GroundStripBoard`.
- **Resulting Code Changes**: Created `GroundCoordinationPanel.js`; updated `GroundRadarCanvas.js`, `GroundStripBoard.js`, `GroundTrafficSession.js`, `GroundSimulator.js`, and `test/ground/GroundModeUI.spec.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.




---

## Phase F & G — Ground-to-Tower Coordination & Runway Ownership

- **Delegated Task**: Review runway ownership state transitions (`TOWER`, `RELEASE_PENDING`, `GROUND_RELEASED`, `RETURN_PENDING`), crossing request lifecycle, mid-crossing expiration, route amendment invalidation, and intersecting Tower runway protection.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/sim/GroundRunwayManager.js`
  - `src/assets/scripts/client/ground/sim/GroundTowerCoordinationManager.js`
  - `src/assets/scripts/client/ground/sim/GroundRoutingGraph.js`
  - `src/assets/scripts/client/ground/sim/GroundRoutePlanner.js`
  - `src/assets/scripts/client/ground/sim/GroundMovementEngine.js`
  - `src/assets/scripts/client/ground/sim/GroundControllerDelegation.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Promote approved crossing requests to `IN_PROGRESS` once crossing begins so expiration timers cannot expire mid-runway.
  - Bind crossing requests to `routeRevision` and cancel/invalidate stale requests on `TAXI` route amendments.
  - Detect intersecting Tower-controlled runway crossings even on `isRunwayEdge` segments when taxiing along a `GROUND_RELEASED` runway.
  - Enforce `RETURN_PENDING` as a hard no-entry block for new Ground traffic while allowing existing occupants to vacate.
- **Recommendations Accepted**:
  - All 4 guardrails implemented across `GroundTowerCoordinationManager`, `GroundRunwayManager`, `GroundRoutingGraph`, `GroundRoutePlanner`, `GroundMovementEngine`, and `GroundTrafficSession`.
- **Resulting Code Changes**: Created `GroundTowerCoordinationManager.js`; updated `GroundRunwayManager.js`, `GroundRoutingGraph.js`, `GroundRoutePlanner.js`, `GroundMovementEngine.js`, `GroundControllerDelegation.js`, `GroundAircraftModel.js`, `GroundCommandParser.js`, `GroundTrafficSession.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.



---

## Phase H — Coordination UI, Radar Indicators & Strip Updates

- **Delegated Task**: Review UI/state synchronization between `GroundCoordinationPanel`, `GroundRadarCanvas`, and `GroundStripBoard`.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/GroundCoordinationPanel.js`
  - `src/assets/scripts/client/ground/GroundRadarCanvas.js`
  - `src/assets/scripts/client/ground/GroundStripBoard.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
  - `src/assets/scripts/client/ground/GroundSimulator.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Route all panel button actions through `session.execute(...)` rather than mutating local UI state optimistically.
  - Guard DOM re-renders with snapshot equality checks in `GroundCoordinationPanel` and `GroundStripBoard`.
- **Resulting Code Changes**: Created `GroundCoordinationPanel.js`; updated `GroundRadarCanvas.js`, `GroundStripBoard.js`, `GroundTrafficSession.js`, `GroundSimulator.js`, and `test/ground/GroundModeUI.spec.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.





---

## Phase E — Parking Editor & Persistence

- **Delegated Task**: Review per-airport persistent override storage, legacy procedure migration, duplicate display name handling, and occupied stand edits.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/sim/GroundParkingConfigStore.js`
  - `src/assets/scripts/client/ground/GroundParkingEditorPanel.js`
  - `src/assets/scripts/client/ground/GroundCommandParser.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
  - `src/assets/scripts/client/ground/GroundRadarCanvas.js`
  - `src/assets/scripts/client/ground/GroundSimulator.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Key overrides in `localStorage` under `openscope.ground.parkingOverrides.v1` by `ICAO:provider` and immutable `standId`.
  - Report unmatched overrides when scenery changes rather than applying them to unrelated stands with similar display names.
  - Migrate legacy procedures (`START_ONLY`, `PUSHSTART`, `PUSH_ONLY`, `EITHER`) on load/import.
  - Enforce `resolveStand` ambiguity checks on `SETBAY` and validate occupied/reserved stands.
- **Recommendations Accepted**:
  - `GroundParkingConfigStore` with `standId`-keyed overrides, JSON export/import, legacy migration, unmatched override reporting, `BAYINFO`/`SETBAY`/`RESETBAY` commands, and `GroundParkingEditorPanel` with single/bulk editing and map click selection.
- **Resulting Code Changes**: Created `GroundParkingConfigStore.js` and `GroundParkingEditorPanel.js`; updated `GroundCommandParser.js`, `GroundTrafficSession.js`, `GroundRadarCanvas.js`, `GroundSimulator.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.



---

## Phase H — Coordination UI, Radar Indicators & Strip Updates

- **Delegated Task**: Review UI/state synchronization between `GroundCoordinationPanel`, `GroundRadarCanvas`, and `GroundStripBoard`.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/GroundCoordinationPanel.js`
  - `src/assets/scripts/client/ground/GroundRadarCanvas.js`
  - `src/assets/scripts/client/ground/GroundStripBoard.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
  - `src/assets/scripts/client/ground/GroundSimulator.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Route all panel button actions through `session.execute(...)` rather than mutating local UI state optimistically.
  - Guard DOM re-renders with snapshot equality checks in `GroundCoordinationPanel` and `GroundStripBoard`.
- **Resulting Code Changes**: Created `GroundCoordinationPanel.js`; updated `GroundRadarCanvas.js`, `GroundStripBoard.js`, `GroundTrafficSession.js`, `GroundSimulator.js`, and `test/ground/GroundModeUI.spec.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.




---

## Phase F & G — Ground-to-Tower Coordination & Runway Ownership

- **Delegated Task**: Review runway ownership state transitions (`TOWER`, `RELEASE_PENDING`, `GROUND_RELEASED`, `RETURN_PENDING`), crossing request lifecycle, mid-crossing expiration, route amendment invalidation, and intersecting Tower runway protection.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/sim/GroundRunwayManager.js`
  - `src/assets/scripts/client/ground/sim/GroundTowerCoordinationManager.js`
  - `src/assets/scripts/client/ground/sim/GroundRoutingGraph.js`
  - `src/assets/scripts/client/ground/sim/GroundRoutePlanner.js`
  - `src/assets/scripts/client/ground/sim/GroundMovementEngine.js`
  - `src/assets/scripts/client/ground/sim/GroundControllerDelegation.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Promote approved crossing requests to `IN_PROGRESS` once crossing begins so expiration timers cannot expire mid-runway.
  - Bind crossing requests to `routeRevision` and cancel/invalidate stale requests on `TAXI` route amendments.
  - Detect intersecting Tower-controlled runway crossings even on `isRunwayEdge` segments when taxiing along a `GROUND_RELEASED` runway.
  - Enforce `RETURN_PENDING` as a hard no-entry block for new Ground traffic while allowing existing occupants to vacate.
- **Recommendations Accepted**:
  - All 4 guardrails implemented across `GroundTowerCoordinationManager`, `GroundRunwayManager`, `GroundRoutingGraph`, `GroundRoutePlanner`, `GroundMovementEngine`, and `GroundTrafficSession`.
- **Resulting Code Changes**: Created `GroundTowerCoordinationManager.js`; updated `GroundRunwayManager.js`, `GroundRoutingGraph.js`, `GroundRoutePlanner.js`, `GroundMovementEngine.js`, `GroundControllerDelegation.js`, `GroundAircraftModel.js`, `GroundCommandParser.js`, `GroundTrafficSession.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.



---

## Phase H — Coordination UI, Radar Indicators & Strip Updates

- **Delegated Task**: Review UI/state synchronization between `GroundCoordinationPanel`, `GroundRadarCanvas`, and `GroundStripBoard`.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/GroundCoordinationPanel.js`
  - `src/assets/scripts/client/ground/GroundRadarCanvas.js`
  - `src/assets/scripts/client/ground/GroundStripBoard.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
  - `src/assets/scripts/client/ground/GroundSimulator.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Route all panel button actions through `session.execute(...)` rather than mutating local UI state optimistically.
  - Guard DOM re-renders with snapshot equality checks in `GroundCoordinationPanel` and `GroundStripBoard`.
- **Resulting Code Changes**: Created `GroundCoordinationPanel.js`; updated `GroundRadarCanvas.js`, `GroundStripBoard.js`, `GroundTrafficSession.js`, `GroundSimulator.js`, and `test/ground/GroundModeUI.spec.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.







---

## Phase C — Parking Compatibility & Traffic Generation

- **Delegated Task**: Review canonical parking stand metadata mapping (apt.dat 1300/1301), `validateCompatibility` predicate pipeline, and coherent `GroundTrafficGenerator` profile selection.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/sim/GroundParkingManager.js`
  - `src/assets/scripts/client/ground/sim/GroundTrafficGenerator.js`
  - `src/assets/scripts/client/ground/sim/GroundRoutingGraph.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Implement `validateCompatibility(stand, aircraft, context)` as an ordered predicate pipeline returning `{ compatible, reasons }`.
  - Keep `UNCLASSIFIED` stands conservative (reject by default rather than granting unrestricted access).
  - Use filtered selection pools in `GroundTrafficGenerator` with bounded retry so incompatible aircraft are never spawned to meet traffic rates.
- **Identified Defects**:
  - `GroundStage2Scenarios.spec.js` hardcoded `TAXI BAY B1` after random `ARRIVE 34`, which failed once compatibility validation rejected incompatible arrivals at `B1`.
  - `GroundTrafficSession.spec.js` Stage 1 fixture lacked `operationType`/`widthCode` on bays and had no taxiways.
- **Recommendations Accepted**:
  - Predicate pipeline in `validateCompatibility`, canonical `sourceMetadata` + `metadataProvenance` + `userOverrides`, and coherent `generateOperationProfile` in `GroundTrafficGenerator`.
- **Recommendations Rejected & Why**:
  - *Throw on duplicate stand display names*: Rejected because real airports can have duplicate display names across terminals; `GroundParkingManager` keys `stands` by stable `standId` and returns `{ ok: false, ambiguous: true }` when `resolveStand` matches multiple stands.
- **Resulting Code Changes**: Refactored `GroundParkingManager.js`, `GroundTrafficGenerator.js`, updated `GroundRoutingGraph.js` and `GroundTrafficSession.js` (`_spawn`, `_cmdReassignBay`, `_cmdTaxi`).
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.



---

## Phase H — Coordination UI, Radar Indicators & Strip Updates

- **Delegated Task**: Review UI/state synchronization between `GroundCoordinationPanel`, `GroundRadarCanvas`, and `GroundStripBoard`.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/GroundCoordinationPanel.js`
  - `src/assets/scripts/client/ground/GroundRadarCanvas.js`
  - `src/assets/scripts/client/ground/GroundStripBoard.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
  - `src/assets/scripts/client/ground/GroundSimulator.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Route all panel button actions through `session.execute(...)` rather than mutating local UI state optimistically.
  - Guard DOM re-renders with snapshot equality checks in `GroundCoordinationPanel` and `GroundStripBoard`.
- **Resulting Code Changes**: Created `GroundCoordinationPanel.js`; updated `GroundRadarCanvas.js`, `GroundStripBoard.js`, `GroundTrafficSession.js`, `GroundSimulator.js`, and `test/ground/GroundModeUI.spec.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.




---

## Phase F & G — Ground-to-Tower Coordination & Runway Ownership

- **Delegated Task**: Review runway ownership state transitions (`TOWER`, `RELEASE_PENDING`, `GROUND_RELEASED`, `RETURN_PENDING`), crossing request lifecycle, mid-crossing expiration, route amendment invalidation, and intersecting Tower runway protection.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/sim/GroundRunwayManager.js`
  - `src/assets/scripts/client/ground/sim/GroundTowerCoordinationManager.js`
  - `src/assets/scripts/client/ground/sim/GroundRoutingGraph.js`
  - `src/assets/scripts/client/ground/sim/GroundRoutePlanner.js`
  - `src/assets/scripts/client/ground/sim/GroundMovementEngine.js`
  - `src/assets/scripts/client/ground/sim/GroundControllerDelegation.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Promote approved crossing requests to `IN_PROGRESS` once crossing begins so expiration timers cannot expire mid-runway.
  - Bind crossing requests to `routeRevision` and cancel/invalidate stale requests on `TAXI` route amendments.
  - Detect intersecting Tower-controlled runway crossings even on `isRunwayEdge` segments when taxiing along a `GROUND_RELEASED` runway.
  - Enforce `RETURN_PENDING` as a hard no-entry block for new Ground traffic while allowing existing occupants to vacate.
- **Recommendations Accepted**:
  - All 4 guardrails implemented across `GroundTowerCoordinationManager`, `GroundRunwayManager`, `GroundRoutingGraph`, `GroundRoutePlanner`, `GroundMovementEngine`, and `GroundTrafficSession`.
- **Resulting Code Changes**: Created `GroundTowerCoordinationManager.js`; updated `GroundRunwayManager.js`, `GroundRoutingGraph.js`, `GroundRoutePlanner.js`, `GroundMovementEngine.js`, `GroundControllerDelegation.js`, `GroundAircraftModel.js`, `GroundCommandParser.js`, `GroundTrafficSession.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.



---

## Phase H — Coordination UI, Radar Indicators & Strip Updates

- **Delegated Task**: Review UI/state synchronization between `GroundCoordinationPanel`, `GroundRadarCanvas`, and `GroundStripBoard`.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/GroundCoordinationPanel.js`
  - `src/assets/scripts/client/ground/GroundRadarCanvas.js`
  - `src/assets/scripts/client/ground/GroundStripBoard.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
  - `src/assets/scripts/client/ground/GroundSimulator.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Route all panel button actions through `session.execute(...)` rather than mutating local UI state optimistically.
  - Guard DOM re-renders with snapshot equality checks in `GroundCoordinationPanel` and `GroundStripBoard`.
- **Resulting Code Changes**: Created `GroundCoordinationPanel.js`; updated `GroundRadarCanvas.js`, `GroundStripBoard.js`, `GroundTrafficSession.js`, `GroundSimulator.js`, and `test/ground/GroundModeUI.spec.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.





---

## Phase E — Parking Editor & Persistence

- **Delegated Task**: Review per-airport persistent override storage, legacy procedure migration, duplicate display name handling, and occupied stand edits.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/sim/GroundParkingConfigStore.js`
  - `src/assets/scripts/client/ground/GroundParkingEditorPanel.js`
  - `src/assets/scripts/client/ground/GroundCommandParser.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
  - `src/assets/scripts/client/ground/GroundRadarCanvas.js`
  - `src/assets/scripts/client/ground/GroundSimulator.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Key overrides in `localStorage` under `openscope.ground.parkingOverrides.v1` by `ICAO:provider` and immutable `standId`.
  - Report unmatched overrides when scenery changes rather than applying them to unrelated stands with similar display names.
  - Migrate legacy procedures (`START_ONLY`, `PUSHSTART`, `PUSH_ONLY`, `EITHER`) on load/import.
  - Enforce `resolveStand` ambiguity checks on `SETBAY` and validate occupied/reserved stands.
- **Recommendations Accepted**:
  - `GroundParkingConfigStore` with `standId`-keyed overrides, JSON export/import, legacy migration, unmatched override reporting, `BAYINFO`/`SETBAY`/`RESETBAY` commands, and `GroundParkingEditorPanel` with single/bulk editing and map click selection.
- **Resulting Code Changes**: Created `GroundParkingConfigStore.js` and `GroundParkingEditorPanel.js`; updated `GroundCommandParser.js`, `GroundTrafficSession.js`, `GroundRadarCanvas.js`, `GroundSimulator.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.



---

## Phase H — Coordination UI, Radar Indicators & Strip Updates

- **Delegated Task**: Review UI/state synchronization between `GroundCoordinationPanel`, `GroundRadarCanvas`, and `GroundStripBoard`.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/GroundCoordinationPanel.js`
  - `src/assets/scripts/client/ground/GroundRadarCanvas.js`
  - `src/assets/scripts/client/ground/GroundStripBoard.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
  - `src/assets/scripts/client/ground/GroundSimulator.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Route all panel button actions through `session.execute(...)` rather than mutating local UI state optimistically.
  - Guard DOM re-renders with snapshot equality checks in `GroundCoordinationPanel` and `GroundStripBoard`.
- **Resulting Code Changes**: Created `GroundCoordinationPanel.js`; updated `GroundRadarCanvas.js`, `GroundStripBoard.js`, `GroundTrafficSession.js`, `GroundSimulator.js`, and `test/ground/GroundModeUI.spec.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.




---

## Phase F & G — Ground-to-Tower Coordination & Runway Ownership

- **Delegated Task**: Review runway ownership state transitions (`TOWER`, `RELEASE_PENDING`, `GROUND_RELEASED`, `RETURN_PENDING`), crossing request lifecycle, mid-crossing expiration, route amendment invalidation, and intersecting Tower runway protection.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/sim/GroundRunwayManager.js`
  - `src/assets/scripts/client/ground/sim/GroundTowerCoordinationManager.js`
  - `src/assets/scripts/client/ground/sim/GroundRoutingGraph.js`
  - `src/assets/scripts/client/ground/sim/GroundRoutePlanner.js`
  - `src/assets/scripts/client/ground/sim/GroundMovementEngine.js`
  - `src/assets/scripts/client/ground/sim/GroundControllerDelegation.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Promote approved crossing requests to `IN_PROGRESS` once crossing begins so expiration timers cannot expire mid-runway.
  - Bind crossing requests to `routeRevision` and cancel/invalidate stale requests on `TAXI` route amendments.
  - Detect intersecting Tower-controlled runway crossings even on `isRunwayEdge` segments when taxiing along a `GROUND_RELEASED` runway.
  - Enforce `RETURN_PENDING` as a hard no-entry block for new Ground traffic while allowing existing occupants to vacate.
- **Recommendations Accepted**:
  - All 4 guardrails implemented across `GroundTowerCoordinationManager`, `GroundRunwayManager`, `GroundRoutingGraph`, `GroundRoutePlanner`, `GroundMovementEngine`, and `GroundTrafficSession`.
- **Resulting Code Changes**: Created `GroundTowerCoordinationManager.js`; updated `GroundRunwayManager.js`, `GroundRoutingGraph.js`, `GroundRoutePlanner.js`, `GroundMovementEngine.js`, `GroundControllerDelegation.js`, `GroundAircraftModel.js`, `GroundCommandParser.js`, `GroundTrafficSession.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.



---

## Phase H — Coordination UI, Radar Indicators & Strip Updates

- **Delegated Task**: Review UI/state synchronization between `GroundCoordinationPanel`, `GroundRadarCanvas`, and `GroundStripBoard`.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/GroundCoordinationPanel.js`
  - `src/assets/scripts/client/ground/GroundRadarCanvas.js`
  - `src/assets/scripts/client/ground/GroundStripBoard.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
  - `src/assets/scripts/client/ground/GroundSimulator.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Route all panel button actions through `session.execute(...)` rather than mutating local UI state optimistically.
  - Guard DOM re-renders with snapshot equality checks in `GroundCoordinationPanel` and `GroundStripBoard`.
- **Resulting Code Changes**: Created `GroundCoordinationPanel.js`; updated `GroundRadarCanvas.js`, `GroundStripBoard.js`, `GroundTrafficSession.js`, `GroundSimulator.js`, and `test/ground/GroundModeUI.spec.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.






---

## Phase D — Departure Procedures & State Machine

- **Delegated Task**: Review `STARTUP_ONLY` vs `PUSH_AND_START` state machine, concurrent pushback/startup completion flags, turnaround handling, and removal of standalone pushback.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/GroundAircraftModel.js`
  - `src/assets/scripts/client/ground/GroundCommandParser.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
  - `src/assets/scripts/client/ground/sim/GroundMovementEngine.js`
  - `src/assets/scripts/client/ground/sim/GroundControllerDelegation.js`
  - `src/assets/scripts/client/ground/sim/GroundRadioManager.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Track `pushbackCompleted` and `engineState === ENGINE_STATE.RUNNING` independently so `PUSHING_BACK_AND_STARTING` transitions to `READY_TO_TAXI` only when both complete.
  - Enforce stand `departureProcedure` in `_cmdStartup` and `_cmdPushstart` before mutating state.
  - Maintain stand occupancy until the aircraft footprint clears the stand (for both `STARTUP_ONLY` forward taxi and `PUSH_AND_START` reverse pushback).
- **Identified Defects**:
  - Previously `_stepTaxi` never released `occupiedStandId` for `STARTUP_ONLY` aircraft, and Scenario C in `GroundStage2Scenarios.spec.js` had been issuing `TAXI` mid-pushback before `READY_TO_TAXI`.
- **Recommendations Accepted**:
  - Independent `pushbackCompleted` + `engineState` checks, explicit `STARTUP_ONLY` / `PUSH_AND_START` command rejection, footprint-based stand release in `_stepTaxi` and `_stepPushbackAndStart`, and explicit rejection message for legacy `PUSH`/`PUSHBACK`.
- **Resulting Code Changes**: Updated `GroundAircraftModel.js`, `GroundCommandParser.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundControllerDelegation.js`, `GroundRadioManager.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.



---

## Phase H — Coordination UI, Radar Indicators & Strip Updates

- **Delegated Task**: Review UI/state synchronization between `GroundCoordinationPanel`, `GroundRadarCanvas`, and `GroundStripBoard`.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/GroundCoordinationPanel.js`
  - `src/assets/scripts/client/ground/GroundRadarCanvas.js`
  - `src/assets/scripts/client/ground/GroundStripBoard.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
  - `src/assets/scripts/client/ground/GroundSimulator.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Route all panel button actions through `session.execute(...)` rather than mutating local UI state optimistically.
  - Guard DOM re-renders with snapshot equality checks in `GroundCoordinationPanel` and `GroundStripBoard`.
- **Resulting Code Changes**: Created `GroundCoordinationPanel.js`; updated `GroundRadarCanvas.js`, `GroundStripBoard.js`, `GroundTrafficSession.js`, `GroundSimulator.js`, and `test/ground/GroundModeUI.spec.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.




---

## Phase F & G — Ground-to-Tower Coordination & Runway Ownership

- **Delegated Task**: Review runway ownership state transitions (`TOWER`, `RELEASE_PENDING`, `GROUND_RELEASED`, `RETURN_PENDING`), crossing request lifecycle, mid-crossing expiration, route amendment invalidation, and intersecting Tower runway protection.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/sim/GroundRunwayManager.js`
  - `src/assets/scripts/client/ground/sim/GroundTowerCoordinationManager.js`
  - `src/assets/scripts/client/ground/sim/GroundRoutingGraph.js`
  - `src/assets/scripts/client/ground/sim/GroundRoutePlanner.js`
  - `src/assets/scripts/client/ground/sim/GroundMovementEngine.js`
  - `src/assets/scripts/client/ground/sim/GroundControllerDelegation.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Promote approved crossing requests to `IN_PROGRESS` once crossing begins so expiration timers cannot expire mid-runway.
  - Bind crossing requests to `routeRevision` and cancel/invalidate stale requests on `TAXI` route amendments.
  - Detect intersecting Tower-controlled runway crossings even on `isRunwayEdge` segments when taxiing along a `GROUND_RELEASED` runway.
  - Enforce `RETURN_PENDING` as a hard no-entry block for new Ground traffic while allowing existing occupants to vacate.
- **Recommendations Accepted**:
  - All 4 guardrails implemented across `GroundTowerCoordinationManager`, `GroundRunwayManager`, `GroundRoutingGraph`, `GroundRoutePlanner`, `GroundMovementEngine`, and `GroundTrafficSession`.
- **Resulting Code Changes**: Created `GroundTowerCoordinationManager.js`; updated `GroundRunwayManager.js`, `GroundRoutingGraph.js`, `GroundRoutePlanner.js`, `GroundMovementEngine.js`, `GroundControllerDelegation.js`, `GroundAircraftModel.js`, `GroundCommandParser.js`, `GroundTrafficSession.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.



---

## Phase H — Coordination UI, Radar Indicators & Strip Updates

- **Delegated Task**: Review UI/state synchronization between `GroundCoordinationPanel`, `GroundRadarCanvas`, and `GroundStripBoard`.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/GroundCoordinationPanel.js`
  - `src/assets/scripts/client/ground/GroundRadarCanvas.js`
  - `src/assets/scripts/client/ground/GroundStripBoard.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
  - `src/assets/scripts/client/ground/GroundSimulator.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Route all panel button actions through `session.execute(...)` rather than mutating local UI state optimistically.
  - Guard DOM re-renders with snapshot equality checks in `GroundCoordinationPanel` and `GroundStripBoard`.
- **Resulting Code Changes**: Created `GroundCoordinationPanel.js`; updated `GroundRadarCanvas.js`, `GroundStripBoard.js`, `GroundTrafficSession.js`, `GroundSimulator.js`, and `test/ground/GroundModeUI.spec.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.





---

## Phase E — Parking Editor & Persistence

- **Delegated Task**: Review per-airport persistent override storage, legacy procedure migration, duplicate display name handling, and occupied stand edits.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/sim/GroundParkingConfigStore.js`
  - `src/assets/scripts/client/ground/GroundParkingEditorPanel.js`
  - `src/assets/scripts/client/ground/GroundCommandParser.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
  - `src/assets/scripts/client/ground/GroundRadarCanvas.js`
  - `src/assets/scripts/client/ground/GroundSimulator.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Key overrides in `localStorage` under `openscope.ground.parkingOverrides.v1` by `ICAO:provider` and immutable `standId`.
  - Report unmatched overrides when scenery changes rather than applying them to unrelated stands with similar display names.
  - Migrate legacy procedures (`START_ONLY`, `PUSHSTART`, `PUSH_ONLY`, `EITHER`) on load/import.
  - Enforce `resolveStand` ambiguity checks on `SETBAY` and validate occupied/reserved stands.
- **Recommendations Accepted**:
  - `GroundParkingConfigStore` with `standId`-keyed overrides, JSON export/import, legacy migration, unmatched override reporting, `BAYINFO`/`SETBAY`/`RESETBAY` commands, and `GroundParkingEditorPanel` with single/bulk editing and map click selection.
- **Resulting Code Changes**: Created `GroundParkingConfigStore.js` and `GroundParkingEditorPanel.js`; updated `GroundCommandParser.js`, `GroundTrafficSession.js`, `GroundRadarCanvas.js`, `GroundSimulator.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.



---

## Phase H — Coordination UI, Radar Indicators & Strip Updates

- **Delegated Task**: Review UI/state synchronization between `GroundCoordinationPanel`, `GroundRadarCanvas`, and `GroundStripBoard`.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/GroundCoordinationPanel.js`
  - `src/assets/scripts/client/ground/GroundRadarCanvas.js`
  - `src/assets/scripts/client/ground/GroundStripBoard.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
  - `src/assets/scripts/client/ground/GroundSimulator.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Route all panel button actions through `session.execute(...)` rather than mutating local UI state optimistically.
  - Guard DOM re-renders with snapshot equality checks in `GroundCoordinationPanel` and `GroundStripBoard`.
- **Resulting Code Changes**: Created `GroundCoordinationPanel.js`; updated `GroundRadarCanvas.js`, `GroundStripBoard.js`, `GroundTrafficSession.js`, `GroundSimulator.js`, and `test/ground/GroundModeUI.spec.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.




---

## Phase F & G — Ground-to-Tower Coordination & Runway Ownership

- **Delegated Task**: Review runway ownership state transitions (`TOWER`, `RELEASE_PENDING`, `GROUND_RELEASED`, `RETURN_PENDING`), crossing request lifecycle, mid-crossing expiration, route amendment invalidation, and intersecting Tower runway protection.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/sim/GroundRunwayManager.js`
  - `src/assets/scripts/client/ground/sim/GroundTowerCoordinationManager.js`
  - `src/assets/scripts/client/ground/sim/GroundRoutingGraph.js`
  - `src/assets/scripts/client/ground/sim/GroundRoutePlanner.js`
  - `src/assets/scripts/client/ground/sim/GroundMovementEngine.js`
  - `src/assets/scripts/client/ground/sim/GroundControllerDelegation.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Promote approved crossing requests to `IN_PROGRESS` once crossing begins so expiration timers cannot expire mid-runway.
  - Bind crossing requests to `routeRevision` and cancel/invalidate stale requests on `TAXI` route amendments.
  - Detect intersecting Tower-controlled runway crossings even on `isRunwayEdge` segments when taxiing along a `GROUND_RELEASED` runway.
  - Enforce `RETURN_PENDING` as a hard no-entry block for new Ground traffic while allowing existing occupants to vacate.
- **Recommendations Accepted**:
  - All 4 guardrails implemented across `GroundTowerCoordinationManager`, `GroundRunwayManager`, `GroundRoutingGraph`, `GroundRoutePlanner`, `GroundMovementEngine`, and `GroundTrafficSession`.
- **Resulting Code Changes**: Created `GroundTowerCoordinationManager.js`; updated `GroundRunwayManager.js`, `GroundRoutingGraph.js`, `GroundRoutePlanner.js`, `GroundMovementEngine.js`, `GroundControllerDelegation.js`, `GroundAircraftModel.js`, `GroundCommandParser.js`, `GroundTrafficSession.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.



---

## Phase H — Coordination UI, Radar Indicators & Strip Updates

- **Delegated Task**: Review UI/state synchronization between `GroundCoordinationPanel`, `GroundRadarCanvas`, and `GroundStripBoard`.
- **Relevant Files**:
  - `src/assets/scripts/client/ground/GroundCoordinationPanel.js`
  - `src/assets/scripts/client/ground/GroundRadarCanvas.js`
  - `src/assets/scripts/client/ground/GroundStripBoard.js`
  - `src/assets/scripts/client/ground/GroundTrafficSession.js`
  - `src/assets/scripts/client/ground/GroundSimulator.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Route all panel button actions through `session.execute(...)` rather than mutating local UI state optimistically.
  - Guard DOM re-renders with snapshot equality checks in `GroundCoordinationPanel` and `GroundStripBoard`.
- **Resulting Code Changes**: Created `GroundCoordinationPanel.js`; updated `GroundRadarCanvas.js`, `GroundStripBoard.js`, `GroundTrafficSession.js`, `GroundSimulator.js`, and `test/ground/GroundModeUI.spec.js`.
- **Verification Results**: `npx ava test/ground/*.spec.js` passed 109/109 tests.

---

## Phase I — Testing, Browser Verification & Independent Final Audit

- **Delegated Task**: Independent final audit of Stage 2.1 implementation, test coverage, edge cases, and remaining limitations.
- **Relevant Files**: All Stage 2.1 modules (`GroundAircraftCharacteristics.js`, `GroundParkingManager.js`, `GroundTrafficGenerator.js`, `GroundParkingConfigStore.js`, `GroundParkingEditorPanel.js`, `GroundRunwayManager.js`, `GroundTowerCoordinationManager.js`, `GroundCoordinationPanel.js`, `GroundTrafficSession.js`, `GroundMovementEngine.js`, `GroundSimulator.js`).
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Guard against modifying occupied stands without explicit validation (already enforced in `setStandMetadata`).
  - Protect `IN_PROGRESS` crossings from route-amendment or timeout stranding (already enforced via `IN_PROGRESS` state).
  - Note remaining limitations: adjacent-stand physical wingtip proximity buffer and non-standard custom airport ICAO override keys.
- **Verification Results**:
  - `npx ava test/ground/*.spec.js`: **116/116 passed**.
  - `npm test`: **1607 passed** (17 skipped, 14 todo).
  - `npm run build`: **passed**.
  - Playwright live-airport verification (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, `YSRI`): **7/7 `READY`, 0 console errors**.

---

## Arrival Initial Altitude Assignment & Centre-to-Approach Handoff

- **Delegated Task**: Audit arrival altitude assignment paths, STAR automatic-descent overrides, multi-airport/sectorised ceilings and floors, and Centre-to-Approach handoff validation.
- **Relevant Files**:
  - `src/assets/scripts/client/aircraft/ModeControl/ModeController.js`
  - `src/assets/scripts/client/aircraft/AircraftModel.js`
  - `src/assets/scripts/client/aircraft/AircraftController.js`
  - `src/assets/scripts/client/aircraft/FlightManagementSystem/Fms.js`
  - `src/assets/scripts/client/trafficGenerator/ArrivalEntryResolver.js`
  - `src/assets/scripts/client/trafficGenerator/SpawnPatternModel.js`
  - `src/assets/scripts/client/trafficGenerator/buildPreSpawnAircraft.js`
  - `test/aircraft/ArrivalInitialAltitude.spec.js`
- **Model Identifier**: `"1"`
- **Summary of Recommendations**:
  - Remove automatic STAR `bottomAltitude` VNAV descent in `ModeController.initializeForAirborneFlight` so arrivals hold `Math.min(airspaceCeiling, currentAltitude)` in `HOLD` mode until controller clearance.
  - Remove the Australian-only `SpawnPatternModel.altitude` ceiling override so arrivals cruising below the approach ceiling never climb.
  - Scope `resolveApproachCeiling` and `resolveApproachFloor` to matching 2D shelves for sectorised and multi-airport airspace, and validate approach floor on Centre-to-Approach transfer.
- **Verification Results**: `npm test` passed **1609/1609** tests; `npm run build` passed.









---

## Stage 2.6 — Ground/Tower Interface and Audio Consistency

### Delegation 1: Initial Speech & UI Architecture Audit
- **Model Identifier**: `"1"` (`gemini-3.1-flash-lite`)
- **Relevant Source Files**: `speech.js`, `GroundRadioManager.js`, `GroundSimulator.js`, `src/index.hbs`, `src/templates/_footer.hbs`, `src/assets/style/module/ground/_ground.less`.
- **Recommendations Received**:
  - Extract a shared speech engine preserving `speech.js` exports for Approach Mode.
  - Filter Ground/Tower speech by controller role/frequency, cap queue at accelerated speeds, deduplicate within a short window, and cancel on pause/exit.
  - Unify Ground UI with Approach Mode's `#radar-workspace`, `#log`, `#frequency-panel`, `#sidebar`, and `.footer`.
- **Accepted**: Extracted `SharedSpeechEngine.js`, connected `GroundRadioManager.js` to it with role filtering and dedupe/capping, and refactored `GroundSimulator` to mount into `#radar-workspace`.
- **Rejected**: SCSS `_variables.scss` and `window.speech.say()` wrapper suggestions (repo uses LESS and ESM `speech_init`/`speech_say`/`speech_toggle`).

### Delegation 2: Final Stage 2.6 Implementation Audit
- **Model Identifier**: `"1"` (`gemini-3.1-flash-lite`)
- **Recommendations Received**:
  - Add a 15s watchdog timer in `SharedSpeechEngine._pump()` to prevent Chromium `speechSynthesis` `onend` hangs.
  - Hard-flush (`cancelAll()`) on controller role/frequency changes and speed changes.
- **Accepted**: Added 15s watchdog timer in `SharedSpeechEngine.js` and `cancelAll()` on role change (`GroundRadioManager.setControllerRole`) and speed change (`GroundSimulator`).
- **Rejected**: 200ms debounce on `runwayManager` updates (synchronous `SETACTIVE` updates must reflect immediately).
- **Verification**: `npm test` and `npm run build` passed.
