import { OPERATION_PROFILE } from './GroundAircraftPerformance';

export const TRAFFIC_CATEGORY = Object.freeze({
    GA: 'GA',
    COMMERCIAL: 'COMMERCIAL',
    MILITARY: 'MILITARY',
    CARGO: 'CARGO',
    BIZJET: 'BIZJET',
    HEAVY: 'HEAVY'
});

export const SCHEDULE_MODE = Object.freeze({
    CONTINUOUS: 'CONTINUOUS',
    SCHEDULED: 'SCHEDULED',
    ARRIVAL_HEAVY: 'ARRIVAL_HEAVY',
    DEPARTURE_HEAVY: 'DEPARTURE_HEAVY',
    BALANCED: 'BALANCED',
    PEAK_HOUR: 'PEAK_HOUR'
});

export const CATEGORY_CONFIG = Object.freeze({
    [TRAFFIC_CATEGORY.COMMERCIAL]: {
        operationCategory: OPERATION_PROFILE.COMMERCIAL,
        airlines: ['QFA', 'JST', 'VOZ', 'QLK', 'RXA', 'ANZ'],
        types: ['B738', 'A320', 'A321', 'B38M', 'DH8D', 'E190', 'AT76'],
        callsignStyle: 'AIRLINE'
    },
    [TRAFFIC_CATEGORY.HEAVY]: {
        operationCategory: OPERATION_PROFILE.COMMERCIAL,
        airlines: ['QFA', 'SIA', 'UAE', 'CPA', 'ANZ'],
        types: ['B789', 'A333', 'B77W', 'A359', 'B763', 'A388', 'B748'],
        callsignStyle: 'AIRLINE'
    },
    [TRAFFIC_CATEGORY.CARGO]: {
        operationCategory: OPERATION_PROFILE.CARGO,
        airlines: ['FDX', 'UPS', 'GTI', 'DHL'],
        types: ['B763', 'B748', 'MD11', 'B752'],
        callsignStyle: 'AIRLINE'
    },
    [TRAFFIC_CATEGORY.GA]: {
        operationCategory: OPERATION_PROFILE.GA,
        registrations: ['VH-ABC', 'VH-KLM', 'VH-SRX', 'VH-PPR', 'N412SP', 'N882PA', 'N208CE', 'VH-DA4'],
        types: ['C172', 'PA28', 'SR22', 'C182', 'C208', 'PC12'],
        callsignStyle: 'REGISTRATION'
    },
    [TRAFFIC_CATEGORY.BIZJET]: {
        operationCategory: OPERATION_PROFILE.GA,
        registrations: ['VH-BIZ', 'VH-JTL', 'N650GL', 'N560XL', 'VH-GEX', 'N24PC'],
        types: ['C56X', 'CL60', 'GLF5', 'GLEX', 'PC24'],
        callsignStyle: 'REGISTRATION'
    },
    [TRAFFIC_CATEGORY.MILITARY]: {
        operationCategory: OPERATION_PROFILE.MILITARY,
        airlines: ['ASY', 'RAAF', 'RCH'],
        types: ['C130', 'C17', 'KC30', 'P8', 'E737', 'F18', 'F35'],
        callsignStyle: 'AIRLINE'
    }
});

/**
 * Reusable airport traffic profiles (data-driven, not hardcoded in generator).
 */
