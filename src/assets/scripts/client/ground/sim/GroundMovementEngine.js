import { relativeToLatLon } from '../geo';
import {
    ENGINE_STATE,
    GROUND_OPERATIONAL_STATE as S,
    MOVEMENT_STATE
} from '../GroundAircraftModel';
import {
    KM_PER_NM,
    angleDiffDegrees,
    distanceKm,
    headingDegrees,
    knotsToKmPerSec,
    normalizeHeading,
    pointToSegmentDistanceKm
} from './GroundAircraftPerformance';
import { computeAircraftOBB, obbsOverlap } from './GroundGeometryHelpers';

const WAYPOINT_REACHED_KM = 0.012;
const STAND_PARK_REACHED_KM = 0.01;
const DECISION_POINT_NM = 0.6;
const DEPARTURE_EXIT_NM = 5.0;

export default class GroundMovementEngine {
    constructor({
        graph,
        planner,
        runwayManager,
        parkingManager,
        clearanceManager,
        conflictManager,
        coordinationManager = null,
        airportCenter,
        magneticNorth = 0,
        onEvent = () => {}
    }) {
        this.graph = graph;
        this.planner = planner;
        this.runwayManager = runwayManager;
        this.parkingManager = parkingManager;
        this.clearanceManager = clearanceManager;
        this.conflictManager = conflictManager;
        this.coordinationManager = coordinationManager;
        this.airportCenter = airportCenter;
        this.magneticNorth = magneticNorth;
        this.onEvent = onEvent;
    }

    step(aircraftList, dtSec, simTimeSec) {
        if (this.runwayManager) {
            this.runwayManager.updateOccupancy(aircraftList);
        }
        const conflictSnapshot = this.conflictManager ?
            this.conflictManager.evaluate(aircraftList, this.runwayManager) :
            { holdStopIds: new Set() };
        const holdStopIds = this.conflictManager ? this.conflictManager.holdStopIds : conflictSnapshot.holdStopIds;

        const byCallsign = new Map();
        aircraftList.forEach((ac) => byCallsign.set(ac.callsign, ac));

        aircraftList.forEach((ac) => {
            this._stepAircraft(ac, dtSec, simTimeSec, byCallsign, holdStopIds);
            this._syncGeographic(ac);
            this._syncStripQueue(ac);
        });
    }

    _syncGeographic(ac) {
        if (!this.airportCenter) return;
        const latLon = relativeToLatLon(
            [ac.localRadarCoordinates.x, ac.localRadarCoordinates.y],
            this.airportCenter,
            this.magneticNorth
        );
        if (latLon) {
            [ac.latitude, ac.longitude] = latLon;
        }
    }

    _syncStripQueue(ac) {
        switch (ac.groundOperationalState) {
            case S.PARKED:
            case S.REQUESTING_STARTUP:
            case S.STARTING:
            case S.ARRIVAL_COMPLETE:
            case S.SHUTTING_DOWN:
                ac.stripQueue = 'PREACTIVE';
                break;
            case S.REQUESTING_PUSHSTART:
            case S.PUSHING_BACK_AND_STARTING:
                ac.stripQueue = 'PUSHBACK';
                break;
            case S.READY_TO_TAXI:
            case S.REQUESTING_TAXI:
            case S.INBOUND:
            case S.FINAL_APPROACH:
            case S.LANDING_CLEARED:
            case S.GOING_AROUND:
                ac.stripQueue = ac.operationalPhase === 'ARRIVAL' ? 'PREACTIVE' : 'CLEARED';
                break;
            case S.TAXIING:
            case S.GIVING_WAY:
            case S.FOLLOWING:
            case S.CROSSING_RUNWAY:
            case S.RUNWAY_VACATED:
            case S.REQUESTING_ARRIVAL_TAXI:
            case S.TAXIING_TO_STAND:
            case S.PARKING:
                ac.stripQueue = 'TAXI';
                break;
            case S.HOLDING_POSITION:
            case S.HOLDING_SHORT:
            case S.HOLDING_AT_RUNWAY:
                ac.stripQueue = 'HOLDINGPOINT';
                break;
            case S.BACKTRACKING:
            case S.LINING_UP:
            case S.LINED_UP:
            case S.TAKEOFF_ROLL:
            case S.AIRBORNE:
            case S.TOUCHDOWN:
            case S.LANDING_ROLL:
            case S.VACATING_RUNWAY:
                ac.stripQueue = 'RUNWAY';
                break;
            default:
                break;
        }
    }

