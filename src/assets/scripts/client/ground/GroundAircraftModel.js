import _uniqueId from 'lodash/uniqueId';
import {
    GROUND_AIRCRAFT_DEFAULTS,
    GROUND_STATE,
    STRIP_QUEUE,
    STRIP_QUEUE_STATE
} from './constants/groundAircraftConstants';
import { getAircraftPerformance } from './sim/GroundAircraftPerformance';

export {
    GROUND_AIRCRAFT_DEFAULTS,
    GROUND_STATE,
    STRIP_QUEUE,
    STRIP_QUEUE_STATE
};

export const GROUND_OPERATIONAL_STATE = Object.freeze({
    // Departure lifecycle
    PARKED: 'PARKED',
    REQUESTING_STARTUP: 'REQUESTING_STARTUP',
    STARTING: 'STARTING',
    REQUESTING_PUSHSTART: 'REQUESTING_PUSHSTART',
    PUSHING_BACK_AND_STARTING: 'PUSHING_BACK_AND_STARTING',
    READY_TO_TAXI: 'READY_TO_TAXI',
    REQUESTING_TAXI: 'REQUESTING_TAXI',
    TAXIING: 'TAXIING',
    HOLDING_POSITION: 'HOLDING_POSITION',
    HOLDING_SHORT: 'HOLDING_SHORT',
    GIVING_WAY: 'GIVING_WAY',
    FOLLOWING: 'FOLLOWING',
    CROSSING_RUNWAY: 'CROSSING_RUNWAY',
    HOLDING_AT_RUNWAY: 'HOLDING_AT_RUNWAY',
    BACKTRACKING: 'BACKTRACKING',
    LINING_UP: 'LINING_UP',
    LINED_UP: 'LINED_UP',
    TAKEOFF_ROLL: 'TAKEOFF_ROLL',
    AIRBORNE: 'AIRBORNE',
    DEPARTURE_COMPLETE: 'DEPARTURE_COMPLETE',

    // Arrival lifecycle
    INBOUND: 'INBOUND',
    FINAL_APPROACH: 'FINAL_APPROACH',
    LANDING_CLEARED: 'LANDING_CLEARED',
    GOING_AROUND: 'GOING_AROUND',
    TOUCHDOWN: 'TOUCHDOWN',
    LANDING_ROLL: 'LANDING_ROLL',
    VACATING_RUNWAY: 'VACATING_RUNWAY',
    RUNWAY_VACATED: 'RUNWAY_VACATED',
    REQUESTING_ARRIVAL_TAXI: 'REQUESTING_ARRIVAL_TAXI',
    TAXIING_TO_STAND: 'TAXIING_TO_STAND',
    PARKING: 'PARKING',
    SHUTTING_DOWN: 'SHUTTING_DOWN',
    ARRIVAL_COMPLETE: 'ARRIVAL_COMPLETE'
});

export const ENGINE_STATE = Object.freeze({
    OFF: 'OFF',
    STARTING: 'STARTING',
    RUNNING: 'RUNNING',
    SHUTTING_DOWN: 'SHUTTING_DOWN'
});

export const MOVEMENT_STATE = Object.freeze({
    STATIONARY: 'STATIONARY',
    PUSHBACK: 'PUSHBACK',
    TAXI: 'TAXI',
    TAKEOFF: 'TAKEOFF',
    AIRBORNE: 'AIRBORNE',
    APPROACH: 'APPROACH',
    LANDING: 'LANDING'
});

export const OPERATIONAL_PHASE = Object.freeze({
    DEPARTURE: 'DEPARTURE',
    ARRIVAL: 'ARRIVAL'
});

function normaliseCode(value, fallback = null) {
    if (value == null || String(value).trim() === '') return fallback;

    return String(value).trim().toUpperCase();
}

function finiteNumber(value, fallback) {
    const number = Number(value);

    return Number.isFinite(number) ? number : fallback;
}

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
 * truth for ground & tower mode aircraft state.
 */
