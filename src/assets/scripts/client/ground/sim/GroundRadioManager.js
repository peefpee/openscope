import sharedSpeechEngine, { createRandomPilotVoice } from '../../audio/SharedSpeechEngine';

const NATO_PHONETIC = Object.freeze({
    A: 'Alpha',
    B: 'Bravo',
    C: 'Charlie',
    D: 'Delta',
    E: 'Echo',
    F: 'Foxtrot',
    G: 'Golf',
    H: 'Hotel',
    I: 'India',
    J: 'Juliet',
    K: 'Kilo',
    L: 'Lima',
    M: 'Mike',
    N: 'November',
    O: 'Oscar',
    P: 'Papa',
    Q: 'Quebec',
    R: 'Romeo',
    S: 'Sierra',
    T: 'Tango',
    U: 'Uniform',
    V: 'Victor',
    W: 'Whiskey',
    X: 'X-ray',
    Y: 'Yankee',
    Z: 'Zulu',
    0: 'Zero',
    1: 'One',
    2: 'Two',
    3: 'Three',
    4: 'Four',
    5: 'Five',
    6: 'Six',
    7: 'Seven',
    8: 'Eight',
    9: 'Niner'
});

const AIRLINE_TELEPHONY = Object.freeze({
    QFA: 'Qantas',
    JST: 'Jetstar',
    VOZ: 'Velocity',
    RXA: 'Rex',
    ANZ: 'New Zealand',
    SIA: 'Singapore',
    UAE: 'Emirates',
    AAL: 'American',
    DAL: 'Delta',
    UAL: 'United',
    BAW: 'Speedbird',
    CPA: 'Cathay',
    QLK: 'QLink',
    FDX: 'FedEx',
    UPS: 'UPS',
    ASY: 'Aussie',
    RAAF: 'RAAF',
    RCH: 'Reach'
});

function spellToken(token) {
    return String(token || '')
        .toUpperCase()
        .split('')
        .filter((ch) => ch !== '-')
        .map((ch) => NATO_PHONETIC[ch] || ch)
        .join(' ');
}

export function speakTaxiway(id) {
    return spellToken(id);
}

export function speakBay(bay) {
    const raw = String(bay || '').trim().toUpperCase();
    if (!raw) return '';
    return raw
        .split(/[\s_-]+/)
        .filter(Boolean)
        .map((part) => {
            if (/^[A-Z]{4,}$/.test(part)) {
                return part.charAt(0) + part.slice(1).toLowerCase();
            }
            return spellToken(part);
        })
        .join(' ');
}

export function speakFrequency(freq) {
    return String(freq || '')
        .split('')
        .map((ch) => (ch === '.' ? 'decimal' : (NATO_PHONETIC[ch] || ch)))
        .join(' ');
}

export function speakSquawk(sq) {
    return spellToken(sq);
}

export function pronounceCallsign(callsign) {
    const raw = String(callsign || '').trim().toUpperCase();
    if (!raw) return '';

    const airlineMatch = raw.match(/^([A-Z]{3,4})([A-Z0-9]+)$/);
    if (airlineMatch && AIRLINE_TELEPHONY[airlineMatch[1]]) {
        return `${AIRLINE_TELEPHONY[airlineMatch[1]]} ${spellToken(airlineMatch[2])}`;
    }

    if (/^[A-Z]{1,2}-[A-Z0-9]{2,5}$/.test(raw) || /^[NV][A-Z0-9]{2,5}$/.test(raw)) {
        return spellToken(raw);
    }

    return spellToken(raw);
}

export function speakCallsign(callsign) {
    const raw = String(callsign || '').trim().toUpperCase();
    if (!raw) return '';

    // Airline callsign: e.g. QFA401 -> Qantas Four Zero One
    const airlineMatch = raw.match(/^([A-Z]{3,4})([A-Z0-9]+)$/);
    if (airlineMatch && AIRLINE_TELEPHONY[airlineMatch[1]]) {
        return `${AIRLINE_TELEPHONY[airlineMatch[1]]} ${spellToken(airlineMatch[2])}`;
    }

    return raw;
}