    _stepAircraft(ac, dtSec, simTimeSec, byCallsign, holdStopIds) {
        switch (ac.groundOperationalState) {
            case S.STARTING:
                this._stepStarting(ac, dtSec);
                break;
            case S.PUSHING_BACK_AND_STARTING:
                this._stepPushbackAndStart(ac, dtSec, holdStopIds);
                break;
            case S.TAXIING:
            case S.HOLDING_POSITION:
            case S.HOLDING_SHORT:
            case S.GIVING_WAY:
            case S.FOLLOWING:
            case S.CROSSING_RUNWAY:
            case S.TAXIING_TO_STAND:
            case S.PARKING:
                this._stepTaxi(ac, dtSec, simTimeSec, byCallsign, holdStopIds);
                break;
            case S.BACKTRACKING:
                this._stepBacktrack(ac, dtSec);
                break;
            case S.LINING_UP:
                this._stepLineUp(ac, dtSec);
                break;
            case S.TAKEOFF_ROLL:
                this._stepTakeoffRoll(ac, dtSec, simTimeSec);
                break;
            case S.AIRBORNE:
                this._stepAirborne(ac, dtSec);
                break;
            case S.INBOUND:
            case S.FINAL_APPROACH:
            case S.LANDING_CLEARED:
                this._stepApproach(ac, dtSec, simTimeSec);
                break;
            case S.GOING_AROUND:
                this._stepGoAround(ac, dtSec);
                break;
            case S.TOUCHDOWN:
            case S.LANDING_ROLL:
                this._stepLandingRoll(ac, dtSec);
                break;
            case S.VACATING_RUNWAY:
                this._stepVacating(ac, dtSec);
                break;
            case S.SHUTTING_DOWN:
                this._stepShuttingDown(ac, dtSec);
                break;
            default:
                ac.groundSpeed = 0;
                break;
        }
    }

    _accelerateTowards(ac, targetKnots, dtSec, decelOverride = null) {
        const perf = ac.performance;
        const accel = knotsToKmPerSec(perf.accelKtsPerSec);
        const decel = knotsToKmPerSec(decelOverride || perf.decelKtsPerSec);
        const curKmS = knotsToKmPerSec(ac.groundSpeed);
        const tgtKmS = knotsToKmPerSec(targetKnots);
        let nextKmS = curKmS;

        if (curKmS < tgtKmS) {
            nextKmS = Math.min(tgtKmS, curKmS + accel * dtSec);
        } else if (curKmS > tgtKmS) {
            nextKmS = Math.max(tgtKmS, curKmS - decel * dtSec);
        }
        ac.groundSpeed = nextKmS / knotsToKmPerSec(1);
        ac.targetGroundSpeed = targetKnots;

        return nextKmS;
    }

    _turnTowards(ac, targetHeading, dtSec) {
        const diff = angleDiffDegrees(targetHeading, ac.heading);
        const maxStep = ac.performance.turnRateDegPerSec * dtSec;
        if (Math.abs(diff) <= maxStep) {
            ac.heading = normalizeHeading(targetHeading);
        } else {
            ac.heading = normalizeHeading(ac.heading + Math.sign(diff) * maxStep);
        }

        return Math.abs(diff);
    }

    _stepStarting(ac, dtSec) {
        ac.groundSpeed = 0;
        ac.movementState = MOVEMENT_STATE.STATIONARY;
        ac.engineState = ENGINE_STATE.STARTING;
        ac.stateTimerSec = Math.max(0, ac.stateTimerSec - dtSec);

        if (ac.stateTimerSec <= 0) {
            ac.engineState = ENGINE_STATE.RUNNING;
            ac.groundOperationalState = S.READY_TO_TAXI;
            this.onEvent('READY_FOR_TAXI', ac);
        }
    }

    _hasClearedStand(ac, stand) {
        if (!stand) return true;
        const pos = ac.localRadarCoordinates;
        const perf = ac.performance || {};
        const span = perf.wingspanM || 35;
        const len = perf.lengthM || 38;
        const acOBB = computeAircraftOBB(pos.x, pos.y, ac.heading, span, len, 2);
        const standOBB = computeAircraftOBB(stand.x, stand.y, stand.heading, span, len, 2);
        return !obbsOverlap(acOBB, standOBB);
    }

