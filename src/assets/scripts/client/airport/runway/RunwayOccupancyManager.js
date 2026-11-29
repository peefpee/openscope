import { distance2d } from '../../math/distance';

/**
 * Physical runway occupancy states.
 *
 * @property RUNWAY_OCCUPANCY_STATE
 * @type {Object}
 * @final
 */
export const RUNWAY_OCCUPANCY_STATE = {
    AVAILABLE: 'AVAILABLE',
    RESERVED: 'RESERVED',
    LINING_UP: 'LINING_UP',
    HOLDING_ON_RUNWAY: 'HOLDING_ON_RUNWAY',
    TAKING_OFF: 'TAKING_OFF',
    LANDING: 'LANDING',
    ROLLING_OUT: 'ROLLING_OUT',
    VACATING: 'VACATING',
    BLOCKED: 'BLOCKED'
};

const ACTIVE_OCCUPANCY_STATES = new Set([
    RUNWAY_OCCUPANCY_STATE.LINING_UP,
    RUNWAY_OCCUPANCY_STATE.HOLDING_ON_RUNWAY,
    RUNWAY_OCCUPANCY_STATE.TAKING_OFF,
    RUNWAY_OCCUPANCY_STATE.LANDING,
    RUNWAY_OCCUPANCY_STATE.ROLLING_OUT,
    RUNWAY_OCCUPANCY_STATE.VACATING,
    RUNWAY_OCCUPANCY_STATE.BLOCKED
]);

/**
 * Normalize a runway pair (e.g. '06' and '24', or '16R' and '34L') into a single
 * canonical physical runway key so reciprocal directions share the same resource.
 *
 * @function getPhysicalRunwayKey
 * @param {RunwayModel|string} runwayOrName
 * @param {string} [oppositeName='']
 * @return {string}
 */
export function getPhysicalRunwayKey(runwayOrName, oppositeName = '') {
    if (!runwayOrName) {
        return '';
    }
    if (typeof runwayOrName === 'object') {
        const a = String(runwayOrName.name || '').toUpperCase();
        const b = String(runwayOrName.oppositeName || '').toUpperCase();
        if (b) {
            return [a, b].sort().join('/');
        }
        return a;
    }
    const a = String(runwayOrName).toUpperCase();
    const b = String(oppositeName || '').toUpperCase();
    return b ? [a, b].sort().join('/') : a;
}

/**
 * Central airport-specific physical runway occupancy and conflict manager.
 *
 * @class RunwayOccupancyManager
 */
class RunwayOccupancyManager {
    constructor() {
        this.reset();
    }

    /**
     * Reset all runway occupancy state across all airports.
     *
     * @method reset
     */
    reset() {
        /**
         * Map of `${icao}:${physicalKey}` -> { state, aircraftId, callsign, runwayName, updatedAt }
         * @type {Map<string, object>}
         */
        this._occupancy = new Map();
    }

    /**
     * Clear all occupancy records for a specific airport.
     *
     * @method resetAirport
     * @param {string} icao
     */
    resetAirport(icao) {
        if (!icao) {
            return;
        }
        const prefix = `${String(icao).toLowerCase()}:`;
        for (const key of this._occupancy.keys()) {
            if (key.startsWith(prefix)) {
                this._occupancy.delete(key);
            }
        }
    }

    _makeKey(airportIcao, runway) {
        const icao = String(airportIcao || '').toLowerCase();
        const phys = getPhysicalRunwayKey(runway);
        return `${icao}:${phys}`;
    }

    /**
     * Get the current occupancy record for a physical runway.
     *
     * @method getOccupancy
     * @param {string} airportIcao
     * @param {RunwayModel|string} runway
     * @return {object}
     */
    getOccupancy(airportIcao, runway) {
        const key = this._makeKey(airportIcao, runway);
        return this._occupancy.get(key) || {
            state: RUNWAY_OCCUPANCY_STATE.AVAILABLE,
            aircraftId: null,
            callsign: null,
            runwayName: typeof runway === 'object' ? runway.name : String(runway || '')
        };
    }

    /**
     * Set occupancy state for a physical runway (shared across reciprocal directions).
     *
     * @method setOccupancy
     * @param {string} airportIcao
     * @param {RunwayModel|string} runway
     * @param {string} state
     * @param {AircraftModel|null} [aircraft=null]
     */
    setOccupancy(airportIcao, runway, state, aircraft = null) {
        const key = this._makeKey(airportIcao, runway);
        if (!key || state === RUNWAY_OCCUPANCY_STATE.AVAILABLE) {
            this._occupancy.delete(key);
            return;
        }

        this._occupancy.set(key, {
            state,
            aircraftId: aircraft ? aircraft.id : null,
            callsign: aircraft ? aircraft.callsign : null,
            runwayName: typeof runway === 'object' ? runway.name : String(runway || '')
        });
    }

