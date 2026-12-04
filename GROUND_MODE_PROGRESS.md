# Ground Mode Progress — Stages 2.1–2.5 Complete

Branch: `experimental/ground-mode`

## Completed Stages

- **Stage 1 & 2 & 2.1**: Data providers (`XPlaneGatewayProvider`, `OsmGroundProvider`), `GroundAirportModel`, `GroundRoutingGraph`, `GroundRoutePlanner`, `GroundMovementEngine`, `GroundRunwayManager`, `GroundParkingManager`, `GroundParkingConfigStore`, `GroundTowerCoordinationManager`, `GroundCoordinationPanel`, `GroundParkingEditorPanel`, `GroundRadarCanvas`, `GroundStripBoard`, `GroundSimulator`.
- **Stage 2.2 — Operational Realism**:
  - [x] **Adjacent parking stand restrictions & MARS** (`Completed` & `Tested`): Oriented OBB clearance (`GroundGeometryHelpers.js`), dynamic `getStandAvailability()`, MARS parent/child blocking (`D10` ↔ `D10A`/`D10B`), per-airport persistence (`GroundParkingConfigStore.js`).
  - [x] **Pushback & startup protection** (`Completed` & `Tested`): Trajectory validation (`_validatePushbackTrajectory`), conflicting simultaneous pushback rejection, neighbouring stand/runway protection checks, safe pause/resume, OBB stand clearance release.
  - [x] **Advanced taxiway conflict management** (`Completed` & `Tested`): Route-based predictive lookahead, OBB separation envelopes, head-on/crossing/pushback/blocked-taxiway/incursion/circular-giveway distinction, queue following, deadlock recovery (`GroundConflictManager.js`).
  - [x] **Wake turbulence separation** (`Completed` & `Tested`): `GroundWakeTurbulence.js` (`SUPER`/`HEAVY`/`MEDIUM`/`LIGHT`, `AUSTRALIAN_CASA` & `ICAO_STANDARD`, intersection penalty, `WAKESTATUS`, AI Tower enforcement).
  - [x] **Intersection departures** (`Completed` & `Tested`): `getRunwayEntries()`, `TAXI RWY <R> VIA ... <HP>`, `LUW <R> VIA <HP>`, `TO <R> VIA <HP>`, TORA validation, entry at intersection without threshold teleporting.
  - [x] **Runway backtracking** (`Completed` & `Tested`): `<CS> BACKTRACK <R>`, explicit runway occupancy, conflicting op blocking.
  - [x] **Conditional clearances** (`Completed` & `Tested`): `<CS> LUW <R> BEHIND <CS2>`, lifecycle & auto-cancellation on go-around/abort/despawn/runway change, strip & coordination visibility.
  - [x] **Improved runway vacation** (`Completed` & `Tested`): `selectRunwayExit()` with safe turning speed, closed/disconnected exit checks, unable-vacate readback & alternative selection.
  - [x] **Multiple active runway operations** (`Completed` & `Tested`): `SETACTIVE DEP ... ARR ...`, independent parallel spacing check (`areParallelRunwaysIndependent()`), intersecting runway protection.
- **Stage 2.3 — AI and Traffic Improvements**:
  - [x] **Intelligent AI Ground & Tower** (`Completed` & `Tested`): Sequencing policies (`BALANCED`, `ARRIVAL_PRIORITY`, `DEPARTURE_PRIORITY`), wake turbulence enforcement, starvation prevention, anti-rapid-fire, conflict resolution (`GroundControllerDelegation.js`).
  - [x] **Airport-specific traffic profiles & terminal allocation** (`Completed` & `Tested`): `GroundTrafficProfiles.js` (`YMML`, `YSSY`, `YBBN`, `YMEN`, `YMMB`, `YSBK`, `YSRI`, `YMAV`, `YBCS`, `KJFK`), airline/terminal stand preference.
  - [x] **Traffic scheduling & turnaround** (`Completed` & `Tested`): Schedule modes (`CONTINUOUS`, `SCHEDULED`, `ARRIVAL_HEAVY`, `DEPARTURE_HEAVY`, `BALANCED`, `PEAK_HOUR`), persistent-stand arrival turnaround.
- **Stage 2.4 — Additional Features and Quality of Life**:
  - [x] **Ground/Tower voice recognition** (`Completed` & `Tested`): `GroundVoiceAdapter.js` with Australian/ICAO phonetic parsing + optional LLM fallback hook.
  - [x] **Airport surface editor** (`Completed` & `Tested`): `GroundParkingEditorPanel.js` with adjacent/MARS/terminal editing, unavailability reasons, Undo/Redo, JSON export/import.
  - [x] **Weather and ATIS** (`Completed` & `Tested`): `GroundWeatherService.js`, `ATIS`/`SETATIS`, graceful METAR fallback.
  - [x] **Optional clearance delivery** (`Completed` & `Tested`): `GroundClearanceDelivery.js`, `<CS> CLR`, optional AI clearance delivery.
  - [x] **Helicopter & military operations** (`Completed` & `Tested`): `EC35`, `B412`, `S76`, `NH90`, `UH60`, `C130`, `C17`, `KC30`, `P8`, `E737`, `F18`, `F35`.
  - [x] **Session statistics** (`Completed` & `Tested`): `GroundSessionStats.js` & `STATS` command.

## Verification Status

- Ground unit & scenario tests (`test/ground/*.spec.js`): **128 passed** (116 baseline + 12 Stage 2.2–2.4 tests).
- Performance benchmark: 10 ac = 3.48ms/100 ticks; 25 ac = 3.03ms; 50 ac = 7.25ms; 100 ac = 12.76ms.
- Known limitations: Helicopter hover-taxi over non-taxiway areas is not simulated (helicopters use connected surface routing or helipad operations); live METAR requires `/api/weather/metar/:icao` backend endpoint and falls back to static weather when unavailable.

## Stage 2.6 — Interface & Audio Consistency

- [x] **Shared Text-to-Speech Engine** (`Completed` & `Tested`): `SharedSpeechEngine.js` shared by `speech.js` (Approach) and `GroundRadioManager.js` (Ground/Tower); 15s watchdog, 4s dedupe, queue cap for 2x/4x, pause/exit cleanup.
- [x] **Pronunciation & Frequency Filtering** (`Completed` & `Tested`): `pronounceCallsign()` for airlines & registrations, `speakRunway()`, `speakTaxiway()`, `speakBay()`, `speakFrequency()`, `speakSquawk()`, and `GROUND_ONLY`/`TOWER_ONLY`/`COMBINED` filtering.
- [x] **Shared Gameplay UI & Dynamic Runways** (`Completed` & `Tested`): `GroundSimulator` mounts into `#radar-workspace` (`#canvases`, `#log`, `#frequency-panel`, `#sidebar`, `.footer`, `#command`, `.controls-menu`), `GroundFrequencyPanel.js`, Approach-aligned `GroundStripBoard`, `GroundRadarCanvas`, and `_ground.less`.
