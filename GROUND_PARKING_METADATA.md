# Ground Parking Metadata Architecture (Stage 2.1)

## Canonical Stand Schema (`GroundParkingManager`)

Each stand is keyed by its immutable source `standId` (`feature.id`) and tracks:

- `standId`, `identifier` (display), `originalIdentifier` (source)
- `operationType`: `GA` | `COMMERCIAL` | `MILITARY` | `MIXED` | `UNCLASSIFIED` (internal conservative default)
- `allowedOperationCategories`: derived operation profiles (`GA`, `COMMERCIAL`, `CARGO`, `MILITARY`)
- `maxWidthCode` (`A`–`F` or `null`), `maxWingspanM`, `maxLengthM`
- `equipmentRestrictions` (`heavy`, `jets`, `turboprops`, `props`, `helos`, `fighters`)
- `allowedAirlines` (ICAO 3-letter operator codes)
- `departureProcedure`: `STARTUP_ONLY` | `PUSH_AND_START` | `UNCLASSIFIED`
- `heading`, `connectedTaxiway`, `connected`, `occupiedBy`, `reservedBy`, `unavailable`
- `sourceMetadata` (frozen snapshot), `metadataProvenance`, `userOverrides`

## Source Metadata Extraction (`AptDatParser` 1300/1301)

- Row `1300` provides `operationType` (`gate`, `hangar`, `tie_down`, `misc`) and equipment categories (`aircraftTypes`).
- Row `1301` provides `widthCode` (`A`–`F`), `rampOperationType` (`general_aviation`, `airline`, `cargo`, `military`, `none`), and `airlines`.
- Missing or `none` operation metadata is mapped conservatively (`gate` -> inferred `COMMERCIAL` / `PUSH_AND_START`; `tie_down` -> inferred `GA` / `STARTUP_ONLY`; `misc`/unspecified -> `UNCLASSIFIED`, which rejects unrestricted spawning until configured).

## Persistence & Migration (`GroundParkingConfigStore`)

- Stored in `localStorage` under `openscope.ground.parkingOverrides.v1`, keyed by `${ICAO}:${provider}` and `standId`.
- Legacy departure procedures are migrated on load/import: `START_ONLY -> STARTUP_ONLY`, `PUSHSTART -> PUSH_AND_START`, `PUSH_ONLY -> PUSH_AND_START`, `EITHER -> UNCLASSIFIED`.
- Unmatched `standId` entries after scenery updates are reported in `unmatchedParkingOverrides` and never applied to unrelated stands with similar display names.
- Supports JSON export/import via `GroundParkingEditorPanel`.
