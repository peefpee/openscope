# Ground–Tower Coordination & Runway Ownership (Stage 2.1)

## Runway Ownership States (`GroundRunwayManager`)

Each physical runway (shared by reciprocal designators such as `09` and `27`) maintains an independent ownership state:

- `TOWER`: Normal Tower control for takeoffs, landings, and line-up. Ground crossings require Tower approval in split-role mode.
- `RELEASE_PENDING`: Ground has requested temporary runway release; awaiting Tower approval.
- `GROUND_RELEASED`: Runway is temporarily released to Ground as a controlled taxi routing resource (`TAXI ... VIA ... RWY <R>`). Takeoffs, landings, and line-up are blocked. Intersecting `TOWER` runways remain protected.
- `RETURN_PENDING`: Return to Tower initiated; new Ground entries are blocked while existing Ground traffic vacates. Automatically completes to `TOWER` once all occupants, reservations, and active released-runway taxi clearances clear.

## Crossing Coordination Lifecycle (`GroundTowerCoordinationManager`)

1. Aircraft reaches hold short of a `TOWER`-controlled runway (`HOLDING_SHORT`). AI Tower does not auto-issue `CROSS`.
2. Ground issues `REQCROSS <CS> <R>` (creating `PENDING` request bound to `aircraftId`, `physicalRunwayIndex`, `crossingOccurrenceIndex`, and `routeRevision`).
3. Tower (human in `TOWER_ONLY`, or AI Tower in `GROUND_ONLY`) evaluates occupancy, reservations, inbound/departing traffic, and intersecting runways, responding `APPROVED` (with 60s expiry + runway reservation) or `STANDBY`.
4. Approval does not move the aircraft; Ground must issue `<CS> CROSS <R>`, which promotes the request to `IN_PROGRESS` (immune to expiry mid-runway).
5. Upon vacating the runway, the crossing clearance is consumed, the coordination request transitions to `COMPLETED`, and the runway reservation is released.
6. Route amendments (`TAXI`) increment `routeRevision` and cancel stale `PENDING`/`STANDBY`/`APPROVED` requests.
