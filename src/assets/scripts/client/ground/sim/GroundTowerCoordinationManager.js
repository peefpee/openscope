import { RUNWAY_OWNERSHIP } from './GroundRunwayManager';

export const COORD_STATUS = Object.freeze({
    PENDING: 'PENDING',
    STANDBY: 'STANDBY',
    APPROVED: 'APPROVED',
    IN_PROGRESS: 'IN_PROGRESS',
    COMPLETED: 'COMPLETED',
    DENIED: 'DENIED',
    CANCELLED: 'CANCELLED',
    EXPIRED: 'EXPIRED'
});

const ACTIVE_REQUEST_STATES = new Set([
    COORD_STATUS.PENDING,
    COORD_STATUS.STANDBY,
    COORD_STATUS.APPROVED,
    COORD_STATUS.IN_PROGRESS
]);

export default class GroundTowerCoordinationManager {
    constructor(options = {}) {
        this.approvalDurationSec = Math.max(15, Number(options.approvalDurationSec ?? 60));
        this.onMessage = typeof options.onMessage === 'function' ? options.onMessage : (() => {});
        this._seq = 1;
        this.crossingRequests = [];
        this.releaseRequests = [];
        this.messages = [];
    }

    _recordMessage(from, to, text, simTimeSec = 0, kind = 'COORD') {
        const msg = {
            id: `coord_msg_${this.messages.length + 1}`,
            simTimeSec,
            from,
            to,
            text,
            kind
        };
        this.messages.push(msg);
        if (this.messages.length > 100) this.messages.shift();
        this.onMessage(msg);
        return msg;
    }

    getPendingCrossings() {
        return this.crossingRequests.filter((r) => ACTIVE_REQUEST_STATES.has(r.status));
    }

    getPendingReleases() {
        return this.releaseRequests.filter((r) => r.status === COORD_STATUS.PENDING);
    }

    getCrossingForAircraft(aircraftId, physicalRunwayIndex = null) {
        return this.crossingRequests.find((r) => {
            if (r.aircraftId !== aircraftId || !ACTIVE_REQUEST_STATES.has(r.status)) return false;
            return physicalRunwayIndex == null || r.physicalRunwayIndex === physicalRunwayIndex;
        }) || null;
    }

    requestCrossing({
        aircraft,
        runway,
        crossingOccurrenceIndex = 0,
        routeRevision = 0,
        simTimeSec = 0,
        requestedBy = 'GND'
    }) {
        if (!aircraft || !runway) return { ok: false, error: 'Aircraft and runway are required.' };

        const existing = this.crossingRequests.find((r) =>
            r.aircraftId === aircraft.id &&
            r.physicalRunwayIndex === runway.index &&
            r.crossingOccurrenceIndex === crossingOccurrenceIndex &&
            r.routeRevision === routeRevision &&
            ACTIVE_REQUEST_STATES.has(r.status)
        );
        if (existing) {
            return { ok: true, request: existing, duplicate: true };
        }

        const req = {
            id: `xreq_${this._seq++}`,
            aircraftId: aircraft.id,
            callsign: aircraft.callsign,
            physicalRunwayIndex: runway.index,
            runwayName: runway.name,
            crossingOccurrenceIndex,
            routeRevision,
            requestedBy,
            requestedAt: simTimeSec,
            approvedAt: null,
            expiresAt: null,
            authorizingController: null,
            status: COORD_STATUS.PENDING,
            statusReason: null,
            lastStandbyNotifiedAt: -Infinity
        };

        this.crossingRequests.push(req);
        this._recordMessage(
            requestedBy,
            'TWR',
            `Request crossing runway ${runway.name} for ${aircraft.callsign}.`,
            simTimeSec,
            'CROSS_REQ'
        );

        return { ok: true, request: req };
    }

    approveCrossing(requestId, { runwayManager, simTimeSec = 0, controller = 'TWR' } = {}) {
        const req = this.crossingRequests.find((r) => r.id === requestId);
        if (!req || ![COORD_STATUS.PENDING, COORD_STATUS.STANDBY].includes(req.status)) {
            return { ok: false, error: 'No pending crossing request to approve.' };
        }

        if (runwayManager) {
            const avail = runwayManager.checkAvailability(req.physicalRunwayIndex, req.aircraftId, 'CROSSING');
            if (!avail.ok) {
                return { ok: false, error: avail.reason };
            }
            runwayManager.reserve(req.physicalRunwayIndex, { id: req.aircraftId, callsign: req.callsign }, 'CROSSING');
        }

        req.status = COORD_STATUS.APPROVED;
        req.approvedAt = simTimeSec;
        req.expiresAt = simTimeSec + this.approvalDurationSec;
        req.authorizingController = controller;
        req.statusReason = 'Approved';

        this._recordMessage(
            controller,
            'GND',
            `Crossing runway ${req.runwayName} approved for ${req.callsign}.`,
            simTimeSec,
            'CROSS_APPROVED'
        );

        return { ok: true, request: req };
    }

