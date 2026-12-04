# Ground/Tower Audio Architecture (Stage 2.6)

- **Shared Engine**: `src/assets/scripts/client/audio/SharedSpeechEngine.js` provides a unified browser `speechSynthesis` queue used by both Approach Mode (`src/assets/scripts/client/speech.js`) and Ground/Tower Mode (`src/assets/scripts/client/ground/sim/GroundRadioManager.js`).
- **Settings**: Respects `window.sessionBridge.settings` (`enabled`, `volume`, `rate`, `voiceURI`), `localStorage`, and `en-AU` fallback voice selection (`selectSpeechVoice()`).
- **Queue & Lifecycle**: Single-utterance pumping, 15s Chromium watchdog timer, 4s duplicate suppression, queue capping (`maxQueueSize = 6`) for 2x/4x speed, and immediate `cancelAll()` on pause, speech toggle off, role/frequency change, speed change, and session exit.
- **Pronunciation**: `GroundRadioManager` separates compact log text (`speakCallsign()`) from phonetic TTS (`pronounceCallsign()` for airlines and registrations like `VH-ABC`, plus `speakRunway()`, `speakTaxiway()`, `speakBay()`, `speakFrequency()`, `speakSquawk()`).
- **Controller Role Filtering**: `GROUND_ONLY` speaks `GND`/`CLR`; `TOWER_ONLY` speaks `TWR`; `COMBINED` speaks both; `COORD` messages remain text-only unless `monitorBackgroundAi` is enabled.