    _stepPushbackAndStart(ac, dtSec, holdStopIds = new Set()) {
        const plan = ac.pushbackPlan;

        // Advance engine startup timer concurrently with reverse pushback
        if (ac.engineState !== ENGINE_STATE.RUNNING) {
            ac.engineState = ENGINE_STATE.STARTING;
            ac.stateTimerSec = Math.max(0, ac.stateTimerSec - dtSec);
            if (ac.stateTimerSec <= 0) {
                ac.engineState = ENGINE_STATE.RUNNING;
            }
        }

        if (!plan) {
            ac.groundSpeed = 0;
            ac.movementState = MOVEMENT_STATE.STATIONARY;
            ac.pushbackCompleted = true;
        } else if (!ac.pushbackCompleted) {
            if (ac.manualHold || holdStopIds.has(ac.id)) {
                this._accelerateTowards(ac, 0, dtSec);
                ac.movementState = MOVEMENT_STATE.STATIONARY;
                ac.pushbackPaused = true;
                return;
            }
            ac.pushbackPaused = false;
            const pos = ac.localRadarCoordinates;
            const target = plan.targetPos;
            const dist = distanceKm(pos, target);

            if (dist > 0.01) {
                const speedKmS = this._accelerateTowards(ac, ac.performance.pushbackKnots, dtSec);
                const moveHeading = headingDegrees(pos, target);
                const step = Math.min(dist, speedKmS * dtSec);
                const rad = (moveHeading * Math.PI) / 180;
                pos.x += Math.sin(rad) * step;
                pos.y += Math.cos(rad) * step;

                const desiredNose = plan.finalHeading != null ? plan.finalHeading : normalizeHeading(moveHeading + 180);
                this._turnTowards(ac, desiredNose, dtSec);
                ac.movementState = MOVEMENT_STATE.PUSHBACK;

                if (ac.occupiedStandId && this.parkingManager) {
                    const stand = this.parkingManager.stands.get(ac.occupiedStandId);
                    if (this._hasClearedStand(ac, stand)) {
                        this.parkingManager.release(ac.occupiedStandId, ac.callsign);
                        ac.occupiedStandId = null;
                    }
                }
            } else {
                const desiredNose = plan.finalHeading != null ? plan.finalHeading : ac.heading;
                const remainingAngle = this._turnTowards(ac, desiredNose, dtSec);
                ac.groundSpeed = 0;
                ac.movementState = MOVEMENT_STATE.STATIONARY;
                if (remainingAngle < 2) {
                    ac.pushbackCompleted = true;
                }
            }
        } else {
            ac.groundSpeed = 0;
            ac.movementState = MOVEMENT_STATE.STATIONARY;
        }

        if (ac.pushbackCompleted && ac.engineState === ENGINE_STATE.RUNNING) {
            if (ac.occupiedStandId && this.parkingManager) {
                const stand = this.parkingManager.stands.get(ac.occupiedStandId);
                if (!stand || this._hasClearedStand(ac, stand)) {
                    this.parkingManager.release(ac.occupiedStandId, ac.callsign);
                    ac.occupiedStandId = null;
                }
            }
            ac.pushbackPlan = null;
            ac.pushbackPaused = false;
            ac.groundOperationalState = S.READY_TO_TAXI;
            ac.movementState = MOVEMENT_STATE.STATIONARY;
            this.onEvent('READY_FOR_TAXI', ac);
        }
    }

