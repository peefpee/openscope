export const KM_PER_NM = 1.852;
export const METRES_PER_KM = 1000;
export const KNOTS_TO_KM_PER_SEC = KM_PER_NM / 3600;
export const WIDTH_CODE_ORDER = Object.freeze({
    A: 1,
    B: 2,
    C: 3,
    D: 4,
    E: 5,
    F: 6
});

export const AIRCRAFT_CATEGORY = Object.freeze({
    HEAVY: 'HEAVY',
    MEDIUM: 'MEDIUM',
    REGIONAL: 'REGIONAL',
    BIZJET: 'BIZJET',
    LIGHT: 'LIGHT'
});

/**
 * Simulated aircraft ground and terminal performance profiles.
 * These are gameplay defaults, not certified aircraft performance tables.
 */
export const PERFORMANCE_PROFILES = Object.freeze({
    [AIRCRAFT_CATEGORY.HEAVY]: Object.freeze({
        category: AIRCRAFT_CATEGORY.HEAVY,
        widthCode: 'E',
        lengthM: 64,
        wingspanM: 61,
        footprintRadiusKm: 0.036,
        pushbackKnots: 3,
        apronKnots: 8,
        taxiKnots: 20,
        turnKnots: 8,
        crossingKnots: 18,
        rotateKnots: 155,
        approachKnots: 145,
        touchdownKnots: 140,
        climbKnots: 175,
        accelKtsPerSec: 3.2,
        decelKtsPerSec: 4.5,
        landingDecelKtsPerSec: 6.5,
        turnRateDegPerSec: 18,
        minRunwayLengthM: 2200,
        requiresPushbackDefault: true,
        startupDurationSec: 18
    }),
    [AIRCRAFT_CATEGORY.MEDIUM]: Object.freeze({
        category: AIRCRAFT_CATEGORY.MEDIUM,
        widthCode: 'C',
        lengthM: 39,
        wingspanM: 36,
        footprintRadiusKm: 0.022,
        pushbackKnots: 3.5,
        apronKnots: 10,
        taxiKnots: 22,
        turnKnots: 9,
        crossingKnots: 20,
        rotateKnots: 140,
        approachKnots: 132,
        touchdownKnots: 126,
        climbKnots: 165,
        accelKtsPerSec: 4.0,
        decelKtsPerSec: 5.5,
        landingDecelKtsPerSec: 7.5,
        turnRateDegPerSec: 24,
        minRunwayLengthM: 1400,
        requiresPushbackDefault: true,
        startupDurationSec: 12
    }),
    [AIRCRAFT_CATEGORY.REGIONAL]: Object.freeze({
        category: AIRCRAFT_CATEGORY.REGIONAL,
        widthCode: 'B',
        lengthM: 28,
        wingspanM: 27,
        footprintRadiusKm: 0.017,
        pushbackKnots: 3.5,
        apronKnots: 10,
        taxiKnots: 20,
        turnKnots: 10,
        crossingKnots: 18,
        rotateKnots: 118,
        approachKnots: 112,
        touchdownKnots: 106,
        climbKnots: 145,
        accelKtsPerSec: 4.5,
        decelKtsPerSec: 6.0,
        landingDecelKtsPerSec: 8.5,
        turnRateDegPerSec: 28,
        minRunwayLengthM: 950,
        requiresPushbackDefault: false,
        startupDurationSec: 10
    }),
    [AIRCRAFT_CATEGORY.BIZJET]: Object.freeze({
        category: AIRCRAFT_CATEGORY.BIZJET,
        widthCode: 'B',
        lengthM: 21,
        wingspanM: 20,
        footprintRadiusKm: 0.014,
        pushbackKnots: 4,
        apronKnots: 10,
        taxiKnots: 22,
        turnKnots: 10,
        crossingKnots: 20,
        rotateKnots: 125,
        approachKnots: 118,
        touchdownKnots: 112,
        climbKnots: 155,
        accelKtsPerSec: 4.8,
        decelKtsPerSec: 6.0,
        landingDecelKtsPerSec: 8.0,
        turnRateDegPerSec: 30,
        minRunwayLengthM: 1100,
        requiresPushbackDefault: false,
        startupDurationSec: 9
    }),
    [AIRCRAFT_CATEGORY.LIGHT]: Object.freeze({
        category: AIRCRAFT_CATEGORY.LIGHT,
        widthCode: 'A',
        lengthM: 9,
        wingspanM: 11,
        footprintRadiusKm: 0.008,
        pushbackKnots: 3,
        apronKnots: 8,
        taxiKnots: 15,
        turnKnots: 8,
        crossingKnots: 15,
        rotateKnots: 62,
        approachKnots: 65,
        touchdownKnots: 55,
        climbKnots: 85,
        accelKtsPerSec: 5.5,
        decelKtsPerSec: 7.0,
        landingDecelKtsPerSec: 9.0,
        turnRateDegPerSec: 38,
        minRunwayLengthM: 450,
        requiresPushbackDefault: false,
        startupDurationSec: 5
    })
});

