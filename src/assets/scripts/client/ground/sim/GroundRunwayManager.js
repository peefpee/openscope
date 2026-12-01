import { pointToSegmentDistanceKm, segmentsIntersect } from './GroundAircraftPerformance';

export const RUNWAY_STATUS = Object.freeze({
    AVAILABLE: 'AVAILABLE',
    RESERVED: 'RESERVED',
    OCCUPIED: 'OCCUPIED',
    ARRIVAL_APPROACHING: 'ARRIVAL_APPROACHING',
    DEPARTURE_ROLLING: 'DEPARTURE_ROLLING',
    CROSSING: 'CROSSING',
    CLOSED: 'CLOSED'
});

export default class GroundRunwayManager {
    constructor(graph, activeRunways = []) {
        this.graph = graph;
        this.physicalRunways = (graph.runways || []).map((corridor) => ({
            index: corridor.index,
            id: corridor.id,
            name: corridor.name,
            names: corridor.names,
            corridor,
            closed: false,
            activeDepartureDirection: null,
            activeArrivalDirection: null,
            occupants: new Map(),
            reservation: null,
            intersectingIndexes: new Set()
        }));

        this._detectIntersections();
        this.setActiveRunways(activeRunways);
    }

    _detectIntersections() {
        for (let i = 0; i < this.physicalRunways.length; i += 1) {
            for (let j = i + 1; j < this.physicalRunways.length; j += 1) {
                const a = this.physicalRunways[i].corridor;
                const b = this.physicalRunways[j].corridor;
                if (segmentsIntersect(a.p0, a.p1, b.p0, b.p1)) {
                    this.physicalRunways[i].intersectingIndexes.add(j);
                    this.physicalRunways[j].intersectingIndexes.add(i);
                }
            }
        }
    }

    setActiveRunways(activeRunways = []) {
        this.physicalRunways.forEach((rwy) => {
            rwy.activeDepartureDirection = null;
            rwy.activeArrivalDirection = null;
        });

        activeRunways.forEach((sel) => {
            const dir = String((sel && (sel.direction || sel)) || '').trim().toUpperCase();
            if (!dir) return;
            const rwy = this.getPhysicalRunway(dir);
            if (rwy) {
                rwy.activeDepartureDirection = dir;
                rwy.activeArrivalDirection = dir;
            }
        });
    }

    getPhysicalRunway(designatorOrIndex) {
        if (typeof designatorOrIndex === 'number') {
            return this.physicalRunways[designatorOrIndex] || null;
        }
        const target = String(designatorOrIndex || '').trim().toUpperCase();
        if (!target) return null;

        return this.physicalRunways.find((r) => r.names.includes(target) || r.name === target) || null;
    }

    getActiveDirections() {
        const dirs = [];
        this.physicalRunways.forEach((r) => {
            if (!r.closed && r.activeDepartureDirection) dirs.push(r.activeDepartureDirection);
        });

        return dirs;
    }

    setClosed(designator, closed) {
        const rwy = this.getPhysicalRunway(designator);
        if (!rwy) return false;
        rwy.closed = Boolean(closed);

        return true;
    }

    isPointInsideProtection(pos, rwyIndex, footprintRadiusKm = 0.02) {
        const rwy = this.physicalRunways[rwyIndex];
        if (!rwy) return false;
        const { distance, t } = pointToSegmentDistanceKm(pos, rwy.corridor.p0, rwy.corridor.p1);

        return t >= -0.02 && t <= 1.02 && distance <= rwy.corridor.protectionHalfWidthKm + footprintRadiusKm;
    }

    updateOccupancy(aircraftList) {
        this.physicalRunways.forEach((rwy) => {
            rwy.occupants.clear();
        });

        aircraftList.forEach((ac) => {
            if (ac.groundOperationalState === 'AIRBORNE' ||
                ac.groundOperationalState === 'DEPARTURE_COMPLETE' ||
                ac.groundOperationalState === 'ARRIVAL_COMPLETE' ||
                ac.groundOperationalState === 'INBOUND' ||
                ac.groundOperationalState === 'FINAL_APPROACH' ||
                ac.groundOperationalState === 'LANDING_CLEARED' ||
                ac.groundOperationalState === 'GOING_AROUND') {
                return;
            }

            const pos = ac.localRadarCoordinates;
            const radius = (ac.performance && ac.performance.footprintRadiusKm) || 0.022;
            this.physicalRunways.forEach((rwy) => {
                if (this.isPointInsideProtection(pos, rwy.index, radius)) {
                    rwy.occupants.set(ac.id, {
                        aircraftId: ac.id,
                        callsign: ac.callsign,
                        state: ac.groundOperationalState
                    });
                }
            });
        });

        // Clear stale reservations if aircraft left/completed
        const activeIds = new Set(aircraftList.map((a) => a.id));
        this.physicalRunways.forEach((rwy) => {
            if (rwy.reservation && !activeIds.has(rwy.reservation.aircraftId)) {
                rwy.reservation = null;
            }
        });
    }

