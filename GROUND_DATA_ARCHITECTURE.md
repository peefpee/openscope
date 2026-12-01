# Ground Mode Data Architecture

## Overview

Ground Mode uses an isolated airport surface data pipeline under `src/assets/scripts/client/ground/` that operates independently of OpenScope's bundled `assets/airports/*.json` definitions and CIFP/approach navigation data (`NavDataCache`).

```
Menu / GroundSimulator
  │
  ▼
GroundDataService (orchestration, deduplication, cache, validation)
  ├──► GroundDataCache (IndexedDB `openscope-ground` v2 + memory fallback)
  ├──► 1. XPlaneGatewayProvider (primary, via /api/ground/gateway proxy in browser)
  │       └──► AptDatParser (APT.DAT 850/1000/1100/1130/1200 -> canonical dataset)
  └──► 2. OsmGroundProvider (secondary fallback, Overpass API)
          └──► OverpassParser (OSM nodes/ways/relations -> canonical dataset)
  │
  ▼
GroundDatasetValidator (Ready / Limited / Invalid capability report)
  │
  ▼
GroundAirportModel (local [x, y] km projection via StaticPositionModel)
  │
  ├──► runways.js (detectRunwayDirections)
  ├──► groundGeometry.js (buildGroundGeometry / geometryFromGroundAirportModel)
  ├──► GroundRadarCanvas.js (layered vector rendering)
  └──► GroundTrafficSession.js (explicit SPAWN at real stands only)
```

## Primary Provider: X-Plane Scenery Gateway

- **Upstream API**: `https://gateway.x-plane.com/apiv1/`
  - `GET /airport/:icao` returns `{ airport: { icao, airportName, recommendedSceneryId, scenery: [...] } }`.
  - `GET /scenery/:sceneryId` returns `{ scenery: { sceneryId, type, userName, masterZipBlob } }`.
- **Browser Compatibility Proxy**: Because `gateway.x-plane.com` does not emit CORS headers, `src/assets/scripts/server/groundGatewayProxy.js` exposes:
  - `GET /api/ground/gateway/airport/:icao` (validates `^[A-Z0-9]{3,4}$`, 15s timeout, 5 MB limit)
  - `GET /api/ground/gateway/scenery/:sceneryId` (validates positive integer, 30s timeout, 25 MB limit)
- **Archive Decoding**: `masterZipBlob` is base64-decoded and unzipped in-browser (`DecompressionStream('deflate-raw')` or injected `decompressRaw`/`zipReader`), locating `<ICAO>.dat` or `Earth nav data/apt.dat`.

### Supported `apt.dat` Records

- `1` / `16` / `17`: Airport/seaplane/heliport headers
- `1302`: Airport metadata (`icao_code`, `datum_lat`, `datum_lon`, etc.)
- `100` / `101`: Land/water runways (width, surface, both threshold coordinates, designators, displaced thresholds, overruns)
- `102`: Helipads (classified as `GROUND_FEATURE_TYPE.HELIPAD`, excluded from fixed-wing runway selection)
- `110` / `120` / `130` with `111`–`116`: Taxiway/apron pavement polygons, Bezier curves, polygon holes, holding markings (`HOLD_LINE_TYPES`), and airport boundaries
- `1300` / `1301` / `15`: Ramp starts / parking stands, true headings (`headingTrue`), size codes (`widthCode`), aircraft types, and airline codes
- `1201` / `1202` / `1204` / `1206`: Taxiway routing graph nodes, aircraft routing centrelines, active zones, and vehicle service edges

## Secondary Provider: OpenStreetMap (Overpass)

Used automatically by `GroundDataService.loadDatasetWithFallback()` when Gateway is unavailable, returns 404/network/timeout errors, or produces an invalid dataset.

- Queries `aeroway=aerodrome|runway|taxiway|taxilane|parking_position|apron|gate|holding_position|terminal` within the airport's aerodrome boundary or bounded search radius.
- Resolves nodes, ways, and multipolygon relations while filtering out adjacent aerodromes.

## Canonical Dataset Schema (`formatVersion: 2`)

Both providers return the same normalized object:

- `formatVersion` / `schemaVersion`: `2`
- `icao`, `name`, `center` (`[lat, lon]`), `bounds`
- `provider`, `source`, `primarySource`, `supplementalSources`, `sourceRevision`, `attribution`, `fetchedAt`
- `features`: Array of `{ id, type, geometry, properties }` using `GROUND_FEATURE_TYPE`
- `routingGraph`: `{ nodes, edges }` (when available from `apt.dat` `1201`/`1202`)
- `quality`: Validation report from `GroundDatasetValidator` (`status`: `'ready' | 'limited' | 'invalid'`, `counts`, `capabilities`, `errors`, `warnings`)

## Coordinate Conventions

- Geographic coordinates are `[latitude, longitude]` in decimal degrees.
- `GroundAirportModel` projects all coordinates into local `[x, y]` kilometres (east, north) relative to `dataset.center` using `StaticPositionModel` (rotated to `magneticNorth` when known).
- `GroundRadarCanvas` renders via `CanvasStageModel` with an isolated camera (`persistZoom: false`) and auto-fits to `groundGeometryBounds(geometry)`.

## Adding a New Provider

1. Subclass `GroundDataProvider` (`src/assets/scripts/client/ground/providers/GroundDataProvider.js`).
2. Implement `get name()`, `isAvailable()`, and `async fetchAirport(icao, options)`.
3. Return a canonical dataset with `formatVersion: GROUND_DATA_FORMAT_VERSION`, `center`, `features`, and `attribution`.
4. Register the provider in `GroundDataService` in priority order.

## Data Attribution & Licensing

- **X-Plane Scenery Gateway**: Airport `apt.dat` data via [gateway.x-plane.com](https://gateway.x-plane.com/) is licensed under the **GNU General Public License (GNU GPL)**; source data remains the property of its contributors.
- **OpenStreetMap**: Map data © OpenStreetMap contributors, licensed under the **Open Database License (ODbL)**, queried via Overpass API.