const TYPE_TO_CATEGORY = Object.freeze({
    A388: AIRCRAFT_CATEGORY.HEAVY,
    A359: AIRCRAFT_CATEGORY.HEAVY,
    A35K: AIRCRAFT_CATEGORY.HEAVY,
    A346: AIRCRAFT_CATEGORY.HEAVY,
    A333: AIRCRAFT_CATEGORY.HEAVY,
    A332: AIRCRAFT_CATEGORY.HEAVY,
    B744: AIRCRAFT_CATEGORY.HEAVY,
    B748: AIRCRAFT_CATEGORY.HEAVY,
    B77W: AIRCRAFT_CATEGORY.HEAVY,
    B772: AIRCRAFT_CATEGORY.HEAVY,
    B788: AIRCRAFT_CATEGORY.HEAVY,
    B789: AIRCRAFT_CATEGORY.HEAVY,
    B78X: AIRCRAFT_CATEGORY.HEAVY,
    B763: AIRCRAFT_CATEGORY.HEAVY,
    MD11: AIRCRAFT_CATEGORY.HEAVY,

    A319: AIRCRAFT_CATEGORY.MEDIUM,
    A320: AIRCRAFT_CATEGORY.MEDIUM,
    A20N: AIRCRAFT_CATEGORY.MEDIUM,
    A321: AIRCRAFT_CATEGORY.MEDIUM,
    A21N: AIRCRAFT_CATEGORY.MEDIUM,
    B737: AIRCRAFT_CATEGORY.MEDIUM,
    B738: AIRCRAFT_CATEGORY.MEDIUM,
    B38M: AIRCRAFT_CATEGORY.MEDIUM,
    B739: AIRCRAFT_CATEGORY.MEDIUM,
    B752: AIRCRAFT_CATEGORY.MEDIUM,
    E190: AIRCRAFT_CATEGORY.MEDIUM,
    E195: AIRCRAFT_CATEGORY.MEDIUM,
    BCS3: AIRCRAFT_CATEGORY.MEDIUM,

    DH8D: AIRCRAFT_CATEGORY.REGIONAL,
    DH8C: AIRCRAFT_CATEGORY.REGIONAL,
    AT76: AIRCRAFT_CATEGORY.REGIONAL,
    AT75: AIRCRAFT_CATEGORY.REGIONAL,
    SF34: AIRCRAFT_CATEGORY.REGIONAL,
    B190: AIRCRAFT_CATEGORY.REGIONAL,
    CRJ9: AIRCRAFT_CATEGORY.REGIONAL,
    E145: AIRCRAFT_CATEGORY.REGIONAL,

    C56X: AIRCRAFT_CATEGORY.BIZJET,
    C25B: AIRCRAFT_CATEGORY.BIZJET,
    CL60: AIRCRAFT_CATEGORY.BIZJET,
    GLF5: AIRCRAFT_CATEGORY.BIZJET,
    GLEX: AIRCRAFT_CATEGORY.BIZJET,
    LJ45: AIRCRAFT_CATEGORY.BIZJET,
    PC24: AIRCRAFT_CATEGORY.BIZJET,

    C172: AIRCRAFT_CATEGORY.LIGHT,
    C182: AIRCRAFT_CATEGORY.LIGHT,
    C208: AIRCRAFT_CATEGORY.LIGHT,
    PA28: AIRCRAFT_CATEGORY.LIGHT,
    PA44: AIRCRAFT_CATEGORY.LIGHT,
    SR22: AIRCRAFT_CATEGORY.LIGHT,
    DA40: AIRCRAFT_CATEGORY.LIGHT,
    BE58: AIRCRAFT_CATEGORY.LIGHT,
    PC12: AIRCRAFT_CATEGORY.LIGHT
});

export function getAircraftPerformance(aircraftType) {
    const code = String(aircraftType || '').trim().toUpperCase();
    const category = TYPE_TO_CATEGORY[code] || AIRCRAFT_CATEGORY.MEDIUM;
    const base = PERFORMANCE_PROFILES[category];

    return {
        ...base,
        aircraftType: code || 'B738'
    };
}

export function isAircraftSizeCompatible(aircraftWidthCode, maxWidthCode) {
    if (!maxWidthCode) return true;
    const req = WIDTH_CODE_ORDER[String(aircraftWidthCode || 'C').toUpperCase()] || 3;
    const cap = WIDTH_CODE_ORDER[String(maxWidthCode).toUpperCase()] || 6;

    return req <= cap;
}

export function knotsToKmPerSec(knots) {
    return (Number(knots) || 0) * KNOTS_TO_KM_PER_SEC;
}

export function metresToKm(metres) {
    return (Number(metres) || 0) / METRES_PER_KM;
}

export function distanceKm(a, b) {
    if (!a || !b) return Infinity;

    return Math.hypot((b.x || 0) - (a.x || 0), (b.y || 0) - (a.y || 0));
}

export function normalizeHeading(degrees) {
    const val = Number(degrees) || 0;

    return ((val % 360) + 360) % 360;
}

export function headingDegrees(from, to) {
    const dx = (to.x || 0) - (from.x || 0);
    const dy = (to.y || 0) - (from.y || 0);
    if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) return 0;

    return normalizeHeading((Math.atan2(dx, dy) * 180) / Math.PI);
}

export function angleDiffDegrees(target, current) {
    return ((target - current + 540) % 360) - 180;
}

export function pointToSegmentDistanceKm(point, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-12) {
        return { distance: distanceKm(point, a), t: 0, projection: { x: a.x, y: a.y } };
    }
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lenSq));
    const projection = { x: a.x + t * dx, y: a.y + t * dy };

    return { distance: distanceKm(point, projection), t, projection };
}

export function segmentsIntersect(a1, a2, b1, b2) {
    const ccw = (p1, p2, p3) => (p3.y - p1.y) * (p2.x - p1.x) > (p2.y - p1.y) * (p3.x - p1.x);

    return ccw(a1, b1, b2) !== ccw(a2, b1, b2) && ccw(a1, a2, b1) !== ccw(a1, a2, b2);
}
