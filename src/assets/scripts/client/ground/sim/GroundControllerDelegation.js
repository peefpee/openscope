import { GROUND_OPERATIONAL_STATE as S } from '../GroundAircraftModel';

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

        const aircraftList = session.getAircraft();
        aircraftList.forEach((ac) => {
            if (this.role === CONTROLLER_ROLE.GROUND_ONLY) {
                this._automateTower(session, ac);
            } else if (this.role === CONTROLLER_ROLE.TOWER_ONLY) {
                this._automateGround(session, ac);
            }
        });
    }

    _automateTower(session, ac) {
        if (ac.groundOperationalState === S.HOLDING_SHORT && ac.assignedRoute) {
            const pending = (ac.assignedRoute.runwayCrossings || []).find((c) => !c.consumed);
            if (pending) {
                const rwyName = pending.runwayNames[0] || pending.runwayName;
                const avail = session.runwayManager.checkAvailability(pending.runwayIndex, ac.id, 'CROSSING');
                if (avail.ok) {
                    session.execute(`${ac.callsign} CROSS ${rwyName}`, { actor: 'AUTO_TWR' });
                }
            }
        } else if (ac.groundOperationalState === S.HOLDING_AT_RUNWAY && ac.assignedRunway) {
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
        }
    }
}
