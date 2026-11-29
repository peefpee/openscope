# Multi-Airport Control, Airspace Delegation & Runway Operations

> **Disclaimer:** OpenScope is an entertainment and educational air traffic control simulator. It is **not** certified operational ATC software and must not be used for real-world aviation navigation, planning, or air traffic control.

---

## 1. Multi-Airport Gameplay & Shared Sector Architecture

OpenScope supports controlling multiple airports simultaneously within a single shared radar session, clock, aircraft collection, and conflict detection engine (`SectorManager` + `AirportController.initSector`).

- **Shared Coordinate System:** The primary airport defines the session's `StaticPositionModel` origin (`[0, 0]`) and magnetic declination. All secondary airports, runways, navigation fixes (`NavigationLibrary.addAirport` + `FixCollection.appendItems`), airspace polygons, restricted areas, and terrain contours are projected from their GPS coordinates directly into this shared coordinate grid.
- **Explicit Aircraft Associations:** Every `AircraftModel` tracks `originAirportIcao`, `destinationAirportIcao`, `operationalAirportIcao`, assigned SID/STAR, assigned runways, `currentSector`, `currentAirspaceVolume`, and `groundState`. Commands, wind, and procedures always resolve against `aircraft.getOperationalAirport()`, never solely the UI's currently focused airport.
- **Cross-Airport Separation:** `AircraftController` maintains a single session-wide aircraft list and `AircraftConflict` evaluates lateral/vertical/wake separation across all aircraft pairs regardless of operational airport.

---

## 2. Regional Presets & Session Configuration

Regional presets are defined data-driven in `src/assets/scripts/client/session/regionalPresets.js`:
- **Sydney Basin (`sydney-basin`)**: YSSY, YSBK, YSCN (`fictional: true` gameplay grouping)
- **Melbourne Basin (`melbourne-basin`)**: YMML, YMEN, YMMB, YMAV (`fictional: true` gameplay grouping)
- **Brisbane Basin (`brisbane-basin`)**: YBBN, YBAF, YRED (`fictional: true` gameplay grouping)

From the **Classic** menu, players can:
- Select a primary airport or load a regional preset.
- Add or remove airports (`+ Add to sector`, `×`), promote a secondary airport to primary (`★`), and view all selected airports highlighted on the 3D `AirportGlobe`.
- Configure per-airport arrival/departure toggles and traffic settings in **Setup** before launching.

---

## 3. Three-Dimensional Airspace & Australian Rules