export default class GroundAircraftModel {
    constructor(options = {}) {
        const defaults = GROUND_AIRCRAFT_DEFAULTS;

        this.id = options.id || _uniqueId('ground_ac_');
        this.callsign = normaliseCode(options.callsign, defaults.callsign);
        this.aircraftType = normaliseCode(options.aircraftType, defaults.aircraftType);
        this.performance = options.performance || getAircraftPerformance(this.aircraftType);

        // Flight plan and routing
        this.departureIcao = normaliseCode(options.departureIcao, defaults.departureIcao);
        this.destinationIcao = normaliseCode(options.destinationIcao, defaults.destinationIcao);
        this.assignedRunway = normaliseCode(options.assignedRunway, defaults.assignedRunway);
        this.parkingBayIdentifier = normaliseCode(
            options.parkingBayIdentifier || options.bay || options.gate,
            defaults.parkingBayIdentifier
        );
        this.assignedStandId = options.assignedStandId || null;
        this.occupiedStandId = options.occupiedStandId || null;

        // Position, orientation and kinematics
        this.latitude = finiteNumber(options.latitude, defaults.latitude);
        this.longitude = finiteNumber(options.longitude, defaults.longitude);
        this.localRadarCoordinates = normaliseCoordinates(options.localRadarCoordinates);
        this.heading = finiteNumber(options.heading, defaults.heading);
        this.altitudeFt = finiteNumber(options.altitudeFt, 0);
        this.verticalSpeedFpm = finiteNumber(options.verticalSpeedFpm, 0);

        // Dynamic simulation and status
        this.groundSpeed = finiteNumber(
            options.groundSpeed != null ? options.groundSpeed : options.speed,
            defaults.groundSpeed
        );
        this.targetGroundSpeed = finiteNumber(options.targetGroundSpeed, 0);
        this.groundOperationalState = normaliseCode(
            options.groundOperationalState || options.state,
            defaults.operationalState
        );
        this.stripQueue = normaliseCode(options.stripQueue, defaults.stripQueue);

        // Separated Stage 2 operational state fields
        this.operationalPhase = normaliseCode(options.operationalPhase, OPERATIONAL_PHASE.DEPARTURE);
        this.movementState = normaliseCode(options.movementState, MOVEMENT_STATE.STATIONARY);
        this.engineState = normaliseCode(options.engineState, ENGINE_STATE.OFF);
        this.currentController = normaliseCode(options.currentController, 'GND');
        this.assignedFrequency = options.assignedFrequency || '121.700';
        this.departureProcedure = options.departureProcedure ? normaliseCode(options.departureProcedure) : null;
        this.operationCategory = options.operationCategory ? normaliseCode(options.operationCategory) : null;
        this.airlineCode = options.airlineCode ? normaliseCode(options.airlineCode) : null;
        this.pushbackCompleted = Boolean(options.pushbackCompleted);
        this.combinedClearanceGranted = Boolean(options.combinedClearanceGranted);

        // Clearances, routing and restrictions
        this.activeClearanceId = options.activeClearanceId || null;
        this.assignedRoute = options.assignedRoute || null;
        this.routeRevision = finiteNumber(options.routeRevision, 0);
        this.routeWaypointIndex = finiteNumber(options.routeWaypointIndex, 0);
        this.completedWaypoints = Array.isArray(options.completedWaypoints) ? options.completedWaypoints : [];
        this.holdingRestrictions = Array.isArray(options.holdingRestrictions) ? options.holdingRestrictions : [];
        this.runwayPermissions = Array.isArray(options.runwayPermissions) ? options.runwayPermissions : [];
        this.giveWayTargetCallsign = normaliseCode(options.giveWayTargetCallsign, null);
        this.followTargetCallsign = normaliseCode(options.followTargetCallsign, null);
        this.holdShortTarget = normaliseCode(options.holdShortTarget, null);
        this.manualHold = Boolean(options.manualHold);
        this.landingCleared = Boolean(options.landingCleared);
        this.takeoffCleared = Boolean(options.takeoffCleared);
        this.lineupCleared = Boolean(options.lineupCleared);
        this.requestedExitTaxiway = normaliseCode(options.requestedExitTaxiway, null);
        this.requestedExitSide = normaliseCode(options.requestedExitSide, null);

        // Timers & lifecycle metadata (simulation seconds)
        this.stateTimerSec = finiteNumber(options.stateTimerSec, 0);
        this.turnaroundTimerSec = finiteNumber(options.turnaroundTimerSec, 0);
        this.pushbackPlan = options.pushbackPlan || null;
        this.lastReportedHoldNodeId = options.lastReportedHoldNodeId || null;
        this.warningFlags = Array.isArray(options.warningFlags) ? options.warningFlags : [];

        // Flight-strip fields
        this.flightRules = normaliseCode(options.flightRules, defaults.flightRules);
        this.clearanceStatus = normaliseCode(options.clearanceStatus, defaults.clearanceStatus);
        this.assignedSid = normaliseCode(options.assignedSid, defaults.assignedSid);
        this.clearedFlightLevel = normaliseCode(options.clearedFlightLevel, defaults.clearedFlightLevel);
        this.taxiInstruction = normaliseCode(options.taxiInstruction, defaults.taxiInstruction);
        this.holdingPoint = normaliseCode(options.holdingPoint, defaults.holdingPoint);
    }