export function speakRunway(rwy) {
    return String(rwy || '')
        .toUpperCase()
        .split('')
        .map((c) => {
            if (c === 'L') return 'Left';
            if (c === 'R') return 'Right';
            if (c === 'C') return 'Center';
            return NATO_PHONETIC[c] || c;
        })
        .join(' ');
}

export default class GroundRadioManager {
    constructor(options = {}) {
        this.icao = String(options.icao || '').toUpperCase();
        this.airportName = options.airportName || this.icao;
        this.phraseology = options.phraseology || (/^Y/.test(this.icao) ? 'AU' : 'INTL');
        this.speechEngine = options.speechEngine || sharedSpeechEngine;
        if (options.speechEnabled !== undefined) {
            this.speechEnabled = Boolean(options.speechEnabled);
        } else {
            this.speechEnabled = null; // Defer to sharedSpeechEngine.isEnabled()
        }
        this.controllerRole = options.controllerRole || 'COMBINED';
        this.monitorBackgroundAi = Boolean(options.monitorBackgroundAi);
        this.queue = [];
        this.history = [];
        this.maxHistory = options.maxHistory || 80;
        this._seq = 1;
        this._cooldownSec = 0;
        this._pilotVoices = new Map();
        this._paused = false;
        this.onMessage = typeof options.onMessage === 'function' ? options.onMessage : () => {};
    }

    setControllerRole(role) {
        if (['COMBINED', 'GROUND_ONLY', 'TOWER_ONLY'].includes(role) && role !== this.controllerRole) {
            this.controllerRole = role;
            if (this.speechEngine && typeof this.speechEngine.cancelAll === 'function') {
                this.speechEngine.cancelAll();
            }
        }
        return this.controllerRole;
    }

    setMonitorBackgroundAi(monitor) {
        this.monitorBackgroundAi = Boolean(monitor);
    }

    setPaused(paused) {
        this._paused = Boolean(paused);
        if (this.speechEngine && typeof this.speechEngine.setSuspended === 'function') {
            this.speechEngine.setSuspended(this._paused);
        }
    }

    getVoiceForAircraft(callsign) {
        const key = String(callsign || '').toUpperCase();
        if (!this._pilotVoices.has(key)) {
            this._pilotVoices.set(key, createRandomPilotVoice());
        }
        return this._pilotVoices.get(key);
    }

    shouldSpeak(msg) {
        if (!msg || this._paused) return false;
        if (this.speechEnabled === false) return false;
        if (this.speechEnabled === null && this.speechEngine && !this.speechEngine.isEnabled()) {
            return false;
        }
        if (msg.sender === 'COORD' || msg.facility === 'COORD') {
            return false; // Direct coordination messages are not spoken on pilot radio
        }
        if (this.monitorBackgroundAi || this.controllerRole === 'COMBINED') {
            return true;
        }
        const fac = msg.facility || 'GND';
        if (this.controllerRole === 'GROUND_ONLY') {
            return fac === 'GND' || fac === 'CLR';
        }
        if (this.controllerRole === 'TOWER_ONLY') {
            return fac === 'TWR';
        }
        return true;
    }

    transmit({
        callsign,
        sender = 'PILOT',
        facility = 'GND',
        frequency = null,
        text,
        spokenText = null,
        priority = 0,
        simTimeSec = 0
    }) {
        const msg = {
            id: `rad_${this._seq}`,
            simTimeSec,
            sender,
            facility,
            frequency,
            callsign,
            text,
            spokenText: spokenText || text,
            priority
        };
        this._seq += 1;
        this.queue.push(msg);
        this.queue.sort((a, b) => b.priority - a.priority || a.simTimeSec - b.simTimeSec);

        if (this.queue.length === 1 && this._cooldownSec <= 0) {
            this._flushNext();
        }

        return msg;
    }