`AirspaceResolver` (`src/assets/scripts/client/airport/AirspaceResolver.js`) evaluates 3D airspace membership across all active volumes in the session:
- **Geometries:** Polygon (`relativePoly`) and circular (`centerKm` + `radiusNm`) boundaries.
- **Vertical References:** `SFC`, `AGL` (using terrain elevation at the aircraft's position), `AMSL`, `FL` (Flight Levels), and `UNL`.
- **Deterministic Precedence & Hysteresis:** Overlapping volumes are ordered deterministically (`P/R/Q` > `published/imported` > `A > C > D > E > G` > `CTR` > `TMA/CTA` > lower floor > `volumeId`), with 25 ft vertical and 0.05 km lateral hysteresis to prevent boundary oscillation.
- **Australian Classifications (Airservices AIP / CASA):**
  - **Class A:** IFR requires clearance; ordinary VFR not permitted.
  - **Class C:** IFR and VFR require entry clearance.
  - **Class D:** IFR and VFR require clearance and two-way communications.
  - **Class E:** IFR requires ATC clearance; VFR does not require an ATC entry clearance solely to enter Class E.
  - **Class G:** Uncontrolled; no ATC entry clearance required; VFR aircraft below a TMA floor (e.g. 1,500 ft beneath a 2,000 ft TMA) do not automatically contact Approach.

---

## 4. Fictional Airspace Editor & Controller Delegation

- **Real-World Protection:** `DelegationManager.isPublishedProtected()` locks published real-world configurations (boundaries, classifications, Tower availability) against modification.
- **Fictional Editor (`AirspaceEditor` + `FictionalAirspace`):** Eligible regional/DAT-imported/fictional airports can create, edit, and validate circular or polygon volumes, vertical limits, classifications, and delegation modes. Validation prevents `lower >= upper`, negative radii, invalid coordinates, self-intersecting polygons, contradictory controller assignments, and missing Ground frequencies when Tower is delegated.
- **Delegation Modes (`DELEGATION_MODE`):**
  - `independent-tower`: AI Tower manages the CTR and runway; AI Ground handles ground.
  - `delegated-tower`: Tower responsibility is delegated to Approach (player controls CTR, issues lineup/takeoff/landing clearances, and transfers vacated arrivals to Ground; departures remain with Approach after takeoff).
  - `uncontrolled`: Aerodrome operates on `CTAF`; no Tower clearances are issued.

---

## 5. Runway Occupancy, Ground Movement & Commands

`RunwayOccupancyManager` tracks physical runway occupancy per airport, sharing a single resource across reciprocal directions (e.g. `06`/`24`) and checking intersecting runway conflicts (`getRunwayRelationshipForRunwayNames`).

### New & Extended Commands
| Command | Aliases | Description |
| --- | --- | --- |
| `[CALLSIGN] lineup [RUNWAY]` | `luaw` | Line up and wait on assigned runway (delegated Tower) |
| `[CALLSIGN] holdshort [RUNWAY]` | `hs` | Hold short of assigned runway |
| `[CALLSIGN] holdposition` | `hp` | Hold position on the ground |
| `[CALLSIGN] takeoff [RUNWAY]` | `/`, `cto`, `to` | Clear for takeoff (validates airport, runway & occupancy) |
| `[CALLSIGN] canceltakeoff` | `ctoabort`, `reject` | Cancel takeoff or reject takeoff roll smoothly |
| `[CALLSIGN] land [RUNWAY]` | — | Clear to land at delegated Tower airport |
| `[CALLSIGN] cancelland` | `cland` | Cancel landing clearance |
| `[CALLSIGN] continue` | `exithold`, `xh` | Continue approach (on final) or exit hold |
| `[CALLSIGN] goaround` | `ga` | Instruct arrival to go around |
| `[CALLSIGN] contact gnd [FREQ]` | — | Transfer vacated arrival to airport Ground frequency |

---

## 6. Radar Interface & Persistence

- **Frequency Panel (`FrequencyRegistry`):** Deduplicates shared Centre sectors (`YMMM`/`YBBB`), lists per-airport frequencies (`APP`, `TWR`, `GND`, `CTAF`), hides independent `TWR` when delegated, and composes `contact twr/gnd/ctr <freq>` on click.
- **Airport Focus Bar:** Switches radar focus between active airports or resets to view all airports without resetting traffic or aircraft ownership.
- **Runway Operations Panel:** Collapsible panel for delegated Tower airports showing holding short, lined up, on final, cleared to land, and vacated aircraft; clicking an aircraft selects it in the command bar.
- **Persistence (`SectorConfigurationStore`):** Versioned `localStorage` schemas (`openscope.fictionalAirspaceConfigs.v1`, `openscope.sectorConfigs.v1`, `CONFIG_SCHEMA_VERSION = 1`) with migration support, preserving existing `NavDataCache` IndexedDB datasets.

---

## 7. Known Simulation Approximations

1. **Altimetry / Flight Levels:** Flight levels are converted using standard pressure (1013.25 hPa, `FL * 100` ft) above the Australian 10,000 ft transition altitude without dynamic QNH variation.
2. **Ground Movement:** When detailed taxiway data is unavailable, departures use a synthetic holding point (`Alpha`, ~50 m perpendicular to the runway threshold) and arrivals vacate ~60 m off the runway boundary.
3. **Anticipated Separation:** When a departing aircraft is in `TAKING_OFF` state and an arrival is > 3 NM from threshold, landing clearance is permitted under conservative anticipated separation; otherwise occupied/intersecting runways block conflicting clearances.

---

## 8. Testing

- Unit & integration suites: `npm test` (1472 passing)
- Production bundle: `npm run build`
- Session bundle E2E: `npm run test:session`
- Airport data validator: `npm run validator:yssy`
- Browser E2E: `npm run test:browser` (requires `playwright` to be installed in the environment)
