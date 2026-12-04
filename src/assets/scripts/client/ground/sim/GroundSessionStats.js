export default class GroundSessionStats {
    constructor() {
        this.schemaVersion = 1;
        this.departuresCompleted = 0;
        this.arrivalsCompleted = 0;
        this.aircraftParked = 0;
        this.runwayCrossings = 0;
        this.goArounds = 0;
        this.groundConflicts = 0;
        this.runwayIncursions = 0;
        this.invalidClearances = 0;
        this.maxQueueLength = 0;

        this._departureWaitSamplesSec = [];
        this._taxiTimeSamplesSec = [];
        this._runwayOccupancySamplesSec = [];
        this._seenConflictKeys = new Set();
        this._seenIncursionKeys = new Set();
    }

    recordDepartureWait(waitSec) {
        if (Number.isFinite(waitSec) && waitSec >= 0) {
            this._departureWaitSamplesSec.push(waitSec);
        }
    }

    recordTaxiTime(taxiSec) {
        if (Number.isFinite(taxiSec) && taxiSec >= 0) {
            this._taxiTimeSamplesSec.push(taxiSec);
        }
    }

    recordRunwayOccupancy(occSec) {
        if (Number.isFinite(occSec) && occSec >= 0) {
            this._runwayOccupancySamplesSec.push(occSec);
        }
    }

    recordQueueLength(len) {
        if (Number.isFinite(len) && len > this.maxQueueLength) {
            this.maxQueueLength = len;
        }
    }

    recordConflictReport(report = {}) {
        (report.conflicts || []).forEach((c) => {
            if (c.severity === 'INFO') return;
            const key = `${c.type}:${(c.callsigns || []).slice().sort().join('|')}`;
            if (!this._seenConflictKeys.has(key)) {
                this._seenConflictKeys.add(key);
                this.groundConflicts += 1;
            }
        });
        (report.incursions || []).forEach((inc) => {
            const key = `${inc.runway}:${(inc.callsigns || []).slice().sort().join('|')}`;
            if (!this._seenIncursionKeys.has(key)) {
                this._seenIncursionKeys.add(key);
                this.runwayIncursions += 1;
            }
        });
    }

    _avg(arr) {
        if (!arr.length) return 0;
        return Math.round((arr.reduce((sum, v) => sum + v, 0) / arr.length) * 10) / 10;
    }

    getSummary(simTimeSec = 0, currentQueueLength = 0) {
        const hours = Math.max(simTimeSec / 3600, 1 / 60);
        const totalOps = this.departuresCompleted + this.arrivalsCompleted;
        return {
            schemaVersion: this.schemaVersion,
            simTimeSec: Math.round(simTimeSec),
            departuresCompleted: this.departuresCompleted,
            arrivalsCompleted: this.arrivalsCompleted,
            aircraftParked: this.aircraftParked,
            avgDepartureWaitSec: this._avg(this._departureWaitSamplesSec),
            avgTaxiTimeSec: this._avg(this._taxiTimeSamplesSec),
            avgRunwayOccupancySec: this._avg(this._runwayOccupancySamplesSec),
            runwayCrossings: this.runwayCrossings,
            goArounds: this.goArounds,
            groundConflicts: this.groundConflicts,
            runwayIncursions: this.runwayIncursions,
            invalidClearances: this.invalidClearances,
            throughputPerHour: Math.round((totalOps / hours) * 10) / 10,
            currentQueueLength,
            maxQueueLength: this.maxQueueLength
        };
    }
}
