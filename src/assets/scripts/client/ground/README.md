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
- `cache/GroundDataCache.js` — IndexedDB cache with an in-memory fallback.
- `models/GroundAirportModel.js` — adds simulator-compatible local positions.
- `GroundDataService.js` — provider registry, validation, caching and the
  public `loadDataset()`, `getAirport()` and `fetchDatasetByCoordinates()` API.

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
