# Ground Mode Implementation Progress

Stage 1 scope: standalone experimental Ground Mode proof of concept. No approach-simulation integration, taxi routing, movement, clearances, scoring, multiplayer or operational ground control mechanics are in scope.

## Progress checklist

- [x] Repository review & architecture analysis
- [ ] Implement Main Menu navigation entry
- [ ] Implement Airport Selection screen (ICAO input)
- [x] Create Ground Data Provider interface (`ground/providers/GroundDataProvider.js`)
- [x] Implement Overpass API client for OSM data (`ground/providers/OsmGroundProvider.js`)
- [x] Implement Airport geometry parsing and normalization (`ground/providers/OverpassParser.js`)
- [x] Implement local coordinate conversion (`ground/models/GroundAirportModel.js`)
- [x] Implement Caching (IndexedDB with in-memory fallback)
- [ ] Create Session Configuration menu
- [ ] Implement Ground Radar rendering
- [ ] Integrate shared movement/zoom controls
- [ ] Implement Electronic Flight Strip board (6 columns)
- [ ] Implement Command Prompt/debug traffic spawning
- [ ] Create Ground Aircraft model/state
- [ ] Testing (YMML, YSSY, YBBN, YMEN, YSBK)
- [ ] Resolve duplicate provider contract between `ground/GroundDataProvider.js` and `ground/providers/GroundDataProvider.js`
- [ ] Run full test/lint/build suite
- [ ] Capture screenshots where possible
- [ ] Commit and push completed experimental branch

## Implemented architecture

### Ground data layer (verified milestone)

- `src/assets/scripts/client/ground/providers/GroundDataProvider.js` defines the provider contract for current Overpass and future local/apt.dat providers.
- `OsmGroundProvider.js` resolves ICAO aerodromes, falls back to bounded radius queries, applies request timeout/retries/cancellation, and returns stable error codes for network, malformed, unavailable-data and not-found cases.
- `OverpassParser.js` normalises OSM nodes, ways and relations into a common feature dataset, preserving OSM IDs, names/refs, widths and member roles. Aircraft parking positions and passenger gates remain distinct feature types.
- `GroundAirportModel.js` converts geographic coordinates into simulator-compatible local coordinates and exposes grouped geometry for rendering.
- `GroundDataCache.js` uses IndexedDB when available with an in-memory fallback; `GroundDataService.js` handles provider registry, validation, cache orchestration and coordinate lookups.
- Deterministic fixtures are under `test/ground/_fixtures/overpassFixtures.js`.

Verification for this milestone: 25 new data-layer tests passed, ESLint clean on added files, Babel compile check passed.

## Architectural decisions

- Ground logic is isolated under `src/assets/scripts/client/ground/` and should not import approach simulation modules except shared primitives such as `StaticPositionModel`.
- Shared movement/zoom bindings must come from one controller; camera state will be per mode/session with mode-specific scaling if required.
- OSM attribution is required in every normalized dataset and must be rendered by the ground UI.
- Missing identifiers, widths, gates or parking positions are represented as `null`/empty rather than fabricated.
- All rendering and aircraft targets must use the same local coordinate transform.

## Known issues / bugs

- **Duplicate provider contract:** a concurrent UI workstream added a lightweight localStorage-based `src/assets/scripts/client/ground/GroundDataProvider.js`, while the completed data layer uses `src/assets/scripts/client/ground/providers/GroundDataProvider.js` and an IndexedDB-backed service. These must be reconciled before completion.
- The first QA delivery contained only a thin command tokenizer and an incomplete aircraft model. It was rejected and returned for full implementation.
- Live Overpass behaviour for all target airports still needs manual verification; automated tests use deterministic fixtures.

## Remaining tasks

1. Finish and verify Main Menu → Ground Mode → ICAO → Session Configuration flow.
2. Complete shared input controller refactor without changing Approach Mode behaviour.
3. Complete command execution service with bay occupancy and callsign uniqueness validation.
4. Reconcile ground data provider interfaces and ensure the UI consumes the normalized dataset/model.
5. Verify six strip queues, selection sync, command prompt isolation and camera independence.
6. Test YMML, YSSY, YBBN, YMEN and YSBK, including cached and failed-request paths.
7. Run `npm test`, `npm run lint`, `npm run build:dev`, capture screenshots, then commit and push `experimental/ground-mode`. Do not merge to main.