    _stepTaxi(ac, dtSec, simTimeSec, byCallsign, holdStopIds) {
        if (!ac.assignedRoute || !Array.isArray(ac.assignedRoute.waypoints) ||
            ac.routeWaypointIndex >= ac.assignedRoute.waypoints.length) {
            ac.groundSpeed = 0;
            ac.movementState = MOVEMENT_STATE.STATIONARY;
            return;
        }

        if (ac.manualHold || holdStopIds.has(ac.id)) {
            this._accelerateTowards(ac, 0, dtSec);
            ac.movementState = MOVEMENT_STATE.STATIONARY;
            if (ac.manualHold) ac.groundOperationalState = S.HOLDING_POSITION;
            return;
        }

        const route = ac.assignedRoute;
        const pos = ac.localRadarCoordinates;
        const wp = route.waypoints[ac.routeWaypointIndex];
        const distToWp = distanceKm(pos, wp);

        // Check runway crossing protection BEFORE entering a crossing waypoint
        const pendingCrossing = (route.runwayCrossings || []).find((c) => {
            return !c.consumed && ac.routeWaypointIndex >= c.holdWaypointIndex &&
                ac.routeWaypointIndex <= c.exitWaypointIndex;
        });

        if (pendingCrossing) {
            const isReleased = this.runwayManager && this.runwayManager.isGroundReleased(pendingCrossing.runwayIndex);
            const hasClearance = isReleased || (this.clearanceManager &&
                this.clearanceManager.hasActiveRunwayCrossing(ac.id, pendingCrossing.runwayIndex));
            const rwyAvailable = !this.runwayManager ||
                this.runwayManager.checkAvailability(pendingCrossing.runwayIndex, ac.id, 'CROSSING').ok;

            if (!hasClearance || !rwyAvailable) {
                if (ac.routeWaypointIndex <= pendingCrossing.holdWaypointIndex) {
                    const holdWp = route.waypoints[pendingCrossing.holdWaypointIndex];
                    if (distanceKm(pos, holdWp) <= 0.025) {
                        ac.groundSpeed = 0;
                        ac.groundOperationalState = S.HOLDING_SHORT;
                        ac.movementState = MOVEMENT_STATE.STATIONARY;
                        ac.holdingPoint = pendingCrossing.runwayNames[0] || pendingCrossing.runwayName;
                        if (ac.lastReportedHoldNodeId !== holdWp.nodeId) {
                            ac.lastReportedHoldNodeId = holdWp.nodeId;
                            this.onEvent('HOLDING_SHORT_RUNWAY', ac, { runway: ac.holdingPoint });
                        }
                        return;
                    }
                }
            } else {
                ac.groundOperationalState = S.CROSSING_RUNWAY;
                if (this.coordinationManager) {
                    const req = this.coordinationManager.getCrossingForAircraft(ac.id, pendingCrossing.runwayIndex);
                    if (req && req.status === 'APPROVED') {
                        this.coordinationManager.markCrossingInProgress(req.id);
                    }
                }
            }
        }

        // Check explicit HOLD SHORT target
        if (ac.holdShortTarget && wp.isHoldingPoint && wp.holdingPointName &&
            wp.holdingPointName.toUpperCase().replace(/\s+/g, '') === ac.holdShortTarget.replace(/\s+/g, '') &&
            distToWp <= 0.02) {
            ac.groundSpeed = 0;
            ac.groundOperationalState = S.HOLDING_SHORT;
            ac.movementState = MOVEMENT_STATE.STATIONARY;
            ac.holdingPoint = wp.holdingPointName;
            if (ac.lastReportedHoldNodeId !== wp.nodeId) {
                ac.lastReportedHoldNodeId = wp.nodeId;
                this.onEvent('HOLDING_SHORT', ac, { point: wp.holdingPointName });
            }
            return;
        }

        // Check GIVEWAY target
        if (ac.giveWayTargetCallsign) {
            const targetAc = byCallsign.get(ac.giveWayTargetCallsign);
            if (!targetAc || targetAc.groundOperationalState === S.AIRBORNE ||
                targetAc.groundOperationalState === S.DEPARTURE_COMPLETE ||
                targetAc.groundOperationalState === S.ARRIVAL_COMPLETE) {
                ac.giveWayTargetCallsign = null;
                ac.groundOperationalState = ac.operationalPhase === 'ARRIVAL' ? S.TAXIING_TO_STAND : S.TAXIING;
            } else {
                const distToTarget = distanceKm(pos, targetAc.localRadarCoordinates);
                if (distToTarget < 0.22 && targetAc.groundSpeed >= 0) {
                    this._accelerateTowards(ac, 0, dtSec);
                    ac.groundOperationalState = S.GIVING_WAY;
                    ac.movementState = MOVEMENT_STATE.STATIONARY;
                    return;
                }
            }
        }

        // Check FOLLOW target
        let speedCap = ac.performance.taxiKnots;
        if (ac.followTargetCallsign) {
            const lead = byCallsign.get(ac.followTargetCallsign);
            if (!lead || lead.groundOperationalState === S.AIRBORNE ||
                lead.groundOperationalState === S.DEPARTURE_COMPLETE ||
                lead.groundOperationalState === S.ARRIVAL_COMPLETE) {
                ac.followTargetCallsign = null;
            } else {
                const distLead = distanceKm(pos, lead.localRadarCoordinates);
                if (distLead < 0.075) {
                    this._accelerateTowards(ac, 0, dtSec);
                    ac.groundOperationalState = S.FOLLOWING;
                    ac.movementState = MOVEMENT_STATE.STATIONARY;
                    return;
                }
                if (distLead < 0.16) {
                    speedCap = Math.min(speedCap, Math.max(4, lead.groundSpeed));
                }
            }
        }

        // Check crossing completion
        (route.runwayCrossings || []).forEach((crossing) => {
            if (!crossing.consumed && ac.routeWaypointIndex > crossing.exitWaypointIndex) {
                crossing.consumed = true;
                if (this.clearanceManager) {
                    this.clearanceManager.consumeRunwayCrossing(ac.id, crossing.runwayIndex, simTimeSec);
                }
                if (this.coordinationManager) {
                    this.coordinationManager.completeCrossing(ac.id, crossing.runwayIndex, {
                        runwayManager: this.runwayManager,
                        simTimeSec
                    });
                }
                this.onEvent('RUNWAY_VACATED', ac, { runway: crossing.runwayName });
            }
        });

        // Slow for turns and final approach to destination waypoint
        const desiredHeading = headingDegrees(pos, wp);
        const turnAngle = Math.abs(angleDiffDegrees(desiredHeading, ac.heading));
        if (turnAngle > 35) speedCap = Math.min(speedCap, ac.performance.turnKnots);
        if (ac.routeWaypointIndex === route.waypoints.length - 1 && distToWp < 0.08) {
            speedCap = Math.min(speedCap, ac.performance.apronKnots);
        }

        this._turnTowards(ac, desiredHeading, dtSec);
        const speedKmS = this._accelerateTowards(ac, speedCap, dtSec);
        const step = Math.min(distToWp, speedKmS * dtSec);
        const rad = (desiredHeading * Math.PI) / 180;
        pos.x += Math.sin(rad) * step;
        pos.y += Math.cos(rad) * step;
        ac.movementState = MOVEMENT_STATE.TAXI;

        if (ac.operationalPhase === 'DEPARTURE' && ac.occupiedStandId && this.parkingManager) {
            const stand = this.parkingManager.stands.get(ac.occupiedStandId);
            if (stand && this._hasClearedStand(ac, stand)) {
                this.parkingManager.release(ac.occupiedStandId, ac.callsign);
                ac.occupiedStandId = null;
            }
        }

        if (!pendingCrossing && ac.groundOperationalState !== S.TAXIING_TO_STAND && ac.groundOperationalState !== S.PARKING) {
            ac.groundOperationalState = ac.operationalPhase === 'ARRIVAL' ? S.TAXIING_TO_STAND : S.TAXIING;
        }

        if (distanceKm(pos, wp) <= WAYPOINT_REACHED_KM) {
            ac.completedWaypoints.push(wp);
            ac.routeWaypointIndex += 1;

            (route.runwayCrossings || []).forEach((crossing) => {
                if (!crossing.consumed && ac.routeWaypointIndex > crossing.exitWaypointIndex) {
                    crossing.consumed = true;
                    if (this.clearanceManager) {
                        this.clearanceManager.consumeRunwayCrossing(ac.id, crossing.runwayIndex, simTimeSec);
                    }
                    if (this.coordinationManager) {
                        this.coordinationManager.completeCrossing(ac.id, crossing.runwayIndex, {
                            runwayManager: this.runwayManager,
                            simTimeSec
                        });
                    }
                    this.onEvent('RUNWAY_VACATED', ac, { runway: crossing.runwayName });
                }
            });

            if (ac.routeWaypointIndex >= route.waypoints.length) {
                ac.groundSpeed = 0;
                ac.movementState = MOVEMENT_STATE.STATIONARY;

                if (ac.operationalPhase === 'ARRIVAL' && ac.assignedStandId) {
                    ac.groundOperationalState = S.PARKED;
                    ac.occupiedStandId = ac.assignedStandId;
                    if (this.parkingManager) {
                        this.parkingManager.occupy(ac.assignedStandId, ac.callsign, {
                            wingspanM: ac.performance && ac.performance.wingspanM,
                            lengthM: ac.performance && ac.performance.lengthM,
                            widthCode: ac.performance && ac.performance.widthCode,
                            heading: ac.heading
                        });
                    }
                    ac.engineState = ENGINE_STATE.SHUTTING_DOWN;
                    ac.groundOperationalState = S.SHUTTING_DOWN;
                    ac.stateTimerSec = 5;
                    this.onEvent('PARKED_AT_STAND', ac);
                } else if (wp.isHoldingPoint) {
                    ac.groundOperationalState = S.HOLDING_AT_RUNWAY;
                    ac.holdingPoint = wp.holdingPointName || ac.assignedRunway;
                    if (ac.lastReportedHoldNodeId !== wp.nodeId) {
                        ac.lastReportedHoldNodeId = wp.nodeId;
                        this.onEvent('READY_FOR_DEPARTURE', ac);
                    }
                } else {
                    ac.groundOperationalState = S.HOLDING_POSITION;
                }
            }
        }
    }

