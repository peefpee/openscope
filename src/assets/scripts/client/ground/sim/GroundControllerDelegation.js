import { GROUND_OPERATIONAL_STATE as S, OPERATIONAL_PHASE } from '../GroundAircraftModel';
import { distanceKm } from './GroundAircraftPerformance';
import { COORD_STATUS } from './GroundTowerCoordinationManager';

export const CONTROLLER_ROLE = Object.freeze({
    COMBINED: 'COMBINED',
    GROUND_ONLY: 'GROUND_ONLY',
    TOWER_ONLY: 'TOWER_ONLY'
});

export const TOWER_SEQUENCING_POLICY = Object.freeze({
    BALANCED: 'BALANCED',
    ARRIVAL_PRIORITY: 'ARRIVAL_PRIORITY',
    DEPARTURE_PRIORITY: 'DEPARTURE_PRIORITY'
});

export default class GroundControllerDelegation {
    constructor(role = CONTROLLER_ROLE.COMBINED, options = {}) {
        this.role = Object.values(CONTROLLER_ROLE).includes(role) ? role : CONTROLLER_ROLE.COMBINED;
        this.sequencingPolicy = TOWER_SEQUENCING_POLICY[options.sequencingPolicy] || TOWER_SEQUENCING_POLICY.BALANCED;
        this.maxDepartureWaitSec = Number.isFinite(Number(options.maxDepartureWaitSec))
            ? Number(options.maxDepartureWaitSec)
            : 150;
        this.arrivalProtectionKm = Number.isFinite(Number(options.arrivalProtectionKm))
            ? Number(options.arrivalProtectionKm)
            : 5.5; // ~3.0 NM final protection
        this._lastTakeoffIssuedByRunway = new Map();
    }

    setRole(role) {
        if (Object.values(CONTROLLER_ROLE).includes(role)) {
            this.role = role;
        }
        return this.role;
    }

    setSequencingPolicy(policy) {
        if (TOWER_SEQUENCING_POLICY[policy]) {
            this.sequencingPolicy = policy;
        }
        return this.sequencingPolicy;
    }

    step(session) {
        if (this.role === CONTROLLER_ROLE.COMBINED) return;

        const simTimeSec = session.clock ? session.clock.simTimeSec : 0;
        const aircraftList = session.getAircraft();

        if (this.role === CONTROLLER_ROLE.GROUND_ONLY && session.coordinationManager) {
            this._automateTowerCoordination(session, aircraftList, simTimeSec);
        }

        if (this.role === CONTROLLER_ROLE.GROUND_ONLY) {
            this._automateTowerSequence(session, aircraftList, simTimeSec);
        } else if (this.role === CONTROLLER_ROLE.TOWER_ONLY) {
            this._automateGroundSequence(session, aircraftList, simTimeSec);
        }
    }

    _hasApproachingArrival(session, aircraftList, runwayName, maxDistKm) {
        const corridor = session.graph && session.graph.findRunwayCorridor(runwayName);
        if (!corridor) return false;
        const dir = corridor.directions.find((d) => d.name === runwayName) || corridor.directions[0];
        const threshold = { x: dir.position[0], y: dir.position[1] };

        return aircraftList.some((ac) => {
            if (ac.operationalPhase !== OPERATIONAL_PHASE.ARRIVAL) return false;
            if (!ac.assignedRunway) return false;
            const acRwy = session.runwayManager && session.runwayManager.getPhysicalRunway(ac.assignedRunway);
            if (!acRwy || acRwy.index !== corridor.index) return false;
            if (![S.INBOUND, S.FINAL_APPROACH, S.LANDING_CLEARED].includes(ac.groundOperationalState)) return false;
            return distanceKm(ac.localRadarCoordinates, threshold) <= maxDistKm;
        });
    }

