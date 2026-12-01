import { distanceKm, knotsToKmPerSec } from './GroundAircraftPerformance';

export const DIFFICULTY_MODE = Object.freeze({
    TRAINING: 'TRAINING',
    REALISTIC: 'REALISTIC'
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

export default class GroundConflictManager {
    constructor(options = {}) {
        this.difficulty = options.difficulty === DIFFICULTY_MODE.REALISTIC ?
            DIFFICULTY_MODE.REALISTIC :
            DIFFICULTY_MODE.TRAINING;
        this.conflicts = [];
        this.deadlocks = [];
        this.incursions = [];
        this.holdStopIds = new Set();
    }

    setDifficulty(mode) {
        this.difficulty = mode === DIFFICULTY_MODE.REALISTIC ?
            DIFFICULTY_MODE.REALISTIC :
            DIFFICULTY_MODE.TRAINING;
    }

    evaluate(aircraftList, runwayManager) {
        this.conflicts = [];
        this.deadlocks = [];
        this.incursions = [];
        this.holdStopIds.clear();

        const surface = aircraftList.filter((ac) => !AIRBORNE_STATES.has(ac.groundOperationalState));
        const lookaheadSec = 6;

        // 1. Pairwise footprint & predictive separation
        for (let i = 0; i < surface.length; i += 1) {
            for (let j = i + 1; j < surface.length; j += 1) {
                const a = surface[i];
                const b = surface[j];
                const posA = a.localRadarCoordinates;
                const posB = b.localRadarCoordinates;
                const dist = distanceKm(posA, posB);
                const rA = (a.performance && a.performance.footprintRadiusKm) || 0.022;
                const rB = (b.performance && b.performance.footprintRadiusKm) || 0.022;
                const minSep = rA + rB + 0.012;

                if (dist < minSep) {
                    this.conflicts.push({
                        type: 'PROXIMITY',
                        severity: 'CRITICAL',
                        callsigns: [a.callsign, b.callsign],
                        distanceKm: dist,
                        message: `Ground proximity conflict between ${a.callsign} and ${b.callsign}`
                    });
                    if (a.groundSpeed > 0) this.holdStopIds.add(a.id);
                    if (b.groundSpeed > 0) this.holdStopIds.add(b.id);
                    continue;
                }

                // Predictive check along heading
                const speedA = knotsToKmPerSec(a.groundSpeed);
                const speedB = knotsToKmPerSec(b.groundSpeed);
                if (speedA > 0 || speedB > 0) {
                    const radA = ((a.heading || 0) * Math.PI) / 180;
                    const radB = ((b.heading || 0) * Math.PI) / 180;
                    const predA = {
                        x: posA.x + Math.sin(radA) * speedA * lookaheadSec,
                        y: posA.y + Math.cos(radA) * speedA * lookaheadSec
                    };
                    const predB = {
                        x: posB.x + Math.sin(radB) * speedB * lookaheadSec,
                        y: posB.y + Math.cos(radB) * speedB * lookaheadSec
                    };
                    if (distanceKm(predA, predB) < minSep) {
                        this.conflicts.push({
                            type: 'PREDICTED_CONFLICT',
                            severity: 'WARNING',
                            callsigns: [a.callsign, b.callsign],
                            distanceKm: dist,
                            message: `Predicted ground conflict between ${a.callsign} and ${b.callsign}`
                        });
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
                        type: 'RUNWAY_OCCUPANCY_CONFLICT',
                        runway: rwy.name,
                        callsigns: occ.map((o) => o.callsign),
                        message: `Multiple aircraft occupying runway ${rwy.name}: ${occ.map((o) => o.callsign).join(', ')}`
                    });
                }
            });
        }

        // 3. Circular give-way deadlock detection
        const giveWayMap = new Map();
        surface.forEach((ac) => {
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
                this.deadlocks.push({
                    type: 'CIRCULAR_GIVEWAY',
                    callsigns: [...visited],
                    message: `Circular give-way deadlock: ${[...visited].join(' -> ')}`
                });
            }
        });

        // Tag warning flags on aircraft
        const conflictCallsigns = new Set();
        this.conflicts.forEach((c) => c.callsigns.forEach((cs) => conflictCallsigns.add(cs)));
        this.incursions.forEach((inc) => inc.callsigns.forEach((cs) => conflictCallsigns.add(cs)));
        this.deadlocks.forEach((dl) => dl.callsigns.forEach((cs) => conflictCallsigns.add(cs)));

        aircraftList.forEach((ac) => {
            ac.warningFlags = conflictCallsigns.has(ac.callsign) ? ['CONFLICT'] : [];
        });

        return {
            conflicts: this.conflicts,
            incursions: this.incursions,
            deadlocks: this.deadlocks
        };
    }
}
