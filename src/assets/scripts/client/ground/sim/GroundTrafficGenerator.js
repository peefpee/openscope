import {
    GROUND_OPERATIONAL_STATE as S,
    MOVEMENT_STATE,
    OPERATIONAL_PHASE
} from '../GroundAircraftModel';
import {
    AIRCRAFT_CATEGORY,
    KM_PER_NM,
    getAircraftPerformance,
    normalizeHeading
} from './GroundAircraftPerformance';

const CALLSIGN_POOL = [
    'QFA401', 'JST502', 'VOZ814', 'QFA422', 'JST518', 'VOZ831',
    'QLK104', 'RXA215', 'SIA237', 'ANZ104', 'UAE415', 'CPA101',
    'QFA732', 'JST604', 'VOZ905', 'QLK220', 'QFA512', 'VOZ412'
];

const TYPES_BY_CATEGORY = Object.freeze({
    [AIRCRAFT_CATEGORY.HEAVY]: ['B789', 'A333', 'B77W', 'A359'],
    [AIRCRAFT_CATEGORY.MEDIUM]: ['B738', 'A320', 'A321', 'B38M'],
    [AIRCRAFT_CATEGORY.REGIONAL]: ['DH8D', 'SF34', 'AT76'],
    [AIRCRAFT_CATEGORY.BIZJET]: ['C56X', 'CL60', 'GLF5'],
    [AIRCRAFT_CATEGORY.LIGHT]: ['C172', 'PA28', 'SR22']
});

export default class GroundTrafficGenerator {
    constructor(options = {}) {
        this.mode = options.mode === 'SANDBOX' ? 'SANDBOX' : 'OPERATIONAL';
        this.departuresEnabled = options.departuresEnabled !== false;
        this.arrivalsEnabled = options.arrivalsEnabled !== false;
        this.departuresPerHour = Math.max(0, Number(options.departuresPerHour ?? 12));
        this.arrivalsPerHour = Math.max(0, Number(options.arrivalsPerHour ?? 10));
        this.maxSimultaneous = Math.max(1, Number(options.maxSimultaneous ?? 18));
        this.initialParked = Math.max(0, Number(options.initialParked ?? 3));
        this.turnaroundTimeSec = Math.max(10, Number(options.turnaroundTimeSec ?? 120));
        this.arrivalFinalNm = Math.max(4, Math.min(12, Number(options.arrivalFinalNm ?? 6.5)));
        this.random = typeof options.random === 'function' ? options.random : Math.random;

        this._departureAccumSec = 0;
        this._arrivalAccumSec = 0;
        this._callsignSeq = 1;
        this._initialized = false;
    }

    _nextCallsign(existingCallsigns) {
        for (let i = 0; i < CALLSIGN_POOL.length; i += 1) {
            const idx = Math.floor(this.random() * CALLSIGN_POOL.length);
            const candidate = CALLSIGN_POOL[idx];
            if (!existingCallsigns.has(candidate)) return candidate;
        }
        while (true) {
            const candidate = `GEN${String(this._callsignSeq).padStart(3, '0')}`;
            this._callsignSeq += 1;
            if (!existingCallsigns.has(candidate)) return candidate;
        }
    }

    _pickAircraftType(maxRunwayMeters) {
        const categories = [];
        if (maxRunwayMeters >= 2200) categories.push(AIRCRAFT_CATEGORY.HEAVY);
        if (maxRunwayMeters >= 1400) categories.push(AIRCRAFT_CATEGORY.MEDIUM, AIRCRAFT_CATEGORY.MEDIUM);
        if (maxRunwayMeters >= 950) categories.push(AIRCRAFT_CATEGORY.REGIONAL, AIRCRAFT_CATEGORY.BIZJET);
        categories.push(AIRCRAFT_CATEGORY.LIGHT);

        const cat = categories[Math.floor(this.random() * categories.length)];
        const pool = TYPES_BY_CATEGORY[cat] || TYPES_BY_CATEGORY.MEDIUM;

        return pool[Math.floor(this.random() * pool.length)];
    }

    initialize(session) {
        if (this._initialized || this.mode === 'SANDBOX') return;
        this._initialized = true;
        if (!this.departuresEnabled) return;

        for (let i = 0; i < this.initialParked; i += 1) {
            if (session.getAircraft().length >= this.maxSimultaneous) break;
            this.spawnDeparture(session);
        }
    }

