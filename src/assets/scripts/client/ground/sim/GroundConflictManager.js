import { angleDiffDegrees, distanceKm, headingDegrees, knotsToKmPerSec } from './GroundAircraftPerformance';
import { computeAircraftOBB, obbsOverlap } from './GroundGeometryHelpers';

export const DIFFICULTY_MODE = Object.freeze({
    TRAINING: 'TRAINING',
    REALISTIC: 'REALISTIC'
});

export const CONFLICT_TYPE = Object.freeze({
    PROXIMITY: 'PROXIMITY',
    PREDICTED_CONFLICT: 'PREDICTED_CONFLICT',
    HEAD_ON: 'HEAD_ON',
    CROSSING_CONFLICT: 'CROSSING_CONFLICT',
    PUSHBACK_CONFLICT: 'PUSHBACK_CONFLICT',
    BLOCKED_TAXIWAY: 'BLOCKED_TAXIWAY',
    RUNWAY_INCURSION: 'RUNWAY_INCURSION',
    CIRCULAR_GIVEWAY: 'CIRCULAR_GIVEWAY'
});

const AIRBORNE_STATES = new Set([
    'AIRBORNE',
    'DEPARTURE_COMPLETE',
    'ARRIVAL_COMPLETE',
    'INBOUND',
    'FINAL_APPROACH',
    'LANDING_CLEARED',
    'GOING_AROUND'
]);

const PUSHBACK_STATES = new Set([
    'PUSHING_BACK',
    'PUSHING_BACK_AND_STARTING'
]);

export default class GroundConflictManager {
    constructor(options = {}) {
        this.difficulty = options.difficulty === DIFFICULTY_MODE.REALISTIC ?
            DIFFICULTY_MODE.REALISTIC :
            DIFFICULTY_MODE.TRAINING;
        this.lookaheadSec = Number.isFinite(Number(options.lookaheadSec)) ? Number(options.lookaheadSec) : 8;
        this.conflicts = [];
        this.deadlocks = [];
        this.incursions = [];
        this.holdStopIds = new Set();
        this.occupiedNodes = new Map();
        this.occupiedEdges = new Map();
        this.deadlockRecoveries = [];
    }

    setDifficulty(mode) {
        this.difficulty = mode === DIFFICULTY_MODE.REALISTIC ?
            DIFFICULTY_MODE.REALISTIC :
            DIFFICULTY_MODE.TRAINING;
    }

    setLookaheadSec(sec) {
        const val = Number(sec);
        if (Number.isFinite(val) && val >= 2 && val <= 30) {
            this.lookaheadSec = val;
        }
    }

    _getAircraftOBB(ac, pos = ac.localRadarCoordinates, heading = ac.heading, marginM = 6) {
        const perf = ac.performance || {};
        const span = perf.wingspanM || 35;
        const len = perf.lengthM || 38;
        return computeAircraftOBB(pos.x, pos.y, heading, span, len, marginM);
    }

    _predictPositionAlongRoute(ac, dtSec) {
        const pos = ac.localRadarCoordinates;
        const speedKmS = knotsToKmPerSec(ac.groundSpeed || 0);
        if (speedKmS <= 0) {
            return { x: pos.x, y: pos.y, heading: ac.heading || 0 };
        }

        // Pushback moves opposite to nose heading (or towards pushbackPlan.targetPos)
        if (PUSHBACK_STATES.has(ac.groundOperationalState) && ac.pushbackPlan && ac.pushbackPlan.targetPos) {
            const target = ac.pushbackPlan.targetPos;
            const d = distanceKm(pos, target);
            const step = Math.min(d, speedKmS * dtSec);
            const moveHdg = headingDegrees(pos, target);
            const rad = (moveHdg * Math.PI) / 180;
            return {
                x: pos.x + Math.sin(rad) * step,
                y: pos.y + Math.cos(rad) * step,
                heading: ac.heading || 0
            };
        }

        const route = ac.assignedRoute;
        if (route && Array.isArray(route.waypoints) && ac.routeWaypointIndex < route.waypoints.length) {
            let remaining = speedKmS * dtSec;
            let cur = { x: pos.x, y: pos.y };
            let hdg = ac.heading || 0;
            for (let i = ac.routeWaypointIndex; i < route.waypoints.length && remaining > 0; i += 1) {
                const wp = route.waypoints[i];
                const segDist = distanceKm(cur, wp);
                if (segDist <= 1e-6) continue;
                hdg = headingDegrees(cur, wp);
                if (remaining <= segDist) {
                    const rad = (hdg * Math.PI) / 180;
                    return {
                        x: cur.x + Math.sin(rad) * remaining,
                        y: cur.y + Math.cos(rad) * remaining,
                        heading: hdg
                    };
                }
                remaining -= segDist;
                cur = { x: wp.x, y: wp.y };
            }
            return { x: cur.x, y: cur.y, heading: hdg };
        }

        const rad = ((ac.heading || 0) * Math.PI) / 180;
        return {
            x: pos.x + Math.sin(rad) * speedKmS * dtSec,
            y: pos.y + Math.cos(rad) * speedKmS * dtSec,
            heading: ac.heading || 0
        };
    }