    checkAvailability(designatorOrIndex, aircraftId, operationType) {
        const rwy = this.getPhysicalRunway(designatorOrIndex);
        if (!rwy) {
            return { ok: false, reason: `Unknown runway ${designatorOrIndex}` };
        }
        if (rwy.closed) {
            return { ok: false, reason: `Runway ${rwy.name} is closed` };
        }

        const otherOccupants = [...rwy.occupants.values()].filter((o) => o.aircraftId !== aircraftId);
        if (otherOccupants.length > 0) {
            return {
                ok: false,
                reason: `Runway ${rwy.name} is occupied by ${otherOccupants.map((o) => o.callsign).join(', ')}`
            };
        }

        if (rwy.reservation && rwy.reservation.aircraftId !== aircraftId) {
            // Allow lining up behind an arriving aircraft only if not on final? Conservative: block if reserved.
            return {
                ok: false,
                reason: `Runway ${rwy.name} is reserved for ${rwy.reservation.callsign} (${rwy.reservation.type})`
            };
        }

        // Check intersecting runways
        const intersectingConflict = [...rwy.intersectingIndexes].find((idx) => {
            const other = this.physicalRunways[idx];
            if (!other) return false;
            const occ = [...other.occupants.values()].filter((o) => o.aircraftId !== aircraftId);
            if (occ.length > 0) return true;
            if (other.reservation && other.reservation.aircraftId !== aircraftId) {
                return operationType === 'TAKEOFF' || operationType === 'LANDING' ||
                    other.reservation.type === 'TAKEOFF' || other.reservation.type === 'LANDING';
            }
            return false;
        });

        if (intersectingConflict != null) {
            const other = this.physicalRunways[intersectingConflict];
            return {
                ok: false,
                reason: `Intersecting runway ${other.name} has conflicting traffic`
            };
        }

        return { ok: true, runway: rwy };
    }

    reserve(designatorOrIndex, aircraft, type) {
        const rwy = this.getPhysicalRunway(designatorOrIndex);
        if (!rwy) return false;
        rwy.reservation = {
            aircraftId: aircraft.id,
            callsign: aircraft.callsign,
            type
        };

        return true;
    }

    releaseReservation(aircraftId, designatorOrIndex = null) {
        this.physicalRunways.forEach((rwy) => {
            if (designatorOrIndex != null) {
                const target = this.getPhysicalRunway(designatorOrIndex);
                if (target !== rwy) return;
            }
            if (rwy.reservation && rwy.reservation.aircraftId === aircraftId) {
                rwy.reservation = null;
            }
        });
    }

    getStatus(rwyIndex) {
        const rwy = this.physicalRunways[rwyIndex];
        if (!rwy) return RUNWAY_STATUS.CLOSED;
        if (rwy.closed) return RUNWAY_STATUS.CLOSED;
        const occ = [...rwy.occupants.values()];
        if (occ.some((o) => o.state === 'TAKEOFF_ROLL')) return RUNWAY_STATUS.DEPARTURE_ROLLING;
        if (occ.some((o) => o.state === 'CROSSING_RUNWAY')) return RUNWAY_STATUS.CROSSING;
        if (occ.length > 0) return RUNWAY_STATUS.OCCUPIED;
        if (rwy.reservation) {
            if (rwy.reservation.type === 'LANDING') return RUNWAY_STATUS.ARRIVAL_APPROACHING;
            return RUNWAY_STATUS.RESERVED;
        }

        return RUNWAY_STATUS.AVAILABLE;
    }

    getSummary() {
        return this.physicalRunways.map((rwy) => ({
            index: rwy.index,
            name: rwy.name,
            names: rwy.names,
            activeDeparture: rwy.activeDepartureDirection,
            activeArrival: rwy.activeArrivalDirection,
            status: this.getStatus(rwy.index),
            occupants: [...rwy.occupants.values()].map((o) => o.callsign),
            reservedBy: rwy.reservation ? rwy.reservation.callsign : null
        }));
    }
}
