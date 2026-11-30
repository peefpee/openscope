import _uniqueId from 'lodash/uniqueId';
import { GROUND_AIRCRAFT_DEFAULTS } from './constants/groundAircraftConstants';

/**
 * @function normaliseCode
 * @param {*} value
 * @param {string|null} fallback
 * @returns {string|null}
 */
function normaliseCode(value, fallback = null) {
    if (value == null || String(value).trim() === '') return fallback;

    return String(value).trim().toUpperCase();
}

/**
 * @function finiteNumber
 * @param {*} value
 * @param {number} fallback
 * @returns {number}
 */
function finiteNumber(value, fallback) {
    const number = Number(value);

    return Number.isFinite(number) ? number : fallback;
}

/**
 * @function normaliseCoordinates
 * @param {*} value
 * @returns {{x: number, y: number}}
 */
function normaliseCoordinates(value) {
    const coordinates = value || GROUND_AIRCRAFT_DEFAULTS.localRadarCoordinates;

    return {
        x: finiteNumber(coordinates.x, GROUND_AIRCRAFT_DEFAULTS.localRadarCoordinates.x),
        y: finiteNumber(coordinates.y, GROUND_AIRCRAFT_DEFAULTS.localRadarCoordinates.y)
    };
}

/**
 * @class GroundAircraftModel
 * Dedicated extensible ground aircraft model serving as the single source of
 * truth for ground mode aircraft state.
 */
export default class GroundAircraftModel {
    constructor(options = {}) {
        const defaults = GROUND_AIRCRAFT_DEFAULTS;

        this.id = options.id || _uniqueId('ground_ac_');
        this.callsign = normaliseCode(options.callsign, defaults.callsign);
        this.aircraftType = normaliseCode(options.aircraftType, defaults.aircraftType);

        // Flight plan and routing
        this.departureIcao = normaliseCode(options.departureIcao, defaults.departureIcao);
        this.destinationIcao = normaliseCode(options.destinationIcao, defaults.destinationIcao);
        this.assignedRunway = normaliseCode(options.assignedRunway, defaults.assignedRunway);
        this.parkingBayIdentifier = normaliseCode(
            options.parkingBayIdentifier || options.bay || options.gate,
            defaults.parkingBayIdentifier
        );

        // Position and orientation
        this.latitude = finiteNumber(options.latitude, defaults.latitude);
        this.longitude = finiteNumber(options.longitude, defaults.longitude);
        this.localRadarCoordinates = normaliseCoordinates(options.localRadarCoordinates);
        this.heading = finiteNumber(options.heading, defaults.heading);

        // Dynamic simulation and status
        this.groundSpeed = finiteNumber(
            options.groundSpeed != null ? options.groundSpeed : options.speed,
            defaults.groundSpeed
        );
        this.groundOperationalState = normaliseCode(
            options.groundOperationalState || options.state,
            defaults.operationalState
        );
        this.stripQueue = normaliseCode(options.stripQueue, defaults.stripQueue);

        // Flight-strip fields not yet implemented remain explicit placeholders.
        this.flightRules = normaliseCode(options.flightRules, defaults.flightRules);
        this.clearanceStatus = normaliseCode(options.clearanceStatus, defaults.clearanceStatus);
        this.assignedSid = normaliseCode(options.assignedSid, defaults.assignedSid);
        this.clearedFlightLevel = normaliseCode(options.clearedFlightLevel, defaults.clearedFlightLevel);
        this.taxiInstruction = normaliseCode(options.taxiInstruction, defaults.taxiInstruction);
        this.holdingPoint = normaliseCode(options.holdingPoint, defaults.holdingPoint);
    }

    /** Backwards-compatible alias for #groundSpeed. */
    get speed() {
        return this.groundSpeed;
    }

    set speed(value) {
        this.groundSpeed = finiteNumber(value, GROUND_AIRCRAFT_DEFAULTS.groundSpeed);
    }

    /** Backwards-compatible alias for #groundOperationalState. */
    get state() {
        return this.groundOperationalState;
    }

    set state(value) {
        this.groundOperationalState = normaliseCode(value, GROUND_AIRCRAFT_DEFAULTS.operationalState);
    }

    /** Backwards-compatible alias for #parkingBayIdentifier. */
    get bay() {
        return this.parkingBayIdentifier;
    }

    set bay(value) {
        this.parkingBayIdentifier = normaliseCode(value, GROUND_AIRCRAFT_DEFAULTS.parkingBayIdentifier);
    }

    /** Backwards-compatible alias for #localRadarCoordinates. */
    get position() {
        return this.localRadarCoordinates;
    }

    set position(value) {
        this.localRadarCoordinates = normaliseCoordinates(value);
    }

    /** Approach/radar consumers use relativePosition as [x, y]. */
    get relativePosition() {
        return [this.localRadarCoordinates.x, this.localRadarCoordinates.y];
    }

    /** Strip-board compatibility aliases. */
    get status() {
        return this.groundOperationalState.toLowerCase();
    }

    set status(value) {
        this.groundOperationalState = normaliseCode(value, GROUND_AIRCRAFT_DEFAULTS.operationalState);
    }

    get type() {
        return this.aircraftType;
    }

    get gate() {
        return this.parkingBayIdentifier;
    }

    /**
     * Update dynamic properties in place. Identity fields (callsign, bay,
     * aircraft type) are intentionally immutable so collections and bay
     * ownership cannot be corrupted by an out-of-band update.
     *
     * @param {object} updates
     * @returns {GroundAircraftModel}
     */
    update(updates = {}) {
        if (updates.destinationIcao !== undefined) {
            this.destinationIcao = normaliseCode(updates.destinationIcao, null);
        }
        if (updates.assignedRunway !== undefined) {
            this.assignedRunway = normaliseCode(updates.assignedRunway, null);
        }
        if (updates.groundSpeed != null || updates.speed != null) {
            this.speed = updates.groundSpeed != null ? updates.groundSpeed : updates.speed;
        }
        if (updates.groundOperationalState != null || updates.state != null) {
            this.state = updates.groundOperationalState != null ? updates.groundOperationalState : updates.state;
        }
        if (updates.stripQueue != null) this.stripQueue = normaliseCode(updates.stripQueue, this.stripQueue);
        [
            'flightRules',
            'clearanceStatus',
            'assignedSid',
            'clearedFlightLevel',
            'taxiInstruction',
            'holdingPoint'
        ].forEach((field) => {
            if (updates[field] !== undefined) this[field] = normaliseCode(updates[field], null);
        });
        if (updates.heading != null) this.heading = finiteNumber(updates.heading, this.heading);
        if (updates.latitude != null) this.latitude = finiteNumber(updates.latitude, this.latitude);
        if (updates.longitude != null) this.longitude = finiteNumber(updates.longitude, this.longitude);
        if (updates.localRadarCoordinates != null) this.position = updates.localRadarCoordinates;

        return this;
    }
}

export { GROUND_AIRCRAFT_DEFAULTS };
export {
    GROUND_OPERATIONAL_STATE,
    GROUND_STATE,
    STRIP_QUEUE_STATE,
    STRIP_QUEUE
} from './constants/groundAircraftConstants';
