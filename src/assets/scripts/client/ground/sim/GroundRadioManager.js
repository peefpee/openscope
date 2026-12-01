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
    9: 'Nine'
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
    QLK: 'QLink'
});

export function speakTaxiway(id) {
    return String(id || '')
        .toUpperCase()
        .split('')
        .map((ch) => NATO_PHONETIC[ch] || ch)
        .join(' ');
}

export function speakCallsign(callsign) {
    const raw = String(callsign || '').toUpperCase();
    const match = raw.match(/^([A-Z]{3})([A-Z0-9]+)$/);
    if (match && AIRLINE_TELEPHONY[match[1]]) {
        const digits = match[2].split('').map((c) => NATO_PHONETIC[c] || c).join(' ');
        return `${AIRLINE_TELEPHONY[match[1]]} ${digits}`;
    }

    return raw.split('').map((c) => NATO_PHONETIC[c] || c).join(' ');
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
        this.speechEnabled = Boolean(options.speechEnabled);
        this.queue = [];
        this.history = [];
        this.maxHistory = options.maxHistory || 80;
        this._seq = 1;
        this._cooldownSec = 0;
        this.onMessage = typeof options.onMessage === 'function' ? options.onMessage : () => {};
    }

    transmit({ callsign, sender = 'PILOT', text, priority = 0, simTimeSec = 0 }) {
        const msg = {
            id: `rad_${this._seq}`,
            simTimeSec,
            sender,
            callsign,
            text,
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

        if (this.speechEnabled && typeof window !== 'undefined' && window.speechSynthesis &&
            typeof window.SpeechSynthesisUtterance === 'function') {
            try {
                const utt = new window.SpeechSynthesisUtterance(next.text);
                utt.rate = 1.08;
                window.speechSynthesis.speak(utt);
            } catch (e) {
                // Speech output is optional; text readbacks remain unaffected.
            }
        }
    }

    formatPilotCall(eventType, ac, extra = {}) {
        const cs = speakCallsign(ac.callsign);
        const facility = ac.currentController === 'TWR' ? `${this.airportName} Tower` : `${this.airportName} Ground`;
        const bay = ac.parkingBayIdentifier ? `bay ${ac.parkingBayIdentifier}` : 'parking';

        switch (eventType) {
            case 'REQUEST_STARTUP':
                return `${facility}, ${cs}, ${bay}, request startup.`;
            case 'REQUEST_PUSHBACK':
                return `${facility}, ${cs}, ${bay}, request pushback.`;
            case 'REQUEST_PUSHSTART':
                return `${facility}, ${cs}, ${bay}, request pushback and startup.`;
            case 'READY_FOR_TAXI':
                return `${cs}, ready for taxi.`;
            case 'HOLDING_SHORT_RUNWAY':
                return `${cs}, holding short runway ${speakRunway(extra.runway)}.`;
            case 'HOLDING_SHORT':
                return `${cs}, holding short ${extra.point}.`;
            case 'READY_FOR_DEPARTURE':
                return `${facility}, ${cs}, holding point ${ac.holdingPoint || ''}, ready for departure runway ${speakRunway(ac.assignedRunway)}.`;
            case 'ESTABLISHED_FINAL':
                return `${facility}, ${cs}, established final runway ${speakRunway(ac.assignedRunway)}.`;
            case 'RUNWAY_VACATED':
                return `${cs}, runway ${speakRunway(extra.runway || ac.assignedRunway)} vacated.`;
            case 'GO_AROUND':
                return `${cs}, going around${extra.reason ? ` (${extra.reason})` : ''}.`;
            case 'ARRIVAL_COMPLETE':
                return `${cs}, parked at ${ac.parkingBayIdentifier || 'stand'}, shutting down.`;
            default:
                return `${cs}, ${eventType.toLowerCase().replace(/_/g, ' ')}.`;
        }
    }
}
