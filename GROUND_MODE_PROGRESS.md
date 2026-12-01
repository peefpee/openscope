# Ground Mode Implementation Progress

Stage 1 (airport surface data pipeline) and Stage 2 (standalone operational Ground and Tower ATC simulator) are implemented on `experimental/ground-mode`. No merge to `main` has been performed.

## Stage 2 Summary

- **Phase A (Routing & Validation)**: `GroundAircraftPerformance.js`, `GroundRoutingGraph.js` (apt.dat 1201/1202 + OSM centreline topology, stand-to-taxiway access, obstacle checks, operational capability report), `GroundRoutePlanner.js` (state-space A* with ordered `VIA` constraints and runway crossing detection).
- **Phase B (Clock, Physics & State Machine)**: `GroundSimulationClock.js` (fixed `0.1s` sub-stepping, `1x`/`2x`/`4x`, pause/resume, seeded PRNG), expanded `GroundAircraftModel.js` (full departure & arrival state machine with separated operational phase, movement, engine, controller, clearance, and route fields), `GroundMovementEngine.js`.
- **Phase C–F (Operations)**: Startup, reverse pushback, taxi with turn/hold/crossing braking, hold position/short, runway crossing clearance consumption, give-way, follow, line up and wait, takeoff roll & climbout, final approach, landing clearance, automatic go-around, runway vacation, and stand parking/shutdown.
- **Phase G–I (Traffic, Radio, Delegation & UI)**: `GroundRunwayManager.js`, `GroundParkingManager.js`, `GroundClearanceManager.js`, `GroundConflictManager.js`, `GroundRadioManager.js`, `GroundTrafficGenerator.js`, `GroundControllerDelegation.js`, extended `GroundCommandParser.js`, `GroundTrafficSession.js`, `GroundStripBoard.js`, `GroundRadarCanvas.js`, `GroundSimulator.js`, `Menu.js`, and `_sessionMenu.hbs`.

## Verification Results

- `npx ava test/ground/*.spec.js test/airport/GroundMode.spec.js`: **113 passed** (0 failures), including all 10 Stage 2 end-to-end scenarios (A–J).
- `npm test`: **1600 passed**, 17 skipped, 14 todo (0 failures).
- `npm run test:session`: **2 passed** (0 failures).
- `npm run test:browser`: **4 passed** (Chromium & WebKit at 1280x720 and 1920x1080).
- `npm run build`: succeeded (`gulp build --prod`).
- **Performance Benchmark (YMML-scale operational graph)**:
  - 10 aircraft: 100 fixed ticks in `2 ms` (`0.02 ms/tick`)
  - 25 aircraft: 100 fixed ticks in `1 ms` (`0.01 ms/tick`)
  - 50 aircraft: 100 fixed ticks in `5 ms` (`0.05 ms/tick`)
- **Playwright Stage 2 Browser Verification**: Verified `YMML` operational mode (`OPERATIONAL` traffic, `4x` speed, `PUSHSTART`, `TAXI RWY 16`, `ARRIVE 16`, `LAND 16`, radar movement, strip updates, radio readbacks, 0 page/HTTP errors) with screenshot `YMML_stage2.png`. Note: host DNS resolution to `gateway.x-plane.com` was offline (`ENOTFOUND`) during the final Playwright run, so Gateway payloads were served via Playwright route interception in that run (live Gateway retrieval for all 7 airports was previously verified in Stage 1).
