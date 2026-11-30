# Ground Mode airport data layer (experimental)

This directory is intentionally self-contained. It does not import approach
simulation code and does not change airport loading behaviour. The only shared
dependency is `base/StaticPositionModel`, used so ground geometry uses the
same local `[x, y]` (km east/north, magnetic) convention as the rest of the
client.

## Layout

- `constants/groundConstants.js` — feature types, attribution, error codes,
  timeouts/retry defaults.
- `providers/GroundDataProvider.js` — provider interface. A future local
  `apt.dat` importer implements `name`, `isAvailable()`, `fetchAirport(icao)`
  and optionally `fetchByCoordinates(coords)`, returning the normalized
  dataset shape documented in that file. Register it with
  `GroundDataService.registerProvider()`; no other module needs to change.
- `providers/OsmGroundProvider.js` — Overpass API client. Performs a global
  ICAO lookup first, then queries the aerodrome bbox (or an `around` radius
  when no boundary is available). Handles timeouts, `AbortSignal`
  cancellation, exponential retries and stable error codes.
- `providers/OverpassParser.js` — pure parser/normalizer for Overpass JSON.
  Resolves nodes, ways and relations, preserves OSM identifiers (`node/123`,
  `way/456`, `relation/789`) and relation member roles, parses widths in
  metres/feet, and filters out features belonging to other aerodromes.
- `providers/AptDatParser.js` — dependency-free parser/normalizer for X-Plane
  `apt.dat` 1100/1130/1200 files (with 850/1000 backwards compatibility).
- `providers/XPlaneGatewayProvider.js` — opt-in X-Plane Scenery Gateway client.
  Resolves a scenery pack, downloads its base64 master ZIP, extracts `apt.dat`,
  and returns the same normalized dataset as the parser above.
- `cache/GroundDataCache.js` — IndexedDB cache with an in-memory fallback.
- `models/GroundAirportModel.js` — adds simulator-compatible local positions.
- `GroundDataService.js` — provider registry, validation, caching and the
  public `loadDataset()`, `getAirport()`, `loadDatasetWithFallback()`,
  `getAirportWithFallback()` and `fetchDatasetByCoordinates()` API.

## Normalized dataset

```
{
  formatVersion, provider, source, icao, name, center, bounds,
  boundaryGeometryType, features, attribution, fetchedAt, query
}
```

Each feature carries `id`, `osmId`, `osmType`, `type`, `geometry`, `center`,
`bounds`, original `tags` and normalized `properties` (including
`widthMeters`, which is `null` when the source does not state a width).
`aeroway=parking_position` maps to `aircraftParkingPosition`, while
`aeroway=gate` maps to `passengerGate`; they are never merged.

## Explicit failure policy

Unknown ICAO codes, ambiguous matches, malformed responses and missing
attribution throw errors with machine-readable codes from `GROUND_ERROR`.
No airport, boundary, width or width value is invented. When an OSM element
does not provide a width, the field is `null` and `widthSource` is `null`.

OSM-derived datasets always include `OSM_ATTRIBUTION`; the service rejects
OSM datasets that omit it.

## Adding an apt.dat provider

1. Create `providers/AptDatGroundProvider.js` extending `GroundDataProvider`.
2. Map apt.dat airport/station/runway/taxiway records to the same feature
   types and normalized dataset shape. Keep source identifiers (for example
   `apt-dat/<record-index>`) in `id`.
3. Set `source: 'apt-dat'` and provide the importer's own attribution.
4. Register it: `service.registerProvider(new AptDatGroundProvider(...))` and
   select it with `{ provider: 'apt-dat' }`.

## Provider priority and fallback

`GroundDataService` registers providers in priority order:
`['xplane-gateway', 'overpass']`. With no explicit provider, a lookup uses the
first available provider in that order. For the Ground Mode menu, the effective
lookup priority is:

1. Cached dataset (validated, per ICAO and provider).
2. X-Plane Scenery Gateway (disabled by default; opt-in only).
3. OSM Overpass.

`loadDatasetWithFallback(icao, options)` and
`getAirportWithFallback(icao, options)` walk the registered providers in order,
skip disabled providers, and return the first dataset that passes validation.
The cache is consulted inside each attempt, so a cached dataset always wins.
When every provider fails, the thrown error carries an `errors` array with one
`{ provider, code, message }` entry per failed attempt and a message naming the
ICAO and each failure, which the menu surfaces together with a Retry action.

## X-Plane Scenery Gateway (disabled by default)

Gateway access is opt-in: `XPLANE_GATEWAY_ENABLED` is `false` in
`constants/groundConstants.js`, and `XPlaneGatewayProvider.isAvailable()`
returns `false` until it is enabled. Because the Gateway API has its own terms
of use (including restrictions for products that primarily serve other flight
simulators) and returns much larger payloads than Overpass, it must never be
enabled implicitly. The Ground Mode menu enables it only when
`window.XPLANE_GATEWAY_ENABLED === true` or
`window.OPENSCOPE_CONFIG.ground.enableXplaneGateway === true`.

```js
import XPlaneGatewayProvider from './providers/XPlaneGatewayProvider';

service.registerProvider(new XPlaneGatewayProvider({
    enabled: true,
    endpoint: 'https://gateway.x-plane.com/apiv1', // default
    timeoutMs: 45000,
    maxRetries: 3,
    retryBaseDelayMs: 1000
}));
```

Alternatively set `window.XPLANE_GATEWAY_ENABLED = true` before constructing
the provider. Load a dataset with `{ provider: 'xplane-gateway' }`.

`fetchAirport(icao)` performs `GET /airport/{ICAO}` to find a scenery pack,
preferring `recommendedSceneryId` and otherwise the highest-status non-declined
pack; then `GET /scenery/{SCENERY_ID}` for the base64 `masterZipBlob`. It
decodes the blob, reads the `apt.dat` entry (canonical
`Earth nav data/apt.dat` first), and normalizes it with `parseAptDat(..., {
icao })`. An explicit `sceneryId` option overrides pack selection. Retries,
timeout and `AbortSignal` behaviour match `OsmGroundProvider`, with stable
codes from `GROUND_ERROR`. Gateway-derived datasets keep `source: 'apt-dat'`
and set `provider: 'xplane-gateway'` plus a `gateway` metadata block.

### ZIP extraction strategy

JSZip is **not** a dependency of this repository (and `pako` is only a
transitive dev dependency of the build toolchain). The provider therefore uses
a small central-directory reader plus the native
`DecompressionStream('deflate-raw')` when available; stored (uncompressed)
entries need no decoder at all. ZIP64 archives and unsupported compression
methods fail explicitly rather than returning partial geometry.

For browsers without native raw-deflate support, either inject a pako-style
decoder or install JSZip and inject it as a loader:

```js
import JSZip from 'jszip'; // npm install jszip
import pako from 'pako';   // npm install pako

new XPlaneGatewayProvider({ enabled: true, zipReader: JSZip });
// or: new XPlaneGatewayProvider({ enabled: true, decompressRaw: pako.inflateRaw });
```

Gateway airport data is licensed under the GNU GPL; the attribution string on
every returned dataset records both the Gateway and the licence.
