# Ground Traffic Profiles & Scheduling

`GroundTrafficProfiles.js` and `GroundTrafficGenerator.js` drive airport-specific traffic generation and turnaround.

- **Airport Profiles**: `YMML`, `YSSY`, `YBBN`, `YMEN`, `YMMB`, `YSBK`, `YSRI`, `YMAV`, `YBCS`, `KJFK`, plus `DEFAULT` fallback and `USER_OVERRIDE` support.
- **Schedule Modes**: `CONTINUOUS`, `SCHEDULED`, `ARRIVAL_HEAVY`, `DEPARTURE_HEAVY`, `BALANCED`, `PEAK_HOUR`.
- **Turnaround**: Arrivals reaching `ARRIVAL_COMPLETE` at a stand can turn around into departures after `turnaroundTimeSec` while maintaining stand occupancy and unique callsigns.