    _stepLineUp(ac, dtSec) {
        const corridor = this.graph.findRunwayCorridor(ac.assignedRunway);
        if (!corridor) return;
        const dir = corridor.directions.find((d) => d.name === ac.assignedRunway) || corridor.directions[0];
        const threshold = { x: dir.position[0], y: dir.position[1] };
        const pos = ac.localRadarCoordinates;
        let target;
        if (ac.lineUpEntryPos) {
            target = ac.lineUpEntryPos;
        } else {
            target = distanceKm(pos, threshold) <= 0.35 ?
                threshold :
                pointToSegmentDistanceKm(pos, corridor.p0, corridor.p1).projection;
        }
        const dist = distanceKm(pos, target);

        if (dist > 0.03) {
            const hdg = headingDegrees(pos, target);
            this._turnTowards(ac, hdg, dtSec);
            const vacateSpeed = dist > 0.10 ? Math.max(ac.performance.taxiKnots, 25) : ac.performance.apronKnots;
        const speedKmS = this._accelerateTowards(ac, vacateSpeed, dtSec);
            const step = Math.min(dist, speedKmS * dtSec);
            const rad = (hdg * Math.PI) / 180;
            pos.x += Math.sin(rad) * step;
            pos.y += Math.cos(rad) * step;
            ac.movementState = MOVEMENT_STATE.TAXI;
        } else {
            const remaining = this._turnTowards(ac, dir.bearing, dtSec);
            ac.groundSpeed = 0;
            if (remaining < 3) {
                ac.groundOperationalState = S.LINED_UP;
                ac.movementState = MOVEMENT_STATE.STATIONARY;
                if (ac.takeoffCleared) {
                    ac.groundOperationalState = S.TAKEOFF_ROLL;
                    ac.movementState = MOVEMENT_STATE.TAKEOFF;
                }
            }
        }
    }

