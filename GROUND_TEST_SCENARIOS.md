# Ground Mode Test Scenarios (Stage 2.1)

## Automated Test Suites (`test/ground/*.spec.js`)

- `GroundStage2_1.spec.js`:
  - ICAO wingspan classification boundaries (`A`–`F`), mandatory aircraft (`C172`, `PA28`, `B738`, `A320`, `DH8D`, `B763`, `A333`, `B77W`, `B789`, `A388`, `B748`), and conservative `UNKNOWN` handling (`ZZZZ`).
  - Parking compatibility enforcement (`GA`, `COMMERCIAL`, `MILITARY`, Code F, unclassified stands, duplicate display identifiers).
  - Coherent traffic generation (`GroundTrafficGenerator`).
  - `STARTUP_ONLY` vs `PUSH_AND_START` lifecycles, rejection of standalone `PUSH`/`PUSHBACK`, and footprint-based stand occupancy release.
  - Persistent `GroundParkingConfigStore` overrides, legacy procedure migration (`START_ONLY`, `PUSHSTART`, `PUSH_ONLY`, `EITHER`), and unmatched override reporting.
  - Ground–Tower crossing coordination (`REQCROSS`, `STANDBY`, `APPROVED`, `CROSS`, expiry, route revision invalidation, completion).
  - Runway ownership & release (`REQRELEASE`, reciprocal sharing, `GROUND_RELEASED` taxiing via `RWY`, intersecting `TOWER` runway protection, `RETURNRWY` -> `RETURN_PENDING` -> `TOWER`).
- `GroundStage2Scenarios.spec.js`: End-to-end Stage 2 departure, arrival, go-around, give-way, follow, conflict protection, and delegation scenarios.
- `GroundTrafficSession.spec.js`, `GroundCommandParser.spec.js`, `GroundSimulator.spec.js`, `GroundModeUI.spec.js`, `GroundDataService.spec.js`, `GroundDatasetValidator.spec.js`, `AptDatParser` / `XPlaneGatewayProvider` / `OverpassParser` / `OsmGroundProvider` / `runways` specs.

## Browser Verification Scenarios (Playwright)

- Live X-Plane Scenery Gateway / OSM verification on `YMML`, `YSSY`, `YBBN`, `YMEN`, `YSBK`, `KJFK`, and `YSRI` (military).
- Interactive verification of Parking Stand Editor, `SETBAY`/`BAYINFO`/`RESETBAY` persistence across reload, `A388` Code F spawning, `PUSH` rejection, `START`/`PUSHSTART` enforcement, Coordination Panel, `REQRELEASE`, and `RETURNRWY`.
