import { getAircraftCharacteristics } from './GroundAircraftCharacteristics';

/**
 * Wake Turbulence Categories (ICAO Doc 4444 / CASA AIP ENR 1.4).
 * Deliberately separate from ICAO Aerodrome Reference Code (wingspan A-F).
 */
export const WAKE_CATEGORY = Object.freeze({
    SUPER: 'SUPER',   // > 560,000 kg (e.g. A388)
    HEAVY: 'HEAVY',   // >= 136,000 kg (plus B752 wake-heavy)
    MEDIUM: 'MEDIUM', // 7,000 kg < MTOW < 136,000 kg
    LIGHT: 'LIGHT'    // <= 7,000 kg
});

export const WAKE_PROFILE = Object.freeze({
    AUSTRALIAN_CASA: 'AUSTRALIAN_CASA',
    ICAO_STANDARD: 'ICAO_STANDARD'
});

const WAKE_BY_ICAO_TYPE = Object.freeze({
    A388: WAKE_CATEGORY.SUPER,
    B748: WAKE_CATEGORY.HEAVY,
    B744: WAKE_CATEGORY.HEAVY,
    B77W: WAKE_CATEGORY.HEAVY,
    B772: WAKE_CATEGORY.HEAVY,
    A359: WAKE_CATEGORY.HEAVY,
    A35K: WAKE_CATEGORY.HEAVY,
    A346: WAKE_CATEGORY.HEAVY,
    A333: WAKE_CATEGORY.HEAVY,
    A332: WAKE_CATEGORY.HEAVY,
    B788: WAKE_CATEGORY.HEAVY,
    B789: WAKE_CATEGORY.HEAVY,
    B78X: WAKE_CATEGORY.HEAVY,
    MD11: WAKE_CATEGORY.HEAVY,
    B763: WAKE_CATEGORY.HEAVY,
    B752: WAKE_CATEGORY.HEAVY, // Wake-heavy despite Code D wingspan
    C17: WAKE_CATEGORY.HEAVY,
    KC30: WAKE_CATEGORY.HEAVY,
    C130: WAKE_CATEGORY.MEDIUM,
    P8: WAKE_CATEGORY.MEDIUM,
    E737: WAKE_CATEGORY.MEDIUM,
    F18: WAKE_CATEGORY.MEDIUM,
    F35: WAKE_CATEGORY.MEDIUM,
    C172: WAKE_CATEGORY.LIGHT,
    C182: WAKE_CATEGORY.LIGHT,
    PA28: WAKE_CATEGORY.LIGHT,
    PA44: WAKE_CATEGORY.LIGHT,
    SR22: WAKE_CATEGORY.LIGHT,
    DA40: WAKE_CATEGORY.LIGHT,
    BE58: WAKE_CATEGORY.LIGHT,
    C208: WAKE_CATEGORY.LIGHT,
    PC12: WAKE_CATEGORY.LIGHT
});

/**
 * Determine ICAO/CASA wake turbulence category for an aircraft or ICAO type.
 * Separate from ICAO parking wingspan codes (A-F).
 */
export function getWakeCategory(aircraftOrType) {
    if (!aircraftOrType) return WAKE_CATEGORY.MEDIUM;
    if (typeof aircraftOrType === 'object' && aircraftOrType.wakeCategory && WAKE_CATEGORY[aircraftOrType.wakeCategory]) {
        return aircraftOrType.wakeCategory;
    }
    const typeCode = typeof aircraftOrType === 'string'
        ? aircraftOrType.trim().toUpperCase()
        : String(aircraftOrType.aircraftType || '').trim().toUpperCase();

    if (typeCode && WAKE_BY_ICAO_TYPE[typeCode]) {
        return WAKE_BY_ICAO_TYPE[typeCode];
    }

    const chars = getAircraftCharacteristics(typeCode);
    if (chars.category === 'HEAVY') return WAKE_CATEGORY.HEAVY;
    if (chars.category === 'LIGHT') return WAKE_CATEGORY.LIGHT;
    return WAKE_CATEGORY.MEDIUM;
}

/**
 * Authoritative time-based wake turbulence separation minima (seconds).
 *
 * References:
 * - ICAO Doc 4444 (PANS-ATM) §5.8.1 - §5.8.5 (Time-based wake turbulence separation)
 * - CASA Australia AIP ENR 1.4 / MOS Part 172 (Wake Turbulence Separation Standards)
 */
const DEP_AFTER_DEP_FULL_LENGTH = Object.freeze({
    [WAKE_CATEGORY.SUPER]: {
        [WAKE_CATEGORY.SUPER]: 60,
        [WAKE_CATEGORY.HEAVY]: 120,
        [WAKE_CATEGORY.MEDIUM]: 180,
        [WAKE_CATEGORY.LIGHT]: 180
    },
    [WAKE_CATEGORY.HEAVY]: {
        [WAKE_CATEGORY.SUPER]: 60,
        [WAKE_CATEGORY.HEAVY]: 60,
        [WAKE_CATEGORY.MEDIUM]: 120,
        [WAKE_CATEGORY.LIGHT]: 120
    },
    [WAKE_CATEGORY.MEDIUM]: {
        [WAKE_CATEGORY.SUPER]: 45,
        [WAKE_CATEGORY.HEAVY]: 45,
        [WAKE_CATEGORY.MEDIUM]: 45,
        [WAKE_CATEGORY.LIGHT]: 60
    },
    [WAKE_CATEGORY.LIGHT]: {
        [WAKE_CATEGORY.SUPER]: 45,
        [WAKE_CATEGORY.HEAVY]: 45,
        [WAKE_CATEGORY.MEDIUM]: 45,
        [WAKE_CATEGORY.LIGHT]: 45
    }
});