    _automateTowerCoordination(session, aircraftList, simTimeSec) {
        const coord = session.coordinationManager;

        coord.getPendingCrossings().forEach((req) => {
            if (![COORD_STATUS.PENDING, COORD_STATUS.STANDBY].includes(req.status)) return;
            const avail = session.runwayManager.checkAvailability(req.physicalRunwayIndex, req.aircraftId, 'CROSSING');
            const rwy = session.runwayManager.physicalRunways[req.physicalRunwayIndex];
            const inboundClose = rwy && rwy.activeArrivalDirection
                ? this._hasApproachingArrival(session, aircraftList, rwy.activeArrivalDirection, 3.7)
                : false;

            if (avail.ok && !inboundClose) {
                coord.approveCrossing(req.id, {
                    runwayManager: session.runwayManager,
                    simTimeSec,
                    controller: 'AUTO_TWR'
                });
            } else {
                coord.standbyCrossing(req.id, !avail.ok ? avail.reason : 'Arrival on short final', simTimeSec, 'AUTO_TWR');
            }
        });

        coord.getPendingReleases().forEach((req) => {
            const res = coord.approveRelease(req.id, {
                runwayManager: session.runwayManager,
                aircraftList,
                simTimeSec,
                controller: 'AUTO_TWR'
            });
            if (!res.ok) {
                req.statusReason = res.error;
            }
        });
    }

    _automateTowerSequence(session, aircraftList, simTimeSec) {
        // 1. Arrivals first (clear to land if runway & wake allow)
        const arrivals = aircraftList
            .filter((ac) => [S.INBOUND, S.FINAL_APPROACH].includes(ac.groundOperationalState) && !ac.landingCleared && ac.assignedRunway);

        arrivals.forEach((ac) => {
            const avail = session.runwayManager.checkAvailability(ac.assignedRunway, ac.id, 'LANDING');
            const wake = session.runwayManager.checkWakeSeparation(ac.assignedRunway, ac, 'LANDING', simTimeSec);
            if (avail.ok && wake.ok) {
                session.execute(`${ac.callsign} LAND ${ac.assignedRunway}`, { actor: 'AUTO_TWR' });
            }
        });

        // 2. Departures (respecting wake turbulence, arrival protection, starvation prevention & anti-rapid-fire)
        const departures = aircraftList
            .filter((ac) => [S.HOLDING_AT_RUNWAY, S.LINED_UP].includes(ac.groundOperationalState) && ac.assignedRunway && !ac.takeoffCleared)
            .sort((a, b) => (a.holdWaitSinceSec || 0) - (b.holdWaitSinceSec || 0));

        departures.forEach((ac) => {
            if (!ac.holdWaitSinceSec) ac.holdWaitSinceSec = simTimeSec;
            const rwy = session.runwayManager.getPhysicalRunway(ac.assignedRunway);
            if (!rwy) return;

            // Anti-rapid-fire: minimum 10s between takeoff clearances on same physical runway
            const lastClearedAt = this._lastTakeoffIssuedByRunway.get(rwy.index) || -Infinity;
            if (simTimeSec - lastClearedAt < 10) return;

            const avail = session.runwayManager.checkAvailability(ac.assignedRunway, ac.id, 'TAKEOFF');
            if (!avail.ok) return;

            const wake = session.runwayManager.checkWakeSeparation(
                ac.assignedRunway,
                ac,
                'TAKEOFF',
                simTimeSec,
                { isIntersection: Boolean(ac.isIntersectionDeparture) }
            );
            if (!wake.ok) return;

            const waitSec = simTimeSec - (ac.holdWaitSinceSec || simTimeSec);
            const starved = waitSec >= this.maxDepartureWaitSec;
            const protectKm = this.sequencingPolicy === TOWER_SEQUENCING_POLICY.ARRIVAL_PRIORITY
                ? this.arrivalProtectionKm * 1.35
                : (this.sequencingPolicy === TOWER_SEQUENCING_POLICY.DEPARTURE_PRIORITY
                    ? this.arrivalProtectionKm * 0.55
                    : this.arrivalProtectionKm);

            const arrivalNear = !starved && this._hasApproachingArrival(session, aircraftList, ac.assignedRunway, protectKm);
            if (arrivalNear) {
                // Line up and wait if runway is clear and arrival isn't inside 2 NM
                const veryClose = this._hasApproachingArrival(session, aircraftList, ac.assignedRunway, 3.7);
                if (!veryClose && ac.groundOperationalState === S.HOLDING_AT_RUNWAY && !ac.lineupCleared) {
                    session.execute(`${ac.callsign} LUW ${ac.assignedRunway}`, { actor: 'AUTO_TWR' });
                }
                return;
            }

            const res = session.execute(`${ac.callsign} TO ${ac.assignedRunway}`, { actor: 'AUTO_TWR' });
            if (res.success) {
                this._lastTakeoffIssuedByRunway.set(rwy.index, simTimeSec);
            }
        });
    }