    _updateTaxiwayOccupancy(surface) {
        this.occupiedNodes.clear();
        this.occupiedEdges.clear();
        surface.forEach((ac) => {
            if (!ac.assignedRoute || !Array.isArray(ac.assignedRoute.waypoints)) return;
            const idx = ac.routeWaypointIndex || 0;
            const wp = ac.assignedRoute.waypoints[idx];
            if (wp && wp.nodeId) {
                if (!this.occupiedNodes.has(wp.nodeId)) this.occupiedNodes.set(wp.nodeId, []);
                this.occupiedNodes.get(wp.nodeId).push(ac.callsign);
            }
            if (wp && wp.taxiwayName) {
                if (!this.occupiedEdges.has(wp.taxiwayName)) this.occupiedEdges.set(wp.taxiwayName, []);
                this.occupiedEdges.get(wp.taxiwayName).push(ac.callsign);
            }
        });
    }

    _chooseYieldingAircraft(a, b) {
        // Priority: arrivals/vacating > pushback > departures; or lower speed / further from runway
        if (a.operationalPhase === 'ARRIVAL' && b.operationalPhase !== 'ARRIVAL') return b;
        if (b.operationalPhase === 'ARRIVAL' && a.operationalPhase !== 'ARRIVAL') return a;
        if ((a.groundSpeed || 0) < (b.groundSpeed || 0)) return a;
        if ((b.groundSpeed || 0) < (a.groundSpeed || 0)) return b;
        return a.callsign.localeCompare(b.callsign) >= 0 ? a : b;
    }