const ARR_AFTER_ARR_TIME_EQ = Object.freeze({
    [WAKE_CATEGORY.SUPER]: {
        [WAKE_CATEGORY.SUPER]: 90,
        [WAKE_CATEGORY.HEAVY]: 120,
        [WAKE_CATEGORY.MEDIUM]: 150,
        [WAKE_CATEGORY.LIGHT]: 180
    },
    [WAKE_CATEGORY.HEAVY]: {
        [WAKE_CATEGORY.SUPER]: 60,
        [WAKE_CATEGORY.HEAVY]: 90,
        [WAKE_CATEGORY.MEDIUM]: 120,
        [WAKE_CATEGORY.LIGHT]: 150
    },
    [WAKE_CATEGORY.MEDIUM]: {
        [WAKE_CATEGORY.SUPER]: 60,
        [WAKE_CATEGORY.HEAVY]: 60,
        [WAKE_CATEGORY.MEDIUM]: 60,
        [WAKE_CATEGORY.LIGHT]: 120
    },
    [WAKE_CATEGORY.LIGHT]: {
        [WAKE_CATEGORY.SUPER]: 60,
        [WAKE_CATEGORY.HEAVY]: 60,
        [WAKE_CATEGORY.MEDIUM]: 60,
        [WAKE_CATEGORY.LIGHT]: 60
    }
});

export function getRequiredWakeSeparationSec({
    leaderWake,
    followerWake,
    leaderOp = 'TAKEOFF',
    followerOp = 'TAKEOFF',
    isIntersection = false,
    profile = WAKE_PROFILE.AUSTRALIAN_CASA
}) {
    const lWake = WAKE_CATEGORY[leaderWake] || WAKE_CATEGORY.MEDIUM;
    const fWake = WAKE_CATEGORY[followerWake] || WAKE_CATEGORY.MEDIUM;

    if (followerOp === 'LANDING' && leaderOp === 'LANDING') {
        return (ARR_AFTER_ARR_TIME_EQ[lWake] && ARR_AFTER_ARR_TIME_EQ[lWake][fWake]) || 60;
    }

    // Departure behind arrival (ICAO Doc 4444 §5.8.4: 2 min for M/L behind H, 3 min behind J)
    if (followerOp === 'TAKEOFF' && leaderOp === 'LANDING') {
        if (lWake === WAKE_CATEGORY.SUPER && (fWake === WAKE_CATEGORY.MEDIUM || fWake === WAKE_CATEGORY.LIGHT || fWake === WAKE_CATEGORY.HEAVY)) {
            return fWake === WAKE_CATEGORY.HEAVY ? 120 : 180;
        }
        if (lWake === WAKE_CATEGORY.HEAVY && (fWake === WAKE_CATEGORY.MEDIUM || fWake === WAKE_CATEGORY.LIGHT)) {
            return 120;
        }
        return 45;
    }

    // Departure behind departure
    let base = (DEP_AFTER_DEP_FULL_LENGTH[lWake] && DEP_AFTER_DEP_FULL_LENGTH[lWake][fWake]) || 60;

    // ICAO Doc 4444 §5.8.3 / CASA AIP ENR 1.4: 3 minutes (180s) for intermediate intersection departure
    // behind a heavier aircraft (SUPER/HEAVY -> M/L, or MEDIUM -> LIGHT)
    if (isIntersection) {
        if ((lWake === WAKE_CATEGORY.SUPER || lWake === WAKE_CATEGORY.HEAVY) &&
            (fWake === WAKE_CATEGORY.MEDIUM || fWake === WAKE_CATEGORY.LIGHT)) {
            base = Math.max(base, 180);
        } else if (lWake === WAKE_CATEGORY.MEDIUM && fWake === WAKE_CATEGORY.LIGHT) {
            base = Math.max(base, profile === WAKE_PROFILE.AUSTRALIAN_CASA ? 180 : 120);
        }
    }

    return base;
}

export function evaluateWakeSeparation({
    lastOperation,
    followerAircraft,
    followerOp = 'TAKEOFF',
    isIntersection = false,
    simTimeSec = 0,
    profile = WAKE_PROFILE.AUSTRALIAN_CASA
}) {
    if (!lastOperation || lastOperation.completionTimeSec == null) {
        return {
            ok: true,
            requiredSec: 0,
            remainingSec: 0,
            followerWake: getWakeCategory(followerAircraft),
            leaderWake: null,
            leaderCallsign: null
        };
    }

    const followerWake = getWakeCategory(followerAircraft);
    const leaderWake = lastOperation.wakeCategory || WAKE_CATEGORY.MEDIUM;
    const requiredSec = getRequiredWakeSeparationSec({
        leaderWake,
        followerWake,
        leaderOp: lastOperation.operationType || 'TAKEOFF',
        followerOp,
        isIntersection,
        profile
    });

    const elapsed = Math.max(0, simTimeSec - lastOperation.completionTimeSec);
    const remainingSec = Math.max(0, Math.ceil(requiredSec - elapsed));

    return {
        ok: remainingSec <= 0,
        requiredSec,
        remainingSec,
        followerWake,
        leaderWake,
        leaderCallsign: lastOperation.callsign || null,
        leaderOperation: lastOperation.operationType || 'TAKEOFF',
        reason: remainingSec > 0
            ? `Wake turbulence separation (${leaderWake} -> ${followerWake}): ${remainingSec}s remaining behind ${lastOperation.callsign || 'previous traffic'}`
            : null
    };
}
