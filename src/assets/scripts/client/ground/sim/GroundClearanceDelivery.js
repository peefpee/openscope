export default class GroundClearanceDelivery {
    constructor(options = {}) {
        this.enabled = Boolean(options.enabled);
        this.aiControlled = Boolean(options.aiControlled);
        this._nextSquawk = 3101;
        this.departureFrequency = options.departureFrequency || '124.400';
        this.defaultInitialAltFt = Number(options.defaultInitialAltFt || 5000);
    }

    setEnabled(enabled) {
        this.enabled = Boolean(enabled);
        return this.enabled;
    }

    setAiControlled(ai) {
        this.aiControlled = Boolean(ai);
        return this.aiControlled;
    }

    allocateSquawk() {
        let code = String(this._nextSquawk).padStart(4, '0');
        // Keep octal digits 0-7
        while (/[89]/.test(code)) {
            this._nextSquawk += 1;
            code = String(this._nextSquawk).padStart(4, '0');
        }
        this._nextSquawk += 1;
        if (this._nextSquawk > 7700) this._nextSquawk = 3101;
        return code;
    }

    requiresClearance(aircraft) {
        if (!this.enabled || !aircraft) return false;
        if (aircraft.operationalPhase !== 'DEPARTURE') return false;
        if (aircraft.operationCategory === 'GA' && aircraft.performance && aircraft.performance.category === 'LIGHT') {
            return false; // VFR light GA does not require IFR clearance delivery
        }
        return aircraft.ifrClearanceStatus !== 'CLEARED';
    }

    issueClearance(aircraft, params = {}) {
        if (!aircraft) return { ok: false, error: 'Aircraft is required.' };
        const destination = params.destination || aircraft.destinationIcao || 'YSSY';
        const runway = params.runway || aircraft.assignedRunway || null;
        const sid = params.sid || aircraft.assignedSid || (runway ? `RWY${runway}V` : 'RADAR');
        const initialAltitudeFt = Number(params.altitudeFt || aircraft.clearedFlightLevel || this.defaultInitialAltFt);
        const squawk = params.squawk || aircraft.squawk || this.allocateSquawk();
        const depFreq = params.frequency || this.departureFrequency;

        aircraft.destinationIcao = destination;
        if (runway) aircraft.assignedRunway = runway;
        aircraft.assignedSid = sid;
        aircraft.clearedFlightLevel = initialAltitudeFt;
        aircraft.squawk = squawk;
        aircraft.assignedFrequency = depFreq;
        aircraft.ifrClearanceStatus = 'CLEARED';

        return {
            ok: true,
            clearance: {
                callsign: aircraft.callsign,
                destination,
                runway,
                sid,
                initialAltitudeFt,
                depFreq,
                squawk
            }
        };
    }

    step(session) {
        if (!this.enabled || !this.aiControlled || !session) return;
        session.getAircraft().forEach((ac) => {
            if (this.requiresClearance(ac)) {
                session.execute(`${ac.callsign} CLR`, { actor: 'AUTO_CLR' });
            }
        });
    }
}