    /**
     * Release any runway occupied by the given aircraft.
     *
     * @method releaseAircraft
     * @param {string} airportIcao
     * @param {string} aircraftId
     */
    releaseAircraft(airportIcao, aircraftId) {
        if (!aircraftId) {
            return;
        }
        const prefix = airportIcao ? `${String(airportIcao).toLowerCase()}:` : '';
        for (const [key, entry] of this._occupancy.entries()) {
            if ((!prefix || key.startsWith(prefix)) && entry.aircraftId === aircraftId) {
                this._occupancy.delete(key);
            }
        }
    }

    /**
     * Check if a physical runway (or an intersecting runway at the same airport)
     * is currently occupied by another aircraft.
     *
     * @method findBlockingOccupancy
     * @param {AirportModel} airport
     * @param {RunwayModel} runway
     * @param {AircraftModel|null} [forAircraft=null]
     * @return {object|null}
     */
    findBlockingOccupancy(airport, runway, forAircraft = null) {
        if (!airport || !runway) {
            return null;
        }
        const icao = airport.icao.toLowerCase();
        const physKey = getPhysicalRunwayKey(runway);
        const direct = this._occupancy.get(`${icao}:${physKey}`);
        if (direct && ACTIVE_OCCUPANCY_STATES.has(direct.state) &&
            (!forAircraft || direct.aircraftId !== forAircraft.id)) {
            return direct;
        }

        // Check intersecting runways at the same airport
        if (typeof airport.getRunwayRelationshipForRunwayNames === 'function' && Array.isArray(airport.runways)) {
            for (let i = 0; i < airport.runways.length; i += 1) {
                const pair = airport.runways[i];
                const candidate = Array.isArray(pair) ? pair[0] : pair;
                if (!candidate) {
                    continue;
                }
                const candidateKey = getPhysicalRunwayKey(candidate);
                if (candidateKey === physKey) {
                    continue;
                }
                const rel = airport.getRunwayRelationshipForRunwayNames(runway.name, candidate.name);
                if (!rel || !rel.intersecting) {
                    continue;
                }
                const occ = this._occupancy.get(`${icao}:${candidateKey}`);
                if (occ && ACTIVE_OCCUPANCY_STATES.has(occ.state) &&
                    (!forAircraft || occ.aircraftId !== forAircraft.id)) {
                    return occ;
                }
            }
        }

        return null;
    }

    /**
     * Evaluate whether a departure can be cleared for takeoff on `runway`.
     *
     * @method canClearForTakeoff
     * @param {AirportModel} airport
     * @param {RunwayModel} runway
     * @param {AircraftModel} aircraft
     * @param {Array<AircraftModel>} [traffic=[]]
     * @return {{ allowed: boolean, reason: string|null }}
     */
    canClearForTakeoff(airport, runway, aircraft, traffic = []) {
        const blocking = this.findBlockingOccupancy(airport, runway, aircraft);
        if (blocking) {
            return {
                allowed: false,
                reason: `runway ${runway.name} occupied by ${blocking.callsign || 'traffic'}`
            };
        }

        // Check arriving aircraft on short final for the same, opposite, or intersecting runway
        for (let i = 0; i < traffic.length; i += 1) {
            const other = traffic[i];
            if (!other || other === aircraft || !other.isArrival() || other.isOnGround()) {
                continue;
            }
            if (other.operationalAirportIcao && airport && other.operationalAirportIcao !== airport.icao.toLowerCase()) {
                continue;
            }
            const arrRwy = other.fms && other.fms.arrivalRunwayModel;
            if (!arrRwy) {
                continue;
            }
            const sameOrOpp = getPhysicalRunwayKey(arrRwy) === getPhysicalRunwayKey(runway);
            const rel = airport && typeof airport.getRunwayRelationshipForRunwayNames === 'function' ?
                airport.getRunwayRelationshipForRunwayNames(runway.name, arrRwy.name) :
                null;
            const intersecting = Boolean(rel && rel.intersecting);
            if (!sameOrOpp && !intersecting) {
                continue;
            }

            const distKm = arrRwy.positionModel && other.relativePosition ?
                distance2d(other.relativePosition, arrRwy.positionModel.relativePosition) :
                Infinity;
            const distNm = distKm / 1.852;
            if (distNm <= 4 || (other.landingClearance && distNm <= 5)) {
                return {
                    allowed: false,
                    reason: `arrival ${other.callsign} on short final for runway ${arrRwy.name}`
                };
            }
        }

        return { allowed: true, reason: null };
    }