    standbyCrossing(requestId, reason = 'traffic', simTimeSec = 0, controller = 'TWR') {
        const req = this.crossingRequests.find((r) => r.id === requestId);
        if (!req || ![COORD_STATUS.PENDING, COORD_STATUS.STANDBY].includes(req.status)) {
            return { ok: false, error: 'No pending crossing request.' };
        }
        const changed = req.status !== COORD_STATUS.STANDBY || req.statusReason !== reason;
        req.status = COORD_STATUS.STANDBY;
        req.statusReason = reason;
        if (changed || simTimeSec - req.lastStandbyNotifiedAt >= 15) {
            req.lastStandbyNotifiedAt = simTimeSec;
            this._recordMessage(
                controller,
                'GND',
                `Standby crossing runway ${req.runwayName} for ${req.callsign} (${reason}).`,
                simTimeSec,
                'CROSS_STANDBY'
            );
        }
        return { ok: true, request: req };
    }

    denyCrossing(requestId, reason = 'Unable', { runwayManager, simTimeSec = 0, controller = 'TWR' } = {}) {
        const req = this.crossingRequests.find((r) => r.id === requestId);
        if (!req || !ACTIVE_REQUEST_STATES.has(req.status)) {
            return { ok: false, error: 'No active crossing request to deny.' };
        }
        if (req.status === COORD_STATUS.IN_PROGRESS) {
            return { ok: false, error: `${req.callsign} is already actively crossing runway ${req.runwayName}.` };
        }
        if (runwayManager) runwayManager.releaseReservation(req.aircraftId, req.physicalRunwayIndex);
        req.status = COORD_STATUS.DENIED;
        req.statusReason = reason;
        this._recordMessage(
            controller,
            'GND',
            `Unable crossing runway ${req.runwayName} for ${req.callsign}: ${reason}.`,
            simTimeSec,
            'CROSS_DENIED'
        );
        return { ok: true, request: req };
    }

    cancelCrossing(aircraftId, physicalRunwayIndex, { runwayManager, simTimeSec = 0, reason = 'Cancelled by Ground' } = {}) {
        const req = this.crossingRequests.find((r) =>
            r.aircraftId === aircraftId &&
            r.physicalRunwayIndex === physicalRunwayIndex &&
            ACTIVE_REQUEST_STATES.has(r.status)
        );
        if (!req) return { ok: false, error: 'No active crossing request found.' };
        if (req.status === COORD_STATUS.IN_PROGRESS) {
            return { ok: false, error: `Cannot cancel crossing: ${req.callsign} is already on runway ${req.runwayName}.` };
        }
        if (runwayManager) runwayManager.releaseReservation(req.aircraftId, req.physicalRunwayIndex);
        req.status = COORD_STATUS.CANCELLED;
        req.statusReason = reason;
        this._recordMessage(
            'GND',
            'TWR',
            `Cancel crossing request runway ${req.runwayName} for ${req.callsign}.`,
            simTimeSec,
            'CROSS_CANCELLED'
        );
        return { ok: true, request: req };
    }

    invalidateRouteCrossings(aircraftId, newRouteRevision, { runwayManager, simTimeSec = 0 } = {}) {
        this.crossingRequests.forEach((req) => {
            if (req.aircraftId === aircraftId &&
                req.routeRevision !== newRouteRevision &&
                [COORD_STATUS.PENDING, COORD_STATUS.STANDBY, COORD_STATUS.APPROVED].includes(req.status)) {
                if (runwayManager && req.status === COORD_STATUS.APPROVED) {
                    runwayManager.releaseReservation(req.aircraftId, req.physicalRunwayIndex);
                }
                req.status = COORD_STATUS.CANCELLED;
                req.statusReason = 'Route amended';
                this._recordMessage(
                    'GND',
                    'TWR',
                    `Crossing request runway ${req.runwayName} for ${req.callsign} cancelled (route amended).`,
                    simTimeSec,
                    'CROSS_INVALIDATED'
                );
            }
        });
    }