    step(session, dtSec) {
        if (this.mode === 'SANDBOX') return;
        if (!this._initialized) this.initialize(session);

        const activeCount = session.getAircraft().filter(
            (ac) => ac.groundOperationalState !== S.DEPARTURE_COMPLETE &&
                ac.groundOperationalState !== S.ARRIVAL_COMPLETE
        ).length;

        if (activeCount >= this.maxSimultaneous) return;

        if (this.departuresEnabled && this.departuresPerHour > 0) {
            this._departureAccumSec += dtSec;
            const interval = 3600 / this.departuresPerHour;
            if (this._departureAccumSec >= interval) {
                this._departureAccumSec -= interval;
                this.spawnDeparture(session);
            }
        }

        if (this.arrivalsEnabled && this.arrivalsPerHour > 0) {
            this._arrivalAccumSec += dtSec;
            const interval = 3600 / this.arrivalsPerHour;
            if (this._arrivalAccumSec >= interval) {
                this._arrivalAccumSec -= interval;
                this.spawnArrival(session);
            }
        }
    }

    spawnDeparture(session) {
        const runways = session.runwayManager ? session.runwayManager.getActiveDirections() : [];
        if (!runways.length || !session.parkingManager) return null;

        const rwyName = runways[Math.floor(this.random() * runways.length)];
        const corridor = session.graph.findRunwayCorridor(rwyName);
        const type = this._pickAircraftType(corridor ? corridor.lengthMeters : 2000);
        const perf = getAircraftPerformance(type);
        const stand = session.parkingManager.findAvailableStand(perf, {
            requireConnected: true,
            random: this.random
        });
        if (!stand) return null;

        const existing = new Set(session.getAircraft().map((a) => a.callsign));
        const callsign = this._nextCallsign(existing);

        return session.spawnOperationalDeparture({
            callsign,
            aircraftType: type,
            stand,
            assignedRunway: rwyName,
            destinationIcao: 'YSSY' === session.departureIcao ? 'YMML' : 'YSSY'
        });
    }

    spawnArrival(session, forcedRunway = null) {
        const runways = session.runwayManager ? session.runwayManager.getActiveDirections() : [];
        const rwyName = forcedRunway || (runways.length ? runways[Math.floor(this.random() * runways.length)] : null);
        if (!rwyName) return null;
        const corridor = session.graph.findRunwayCorridor(rwyName);
        if (!corridor) return null;
        const dir = corridor.directions.find((d) => d.name === rwyName) || corridor.directions[0];
        const type = this._pickAircraftType(corridor.lengthMeters);
        const perf = getAircraftPerformance(type);

        // Check final spacing (at least 2.5 NM from any existing arrival on same runway)
        const threshold = { x: dir.position[0], y: dir.position[1] };
        const inboundHeading = dir.bearing;
        const backBearingRad = (normalizeHeading(inboundHeading + 180) * Math.PI) / 180;
        const distKm = this.arrivalFinalNm * KM_PER_NM;
        const spawnPos = {
            x: threshold.x + Math.sin(backBearingRad) * distKm,
            y: threshold.y + Math.cos(backBearingRad) * distKm
        };

        const tooClose = session.getAircraft().some((ac) => {
            if (ac.operationalPhase !== OPERATIONAL_PHASE.ARRIVAL) return false;
            const d = Math.hypot(ac.localRadarCoordinates.x - spawnPos.x, ac.localRadarCoordinates.y - spawnPos.y);
            return d < 2.2 * KM_PER_NM;
        });
        if (tooClose) return null;

        const stand = session.parkingManager ?
            session.parkingManager.findAvailableStand(perf, { requireConnected: true, random: this.random }) :
            null;
        const existing = new Set(session.getAircraft().map((a) => a.callsign));
        const callsign = this._nextCallsign(existing);

        return session.spawnOperationalArrival({
            callsign,
            aircraftType: type,
            assignedRunway: rwyName,
            stand,
            localRadarCoordinates: spawnPos,
            heading: inboundHeading,
            groundSpeed: perf.approachKnots,
            altitudeFt: Math.round(this.arrivalFinalNm * 318),
            movementState: MOVEMENT_STATE.APPROACH
        });
    }
}
