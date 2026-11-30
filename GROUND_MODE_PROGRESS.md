# Ground Mode Implementation Progress

Stage 1 scope: standalone experimental Ground Mode proof of concept. No approach-simulation integration, taxi routing, movement, clearances, scoring, multiplayer or operational ground control mechanics are in scope.

## Status

Implementation complete on `experimental/ground-mode`. No merge to `main` has been performed.

## Progress checklist

- [x] Repository review & architecture analysis
- [x] Implement Main Menu navigation entry
- [x] Implement Airport Selection screen (ICAO input)
- [x] Create Ground Data Provider interface
- [x] Implement Overpass API client for OSM data
- [x] Implement Airport geometry parsing and normalization
- [x] Implement local coordinate conversion
- [x] Implement Caching (IndexedDB with in-memory fallback)
- [x] Create Session Configuration menu
- [x] Implement Ground Radar rendering
- [x] Integrate shared movement/zoom controls
- [x] Implement Electronic Flight Strip board (6 columns)
- [x] Implement Command Prompt/debug traffic spawning
- [x] Create Ground Aircraft model/state
- [x] Testing (YMML, YSSY, YBBN, YMEN, YSBK)
- [x] Run full test/lint/build suite
- [x] Commit and push completed experimental branch

## Architecture

Ground Mode is isolated under `src/assets/scripts/client/ground/` and `src/assets/style/module/ground/`. Shared only through existing generic primitives and the shared input controller.

Key files:

- `src/assets/scripts/client/ground/GroundSimulator.js` — simulator lifecycle and session orchestration.
- `src/assets/scripts/client/ground/GroundRadarCanvas.js` — dedicated dark ATC-style ground radar rendering.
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

- Overpass API is the primary ground geometry source.
- OSM attribution is propagated in every normalized dataset.
- Aircraft parking positions and passenger gates are distinct.
- Missing names, widths, parking bays or runway identifiers are not fabricated.
- Radar and strip selections are synchronized.
- All spawned aircraft initially appear in the Preactive queue.
- Commands: `SPAWN`, `BAYS`, `DESPAWN`, `CLEARTRAFFIC`, `HELP`.
- Camera state remains independent between Ground and Approach sessions.

## Verification

- `npx ava test/ground/*.spec.js test/airport/GroundMode.spec.js`: 64 passed.
- `npm test`: 1550 passed, 17 skipped, 14 todo; no failures.
- `npm run test:session`: 2 passed.
- Targeted ESLint over changed JavaScript: clean.
- `npm run build:dev`: passed.
- `npm run lint`: fails only on pre-existing unrelated legacy errors (151 errors / 145 warnings).
- `npm run test:browser`: unavailable in this environment because Playwright is not installed.
- No browser screenshots were generated in this automated session.

## Known limitations

- Live Overpass verification, NVDA/VoiceOver and 400% zoom pass remain manual QA items.
- Some airport data may be incomplete in OpenStreetMap; missing features are displayed as unavailable rather than fabricated.
- Operational ground control mechanics are intentionally excluded from Stage 1.
- The branch has not been merged into `main`.