    getValidApprovalForCross(aircraftId, physicalRunwayIndex, crossingOccurrenceIndex, routeRevision, simTimeSec = 0) {
        return this.crossingRequests.find((r) =>
            r.aircraftId === aircraftId &&
            r.physicalRunwayIndex === physicalRunwayIndex &&
            r.crossingOccurrenceIndex === crossingOccurrenceIndex &&
            r.routeRevision === routeRevision &&
            r.status === COORD_STATUS.APPROVED &&
            (r.expiresAt == null || simTimeSec <= r.expiresAt)
        ) || null;
    }

    markCrossingInProgress(requestId) {
        const req = this.crossingRequests.find((r) => r.id === requestId);
        if (req && req.status === COORD_STATUS.APPROVED) {
            req.status = COORD_STATUS.IN_PROGRESS;
        }
    }

    completeCrossing(aircraftId, physicalRunwayIndex, { runwayManager, simTimeSec = 0 } = {}) {
        const req = this.crossingRequests.find((r) =>
            r.aircraftId === aircraftId &&
            r.physicalRunwayIndex === physicalRunwayIndex &&
            [COORD_STATUS.APPROVED, COORD_STATUS.IN_PROGRESS].includes(r.status)
        );
        if (!req) return null;
        req.status = COORD_STATUS.COMPLETED;
        req.statusReason = 'Vacated';
        if (runwayManager) runwayManager.releaseReservation(aircraftId, physicalRunwayIndex);
        this._recordMessage(
            'GND',
            'TWR',
            `${req.callsign} clear of runway ${req.runwayName}.`,
            simTimeSec,
            'CROSS_COMPLETE'
        );
        return req;
    }

    requestRelease({ runway, runwayManager, simTimeSec = 0, requestedBy = 'GND' }) {
        if (!runway) return { ok: false, error: 'Unknown runway.' };
        if (runway.ownership === RUNWAY_OWNERSHIP.GROUND_RELEASED) {
            return { ok: false, error: `Runway ${runway.name} is already released to Ground.` };
        }
        const existing = this.releaseRequests.find(
            (r) => r.physicalRunwayIndex === runway.index && r.status === COORD_STATUS.PENDING
        );
        if (existing) return { ok: true, request: existing, duplicate: true };

        runwayManager.setOwnership(runway.index, RUNWAY_OWNERSHIP.RELEASE_PENDING, simTimeSec);
        const req = {
            id: `rreq_${this._seq++}`,
            physicalRunwayIndex: runway.index,
            runwayName: runway.name,
            requestedBy,
            requestedAt: simTimeSec,
            status: COORD_STATUS.PENDING,
            statusReason: null
        };
        this.releaseRequests.push(req);
        this._recordMessage(
            requestedBy,
            'TWR',
            `Request temporary release of runway ${runway.name} to Ground.`,
            simTimeSec,
            'RELEASE_REQ'
        );
        return { ok: true, request: req };
    }

    approveRelease(requestIdOrRunwayIdx, { runwayManager, aircraftList = [], simTimeSec = 0, controller = 'TWR' } = {}) {
        const req = this.releaseRequests.find(
            (r) => (r.id === requestIdOrRunwayIdx || r.physicalRunwayIndex === requestIdOrRunwayIdx) &&
                r.status === COORD_STATUS.PENDING
        );
        const rwyIdx = req ? req.physicalRunwayIndex : requestIdOrRunwayIdx;
        const rwy = runwayManager.getPhysicalRunway(rwyIdx);
        if (!rwy) return { ok: false, error: 'Unknown runway.' };

        const check = runwayManager.canReleaseToGround(rwy.index, aircraftList, this.getPendingCrossings());
        if (!check.ok) {
            if (req) req.statusReason = check.reason;
            return { ok: false, error: check.reason };
        }

        runwayManager.setOwnership(rwy.index, RUNWAY_OWNERSHIP.GROUND_RELEASED, simTimeSec);
        if (req) {
            req.status = COORD_STATUS.APPROVED;
            req.statusReason = 'Released to Ground';
        }
        this._recordMessage(
            controller,
            'GND',
            `Runway ${rwy.name} released to Ground.`,
            simTimeSec,
            'RELEASE_APPROVED'
        );
        return { ok: true, runway: rwy };
    }