    _stepBacktrack(ac, dtSec) {
        const plan = ac.backtrackPlan;
        const corridor = this.graph.findRunwayCorridor(ac.assignedRunway);
        if (!plan || !corridor) {
            ac.groundSpeed = 0;
            ac.movementState = MOVEMENT_STATE.STATIONARY;
            return;
        }

        if (ac.manualHold) {
            this._accelerateTowards(ac, 0, dtSec);
            ac.movementState = MOVEMENT_STATE.STATIONARY;
            return;
        }

        const dir = corridor.directions.find((d) => d.name === ac.assignedRunway) || corridor.directions[0];
        const pos = ac.localRadarCoordinates;

        if (plan.phase === 'ENTERING') {
            const dist = distanceKm(pos, plan.enterPos);
            if (dist > 0.025) {
                const hdg = headingDegrees(pos, plan.enterPos);
                this._turnTowards(ac, hdg, dtSec);
                const vacateSpeed = dist > 0.10 ? Math.max(ac.performance.taxiKnots, 25) : ac.performance.apronKnots;
        const speedKmS = this._accelerateTowards(ac, vacateSpeed, dtSec);
                const step = Math.min(dist, speedKmS * dtSec);
                const rad = (hdg * Math.PI) / 180;
                pos.x += Math.sin(rad) * step;
                pos.y += Math.cos(rad) * step;
                ac.movementState = MOVEMENT_STATE.TAXI;
                return;
            }
            plan.phase = 'BACKTRACKING';
        }

        if (plan.phase === 'BACKTRACKING') {
            const dist = distanceKm(pos, plan.turnPos);
            if (dist > 0.03) {
                const hdg = headingDegrees(pos, plan.turnPos);
                this._turnTowards(ac, hdg, dtSec);
                const speedKmS = this._accelerateTowards(ac, ac.performance.taxiKnots, dtSec);
                const step = Math.min(dist, speedKmS * dtSec);
                const rad = (hdg * Math.PI) / 180;
                pos.x += Math.sin(rad) * step;
                pos.y += Math.cos(rad) * step;
                ac.movementState = MOVEMENT_STATE.TAXI;
                return;
            }
            plan.phase = 'TURNING';
        }

        if (plan.phase === 'TURNING') {
            const targetHdg = plan.finalHeading != null ? plan.finalHeading : dir.bearing;
            const remaining = this._turnTowards(ac, targetHdg, dtSec);
            ac.groundSpeed = 0;
            ac.movementState = MOVEMENT_STATE.STATIONARY;
            if (remaining < 3) {
                ac.backtrackPlan = null;
                if (plan.postLandingExit) {
                    ac.assignedRoute = {
                        nodeIds: [plan.postLandingExit.nodeId],
                        waypoints: [{
                            nodeId: plan.postLandingExit.nodeId,
                            x: plan.postLandingExit.coordinates.x,
                            y: plan.postLandingExit.coordinates.y,
                            isHoldingPoint: true,
                            holdingPointName: plan.postLandingExit.holdingPointName
                        }],
                        runwayCrossings: [],
                        taxiways: []
                    };
                    ac.routeWaypointIndex = 0;
                    ac.groundOperationalState = S.VACATING_RUNWAY;
                } else {
                    ac.groundOperationalState = S.LINED_UP;
                    this.onEvent('LINED_UP', ac);
                }
            }
        }
    }

    _stepTakeoffRoll(ac, dtSec, simTimeSec = 0) {
        const corridor = this.graph.findRunwayCorridor(ac.assignedRunway);
        if (!corridor) return;
        const dir = corridor.directions.find((d) => d.name === ac.assignedRunway) || corridor.directions[0];
        this._turnTowards(ac, dir.bearing, dtSec);

        const speedKmS = this._accelerateTowards(ac, ac.performance.rotateKnots + 15, dtSec);
        const rad = (dir.bearing * Math.PI) / 180;
        ac.localRadarCoordinates.x += Math.sin(rad) * speedKmS * dtSec;
        ac.localRadarCoordinates.y += Math.cos(rad) * speedKmS * dtSec;
        ac.movementState = MOVEMENT_STATE.TAKEOFF;

        if (ac.groundSpeed >= ac.performance.rotateKnots) {
            ac.groundOperationalState = S.AIRBORNE;
            ac.movementState = MOVEMENT_STATE.AIRBORNE;
            ac.verticalSpeedFpm = 2200;
            if (this.runwayManager) {
                this.runwayManager.recordOperation(
                    corridor.index,
                    ac,
                    ac.isIntersectionDeparture ? 'INTERSECTION_TAKEOFF' : 'TAKEOFF',
                    simTimeSec,
                    {
                        isIntersection: Boolean(ac.isIntersectionDeparture),
                        runwayDirection: ac.assignedRunway
                    }
                );
                this.runwayManager.releaseReservation(ac.id, corridor.index);
            }
            this.onEvent('AIRBORNE', ac);
        }
    }

