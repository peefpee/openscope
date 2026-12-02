# Ground & Tower Command Reference (Stage 2.1)

All commands are validated through `GroundCommandParser` and `GroundTrafficSession` before mutating simulation state. Callsign-first commands also work with callsign omitted when an aircraft is selected.

## Departure & Ground Movement

| Command | Description |
| :--- | :--- |
| `<CS> START` / `<CS> STARTUP` | Approve engine startup at `STARTUP_ONLY` stands (rejected at `PUSH_AND_START` stands). |
| `<CS> STARTDENIED` | Deny startup; aircraft holds at stand. |
| `<CS> PUSHSTART [FACE <N\|NE\|E\|SE\|S\|SW\|W\|NW\|DEG>]` | Approve combined pushback and startup at `PUSH_AND_START` stands (rejected at `STARTUP_ONLY` stands). |
| `<CS> TAXI [RWY <R>\|BAY <B>\|TWY <T>\|HOLDINGPOINT <H>] [VIA <T1> [RWY <R>] ...] [HS <TARGET>]` | Issue taxi clearance; supports `VIA ... RWY <R>` along `GROUND_RELEASED` runways. |
| `<CS> HOLD` / `HOLDPOSITION` / `STOP` | Hold current ground position. |
| `<CS> CONTINUE` / `RESUME` | Resume taxi after manual hold. |
| `<CS> HOLD SHORT [RWY\|TWY] <TARGET>` / `HS <TARGET>` | Hold short of specified runway or taxiway. |
| `<CS> CROSS [RWY] <R>` | Clear aircraft to cross runway (requires Tower approval on `TOWER` runways in split-role mode). |
| `<CS> GIVEWAY <TARGET_CS>` | Yield to another aircraft. |
| `<CS> FOLLOW <TARGET_CS>` | Follow another aircraft with spacing. |
| `<CS> BAY <B>` | Reassign parking stand (validated for compatibility). |
| `<CS> CONTACT <GND\|TWR\|DEP> [FREQ]` | Hand off aircraft to another controller. |

> **Removed**: Standalone `<CS> PUSH` and `<CS> PUSHBACK` are no longer supported and return `"Standalone pushback is not supported. Use PUSHSTART for pushback and startup approval."`

## Tower Runway & Arrival Operations

| Command | Description |
| :--- | :--- |
| `<CS> LUW <R>` / `LINEUP <R>` | Line up and wait on runway (blocked if released to Ground). |
| `<CS> TO <R>` / `TAKEOFF <R>` | Cleared for takeoff (blocked if released to Ground). |
| `<CS> CANCELTO` / `<CS> ABORT` | Cancel or reject takeoff. |
| `<CS> LAND <R>` | Cleared to land (blocked if released to Ground). |
| `<CS> GA` / `GOAROUND` | Execute go-around. |
| `<CS> VACATE <TWY\|LEFT\|RIGHT\|WHENABLE>` | Specify runway exit preference. |

## Ground–Tower Coordination & Runway Ownership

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

## Parking Management & Session Commands

| Command | Description |
| :--- | :--- |
| `BAYS` | List stands with operation type, max ICAO size code, departure procedure, `*` override marker, and occupancy. |
| `BAYINFO <B>` | Inspect stand metadata, provenance, airlines, and status. |
| `SETBAY <B> TYPE <GA\|COMMERCIAL\|MILITARY\|MIXED>` | Set stand operation type and persist override. |
| `SETBAY <B> SIZE <A\|B\|C\|D\|E\|F>` | Set stand maximum ICAO wingspan code and persist override. |
| `SETBAY <B> PROCEDURE <STARTUP_ONLY\|PUSH_AND_START>` | Set stand departure procedure and persist override. |
| `RESETBAY <B>` | Reset stand metadata to source/inferred defaults. |
| `SPAWN <CS> <TYPE> <BAY> [DEST]` | Spawn aircraft at stand (enforces compatibility). |
| `DESPAWN <CS>` / `CLEARTRAFFIC` | Remove one or all aircraft and release stands/reservations. |
| `ARRIVE [R]` / `SPEED <1\|2\|4>` / `CLOSE\|OPEN <RWY\|TWY> <ID>` / `HELP` | Arrival spawning, simulation speed, closures, and help. |
