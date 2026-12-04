export const OPERATION_PROFILE = Object.freeze({
    GA: 'GA',
    COMMERCIAL: 'COMMERCIAL',
    CARGO: 'CARGO',
    MILITARY: 'MILITARY'
});

export const EQUIPMENT_CATEGORY = Object.freeze({
    HEAVY: 'heavy',
    JETS: 'jets',
    TURBOPROPS: 'turboprops',
    PROPS: 'props',
    HELOS: 'helos',
    FIGHTERS: 'fighters'
});

export const AIRCRAFT_CATEGORY = Object.freeze({
    HEAVY: 'HEAVY',
    MEDIUM: 'MEDIUM',
    REGIONAL: 'REGIONAL',
    BIZJET: 'BIZJET',
    LIGHT: 'LIGHT',
    MILITARY: 'MILITARY'
});

/**
 * Classify an aircraft wingspan in metres into ICAO Aerodrome Reference Code (A-F).
 * - A: < 15 m
 * - B: 15 m to < 24 m
 * - C: 24 m to < 36 m
 * - D: 36 m to < 52 m
 * - E: 52 m to < 65 m
 * - F: 65 m to < 80 m (and >= 80 m capped at F or 'F' for super)
 */
export function classifyWingspanCode(wingspanM) {
    const span = Number(wingspanM);
    if (!Number.isFinite(span) || span <= 0) return null;
    if (span < 15) return 'A';
    if (span < 24) return 'B';
    if (span < 36) return 'C';
    if (span < 52) return 'D';
    if (span < 65) return 'E';
    return 'F';
}

export function computeFootprintRadiusKm(wingspanM, lengthM) {
    const span = Number(wingspanM) || 0;
    const len = Number(lengthM) || 0;
    if (span <= 0 && len <= 0) return 0.022;
    return Math.hypot(span, len) / 2000;
}

function entry(icaoType, category, wingspanM, lengthM, equipmentCategory, operationProfiles) {
    return Object.freeze({
        icaoType,
        category,
        wingspanM,
        lengthM,
        widthCode: classifyWingspanCode(wingspanM),
        footprintRadiusKm: Number(computeFootprintRadiusKm(wingspanM, lengthM).toFixed(4)),
        equipmentCategory,
        operationProfiles: Object.freeze([...operationProfiles]),
        provenance: 'CATALOGUE',
        isUnknown: false
    });
}

const C = OPERATION_PROFILE;
const E = EQUIPMENT_CATEGORY;
const K = AIRCRAFT_CATEGORY;

