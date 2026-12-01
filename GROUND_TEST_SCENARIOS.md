# Ground & Tower Stage 2 Test Scenarios

All 10 mandatory operational scenarios (A–J) are implemented and verified in [GroundStage2Scenarios.spec.js](file:///Users/lucius/downloads/openscope/test/ground/GroundStage2Scenarios.spec.js):

- **Scenario A**: Complete commercial departure lifecycle (`SPAWN` → `PUSHSTART FACE W` → `READY_TO_TAXI` → `TAXI RWY 34 VIA A B` → `HOLDING_AT_RUNWAY` → `LUW 34` → `LINED_UP` → `TO 34` → `AIRBORNE` → `DEPARTURE_COMPLETE`).
- **Scenario B**: Startup-only departure from open tie-down stand (`START` → `TAXI RWY 34 VIA A B` → `TO 34` → `AIRBORNE`).
- **Scenario C**: Runway crossing protection (`TAXI` across `RWY 09` stops at `HOLDING_SHORT`, `CROSS 09` clears crossing and consumes clearance upon exit).
- **Scenario D & E**: `GIVEWAY` yields to priority traffic; `FOLLOW` maintains spacing and does not inherit runway clearances.
- **Scenario F & G**: Complete arrival (`ARRIVE 34` → `LAND 34` → touchdown → landing roll → vacate → `TAXI BAY B1` → park & shut down → `ARRIVAL_COMPLETE`) and automatic go-around when landing clearance is withheld.
- **Scenario H & I**: Runway conflict protection and transactional rejection of invalid commands without mutating state.
- **Scenario J**: Seeded automatic traffic generation, `4x` time acceleration, pause/resume, controller delegation (`GROUND_ONLY`), and clean destruction.