    get speed() {
        return this.groundSpeed;
    }

    set speed(value) {
        this.groundSpeed = finiteNumber(value, GROUND_AIRCRAFT_DEFAULTS.groundSpeed);
    }

    get state() {
        return this.groundOperationalState;
    }

    set state(value) {
        this.groundOperationalState = normaliseCode(value, GROUND_AIRCRAFT_DEFAULTS.operationalState);
    }

    get bay() {
        return this.parkingBayIdentifier;
    }

    set bay(value) {
        this.parkingBayIdentifier = normaliseCode(value, GROUND_AIRCRAFT_DEFAULTS.parkingBayIdentifier);
    }

    get position() {
        return this.localRadarCoordinates;
    }

    set position(value) {
        this.localRadarCoordinates = normaliseCoordinates(value);
    }

    get relativePosition() {
        return [this.localRadarCoordinates.x, this.localRadarCoordinates.y];
    }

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

    update(updates = {}) {
        if (updates.destinationIcao !== undefined) {
            this.destinationIcao = normaliseCode(updates.destinationIcao, null);
        }
        if (updates.assignedRunway !== undefined) {
            this.assignedRunway = normaliseCode(updates.assignedRunway, null);
        }
        if (updates.latitude !== undefined) {
            this.latitude = finiteNumber(updates.latitude, this.latitude);
        }
        if (updates.longitude !== undefined) {
            this.longitude = finiteNumber(updates.longitude, this.longitude);
        }
        if (updates.localRadarCoordinates !== undefined) {
            this.localRadarCoordinates = normaliseCoordinates(updates.localRadarCoordinates);
        }
        if (updates.heading !== undefined) {
            this.heading = finiteNumber(updates.heading, this.heading);
        }
        if (updates.groundSpeed !== undefined) {
            this.groundSpeed = finiteNumber(updates.groundSpeed, this.groundSpeed);
        }
        if (updates.groundOperationalState !== undefined) {
            this.groundOperationalState = normaliseCode(
                updates.groundOperationalState,
                this.groundOperationalState
            );
        }
        if (updates.stripQueue !== undefined) {
            this.stripQueue = normaliseCode(updates.stripQueue, this.stripQueue);
        }
        if (updates.clearanceStatus !== undefined) {
            this.clearanceStatus = normaliseCode(updates.clearanceStatus, null);
        }
        if (updates.taxiInstruction !== undefined) {
            this.taxiInstruction = normaliseCode(updates.taxiInstruction, null);
        }
        if (updates.holdingPoint !== undefined) {
            this.holdingPoint = normaliseCode(updates.holdingPoint, null);
        }

        return this;
    }
}
