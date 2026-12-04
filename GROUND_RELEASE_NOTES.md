# Ground/Tower Mode Completion Overhaul — Release Notes

## Highlights
- **Operational Realism (Stage 2.2)**: Adjacent stand & MARS restrictions with oriented OBB envelopes, pushback trajectory protection, route-predictive conflict & deadlock management, CASA/ICAO wake turbulence separation (`WAKESTATUS`), intersection departures (`VIA <HP>`), runway backtracking (`BACKTRACK`), conditional clearances (`LUW ... BEHIND ...`), smart runway exit selection, and multiple active runway configurations (`SETACTIVE`).
- **AI & Traffic (Stage 2.3)**: Sequencing-policy AI Tower & conflict-aware AI Ground, airport-specific traffic profiles (`YMML`, `YMEN`, `YMMB`, `YSRI`, etc.), terminal stand preferences, schedule modes, and arrival turnaround.
- **QoL & Tools (Stage 2.4)**: Ground/Tower voice command adapter (`GroundVoiceAdapter`), enhanced Parking/Surface Editor with Undo/Redo & dependency editing, Weather/ATIS (`ATIS`/`SETATIS`), optional Clearance Delivery (`CLR`), helicopter & military types, and Session Stats (`STATS`).
- **Independence**: Ground/Tower Mode remains completely standalone and independent of Approach Mode.