    _automateGroundSequence(session, aircraftList, simTimeSec) {
        // Resolve any active ground conflicts first via give-way / hold / resume
        if (session.conflictManager && Array.isArray(session.conflictManager.conflicts)) {
            session.conflictManager.conflicts.forEach((c) => {
                if (c.type === 'HEAD_ON' && c.callsigns.length === 2) {
                    const a = session.aircraft.findByCallsign(c.callsigns[0]);
                    const b = session.aircraft.findByCallsign(c.callsigns[1]);
                    if (a && b && !a.giveWayTargetCallsign && !b.giveWayTargetCallsign) {
                        const yielder = a.operationalPhase === OPERATIONAL_PHASE.ARRIVAL ? b : a;
                        const keeper = yielder === a ? b : a;
                        session.execute(`${yielder.callsign} GIVEWAY ${keeper.callsign}`, { actor: 'AUTO_GND' });
                    }
                }
            });
        }

        aircraftList.forEach((ac) => {
            if (ac.groundOperationalState === S.REQUESTING_STARTUP) {
                session.execute(`${ac.callsign} START`, { actor: 'AUTO_GND' });
            } else if (ac.groundOperationalState === S.REQUESTING_PUSHSTART) {
                session.execute(`${ac.callsign} PUSHSTART`, { actor: 'AUTO_GND' });
            } else if (ac.groundOperationalState === S.READY_TO_TAXI && ac.assignedRunway) {
                session.execute(`${ac.callsign} TAXI RWY ${ac.assignedRunway}`, { actor: 'AUTO_GND' });
            } else if (ac.groundOperationalState === S.REQUESTING_ARRIVAL_TAXI) {
                if (!ac.parkingBayIdentifier && session.parkingManager) {
                    const stand = session.parkingManager.findAvailableStand(ac.performance, {
                        callsign: ac.callsign,
                        operationCategory: ac.operationCategory,
                        airlineCode: ac.airlineCode,
                        phase: 'ARRIVAL',
                        requireConnected: true
                    });
                    if (stand) {
                        ac.assignedStandId = stand.standId;
                        ac.parkingBayIdentifier = stand.identifier;
                    }
                }
                if (ac.parkingBayIdentifier) {
                    session.execute(`${ac.callsign} TAXI BAY ${ac.parkingBayIdentifier}`, { actor: 'AUTO_GND' });
                }
            } else if (ac.groundOperationalState === S.HOLDING_SHORT && ac.assignedRoute && session.coordinationManager) {
                const pending = (ac.assignedRoute.runwayCrossings || []).find((c) => !c.consumed);
                if (!pending) return;
                const rwyName = pending.runwayNames[0] || pending.runwayName;
                if (session.runwayManager && session.runwayManager.isGroundReleased(pending.runwayIndex)) {
                    session.execute(`${ac.callsign} CROSS ${rwyName}`, { actor: 'AUTO_GND' });
                    return;
                }
                const existing = session.coordinationManager.getCrossingForAircraft(ac.id, pending.runwayIndex);
                if (!existing) {
                    session.execute(`REQCROSS ${ac.callsign} ${rwyName}`, { actor: 'AUTO_GND' });
                } else if (existing.status === COORD_STATUS.APPROVED) {
                    session.execute(`${ac.callsign} CROSS ${rwyName}`, { actor: 'AUTO_GND' });
                }
            }
        });
    }
}