export const AIRCRAFT_CHARACTERISTICS_CATALOGUE = Object.freeze({
    // Code F Heavy
    A388: entry('A388', K.HEAVY, 79.75, 72.72, E.HEAVY, [C.COMMERCIAL]),
    B748: entry('B748', K.HEAVY, 68.40, 76.25, E.HEAVY, [C.COMMERCIAL, C.CARGO]),
    B744: entry('B744', K.HEAVY, 64.44, 70.66, E.HEAVY, [C.COMMERCIAL, C.CARGO]),

    // Code E Heavy
    B77W: entry('B77W', K.HEAVY, 64.80, 73.86, E.HEAVY, [C.COMMERCIAL]),
    B772: entry('B772', K.HEAVY, 60.93, 63.73, E.HEAVY, [C.COMMERCIAL]),
    A359: entry('A359', K.HEAVY, 64.75, 66.80, E.HEAVY, [C.COMMERCIAL]),
    A35K: entry('A35K', K.HEAVY, 64.75, 73.79, E.HEAVY, [C.COMMERCIAL]),
    A346: entry('A346', K.HEAVY, 63.45, 75.36, E.HEAVY, [C.COMMERCIAL]),
    A333: entry('A333', K.HEAVY, 60.30, 63.66, E.HEAVY, [C.COMMERCIAL]),
    A332: entry('A332', K.HEAVY, 60.30, 58.82, E.HEAVY, [C.COMMERCIAL]),
    B788: entry('B788', K.HEAVY, 60.12, 56.72, E.HEAVY, [C.COMMERCIAL]),
    B789: entry('B789', K.HEAVY, 60.12, 62.81, E.HEAVY, [C.COMMERCIAL]),
    B78X: entry('B78X', K.HEAVY, 60.12, 68.28, E.HEAVY, [C.COMMERCIAL]),
    MD11: entry('MD11', K.HEAVY, 51.66, 61.21, E.HEAVY, [C.CARGO, C.COMMERCIAL]),

    // Code D Heavy / Medium
    B763: entry('B763', K.HEAVY, 47.57, 54.94, E.HEAVY, [C.COMMERCIAL, C.CARGO]),
    B752: entry('B752', K.MEDIUM, 38.05, 47.32, E.JETS, [C.COMMERCIAL, C.CARGO]),

    // Code C Narrowbody & Large Regional
    A319: entry('A319', K.MEDIUM, 35.80, 33.84, E.JETS, [C.COMMERCIAL]),
    A320: entry('A320', K.MEDIUM, 35.80, 37.57, E.JETS, [C.COMMERCIAL]),
    A20N: entry('A20N', K.MEDIUM, 35.80, 37.57, E.JETS, [C.COMMERCIAL]),
    A321: entry('A321', K.MEDIUM, 35.80, 44.51, E.JETS, [C.COMMERCIAL]),
    A21N: entry('A21N', K.MEDIUM, 35.80, 44.51, E.JETS, [C.COMMERCIAL]),
    B737: entry('B737', K.MEDIUM, 35.79, 33.63, E.JETS, [C.COMMERCIAL]),
    B738: entry('B738', K.MEDIUM, 35.79, 39.47, E.JETS, [C.COMMERCIAL]),
    B38M: entry('B38M', K.MEDIUM, 35.92, 39.52, E.JETS, [C.COMMERCIAL]),
    B739: entry('B739', K.MEDIUM, 35.79, 42.11, E.JETS, [C.COMMERCIAL]),
    BCS3: entry('BCS3', K.MEDIUM, 35.10, 38.70, E.JETS, [C.COMMERCIAL]),
    E190: entry('E190', K.MEDIUM, 28.72, 36.24, E.JETS, [C.COMMERCIAL]),
    E195: entry('E195', K.MEDIUM, 28.72, 38.65, E.JETS, [C.COMMERCIAL]),
    DH8D: entry('DH8D', K.REGIONAL, 28.42, 32.84, E.TURBOPROPS, [C.COMMERCIAL]),
    DH8C: entry('DH8C', K.REGIONAL, 27.43, 25.68, E.TURBOPROPS, [C.COMMERCIAL]),
    AT76: entry('AT76', K.REGIONAL, 27.05, 27.17, E.TURBOPROPS, [C.COMMERCIAL]),
    AT75: entry('AT75', K.REGIONAL, 27.05, 27.17, E.TURBOPROPS, [C.COMMERCIAL]),
    CRJ9: entry('CRJ9', K.REGIONAL, 24.85, 36.40, E.JETS, [C.COMMERCIAL]),
    GLF5: entry('GLF5', K.BIZJET, 28.50, 29.40, E.JETS, [C.GA, C.COMMERCIAL]),
    GLEX: entry('GLEX', K.BIZJET, 28.65, 30.30, E.JETS, [C.GA, C.COMMERCIAL]),

    // Code B Regional & Bizjets
    SF34: entry('SF34', K.REGIONAL, 21.44, 19.73, E.TURBOPROPS, [C.COMMERCIAL]),
    B190: entry('B190', K.REGIONAL, 17.67, 17.62, E.TURBOPROPS, [C.COMMERCIAL, C.GA]),
    E145: entry('E145', K.REGIONAL, 20.04, 29.87, E.JETS, [C.COMMERCIAL]),
    C56X: entry('C56X', K.BIZJET, 17.17, 16.00, E.JETS, [C.GA]),
    C25B: entry('C25B', K.BIZJET, 15.50, 14.90, E.JETS, [C.GA]),
    CL60: entry('CL60', K.BIZJET, 19.61, 20.85, E.JETS, [C.GA]),
    LJ45: entry('LJ45', K.BIZJET, 14.58, 17.68, E.JETS, [C.GA]),
    PC24: entry('PC24', K.BIZJET, 17.00, 16.85, E.JETS, [C.GA]),
    C208: entry('C208', K.LIGHT, 15.88, 12.67, E.TURBOPROPS, [C.GA, C.CARGO]),
    PC12: entry('PC12', K.LIGHT, 16.28, 14.40, E.TURBOPROPS, [C.GA]),

    // Code A Light GA
    C172: entry('C172', K.LIGHT, 11.00, 8.28, E.PROPS, [C.GA]),
    C182: entry('C182', K.LIGHT, 10.97, 8.84, E.PROPS, [C.GA]),
    PA28: entry('PA28', K.LIGHT, 10.67, 7.25, E.PROPS, [C.GA]),
    PA44: entry('PA44', K.LIGHT, 11.77, 8.41, E.PROPS, [C.GA]),
    SR22: entry('SR22', K.LIGHT, 11.68, 7.92, E.PROPS, [C.GA]),
    DA40: entry('DA40', K.LIGHT, 11.94, 8.06, E.PROPS, [C.GA]),
    BE58: entry('BE58', K.LIGHT, 11.53, 9.09, E.PROPS, [C.GA]),

    // Military
    C130: entry('C130', K.MILITARY, 40.41, 29.79, E.TURBOPROPS, [C.MILITARY]),
    C17: entry('C17', K.MILITARY, 51.75, 53.04, E.HEAVY, [C.MILITARY]),
    KC30: entry('KC30', K.MILITARY, 60.30, 58.82, E.HEAVY, [C.MILITARY]),
    P8: entry('P8', K.MILITARY, 37.64, 39.47, E.JETS, [C.MILITARY]),
    E737: entry('E737', K.MILITARY, 35.80, 33.60, E.JETS, [C.MILITARY]),
    F18: entry('F18', K.MILITARY, 12.30, 17.10, E.FIGHTERS, [C.MILITARY]),
    F35: entry('F35', K.MILITARY, 10.70, 15.67, E.FIGHTERS, [C.MILITARY]),

    // Helicopters (rotor diameter as wingspanM, fuselage length as lengthM)
    EC35: entry('EC35', K.LIGHT, 10.20, 12.16, E.HELOS, [C.GA]),
    B412: entry('B412', K.LIGHT, 14.02, 17.10, E.HELOS, [C.GA, C.COMMERCIAL]),
    S76: entry('S76', K.LIGHT, 13.41, 16.00, E.HELOS, [C.GA, C.COMMERCIAL]),
    NH90: entry('NH90', K.MILITARY, 16.30, 19.56, E.HELOS, [C.MILITARY]),
    UH60: entry('UH60', K.MILITARY, 16.36, 19.76, E.HELOS, [C.MILITARY])
});

export function getAircraftCharacteristics(aircraftType) {
    const code = String(aircraftType || '').trim().toUpperCase();
    if (code && AIRCRAFT_CHARACTERISTICS_CATALOGUE[code]) {
        return AIRCRAFT_CHARACTERISTICS_CATALOGUE[code];
    }

    return Object.freeze({
        icaoType: code || 'UNKNOWN',
        category: K.MEDIUM,
        wingspanM: null,
        lengthM: null,
        widthCode: null,
        footprintRadiusKm: 0.025,
        equipmentCategory: null,
        operationProfiles: Object.freeze([]),
        provenance: 'UNKNOWN',
        isUnknown: true
    });
}