    _stepAirborne(ac, dtSec) {
        const speedKmS = this._accelerateTowards(ac, ac.performance.climbKnots, dtSec);
        const rad = (ac.heading * Math.PI) / 180;
        ac.localRadarCoordinates.x += Math.sin(rad) * speedKmS * dtSec;
        ac.localRadarCoordinates.y += Math.cos(rad) * speedKmS * dtSec;
        ac.altitudeFt += (ac.verticalSpeedFpm / 60) * dtSec;
        ac.movementState = MOVEMENT_STATE.AIRBORNE;

        const distFromOrigin = distanceKm(ac.localRadarCoordinates, { x: 0, y: 0 });
        if (distFromOrigin >= DEPARTURE_EXIT_NM * KM_PER_NM) {
            ac.groundOperationalState = S.DEPARTURE_COMPLETE;
            this.onEvent('DEPARTURE_COMPLETE', ac);
        }
    }

    _stepApproach(ac, dtSec, simTimeSec = 0) {
        const corridor = this.graph.findRunwayCorridor(ac.assignedRunway);
        if (!corridor) return;
        const dir = corridor.directions.find((d) => d.name === ac.assignedRunway) || corridor.directions[0];
        const threshold = { x: dir.position[0], y: dir.position[1] };
        const pos = ac.localRadarCoordinates;
        const distKm = distanceKm(pos, threshold);
        const distNm = distKm / KM_PER_NM;

        const hdg = headingDegrees(pos, threshold);
        this._turnTowards(ac, hdg, dtSec);
        const speedKmS = this._accelerateTowards(ac, ac.performance.approachKnots, dtSec);
        const step = Math.min(distKm, speedKmS * dtSec);
        const rad = (hdg * Math.PI) / 180;
        pos.x += Math.sin(rad) * step;
        pos.y += Math.cos(rad) * step;
        ac.altitudeFt = Math.max(0, distNm * 318);
        ac.movementState = MOVEMENT_STATE.APPROACH;

        if (distNm <= DECISION_POINT_NM) {
            const runwayCheck = this.runwayManager ?
                this.runwayManager.checkAvailability(corridor.index, ac.id, 'LANDING') :
                { ok: true };

            if (!ac.landingCleared || !runwayCheck.ok || corridor.closed) {
                ac.groundOperationalState = S.GOING_AROUND;
                ac.landingCleared = false;
                ac.verticalSpeedFpm = 1800;
                if (this.runwayManager) this.runwayManager.releaseReservation(ac.id, corridor.index);
                this.onEvent('GO_AROUND', ac, {
                    reason: !ac.landingCleared ? 'No landing clearance' : runwayCheck.reason
                });
                return;
            }
        }

        if (distKm <= 0.04) {
            ac.altitudeFt = 0;
            ac.verticalSpeedFpm = 0;
            ac.groundOperationalState = S.LANDING_ROLL;
            ac.movementState = MOVEMENT_STATE.LANDING;
            if (this.runwayManager) {
                this.runwayManager.recordOperation(corridor.index, ac, 'LANDING', simTimeSec, {
                    runwayDirection: ac.assignedRunway
                });
            }
            this.onEvent('TOUCHDOWN', ac);
        }
    }

    _stepGoAround(ac, dtSec) {
        const speedKmS = this._accelerateTowards(ac, ac.performance.climbKnots, dtSec);
        const rad = (ac.heading * Math.PI) / 180;
        ac.localRadarCoordinates.x += Math.sin(rad) * speedKmS * dtSec;
        ac.localRadarCoordinates.y += Math.cos(rad) * speedKmS * dtSec;
        ac.altitudeFt += (ac.verticalSpeedFpm / 60) * dtSec;
        ac.movementState = MOVEMENT_STATE.AIRBORNE;

        if (distanceKm(ac.localRadarCoordinates, { x: 0, y: 0 }) >= 6 * KM_PER_NM) {
            ac.groundOperationalState = S.ARRIVAL_COMPLETE;
            this.onEvent('GO_AROUND_COMPLETE', ac);
        }
    }