    denyRelease(requestIdOrRunwayIdx, reason = 'Active Tower traffic', { runwayManager, simTimeSec = 0, controller = 'TWR' } = {}) {
        const req = this.releaseRequests.find(
            (r) => (r.id === requestIdOrRunwayIdx || r.physicalRunwayIndex === requestIdOrRunwayIdx) &&
                r.status === COORD_STATUS.PENDING
        );
        if (!req) return { ok: false, error: 'No pending runway release request.' };
        req.status = COORD_STATUS.DENIED;
        req.statusReason = reason;
        if (runwayManager.getOwnership(req.physicalRunwayIndex) === RUNWAY_OWNERSHIP.RELEASE_PENDING) {
            runwayManager.setOwnership(req.physicalRunwayIndex, RUNWAY_OWNERSHIP.TOWER, simTimeSec);
        }
        this._recordMessage(
            controller,
            'GND',
            `Unable release runway ${req.runwayName}: ${reason}.`,
            simTimeSec,
            'RELEASE_DENIED'
        );
        return { ok: true, request: req };
    }

    requestReturnToTower(runway, { runwayManager, aircraftList = [], simTimeSec = 0, initiatedBy = 'GND' } = {}) {
        if (!runway) return { ok: false, error: 'Unknown runway.' };
        if (runway.ownership === RUNWAY_OWNERSHIP.TOWER) {
            return { ok: false, error: `Runway ${runway.name} is already under Tower control.` };
        }
        runwayManager.setOwnership(runway.index, RUNWAY_OWNERSHIP.RETURN_PENDING, simTimeSec);
        const check = runwayManager.canCompleteReturn(runway.index, aircraftList);
        if (check.ok) {
            runwayManager.setOwnership(runway.index, RUNWAY_OWNERSHIP.TOWER, simTimeSec);
            this._recordMessage(
                initiatedBy,
                'TWR',
                `Runway ${runway.name} vacated and returned to Tower control.`,
                simTimeSec,
                'RETURN_COMPLETE'
            );
            return { ok: true, completed: true, runway };
        }
        this._recordMessage(
            initiatedBy,
            'TWR',
            `Runway ${runway.name} return pending: ${check.reason}.`,
            simTimeSec,
            'RETURN_PENDING'
        );
        return { ok: true, completed: false, reason: check.reason, runway };
    }

    promptReturnFromTower(runway, { simTimeSec = 0, controller = 'TWR' } = {}) {
        if (!runway) return { ok: false, error: 'Unknown runway.' };
        if (runway.ownership !== RUNWAY_OWNERSHIP.GROUND_RELEASED) {
            return { ok: false, error: `Runway ${runway.name} is not released to Ground.` };
        }
        this._recordMessage(
            controller,
            'GND',
            `Tower requests return of runway ${runway.name} when traffic clear.`,
            simTimeSec,
            'RETURN_REQUESTED'
        );
        return { ok: true, runway };
    }

    step(session, simTimeSec = 0) {
        const runwayManager = session.runwayManager;
        if (!runwayManager) return;
        const aircraftList = session.getAircraft();

        // 1. Expire unstarted APPROVED crossing approvals (never expire IN_PROGRESS)
        this.crossingRequests.forEach((req) => {
            if (req.status === COORD_STATUS.APPROVED && req.expiresAt != null && simTimeSec > req.expiresAt) {
                req.status = COORD_STATUS.EXPIRED;
                req.statusReason = 'Approval expired';
                runwayManager.releaseReservation(req.aircraftId, req.physicalRunwayIndex);
                this._recordMessage(
                    'TWR',
                    'GND',
                    `Crossing approval runway ${req.runwayName} for ${req.callsign} expired.`,
                    simTimeSec,
                    'CROSS_EXPIRED'
                );
            }
        });

        // 2. Complete RETURN_PENDING runways once clear
        runwayManager.physicalRunways.forEach((rwy) => {
            if (rwy.ownership === RUNWAY_OWNERSHIP.RETURN_PENDING) {
                const check = runwayManager.canCompleteReturn(rwy.index, aircraftList);
                if (check.ok) {
                    runwayManager.setOwnership(rwy.index, RUNWAY_OWNERSHIP.TOWER, simTimeSec);
                    this._recordMessage(
                        'GND',
                        'TWR',
                        `Runway ${rwy.name} vacated and returned to Tower control.`,
                        simTimeSec,
                        'RETURN_COMPLETE'
                    );
                }
            }
        });
    }
}
