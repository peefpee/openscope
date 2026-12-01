# Ground & Tower Command Reference

Commands are case-insensitive and use callsign-first syntax (or omit the callsign when an aircraft is selected on the radar/strip board).

## Departure & Ground Movement
- `<CS> START` / `<CS> STARTUP` — Approve engine startup.
- `<CS> STARTDENIED` — Deny startup (remain parked).
- `<CS> PUSH [FACE N|S|E|W|NE|NW|SE|SW|<DEG>]` / `<CS> PUSHBACK [...]` — Approve pushback.
- `<CS> PUSHSTART [FACE ...]` — Approve combined pushback and startup.
- `<CS> TAXI RWY <RWY> [VIA <TWY1> <TWY2>...] [HS <TARGET>]` — Taxi to runway holding point.
- `<CS> TAXI BAY <BAY> [VIA ...]` — Taxi to parking stand.
- `<CS> TAXI TWY <TWY> [VIA ...]` — Taxi to taxiway.
- `<CS> TAXI HOLDINGPOINT <HP> [VIA ...]` — Taxi to specific holding point.
- `<CS> HOLD` / `<CS> HOLDPOSITION` / `<CS> STOP` — Hold current position.
- `<CS> CONTINUE` / `<CS> RESUME` — Resume remaining cleared taxi route.
- `<CS> HOLD SHORT [RWY|TWY] <TARGET>` / `<CS> HS <TARGET>` — Hold short of target on route.
- `<CS> CROSS [RWY] <RWY>` — Explicit clearance to cross one physical runway occurrence.
- `<CS> GIVEWAY <TARGET_CS>` — Yield to target aircraft at conflict area.
- `<CS> FOLLOW <TARGET_CS>` — Follow target aircraft with spacing.

## Tower & Arrival Operations
- `<CS> LUW <RWY>` / `<CS> LINEUP <RWY>` / `<CS> LINEUPANDWAIT <RWY>` — Line up and wait.
- `<CS> TO <RWY>` / `<CS> TAKEOFF <RWY>` / `<CS> CLEAREDFORTAKEOFF <RWY>` — Takeoff clearance.
- `<CS> CANCELTO` — Cancel takeoff clearance before roll.
- `<CS> ABORT` — Reject takeoff during roll.
- `<CS> LAND <RWY>` / `<CS> CLEAREDTOLAND <RWY>` — Landing clearance.
- `<CS> GA` / `<CS> GOAROUND` — Execute go-around.
- `<CS> VACATE <TWY|LEFT|RIGHT|WHENABLE>` — Specify runway vacation exit.
- `<CS> BAY <BAY>` — Reassign arrival parking bay.
- `<CS> CONTACT <GND|TWR|DEP> [FREQ]` — Frequency handoff.

## Session & Debug Controls
- `ARRIVE [RWY]` — Spawn an arrival on final approach.
- `SPEED <1|2|4>` — Set simulation speed multiplier.
- `CLOSE <RWY|TWY> <ID>` / `OPEN <RWY|TWY> <ID>` — Close or reopen a runway/taxiway.
- `SPAWN <CS> <TYPE> <BAY> [DEST]` — Spawn stationary departure at a real stand.
- `DESPAWN <CS>` / `CLEARTRAFFIC` / `BAYS` / `HELP`
