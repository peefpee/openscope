# Ground Mode Implementation Progress

Stage 1 scope: standalone experimental Ground Mode proof of concept. No approach-simulation integration, pushback/taxi movement, automatic traffic generation, routing, clearances, takeoffs/landings, conflict alerts, radio, transfers, arrivals, scoring, or multiplayer are in scope.

## Status

Implementation and final requirement corrections are complete on `experimental/ground-mode`. No merge to `main` has been performed.

## Progress checklist

- [x] Repository review & architecture analysis
- [x] Implement Main Menu navigation entry
- [x] Implement ICAO screen with uppercase validation, loading status and airport name/coordinates lookup
- [x] Create Ground Data Provider interface with a future `apt.dat` integration point
- [x] Implement Overpass API client for OSM data
- [x] Implement aerodrome boundary, runway, taxiway, taxilane, parking position, apron, gate, holding point and terminal parsing/normalization
- [x] Implement local coordinate conversion and width extraction where source data provides it
- [x] Implement caching (IndexedDB with in-memory fallback)
- [x] Create Session Configuration menu with persisted traffic-rate config and runway-direction selection
- [x] Implement Ground Radar rendering with vector geometry, labels, zoom-dependent visibility, fit airport and OSM attribution
- [x] Integrate shared movement/zoom controls with independent camera state and typing guards
- [x] Implement Electronic Flight Strip board (six queues, all Stage 1 fields with placeholders)
- [x] Implement isolated debug commands; no automatic traffic spawning
- [x] Create Ground Aircraft model/state as the single source of truth (speed 0, Parked, Preactive)
- [x] Add deterministic fixtures for YMML, YSSY, YBBN, YMEN and YSBK
- [x] Run full test/lint/build suite
- [x] Commit and push experimental branch
- [ ] **REOPENED (STAGE 1):** Remove mandatory bundled airport dependency.
- [ ] **REOPENED (STAGE 1):** Fix surface data retrieval (OSM Overpass).
- [ ] **REOPENED (STAGE 1):** Correct airport selection workflow (OSM-first).
- [ ] **REOPENED (STAGE 1):** Fix OSM runway geometry parsing and mapping.
- [ ] **REOPENED (STAGE 1):** Improve dataset quality validation before launch.
- [ ] **REOPENED (STAGE 1):** Fix caching (prevent incomplete data).
- [ ] **REOPENED (STAGE 1):** Verify debug spawning with real parking bay data.
- [ ] **REOPENED (STAGE 1):** Live browser verification (Playwright).

## Architecture

Ground Mode is isolated under `src/assets/scripts/client/ground/` and `src/assets/style/module/ground/`. Shared only through existing generic primitives and the shared input controller. The isolated iframe runtime means `App`/`AppController` and approach sessions are never instantiated by Ground Mode.

Key files:

- `src/assets/scripts/client/ground/GroundSimulator.js` — simulator lifecycle, top bar, active runway display and debug command shell.
- `src/assets/scripts/client/ground/GroundRadarCanvas.js` — dedicated dark ATC-style ground radar rendering and radar-to-strip selection.
- `src/assets/scripts/client/ground/GroundStripBoard.js` — six-queue OzStrips/INTAS-inspired electronic flight strip board.
- `src/assets/scripts/client/ground/GroundTrafficSession.js` — ground aircraft source of truth and strip queue state.
- `src/assets/scripts/client/ground/GroundCommandParser.js` — isolated Ground Mode debug command parser.
- `src/assets/scripts/client/ground/GroundAircraftModel.js` — extensible ground aircraft state model.
- `src/assets/scripts/client/ground/providers/GroundDataProvider.js` — provider contract.
- `src/assets/scripts/client/ground/providers/OsmGroundProvider.js` — Overpass client with retries, timeout, cancellation and stable errors.
- `src/assets/scripts/client/ground/providers/OverpassParser.js` — OSM node/way/relation normalizer.
- `src/assets/scripts/client/ground/models/GroundAirportModel.js` — simulator-compatible local coordinate model.
- `src/assets/scripts/client/ground/cache/GroundDataCache.js` and `GroundDataService.js` — IndexedDB/in-memory cache and provider orchestration.
- `src/assets/scripts/client/input/SharedInputController.js` — shared camera/navigation bindings across Approach and Ground modes.

## Data and rendering behaviour

- Overpass API is the primary ground geometry source; bundled runway geometry remains the offline fallback.
- OSM attribution is propagated in every normalized dataset and shown in the ground map source label.
- Aircraft parking positions and passenger gates are distinct normalized feature types.
- Missing source names, parking-position identifiers, taxiway names and runway identifiers are not silently fabricated. Derived runway identifiers are explicitly marked in configuration and radar labels.
- No procedural taxiways, aprons, terminals, holding points or parking bays are generated.
- Traffic-rate selection is persisted in the session config, but Stage 1 creates aircraft only through the debug command bar.
- Radar and strip selections are synchronized through the same `GroundAircraftModel` collection.
- All spawned aircraft initially appear in Preactive with speed `0` and operational state `PARKED`.
- Active runway identifiers are displayed in the simulator top bar and highlighted on the radar.
- Commands: `SPAWN`, `BAYS`, `DESPAWN`, `CLEARTRAFFIC`, `HELP` (all labelled as Stage 1 debug commands).
- Camera state remains independent between Ground and Approach sessions.

## Verification

- `npx ava test/ground/*.spec.js test/airport/GroundMode.spec.js`: 74 passed.
- `npm test`: 1561 passed, 17 skipped, 14 todo; no failures.
- `npm run test:session`: 2 passed.
- Targeted ESLint over all changed JavaScript: clean.
- `npm run build:dev`: passed.
- `npm run lint`: still reports repository-wide pre-existing legacy problems (297 problems: 151 errors / 146 warnings); changed files are clean under targeted ESLint.
- `npm run test:browser`: unavailable in this environment because Playwright is not installed.
- No browser screenshots were generated in this automated session.

## Known limitations

- Live Overpass verification, NVDA/VoiceOver and 400% zoom pass remain manual QA items.
- Some airport data may be incomplete in OpenStreetMap; missing features are displayed as unavailable rather than fabricated.
- Stage 1 intentionally excludes operational ground control mechanics.
- The branch has not been merged into `main`.
