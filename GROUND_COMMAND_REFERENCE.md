# Ground & Tower Command Reference (Stages 2.1–2.5)

All commands are validated through `GroundCommandParser` and `GroundTrafficSession` before mutating simulation state. Callsign-first commands also work with callsign omitted when an aircraft is selected.

## Departure & Ground Movement

| Command | Description |
| :--- | :--- |
| `<CS> CLR [DEST <ICAO>] [RWY <R>] [SID <S>] [ALT <FT>] [SQ <CODE>]` | Issue IFR Clearance Delivery (when Clearance Delivery is enabled). |
| `<CS> START` / `<CS> STARTUP` | Approve engine startup at `STARTUP_ONLY` stands (rejected at `PUSH_AND_START` stands). |
| `<CS> STARTDENIED` | Deny startup; aircraft holds at stand. |
| `<CS> PUSHSTART [FACE <N\|NE\|E\|SE\|S\|SW\|W\|NW\|DEG>]` | Approve combined pushback and startup at `PUSH_AND_START` stands (validates trajectory conflicts). |
| `<CS> TAXI [RWY <R>\|BAY <B>\|TWY <T>\|HOLDINGPOINT <H>] [VIA <T1> [RWY <R>] [<HP>] ...] [HS <TARGET>]` | Issue taxi clearance; supports intersection targets (e.g. `VIA A A3`) and `GROUND_RELEASED` runways. |
| `<CS> HOLD` / `HOLDPOSITION` / `STOP` | Hold current ground position (including during pushback or backtracking). |
| `<CS> CONTINUE` / `RESUME` | Resume movement after manual hold. |
| `<CS> HOLD SHORT [RWY\|TWY] <TARGET>` / `HS <TARGET>` | Hold short of specified runway or taxiway. |
| `<CS> CROSS [RWY] <R>` | Clear aircraft to cross runway (requires Tower approval on `TOWER` runways in split-role mode). |
| `<CS> GIVEWAY <TARGET_CS>` | Yield to another aircraft. |
| `<CS> FOLLOW <TARGET_CS>` | Follow another aircraft with spacing. |
| `<CS> EXPEDITE` | Expedite ground movement within safe limits. |
| `<CS> BAY <B>` | Reassign parking stand (validated for compatibility & adjacent/MARS restrictions). |
| `<CS> CONTACT <GND\|TWR\|DEP> [FREQ]` | Hand off aircraft to another controller. |

> **Removed**: Standalone `<CS> PUSH` and `<CS> PUSHBACK` are not supported.

## Tower Runway & Arrival Operations

| Command | Description |
| :--- | :--- |
| `<CS> LUW <R> [VIA <HP>] [BEHIND <CS2>]` | Line up and wait on runway, optionally from an intersection (`VIA`) or conditionally (`BEHIND`). |
| `<CS> TO <R> [VIA <HP>]` | Cleared for takeoff (validates TORA, runway occupancy, and wake turbulence separation). |
| `<CS> BACKTRACK <R>` | Enter runway, backtrack to threshold/turning bay, and line up for departure. |
| `<CS> CANCELTO` / `<CS> ABORT` | Cancel or reject takeoff (cancels dependent conditional clearances). |
| `<CS> LAND <R>` | Cleared to land (validates runway availability & wake turbulence separation). |
| `<CS> GA` / `GOAROUND` | Execute go-around. |
| `<CS> VACATE <TWY\|LEFT\|RIGHT\|WHENABLE>` | Specify runway exit preference (reports unable and selects safe alternative if unachievable). |
| `<CS> EXPECT <R>` | Advise expected runway assignment. |

## Ground–Tower Coordination, Wake & Runway Configuration

| Command | Authority | Description |
| :--- | :--- | :--- |
| `REQCROSS <CS> <R>` | Ground | Request Tower crossing approval for `<CS>` on runway `<R>`. |
| `CANCELREQ <CS> <R>` | Ground | Cancel pending/approved crossing request. |
| `REQRELEASE <R>` | Ground | Request temporary release of physical runway `<R>` to Ground. |
| `RETURNRWY <R>` | Ground | Initiate return of released runway `<R>` to Tower (`RETURN_PENDING` until vacated). |
| `APPROVECROSS <CS> <R>` | Tower | Approve pending/standby crossing request. |
| `DENYCROSS <CS> <R>` | Tower | Deny crossing request. |
| `STANDBYCROSS <CS> <R>` | Tower | Place crossing request on standby. |
| `APPROVERELEASE <R>` | Tower | Approve pending runway release to Ground. |
| `DENYRELEASE <R>` | Tower | Deny pending runway release. |
| `REQRWYRETURN <R>` | Tower | Request Ground to return a released runway. |
| `COORD` | Any | Show active crossing requests and pending releases. |
| `RWYSTATUS` | Any | Show runway ownership (`TOWER`, `RELEASE_PENDING`, `GROUND_RELEASED`, `RETURN_PENDING`) and occupants. |
| `WAKESTATUS [R]` | Any | Show wake turbulence separation profile, last operation, and remaining separation timers. |
| `SETACTIVE [DEP <R>] [ARR <R>]` | Any | Configure separate departure/arrival or mixed-mode active runways. |

## Parking Management, Weather, Stats & Session Commands

| Command | Description |
| :--- | :--- |
| `BAYS` | List stands with operation type, max ICAO size code, departure procedure, `*` override marker, and occupancy. |
| `BAYINFO <B>` | Inspect stand metadata, provenance, airlines, and status. |
| `SETBAY <B> <TYPE\|SIZE\|PROCEDURE\|ADJACENT\|MARS\|TERMINAL> <V>` | Update stand metadata/dependencies/terminal group and persist override. |
| `RESETBAY <B>` | Reset stand metadata to source/inferred defaults. |
| `ATIS` | Broadcast current ATIS information. |
| `SETATIS [WIND <DIR/SPD>] [QNH <HPA>] [VIS <KM>] [TEMP <C>] [LETTER <A-Z>]` | Update static weather and regenerate ATIS. |
| `STATS` | Display session operational statistics and performance metrics. |
| `SPAWN <CS> <TYPE> <BAY> [DEST]` | Spawn aircraft at stand (enforces compatibility & MARS/adjacent restrictions). |
| `DESPAWN <CS>` / `CLEARTRAFFIC` | Remove one or all aircraft and release stands/reservations. |
| `ARRIVE [R]` / `SPEED <1\|2\|4>` / `CLOSE\|OPEN <RWY\|TWY> <ID>` / `HELP` | Arrival spawning, simulation speed, closures, and help. |
