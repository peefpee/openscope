# Ground/Tower UI Architecture (Stage 2.6)

- **Shared Gameplay Shell**: `GroundSimulator` mounts into Approach Mode's `#radar-workspace` (`#canvases`, `#log`, `#frequency-panel`, `#sidebar`, `.footer`, `#command`, `.fast-forwards`, `.toggle-pause`, `.toggle-speech`, `#paused` Escape menu) rather than replacing it.
- **Frequency Panel**: `GroundFrequencyPanel.js` renders Ground, Tower, Clearance Delivery (when enabled), Departure, and ATIS into `#frequency-panel`, distinguishing `[PLAYER]` vs `[AI]` and updating dynamically with controller role and `SETACTIVE`.
- **Dynamic Runway Status**: Topbar (`[data-ground-active-runways]`) and `#frequency-panel` read directly from `GroundRunwayManager.getSummary()`.
- **Strips & Radar**: `GroundStripBoard` uses `.stripViewItem` / `.stripTitle` styling with arrival/departure/conflict accents; `GroundRadarCanvas` aligns background (`#141414`), labels (`#DDDDDD`), and highlights (`#80FFFF` / `#77FF66`) with Approach Mode.