    _stepLandingRoll(ac, dtSec) {
        const corridor = this.graph.findRunwayCorridor(ac.assignedRunway);
        if (!corridor) return;
        const dir = corridor.directions.find((d) => d.name === ac.assignedRunway) || corridor.directions[0];
        const opp = corridor.directions.find((d) => d.name !== dir.name) || corridor.directions[1];
        const endPt = { x: opp.position[0], y: opp.position[1] };
        const pos = ac.localRadarCoordinates;
        const distToEnd = distanceKm(pos, endPt);

        this._turnTowards(ac, dir.bearing, dtSec);
        const speedKmS = this._accelerateTowards(
            ac,
            ac.performance.taxiKnots,
            dtSec,
            ac.performance.landingDecelKtsPerSec
        );
        const step = Math.min(distToEnd, speedKmS * dtSec);
        const rad = (dir.bearing * Math.PI) / 180;
        pos.x += Math.sin(rad) * step;
        pos.y += Math.cos(rad) * step;
        ac.movementState = MOVEMENT_STATE.LANDING;

        if (ac.groundSpeed <= ac.performance.taxiKnots + 5 || distToEnd <= 0.25) {
            let chosenExit = null;
            if (this.planner && typeof this.planner.selectRunwayExit === 'function') {
                const stand = ac.assignedStandId && this.parkingManager
                    ? this.parkingManager.stands.get(ac.assignedStandId)
                    : null;
                const sel = this.planner.selectRunwayExit(ac.assignedRunway, pos, ac.groundSpeed, ac.performance, {
                    requestedExit: ac.requestedExitTaxiway,
                    closedTaxiways: this.closedTaxiways || new Set(),
                    standPos: stand ? { x: stand.x, y: stand.y } : null
                });
                if (sel.unable && ac.requestedExitTaxiway && !ac.reportedUnableVacate) {
                    ac.reportedUnableVacate = true;
                    this.onEvent('UNABLE_VACATE', ac, {
                        requested: ac.requestedExitTaxiway,
                        reason: sel.reason,
                        alternative: sel.alternative ? sel.alternative.holdingPointId : null
                    });
                    ac.requestedExitTaxiway = null;
                }
                const picked = sel.exit || sel.alternative;
                if (picked && picked.node) {
                    chosenExit = picked.node;
                }
            }

            if (!chosenExit) {
                const exits = this.graph.findRunwayExitNodes(ac.assignedRunway);
                if (exits.length > 0) {
                    const ranked = exits
                        .map((n) => ({ node: n, dist: distanceKm(pos, n) }))
                        .sort((a, b) => a.dist - b.dist);
                    if (ac.requestedExitTaxiway) {
                        const matched = ranked.find((r) => r.node.holdingPointName &&
                            r.node.holdingPointName.toUpperCase().includes(ac.requestedExitTaxiway));
                        if (matched) chosenExit = matched.node;
                    }
                    if (!chosenExit) chosenExit = ranked[0].node;
                }
            }

            if (chosenExit) {
                ac.assignedRoute = {
                    nodeIds: [chosenExit.id],
                    waypoints: [{
                        nodeId: chosenExit.id,
                        x: chosenExit.x,
                        y: chosenExit.y,
                        isHoldingPoint: true,
                        holdingPointName: chosenExit.holdingPointName
                    }],
                    runwayCrossings: [],
                    taxiways: []
                };
                ac.routeWaypointIndex = 0;
                ac.groundOperationalState = S.VACATING_RUNWAY;
            } else {
                ac.groundSpeed = 0;
                ac.groundOperationalState = S.RUNWAY_VACATED;
                if (this.runwayManager) this.runwayManager.releaseReservation(ac.id, corridor.index);
                this.onEvent('RUNWAY_VACATED', ac, { runway: ac.assignedRunway });
            }
        }
    }

    _stepVacating(ac, dtSec) {
        const corridor = this.graph.findRunwayCorridor(ac.assignedRunway);
        const wp = ac.assignedRoute && ac.assignedRoute.waypoints[0];
        if (!wp) {
            ac.groundSpeed = 0;
            ac.groundOperationalState = S.RUNWAY_VACATED;
            return;
        }

        const pos = ac.localRadarCoordinates;
        const dist = distanceKm(pos, wp);
        const hdg = headingDegrees(pos, wp);
        this._turnTowards(ac, hdg, dtSec);
        const vacateSpeed = dist > 0.10 ? Math.max(ac.performance.taxiKnots, 25) : ac.performance.apronKnots;
        const speedKmS = this._accelerateTowards(ac, vacateSpeed, dtSec);
        const step = Math.min(dist, speedKmS * dtSec);
        const rad = (hdg * Math.PI) / 180;
        pos.x += Math.sin(rad) * step;
        pos.y += Math.cos(rad) * step;
        ac.movementState = MOVEMENT_STATE.TAXI;

        const inside = corridor && this.runwayManager &&
            this.runwayManager.isPointInsideProtection(pos, corridor.index, ac.performance.footprintRadiusKm);

        if (dist <= WAYPOINT_REACHED_KM || (!inside && dist <= 0.04)) {
            ac.groundSpeed = 0;
            ac.groundOperationalState = S.REQUESTING_ARRIVAL_TAXI;
            ac.movementState = MOVEMENT_STATE.STATIONARY;
            ac.holdingPoint = wp.holdingPointName || null;
            if (corridor && this.runwayManager) {
                this.runwayManager.releaseReservation(ac.id, corridor.index);
            }
            this.onEvent('RUNWAY_VACATED', ac, { runway: ac.assignedRunway });
        }
    }

    _stepShuttingDown(ac, dtSec) {
        ac.groundSpeed = 0;
        ac.movementState = MOVEMENT_STATE.STATIONARY;
        ac.stateTimerSec = Math.max(0, ac.stateTimerSec - dtSec);
        if (ac.stateTimerSec <= 0) {
            ac.engineState = ENGINE_STATE.OFF;
            ac.groundOperationalState = S.ARRIVAL_COMPLETE;
            this.onEvent('ARRIVAL_COMPLETE', ac);
        }
    }
}
