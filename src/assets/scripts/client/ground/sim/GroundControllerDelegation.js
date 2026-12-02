import { GROUND_OPERATIONAL_STATE as S } from '../GroundAircraftModel';
import { COORD_STATUS } from './GroundTowerCoordinationManager';

export const CONTROLLER_ROLE = Object.freeze({
    COMBINED: 'COMBINED',
    GROUND_ONLY: 'GROUND_ONLY',
    TOWER_ONLY: 'TOWER_ONLY'
});

export default class GroundControllerDelegation {
    constructor(role = CONTROLLER_ROLE.COMBINED) {
        this.role = Object.values(CONTROLLER_ROLE).includes(role) ? role : CONTROLLER_ROLE.COMBINED;
    }

    setRole(role) {
        if (Object.values(CONTROLLER_ROLE).includes(role)) {
            this.role = role;
        }

        return this.role;
    }

    step(session) {
        if (this.role === CONTROLLER_ROLE.COMBINED) return;

        if (this.role === CONTROLLER_ROLE.GROUND_ONLY && session.coordinationManager) {
            this._automateTowerCoordination(session);
        }

        const aircraftList = session.getAircraft();
        aircraftList.forEach((ac) => {
            if (this.role === CONTROLLER_ROLE.GROUND_ONLY) {
                this._automateTower(session, ac);
            } else if (this.role === CONTROLLER_ROLE.TOWER_ONLY) {
                this._automateGround(session, ac);
            }
        });
    }

    _automateTowerCoordination(session) {
        const coord = session.coordinationManager;
        const simTimeSec = session.clock ? session.clock.simTimeSec : 0;

        coord.getPendingCrossings().forEach((req) => {
            if (![COORD_STATUS.PENDING, COORD_STATUS.STANDBY].includes(req.status)) return;
            const avail = session.runwayManager.checkAvailability(req.physicalRunwayIndex, req.aircraftId, 'CROSSING');
            if (avail.ok) {
                coord.approveCrossing(req.id, {
                    runwayManager: session.runwayManager,
                    simTimeSec,
                    controller: 'AUTO_TWR'
                });
            } else {
                coord.standbyCrossing(req.id, avail.reason, simTimeSec, 'AUTO_TWR');
            }
        });

        coord.getPendingReleases().forEach((req) => {
            const res = coord.approveRelease(req.id, {
                runwayManager: session.runwayManager,
                aircraftList: session.getAircraft(),
                simTimeSec,
                controller: 'AUTO_TWR'
            });
            if (!res.ok) {
                // Keep pending or deny if blocked by active traffic
                req.statusReason = res.error;
            }
        });
    }

    _automateTower(session, ac) {
        // Note: AI Tower NEVER automatically issues CROSS; Ground must REQCROSS and then issue CROSS.
        if (ac.groundOperationalState === S.HOLDING_AT_RUNWAY && ac.assignedRunway) {
            const avail = session.runwayManager.checkAvailability(ac.assignedRunway, ac.id, 'TAKEOFF');
            if (avail.ok) {
                session.execute(`${ac.callsign} TO ${ac.assignedRunway}`, { actor: 'AUTO_TWR' });
            }
        } else if (ac.groundOperationalState === S.FINAL_APPROACH && !ac.landingCleared && ac.assignedRunway) {
            const avail = session.runwayManager.checkAvailability(ac.assignedRunway, ac.id, 'LANDING');
            if (avail.ok) {
                session.execute(`${ac.callsign} LAND ${ac.assignedRunway}`, { actor: 'AUTO_TWR' });
            }
        }
    }

    _automateGround(session, ac) {
        if (ac.groundOperationalState === S.REQUESTING_STARTUP) {
            session.execute(`${ac.callsign} START`, { actor: 'AUTO_GND' });
        } else if (ac.groundOperationalState === S.REQUESTING_PUSHSTART) {
            session.execute(`${ac.callsign} PUSHSTART`, { actor: 'AUTO_GND' });
        } else if (ac.groundOperationalState === S.READY_TO_TAXI && ac.assignedRunway) {
            session.execute(`${ac.callsign} TAXI RWY ${ac.assignedRunway}`, { actor: 'AUTO_GND' });
        } else if (ac.groundOperationalState === S.REQUESTING_ARRIVAL_TAXI && ac.parkingBayIdentifier) {
            session.execute(`${ac.callsign} TAXI BAY ${ac.parkingBayIdentifier}`, { actor: 'AUTO_GND' });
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
    }
}
