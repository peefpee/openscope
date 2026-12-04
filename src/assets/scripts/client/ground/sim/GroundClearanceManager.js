export const CLEARANCE_STATUS = Object.freeze({
    PENDING: 'PENDING',
    ACTIVE: 'ACTIVE',
    CONSUMED: 'CONSUMED',
    COMPLETED: 'COMPLETED',
    CANCELLED: 'CANCELLED',
    REJECTED: 'REJECTED'
});

export const CLEARANCE_TYPE = Object.freeze({
    STARTUP: 'STARTUP',
    PUSHBACK: 'PUSHBACK',
    TAXI: 'TAXI',
    HOLD_POSITION: 'HOLD_POSITION',
    HOLD_SHORT: 'HOLD_SHORT',
    CROSS_RUNWAY: 'CROSS_RUNWAY',
    GIVE_WAY: 'GIVE_WAY',
    FOLLOW: 'FOLLOW',
    LINE_UP: 'LINE_UP',
    TAKEOFF: 'TAKEOFF',
    LANDING: 'LANDING',
    GO_AROUND: 'GO_AROUND',
    VACATE: 'VACATE',
    HANDOFF: 'HANDOFF',
    CONDITIONAL_LINE_UP: 'CONDITIONAL_LINE_UP'
});

export const CONDITIONAL_STATUS = Object.freeze({
    PENDING_CONDITION: 'PENDING_CONDITION',
    TRIGGERED: 'TRIGGERED',
    CANCELLED: 'CANCELLED',
    EXPIRED: 'EXPIRED'
});

export default class GroundClearanceManager {
    constructor() {
        this._seq = 1;
        this.records = new Map();
        this.conditionals = new Map();
    }

    issueConditional({
        aircraftId,
        callsign,
        referencedAircraftId,
        referencedCallsign,
        runwayName,
        runwayIndex = null,
        conditionType = 'BEHIND_TRAFFIC',
        actionType = CLEARANCE_TYPE.LINE_UP,
        simTimeSec = 0,
        expiresInSec = 240
    }) {
        // Cancel any previous pending conditional for the same aircraft
        this.conditionals.forEach((c) => {
            if (c.aircraftId === aircraftId && c.status === CONDITIONAL_STATUS.PENDING_CONDITION) {
                c.status = CONDITIONAL_STATUS.CANCELLED;
                c.cancellationReason = 'Superseded';
                c.completedAt = simTimeSec;
            }
        });

        const id = `cond_${this._seq}`;
        this._seq += 1;
        const record = {
            id,
            aircraftId,
            callsign,
            referencedAircraftId,
            referencedCallsign,
            runwayName,
            runwayIndex,
            conditionType,
            actionType,
            status: CONDITIONAL_STATUS.PENDING_CONDITION,
            issuedAt: simTimeSec,
            expiresAt: simTimeSec + expiresInSec,
            completedAt: null,
            cancellationReason: null
        };
        this.conditionals.set(id, record);
        return record;
    }

    getPendingConditionals(runwayName = null) {
        const list = [];
        this.conditionals.forEach((c) => {
            if (c.status !== CONDITIONAL_STATUS.PENDING_CONDITION) return;
            if (runwayName && c.runwayName !== runwayName) return;
            list.push(c);
        });
        return list;
    }

    getConditionalForAircraft(aircraftId) {
        for (const c of this.conditionals.values()) {
            if (c.aircraftId === aircraftId && c.status === CONDITIONAL_STATUS.PENDING_CONDITION) {
                return c;
            }
        }
        return null;
    }

    cancelConditional(id, reason = 'Cancelled', simTimeSec = 0) {
        const c = this.conditionals.get(id);
        if (!c || c.status !== CONDITIONAL_STATUS.PENDING_CONDITION) return null;
        c.status = CONDITIONAL_STATUS.CANCELLED;
        c.cancellationReason = reason;
        c.completedAt = simTimeSec;
        return c;
    }

    cancelConditionalsForAircraft(aircraftId, reason = 'Cancelled', simTimeSec = 0) {
        const cancelled = [];
        this.conditionals.forEach((c) => {
            if (c.status === CONDITIONAL_STATUS.PENDING_CONDITION &&
                (c.aircraftId === aircraftId || c.referencedAircraftId === aircraftId)) {
                c.status = CONDITIONAL_STATUS.CANCELLED;
                c.cancellationReason = reason;
                c.completedAt = simTimeSec;
                cancelled.push(c);
            }
        });
        return cancelled;
    }

    issue({
        aircraftId,
        callsign,
        type,
        controller = 'GND',
        simTimeSec = 0,
        target = null,
        route = null,
        restrictions = []
    }) {
        const id = `clr_${this._seq}`;
        this._seq += 1;
        const record = {
            id,
            aircraftId,
            callsign,
            type,
            controller,
            issuedAt: simTimeSec,
            target,
            route,
            restrictions: Array.isArray(restrictions) ? restrictions : [],
            status: CLEARANCE_STATUS.ACTIVE,
            completedAt: null,
            cancellationReason: null
        };
        this.records.set(id, record);

        return record;
    }

    consume(id, simTimeSec = 0) {
        const record = this.records.get(id);
        if (!record) return null;
        record.status = CLEARANCE_STATUS.CONSUMED;
        record.completedAt = simTimeSec;

        return record;
    }

    complete(id, simTimeSec = 0) {
        const record = this.records.get(id);
        if (!record) return null;
        record.status = CLEARANCE_STATUS.COMPLETED;
        record.completedAt = simTimeSec;

        return record;
    }

    cancel(id, reason = 'Superseded', simTimeSec = 0) {
        const record = this.records.get(id);
        if (!record) return null;
        record.status = CLEARANCE_STATUS.CANCELLED;
        record.completedAt = simTimeSec;
        record.cancellationReason = reason;

        return record;
    }

    cancelActiveByType(aircraftId, types, reason = 'Superseded', simTimeSec = 0) {
        const typeSet = new Set(Array.isArray(types) ? types : [types]);
        this.records.forEach((record) => {
            if (record.aircraftId === aircraftId &&
                record.status === CLEARANCE_STATUS.ACTIVE &&
                typeSet.has(record.type)) {
                this.cancel(record.id, reason, simTimeSec);
            }
        });
    }

    getActiveForAircraft(aircraftId, type = null) {
        const list = [];
        this.records.forEach((record) => {
            if (record.aircraftId === aircraftId && record.status === CLEARANCE_STATUS.ACTIVE) {
                if (!type || record.type === type) list.push(record);
            }
        });

        return list;
    }

    hasActiveRunwayCrossing(aircraftId, runwayIndex) {
        return this.getActiveForAircraft(aircraftId, CLEARANCE_TYPE.CROSS_RUNWAY)
            .some((rec) => rec.target && rec.target.runwayIndex === runwayIndex);
    }

    consumeRunwayCrossing(aircraftId, runwayIndex, simTimeSec = 0) {
        const active = this.getActiveForAircraft(aircraftId, CLEARANCE_TYPE.CROSS_RUNWAY)
            .find((rec) => rec.target && rec.target.runwayIndex === runwayIndex);
        if (!active) return null;

        return this.consume(active.id, simTimeSec);
    }
}
