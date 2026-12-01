# Ground Mode Implementation Progress

Stage 1 scope: standalone experimental Ground Mode proof of concept. No approach-simulation integration, pushback/taxi movement, automatic traffic generation, routing, clearances, takeoffs/landings, conflict alerts, radio, transfers, arrivals, scoring, or multiplayer are in scope.

## Status

**Stage 1 Recovery Complete** on `experimental/ground-mode` (verified against production build and live Playwright browser tests). No merge to `main` has been performed.

## Confirmed Root Causes (Stage 1 Recovery)

1. **Gateway disabled by default & CORS blocked**: `XPLANE_GATEWAY_ENABLED` was `false`, forcing `GroundDataService` to hit Overpass first; additionally `gateway.x-plane.com` does not send `Access-Control-Allow-Origin` headers, blocking direct browser requests.
2. **Gateway API wrapper & ZIP filename mismatch**: Live `apiv1/airport/:icao` and `apiv1/scenery/:sceneryId` wrap payloads in `{ airport: ... }` and `{ scenery: ... }`, and `masterZipBlob` contains `<ICAO>.dat` (e.g., `YMML.dat`) rather than `apt.dat`.
3. **Browser `fetch` binding error**: `XPlaneGatewayProvider` invoked `this.fetchImpl(...)` without binding `window`, throwing `Illegal invocation` in browsers and silently falling back to Overpass.
4. **Menu/Model serialization & `navData.load()` coupling**: `Menu.js` called `await navData.load()` unconditionally and serialized `GroundAirportModel` with `JSON.parse(JSON.stringify(...))`, stripping methods and losing `.dataset.center`.
5. **Runway threshold & designator mapping**: `detectRunwayDirections()` read `props.ref`/`props.name` (absent on `apt.dat` row `100` features), capped runways at `MAX_RUNWAY_OPTIONS = 8`, included `102` helipads as runways, and did not align slash-separated OSM designators to reversed geometry.
6. **Taxiway/marking conflation & parking heading**: `AptDatParser` emitted `120` painted markings, `1201` nodes, and `1206` vehicle roads under `GROUND_FEATURE_TYPE.TAXIWAY`; `groundGeometry.js` ignored `headingTrue` on `1300` ramp starts and hardcoded `source: 'openstreetmap'`.
7. **Incomplete cache reuse**: `GROUND_DATA_FORMAT_VERSION` and `GROUND_CACHE_VERSION` remained at `1` without schema/validation metadata checks.

## Verified Architecture & Changes

- **Server-side Gateway Proxy**: Added `src/assets/scripts/server/groundGatewayProxy.js` registered in `src/assets/scripts/server/index.js` (`/api/ground/gateway/airport/:icao` and `/api/ground/gateway/scenery/:sceneryId`) with ICAO/sceneryId validation, timeouts, response size limits, and structured errors.
- **Primary Provider (`XPlaneGatewayProvider.js`)**: Enabled by default (`XPLANE_GATEWAY_ENABLED = true`), uses `/api/ground/gateway` in browser contexts, unwraps `{ airport }` / `{ scenery }`, extracts `<ICAO>.dat` and `apt.dat` entries, and emits loading progress stages.
- **apt.dat Parser (`AptDatParser.js`)**: Separates `HELIPAD` (`102`) and `SURFACE_MARKING` (`120` non-hold) from `RUNWAY` and `TAXIWAY`, distinguishes `geometryKind: 'polygon'` (`110` pavements) from `geometryKind: 'centreline'` (`1202` aircraft routing edges), builds `routingGraph: { nodes, edges }`, and populates `properties.ends`, `ref`, `name`, `widthMeters`, and `provenance`.
- **Canonical Dataset Validator (`GroundDatasetValidator.js`)**: Capability-based validation (`ready`, `limited`, `invalid`) checking ICAO, center coordinates, distinct runway thresholds, multi-runway taxiway requirements, finite coordinates, and routing graph references.
- **Cache Repair (`GroundDataCache.js` & `groundConstants.js`)**: Bumped `GROUND_DATA_FORMAT_VERSION = 2` and `GROUND_CACHE_VERSION = 2`; stores structured cache metadata and rejects/evicts legacy or invalid records; added `invalidateAirport(icao)` and UI `Refresh airport data`.
- **Runway Mapping & Rendering (`runways.js`, `groundGeometry.js`, `GroundRadarCanvas.js`, `GroundSimulator.js`)**: Removed `MAX_RUNWAY_OPTIONS`, excluded helipads, aligned OSM designators to physical bearings, rendered taxiway pavements as filled polygons and centrelines as paths, used real runway widths, preserved `headingTrue` on parking bays, and displayed real provider/scenery ID attribution.
- **Menu Workflow (`Menu.js`, `_sessionMenu.hbs`)**: Removed `await navData.load()` and `navRecords` from Ground Mode, added progress stage messages, expandable `Dataset details` panel, `Refresh airport data` button, and request-generation cancellation.

## Verification Results (Production Build)

- `npm test`: **1592 passed**, 17 skipped, 14 todo (0 failures).
- `npm run test:session`: **2 passed** (0 failures).
- `npm run test:browser`: **4 passed** (Chromium & WebKit at 1280x720 and 1920x1080).
- `npm run build`: succeeded (`gulp build --prod`).
- **Playwright Live E2E (`verify_ground_e2e.cjs`)**:
  - `YMML` (5297ms cold, 716ms warm): Gateway #111556, `READY`, 2 runways, 29 pavements, 225 centrelines, 144 bays, `SPAWN QFA1 B738 B21` OK.
  - `YSSY` (3990ms cold): Gateway #108311, `READY`, 3 runways, 73 pavements, 577 centrelines, 232 bays, 3 aprons, 119 holding positions, `SPAWN QFA1 B738 1` OK.
  - `KJFK` (5180ms cold): Gateway #106313, `READY`, 4 runways, 66 pavements, 731 centrelines, 229 bays, `SPAWN QFA1 B738 AAL-CARGO` OK.
  - `YBBN` (4756ms cold): Gateway #110260, `READY`, 2 runways, 40 pavements, 447 centrelines, 162 bays, 12 aprons, `SPAWN QFA1 B738 69` OK.
  - `YMEN` (2480ms cold): Gateway #109454, `READY`, 2 runways, 28 pavements, 226 centrelines, 47 bays, 1 apron, 3 holding positions, `SPAWN QFA1 B738 EAST-APRON-20` OK.
  - `YSBK` (2466ms cold): Gateway #111546, `READY`, 3 runways, 31 pavements, 149 centrelines, 33 bays, 37 holding positions, `SPAWN QFA1 B738 EAST-HANGARS` OK.
  - `NZAA` (3303ms cold, non-catalogue): Gateway #113065, `READY`, 1 runway, 155 pavements, 135 centrelines, 85 bays, 1 apron, 8 holding positions, `SPAWN QFA1 B738 1` OK.
  - Cache refresh, invalid ICAO (`ZZZZ`), request cancellation (`KLAX` -> `YSSY`), and OSM fallback (simulated Gateway 502) all passed with 0 page errors.

## Known Limitations

- Live `overpass-api.de` returned HTTP 502 during this verification window; OSM fallback was verified end-to-end in Playwright with a mocked Overpass payload and unit tests.
- Stage 1 intentionally excludes operational ground control mechanics (taxi routing/movement, automatic traffic, radio clearances).
- The branch has not been merged into `main`.