    step(dtSec) {
        if (this._paused) return;
        if (this._cooldownSec > 0) {
            this._cooldownSec = Math.max(0, this._cooldownSec - dtSec);
        }
        if (this._cooldownSec <= 0 && this.queue.length > 0) {
            this._flushNext();
        }
    }

    _flushNext() {
        const next = this.queue.shift();
        if (!next) return;
        this.history.push(next);
        if (this.history.length > this.maxHistory) {
            this.history.shift();
        }
        this._cooldownSec = 1.8;
        this.onMessage(next);

        if (this.shouldSpeak(next) && this.speechEngine && typeof this.speechEngine.speakText === 'function') {
            const voice = this.getVoiceForAircraft(next.callsign);
            // If explicit speechEnabled=true was passed to GroundRadioManager, temporarily ensure engine allows it
            if (this.speechEnabled === true && !this.speechEngine.isEnabled()) {
                this.speechEngine.enabled = true;
            }
            this.speechEngine.speakText(next.spokenText || next.text, voice, { skipRadioTransform: true });
        }
    }

    clear() {
        this.queue = [];
        this._cooldownSec = 0;
        if (this.speechEngine && typeof this.speechEngine.reset === 'function') {
            this.speechEngine.reset();
        }
    }

    destroy() {
        this.clear();
        this._pilotVoices.clear();
    }

    formatPilotCall(eventType, ac, extra = {}) {
        const cs = pronounceCallsign(ac.callsign);
        const facility = ac.currentController === 'TWR' ? `${this.airportName} Tower` : `${this.airportName} Ground`;
        const bay = ac.parkingBayIdentifier ? `bay ${speakBay(ac.parkingBayIdentifier)}` : 'parking';

        switch (eventType) {
            case 'REQUEST_CLEARANCE':
                return `${this.airportName} Delivery, ${cs}, ${bay}, request clearance to ${ac.destinationIcao || 'destination'}.`;
            case 'REQUEST_STARTUP':
                return `${facility}, ${cs}, ${bay}, request startup.`;
            case 'REQUEST_PUSHSTART':
                return `${facility}, ${cs}, ${bay}, request push and start.`;
            case 'READY_FOR_TAXI':
                return `${cs}, ready for taxi.`;
            case 'HOLDING_SHORT_RUNWAY':
                return `${cs}, holding short runway ${speakRunway(extra.runway)}.`;
            case 'HOLDING_SHORT':
                return `${cs}, holding short ${speakTaxiway(extra.point)}.`;
            case 'READY_FOR_DEPARTURE':
                return `${facility}, ${cs}, holding point ${ac.holdingPoint ? speakTaxiway(ac.holdingPoint) : ''}, ready for departure runway ${speakRunway(ac.assignedRunway)}.`;
            case 'LINED_UP':
                return `${cs}, lined up runway ${speakRunway(ac.assignedRunway)}.`;
            case 'ESTABLISHED_FINAL':
                return `${facility}, ${cs}, established final runway ${speakRunway(ac.assignedRunway)}.`;
            case 'TOUCHDOWN':
                return `${cs}, touching down runway ${speakRunway(ac.assignedRunway)}.`;
            case 'RUNWAY_VACATED':
                return `${cs}, runway ${speakRunway(extra.runway || ac.assignedRunway)} vacated.`;
            case 'GO_AROUND':
                return `${cs}, going around${extra.reason ? `, ${extra.reason}` : ''}.`;
            case 'ARRIVAL_COMPLETE':
                return `${cs}, parked at ${ac.parkingBayIdentifier ? speakBay(ac.parkingBayIdentifier) : 'stand'}, shutting down.`;
            case 'UNABLE_VACATE':
                return `${cs}, unable ${extra.requested ? speakTaxiway(extra.requested) : 'exit'}, ${extra.reason || 'too fast'}${extra.alternative ? `, vacating via ${speakTaxiway(extra.alternative)}` : ''}.`;
            default:
                return `${cs}, ${eventType.toLowerCase().replace(/_/g, ' ')}.`;
        }
    }
}