    /**
     * Evaluate whether an arrival can be cleared to land on `runway`.
     * Implements conservative anticipated-separation approximation:
     * - Blocks if runway is actively occupied by rollout/landing/holding/takeoff unless anticipated separation applies.
     * - Blocks opposite-direction arrivals on short final.
     *
     * @method canClearToLand
     * @param {AirportModel} airport
     * @param {RunwayModel} runway
     * @param {AircraftModel} aircraft
     * @param {Array<AircraftModel>} [traffic=[]]
     * @return {{ allowed: boolean, reason: string|null, anticipated: boolean }}
     */
    canClearToLand(airport, runway, aircraft, traffic = []) {
        const blocking = this.findBlockingOccupancy(airport, runway, aircraft);
        const distKm = runway.positionModel && aircraft.relativePosition ?
            distance2d(aircraft.relativePosition, runway.positionModel.relativePosition) :
            0;
        const distNm = distKm / 1.852;

        if (blocking) {
            // Australian anticipated separation approximation:
            // If arrival is > 3 NM out and the occupying aircraft is already taking off, allow with anticipated separation.
            if (blocking.state === RUNWAY_OCCUPANCY_STATE.TAKING_OFF && distNm > 3) {
                return { allowed: true, reason: null, anticipated: true };
            }
            return {
                allowed: false,
                reason: `runway ${runway.name} occupied by ${blocking.callsign || 'traffic'}`,
                anticipated: false
            };
        }

        // Check opposite-direction arrivals
        for (let i = 0; i < traffic.length; i += 1) {
            const other = traffic[i];
            if (!other || other === aircraft || !other.isArrival() || other.isOnGround()) {
                continue;
            }
            const arrRwy = other.fms && other.fms.arrivalRunwayModel;
            if (arrRwy && arrRwy.name === runway.oppositeName && other.landingClearance) {
                return {
                    allowed: false,
                    reason: `opposite-direction arrival ${other.callsign} cleared to land runway ${arrRwy.name}`,
                    anticipated: false
                };
            }
        }

        return { allowed: true, reason: null, anticipated: false };
    }

    /**
     * Build a structured status snapshot for an airport's runways (used by Runway Operations Panel).
     *
     * @method getAirportRunwaySummary
     * @param {AirportModel} airport
     * @param {Array<AircraftModel>} [traffic=[]]
     * @return {Array<object>}
     */
    getAirportRunwaySummary(airport, traffic = []) {
        if (!airport || !Array.isArray(airport.runways)) {
            return [];
        }

        const icao = airport.icao.toLowerCase();
        const airportTraffic = traffic.filter((ac) => ac && ac.operationalAirportIcao === icao);
        const seen = new Set();
        const rows = [];

        for (let i = 0; i < airport.runways.length; i += 1) {
            const pair = airport.runways[i];
            const primary = Array.isArray(pair) ? pair[0] : pair;
            if (!primary) {
                continue;
            }
            const physKey = getPhysicalRunwayKey(primary);
            if (seen.has(physKey)) {
                continue;
            }
            seen.add(physKey);

            const occ = this.getOccupancy(icao, primary);
            const holdingShort = airportTraffic.filter((ac) => ac.isDeparture() &&
                ac.groundState === 'HOLDING_SHORT' &&
                ac.fms && ac.fms.departureRunwayModel &&
                getPhysicalRunwayKey(ac.fms.departureRunwayModel) === physKey);
            const linedUp = airportTraffic.filter((ac) => ac.isDeparture() &&
                (ac.groundState === 'LINING_UP' || ac.groundState === 'LINED_UP') &&
                ac.fms && ac.fms.departureRunwayModel &&
                getPhysicalRunwayKey(ac.fms.departureRunwayModel) === physKey);
            const clearedTakeoff = airportTraffic.filter((ac) => ac.isDeparture() &&
                ac.groundState === 'TAKEOFF_ROLL' &&
                ac.fms && ac.fms.departureRunwayModel &&
                getPhysicalRunwayKey(ac.fms.departureRunwayModel) === physKey);
            const onFinal = airportTraffic.filter((ac) => ac.isArrival() && !ac.isOnGround() &&
                ac.fms && ac.fms.arrivalRunwayModel &&
                getPhysicalRunwayKey(ac.fms.arrivalRunwayModel) === physKey);
            const clearedToLand = onFinal.filter((ac) => Boolean(ac.landingClearance));
            const rollingOut = airportTraffic.filter((ac) => ac.isArrival() &&
                (ac.groundState === 'ROLLOUT' || ac.groundState === 'VACATING') &&
                ac.fms && ac.fms.arrivalRunwayModel &&
                getPhysicalRunwayKey(ac.fms.arrivalRunwayModel) === physKey);
            const awaitingGround = airportTraffic.filter((ac) => ac.isArrival() &&
                ac.groundState === 'VACATED' &&
                ac.fms && ac.fms.arrivalRunwayModel &&
                getPhysicalRunwayKey(ac.fms.arrivalRunwayModel) === physKey);

            rows.push({
                physicalKey: physKey,
                activeRunwayName: primary.name,
                occupancy: occ,
                holdingShort,
                linedUp,
                clearedTakeoff,
                onFinal,
                clearedToLand,
                rollingOut,
                awaitingGround
            });
        }

        return rows;
    }
}

export default new RunwayOccupancyManager();