    evaluate(aircraftList, runwayManager) {
        this.conflicts = [];
        this.deadlocks = [];
        this.incursions = [];
        this.deadlockRecoveries = [];
        this.holdStopIds.clear();

        const surface = aircraftList.filter((ac) => !AIRBORNE_STATES.has(ac.groundOperationalState));
        this._updateTaxiwayOccupancy(surface);

        const lookaheadSteps = [Math.max(2, this.lookaheadSec * 0.5), this.lookaheadSec];
        const headOnPairs = [];

        // 1. Pairwise oriented envelope, queue spacing, pushback, head-on & route-predictive checks
        for (let i = 0; i < surface.length; i += 1) {
            for (let j = i + 1; j < surface.length; j += 1) {
                const a = surface[i];
                const b = surface[j];
                const posA = a.localRadarCoordinates;
                const posB = b.localRadarCoordinates;
                const dist = distanceKm(posA, posB);

                // Broad-phase filter: > 0.45 km cannot conflict within 8s taxi
                if (dist > 0.45) continue;

                const isPushA = PUSHBACK_STATES.has(a.groundOperationalState);
                const isPushB = PUSHBACK_STATES.has(b.groundOperationalState);
                const obbA = this._getAircraftOBB(a, posA, a.heading, 5);
                const obbB = this._getAircraftOBB(b, posB, b.heading, 5);

                // Immediate OBB envelope overlap
                if (obbsOverlap(obbA, obbB)) {
                    const type = (isPushA || isPushB) ? CONFLICT_TYPE.PUSHBACK_CONFLICT : CONFLICT_TYPE.PROXIMITY;
                    this.conflicts.push({
                        type,
                        severity: 'CRITICAL',
                        callsigns: [a.callsign, b.callsign],
                        distanceKm: dist,
                        message: `${isPushA || isPushB ? 'Pushback' : 'Ground'} proximity conflict between ${a.callsign} and ${b.callsign}`
                    });
                    if (isPushA || (a.groundSpeed || 0) > 0) this.holdStopIds.add(a.id);
                    if (isPushB || (b.groundSpeed || 0) > 0) this.holdStopIds.add(b.id);
                    continue;
                }

                // Queue following check (same direction, one behind the other)
                const hdgDiff = Math.abs(angleDiffDegrees(a.heading || 0, b.heading || 0));
                if (!isPushA && !isPushB && hdgDiff < 40 && dist < 0.09) {
                    const bdgAB = headingDegrees(posA, posB);
                    const bdgBA = headingDegrees(posB, posA);
                    const aBehindB = Math.abs(angleDiffDegrees(a.heading || 0, bdgAB)) < 35;
                    const bBehindA = Math.abs(angleDiffDegrees(b.heading || 0, bdgBA)) < 35;
                    const minFollowKm = (((a.performance && a.performance.lengthM) || 38) +
                        ((b.performance && b.performance.lengthM) || 38)) / 2000 + 0.022;

                    if (aBehindB && dist < minFollowKm && (a.groundSpeed || 0) > 0) {
                        this.holdStopIds.add(a.id);
                        this.conflicts.push({
                            type: CONFLICT_TYPE.BLOCKED_TAXIWAY,
                            severity: 'INFO',
                            callsigns: [a.callsign, b.callsign],
                            distanceKm: dist,
                            message: `${a.callsign} holding behind ${b.callsign}`
                        });
                        continue;
                    }
                    if (bBehindA && dist < minFollowKm && (b.groundSpeed || 0) > 0) {
                        this.holdStopIds.add(b.id);
                        this.conflicts.push({
                            type: CONFLICT_TYPE.BLOCKED_TAXIWAY,
                            severity: 'INFO',
                            callsigns: [b.callsign, a.callsign],
                            distanceKm: dist,
                            message: `${b.callsign} holding behind ${a.callsign}`
                        });
                        continue;
                    }
                }

                // Route-based predictive lookahead
                if ((a.groundSpeed || 0) > 0 || (b.groundSpeed || 0) > 0 || isPushA || isPushB) {
                    let predictedOverlap = false;
                    for (let s = 0; s < lookaheadSteps.length; s += 1) {
                        const predA = this._predictPositionAlongRoute(a, lookaheadSteps[s]);
                        const predB = this._predictPositionAlongRoute(b, lookaheadSteps[s]);
                        const predObbA = this._getAircraftOBB(a, predA, predA.heading, 6);
                        const predObbB = this._getAircraftOBB(b, predB, predB.heading, 6);
                        if (obbsOverlap(predObbA, predObbB)) {
                            predictedOverlap = true;
                            break;
                        }
                    }

                    if (predictedOverlap) {
                        const isHeadOn = !isPushA && !isPushB && hdgDiff >= 135;
                        let type = CONFLICT_TYPE.PREDICTED_CONFLICT;
                        if (isPushA || isPushB) type = CONFLICT_TYPE.PUSHBACK_CONFLICT;
                        else if (isHeadOn) type = CONFLICT_TYPE.HEAD_ON;
                        else if (hdgDiff >= 45 && hdgDiff < 135) type = CONFLICT_TYPE.CROSSING_CONFLICT;

                        this.conflicts.push({
                            type,
                            severity: 'WARNING',
                            callsigns: [a.callsign, b.callsign],
                            distanceKm: dist,
                            message: `${type.replace(/_/g, ' ')} between ${a.callsign} and ${b.callsign}`
                        });

                        if (isPushA || isPushB) {
                            if (isPushA && !isPushB) this.holdStopIds.add(a.id);
                            else if (isPushB && !isPushA) this.holdStopIds.add(b.id);
                            else {
                                const yieldAc = this._chooseYieldingAircraft(a, b);
                                this.holdStopIds.add(yieldAc.id);
                            }
                        } else if (isHeadOn) {
                            headOnPairs.push([a, b]);
                            if (this.difficulty === DIFFICULTY_MODE.TRAINING) {
                                const yieldAc = this._chooseYieldingAircraft(a, b);
                                this.holdStopIds.add(yieldAc.id);
                            }
                        } else if (this.difficulty === DIFFICULTY_MODE.TRAINING) {
                            const yieldAc = this._chooseYieldingAircraft(a, b);
                            this.holdStopIds.add(yieldAc.id);
                        }
                    }
                }
            }
        }

        // 2. Runway occupancy / incursion check
        if (runwayManager) {
            runwayManager.physicalRunways.forEach((rwy) => {
                const occ = [...rwy.occupants.values()];
                if (occ.length > 1) {
                    this.incursions.push({
                        type: CONFLICT_TYPE.RUNWAY_INCURSION,
                        runway: rwy.name,
                        callsigns: occ.map((o) => o.callsign),
                        message: `Multiple aircraft occupying runway ${rwy.name}: ${occ.map((o) => o.callsign).join(', ')}`
                    });
                }
            });
        }

        // 3. Circular give-way & head-on deadlock detection + safe recovery
        const giveWayMap = new Map();
        const byCallsign = new Map();
        surface.forEach((ac) => {
            byCallsign.set(ac.callsign, ac);
            if (ac.giveWayTargetCallsign) {
                giveWayMap.set(ac.callsign, ac.giveWayTargetCallsign);
            }
        });
        giveWayMap.forEach((target, source) => {
            const visited = new Set([source]);
            let cur = target;
            while (cur && !visited.has(cur)) {
                visited.add(cur);
                cur = giveWayMap.get(cur);
            }
            if (cur === source) {
                const cycle = [...visited];
                this.deadlocks.push({
                    type: CONFLICT_TYPE.CIRCULAR_GIVEWAY,
                    callsigns: cycle,
                    message: `Circular give-way deadlock: ${cycle.join(' -> ')}`
                });
                if (this.difficulty === DIFFICULTY_MODE.TRAINING && cycle.length > 0) {
                    const releaseAc = byCallsign.get(cycle[0]);
                    if (releaseAc) {
                        releaseAc.giveWayTargetCallsign = null;
                        this.deadlockRecoveries.push({
                            type: 'GIVEWAY_CLEARED',
                            callsign: releaseAc.callsign
                        });
                    }
                }
            }
        });

        headOnPairs.forEach(([a, b]) => {
            if ((a.groundSpeed || 0) < 0.5 && (b.groundSpeed || 0) < 0.5) {
                this.deadlocks.push({
                    type: CONFLICT_TYPE.HEAD_ON,
                    callsigns: [a.callsign, b.callsign],
                    message: `Head-on deadlock between ${a.callsign} and ${b.callsign}`
                });
            }
        });

        // Tag warning flags on aircraft (ignore INFO queue spacing)
        const conflictCallsigns = new Set();
        this.conflicts.forEach((c) => {
            if (c.severity !== 'INFO') {
                c.callsigns.forEach((cs) => conflictCallsigns.add(cs));
            }
        });
        this.incursions.forEach((inc) => inc.callsigns.forEach((cs) => conflictCallsigns.add(cs)));
        this.deadlocks.forEach((dl) => dl.callsigns.forEach((cs) => conflictCallsigns.add(cs)));

        aircraftList.forEach((ac) => {
            ac.warningFlags = conflictCallsigns.has(ac.callsign) ? ['CONFLICT'] : [];
        });

        return {
            conflicts: this.conflicts,
            incursions: this.incursions,
            deadlocks: this.deadlocks,
            deadlockRecoveries: this.deadlockRecoveries
        };
    }
}
