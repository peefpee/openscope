# Ground Mode Progress — Stage 2.1

Branch: `experimental/ground-mode`

## Completed Stages

- **Stage 1**: Airport data providers (`XPlaneGatewayProvider` primary, `OsmGroundProvider` secondary), `AptDatParser`, `OverpassParser`, `GroundAirportModel`, `GroundRadarCanvas`, `GroundStripBoard`, and `GroundSimulator`.
- **Stage 2**: Operational taxi routing (`GroundRoutingGraph`, `GroundRoutePlanner`), `GroundSimulationClock`, `GroundMovementEngine`, `GroundRunwayManager`, `GroundParkingManager`, `GroundClearanceManager`, `GroundConflictManager`, `GroundRadioManager`, `GroundTrafficGenerator`, `GroundControllerDelegation`.
- **Stage 2.1**:
  - Aircraft-specific physical dimensions & ICAO wingspan codes A–F (`GroundAircraftCharacteristics.js`, `GroundAircraftPerformance.js`).
  - Canonical parking stand model & comprehensive `validateCompatibility()` enforcement across all spawn, arrival, taxi, and reassignment paths (`GroundParkingManager.js`).
  - Coherent aircraft operation profile & callsign generation (`GroundTrafficGenerator.js`).
  - Two stand-determined departure procedures (`STARTUP_ONLY`, `PUSH_AND_START`) and removal of standalone `PUSH`/`PUSHBACK` (`GroundAircraftModel.js`, `GroundCommandParser.js`, `GroundMovementEngine.js`, `GroundTrafficSession.js`, `GroundControllerDelegation.js`, `GroundRadioManager.js`).
  - Persistent per-airport parking configuration (`GroundParkingConfigStore.js`), graphical Parking Stand Editor (`GroundParkingEditorPanel.js`), and `BAYINFO`/`SETBAY`/`RESETBAY` commands.
  - Runway ownership states (`TOWER`, `RELEASE_PENDING`, `GROUND_RELEASED`, `RETURN_PENDING`) shared across reciprocals (`GroundRunwayManager.js`).
  - Ground-to-Tower crossing coordination & runway release/return (`GroundTowerCoordinationManager.js`, `GroundRoutePlanner.js`, `GroundRoutingGraph.js`).
  - Coordination Panel (`GroundCoordinationPanel.js`), radar runway ownership indicators (`GroundRadarCanvas.js`), and electronic strip updates (`GroundStripBoard.js`).
  - Mandatory 9Router MCP (`model: "1"`) delegation across Phases A–I (`GROUND_9ROUTER_DELEGATION_LOG.md`).

## Verification Status

- Automated tests (`npm test`): **1607 passed** (including **116** ground tests across `test/ground/*.spec.js`).
- Production build (`npm run build`): **passed**.
- Playwright live-airport verification: **YMML, YSSY, YBBN, YMEN, YSBK, KJFK, YSRI** all loaded `READY` with **0 console errors**.