export const AIRPORT_TRAFFIC_PROFILES = Object.freeze({
    YMML: {
        icao: 'YMML',
        provenance: 'DEFAULT',
        categories: [TRAFFIC_CATEGORY.COMMERCIAL, TRAFFIC_CATEGORY.HEAVY, TRAFFIC_CATEGORY.CARGO, TRAFFIC_CATEGORY.BIZJET],
        categoryWeights: { COMMERCIAL: 0.62, HEAVY: 0.24, CARGO: 0.10, BIZJET: 0.04 },
        airlines: ['QFA', 'JST', 'VOZ', 'QLK', 'RXA', 'SIA', 'UAE', 'ANZ', 'FDX'],
        arrivalRatio: 0.48,
        maxSimultaneous: 22,
        departuresPerHour: 16,
        arrivalsPerHour: 15
    },
    YSSY: {
        icao: 'YSSY',
        provenance: 'DEFAULT',
        categories: [TRAFFIC_CATEGORY.COMMERCIAL, TRAFFIC_CATEGORY.HEAVY, TRAFFIC_CATEGORY.CARGO, TRAFFIC_CATEGORY.BIZJET],
        categoryWeights: { COMMERCIAL: 0.58, HEAVY: 0.28, CARGO: 0.09, BIZJET: 0.05 },
        airlines: ['QFA', 'JST', 'VOZ', 'QLK', 'RXA', 'SIA', 'UAE', 'CPA', 'ANZ'],
        arrivalRatio: 0.5,
        maxSimultaneous: 24,
        departuresPerHour: 18,
        arrivalsPerHour: 18
    },
    YBBN: {
        icao: 'YBBN',
        provenance: 'DEFAULT',
        categories: [TRAFFIC_CATEGORY.COMMERCIAL, TRAFFIC_CATEGORY.HEAVY, TRAFFIC_CATEGORY.CARGO, TRAFFIC_CATEGORY.GA],
        categoryWeights: { COMMERCIAL: 0.65, HEAVY: 0.15, CARGO: 0.10, GA: 0.10 },
        airlines: ['QFA', 'JST', 'VOZ', 'QLK', 'ANZ', 'SIA', 'FDX'],
        arrivalRatio: 0.5,
        maxSimultaneous: 18,
        departuresPerHour: 14,
        arrivalsPerHour: 14
    },
    YMEN: {
        icao: 'YMEN',
        provenance: 'DEFAULT',
        categories: [TRAFFIC_CATEGORY.BIZJET, TRAFFIC_CATEGORY.GA, TRAFFIC_CATEGORY.COMMERCIAL],
        categoryWeights: { BIZJET: 0.40, GA: 0.45, COMMERCIAL: 0.15 },
        airlines: ['RXA', 'QLK'],
        typesOverride: { COMMERCIAL: ['DH8C', 'SF34', 'B190', 'PC12'] },
        registrationPrefixes: ['VH-'],
        arrivalRatio: 0.5,
        maxSimultaneous: 12,
        departuresPerHour: 10,
        arrivalsPerHour: 10
    },
    YMMB: {
        icao: 'YMMB',
        provenance: 'DEFAULT',
        categories: [TRAFFIC_CATEGORY.GA],
        categoryWeights: { GA: 1.0 },
        registrationPrefixes: ['VH-'],
        arrivalRatio: 0.5,
        maxSimultaneous: 12,
        departuresPerHour: 14,
        arrivalsPerHour: 14
    },
    YSBK: {
        icao: 'YSBK',
        provenance: 'DEFAULT',
        categories: [TRAFFIC_CATEGORY.GA, TRAFFIC_CATEGORY.BIZJET],
        categoryWeights: { GA: 0.85, BIZJET: 0.15 },
        registrationPrefixes: ['VH-'],
        arrivalRatio: 0.5,
        maxSimultaneous: 12,
        departuresPerHour: 12,
        arrivalsPerHour: 12
    },
    YSRI: {
        icao: 'YSRI',
        provenance: 'DEFAULT',
        categories: [TRAFFIC_CATEGORY.MILITARY],
        categoryWeights: { MILITARY: 1.0 },
        airlines: ['ASY', 'RAAF', 'RCH'],
        arrivalRatio: 0.5,
        maxSimultaneous: 10,
        departuresPerHour: 8,
        arrivalsPerHour: 8
    },
    YMAV: {
        icao: 'YMAV',
        provenance: 'DEFAULT',
        categories: [TRAFFIC_CATEGORY.COMMERCIAL, TRAFFIC_CATEGORY.CARGO, TRAFFIC_CATEGORY.GA],
        categoryWeights: { COMMERCIAL: 0.65, CARGO: 0.15, GA: 0.20 },
        airlines: ['JST', 'VOZ', 'FDX'],
        arrivalRatio: 0.5,
        maxSimultaneous: 10,
        departuresPerHour: 8,
        arrivalsPerHour: 8
    },
    YBCS: {
        icao: 'YBCS',
        provenance: 'DEFAULT',
        categories: [TRAFFIC_CATEGORY.COMMERCIAL, TRAFFIC_CATEGORY.HEAVY, TRAFFIC_CATEGORY.GA],
        categoryWeights: { COMMERCIAL: 0.65, HEAVY: 0.15, GA: 0.20 },
        airlines: ['QFA', 'JST', 'VOZ', 'QLK', 'ANZ'],
        arrivalRatio: 0.5,
        maxSimultaneous: 14,
        departuresPerHour: 10,
        arrivalsPerHour: 10
    },
    KJFK: {
        icao: 'KJFK',
        provenance: 'DEFAULT',
        categories: [TRAFFIC_CATEGORY.COMMERCIAL, TRAFFIC_CATEGORY.HEAVY, TRAFFIC_CATEGORY.CARGO, TRAFFIC_CATEGORY.BIZJET],
        categoryWeights: { COMMERCIAL: 0.50, HEAVY: 0.35, CARGO: 0.10, BIZJET: 0.05 },
        airlines: ['AAL', 'DAL', 'UAL', 'JBU', 'BAW', 'DLH', 'AFR', 'FDX', 'UPS'],
        registrationPrefixes: ['N'],
        arrivalRatio: 0.5,
        maxSimultaneous: 26,
        departuresPerHour: 20,
        arrivalsPerHour: 20
    }
});

export function getAirportTrafficProfile(icao) {
    const code = String(icao || '').trim().toUpperCase();
    if (code && AIRPORT_TRAFFIC_PROFILES[code]) {
        return AIRPORT_TRAFFIC_PROFILES[code];
    }
    return {
        icao: code || 'DEFAULT',
        provenance: 'DEFAULT',
        categories: Object.values(TRAFFIC_CATEGORY),
        categoryWeights: null,
        airlines: null,
        arrivalRatio: 0.5,
        maxSimultaneous: 18,
        departuresPerHour: 12,
        arrivalsPerHour: 10
    };
}
