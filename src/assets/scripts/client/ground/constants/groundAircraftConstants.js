/**
 * Extensible ground operational state constants.
 *
 * Values are frozen to prevent accidental mutation, but consumers may use any
 * string state so new ground workflows can be added without editing this file.
 */
export const GROUND_OPERATIONAL_STATE = Object.freeze({
    PARKED: 'PARKED',
    PUSHBACK: 'PUSHBACK',
    TAXIING: 'TAXIING',
    HOLDING_SHORT: 'HOLDING_SHORT',
    LINED_UP: 'LINED_UP',
    DEPARTING: 'DEPARTING',
    LANDED: 'LANDED',
    VACATED: 'VACATED'
});

/** Backwards-compatible alias used by earlier ground experiments. */
export const GROUND_STATE = GROUND_OPERATIONAL_STATE;

/**
 * Extensible strip queue constants.
 */
export const STRIP_QUEUE_STATE = Object.freeze({
    PREACTIVE: 'PREACTIVE',
    CLEARED: 'CLEARED',
    PUSHBACK: 'PUSHBACK',
    TAXI: 'TAXI',
    HOLDING_POINT: 'HOLDING_POINT',
    RUNWAY: 'RUNWAY',
    ACTIVE: 'ACTIVE',
    DEPARTED: 'DEPARTED',
    ARRIVED: 'ARRIVED'
});

/** Backwards-compatible alias used by earlier ground experiments. */
export const STRIP_QUEUE = STRIP_QUEUE_STATE;

/**
 * Canonical initial values for a ground aircraft.
 *
 * This is the single source of truth for newly spawned aircraft. Compatibility
 * aliases below point at the same values; they must never be duplicated.
 */
export const GROUND_AIRCRAFT_DEFAULTS = Object.freeze({
    callsign: 'UNKNOWN',
    aircraftType: 'UNKNOWN',
    departureIcao: null,
    destinationIcao: null,
    assignedRunway: null,
    parkingBayIdentifier: null,
    latitude: 0,
    longitude: 0,
    localRadarCoordinates: Object.freeze({ x: 0, y: 0 }),
    heading: 0,
    groundSpeed: 0,
    operationalState: GROUND_OPERATIONAL_STATE.PARKED,
    stripQueue: STRIP_QUEUE_STATE.PREACTIVE,
    // Stage 1 placeholders: explicitly null until their workflows are implemented.
    flightRules: null,
    clearanceStatus: null,
    assignedSid: null,
    clearedFlightLevel: null,
    taxiInstruction: null,
    holdingPoint: null
});
