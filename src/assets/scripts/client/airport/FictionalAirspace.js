import {
    CONTROLLER_TYPE,
    DELEGATION_MODE,
    frequencyToKhz
} from '../constants/controllerConstants';
import { isValidGpsCoordinatePair } from '../base/positionModelHelpers';

const VALID_REFS = new Set(['SFC', 'AGL', 'AMSL', 'FL', 'UNL']);
const VALID_CLASSES = new Set(['A', 'C', 'D', 'E', 'G']);

function segmentsIntersect(a, b, c, d) {
    const ccw = (p1, p2, p3) => (p3[1] - p1[1]) * (p2[0] - p1[0]) > (p2[1] - p1[1]) * (p3[0] - p1[0]);
    return ccw(a, c, d) !== ccw(b, c, d) && ccw(a, b, c) !== ccw(a, b, d);
}

/**
 * Check whether a polygon (array of [lat, lon] or [x, y] vertices) is self-intersecting.
 *
 * @function isPolygonSelfIntersecting
 * @param {Array<Array<number>>} poly
 * @return {boolean}
 */
export function isPolygonSelfIntersecting(poly) {
    if (!Array.isArray(poly) || poly.length < 4) {
        return false;
    }
    const n = poly.length;
    for (let i = 0; i < n; i += 1) {
        const a = poly[i];
        const b = poly[(i + 1) % n];
        for (let j = i + 2; j < n; j += 1) {
            if (i === 0 && j === n - 1) {
                continue;
            }
            const c = poly[j];
            const d = poly[(j + 1) % n];
            if (segmentsIntersect(a, b, c, d)) {
                return true;
            }
        }
    }
    return false;
}

/**
 * Build the default fictional airspace configuration for an eligible airport.
 * Clearly labeled as fictional simulator defaults.
 *
 * @function buildDefaultFictionalAirspace
 * @param {object} airport
 * @return {object}
 */
export function buildDefaultFictionalAirspace(airport) {
    const icao = String((airport && airport.icao) || 'YXXX').toUpperCase();
    const pos = airport && airport.positionModel ?
        airport.positionModel.gps :
        ((airport && airport.position) || [-33.9, 151.1]);
    const lat = Number(pos[0]) || 0;
    const lon = Number(pos[1]) || 0;

    return {
        airportIcao: icao,
        name: `${icao} Fictional Controlled Airspace`,
        fictional: true,
        active: true,
        delegationMode: DELEGATION_MODE.INDEPENDENT_TOWER,
        groundFrequency: '121.700',
        volumes: [
            {
                volumeId: `${icao}-fictional-ctr`,
                name: `${icao} CTR (Fictional)`,
                type: 'CTR',
                airspace_class: 'C',
                geometryType: 'circle',
                centerGps: [lat, lon],
                radiusNm: 10,
                poly: [],
                floor: 0,
                ceiling: 2000,
                lowerRef: 'SFC',
                upperRef: 'AGL',
                assignedController: CONTROLLER_TYPE.TWR,
                active: true,
                source: 'fictional'
            },
            {
                volumeId: `${icao}-fictional-tma`,
                name: `${icao} TMA (Fictional)`,
                type: 'TMA',
                airspace_class: 'C',
                geometryType: 'circle',
                centerGps: [lat, lon],
                radiusNm: 30,
                poly: [],
                floor: 2000,
                ceiling: 18000,
                lowerRef: 'AGL',
                upperRef: 'AMSL',
                assignedController: CONTROLLER_TYPE.APP,
                active: true,
                source: 'fictional'
            }
        ]
    };
}

/**
 * Validate a fictional airspace configuration before saving or launching.
 *
 * @function validateAirspaceConfiguration
 * @param {object} config
 * @param {object} [options={}]
 * @return {{ valid: boolean, errors: Array<string>, warnings: Array<string> }}
 */
export function validateAirspaceConfiguration(config, options = {}) {
    const errors = [];
    const warnings = [];

    if (!config || !Array.isArray(config.volumes)) {
        return { valid: false, errors: ['Airspace configuration must include a volumes array'], warnings };
    }

    const mode = config.delegationMode || DELEGATION_MODE.INDEPENDENT_TOWER;
    if (mode !== DELEGATION_MODE.UNCONTROLLED && config.groundFrequency) {
        if (frequencyToKhz(config.groundFrequency) === null) {
            errors.push(`Invalid Ground frequency "${config.groundFrequency}" (expected 118.000–136.975 MHz)`);
        }
    } else if (mode === DELEGATION_MODE.DELEGATED_TOWER && !config.groundFrequency) {
        errors.push('A valid Ground frequency is required when Tower is delegated to Approach');
    }

    const activeVolumes = config.volumes.filter((v) => v && v.active !== false);

    for (let i = 0; i < config.volumes.length; i += 1) {
        const vol = config.volumes[i];
        const label = vol.name || `Volume ${i + 1}`;
        const lowerRef = String(vol.lowerRef || 'AMSL').toUpperCase();
        const upperRef = String(vol.upperRef || 'AMSL').toUpperCase();

        if (!VALID_REFS.has(lowerRef) || !VALID_REFS.has(upperRef)) {
            errors.push(`${label}: invalid altitude reference (${lowerRef} / ${upperRef})`);
        }

        let lowerFt = Number(vol.floor);
        if (lowerRef === 'SFC') {
            lowerFt = 0;
        } else if (lowerRef === 'FL') {
            lowerFt = Number(vol.floor) * 100;
        }

        let upperFt = Number(vol.ceiling);
        if (upperRef === 'UNL') {
            upperFt = Infinity;
        } else if (upperRef === 'FL') {
            upperFt = Number(vol.ceiling) * 100;
        }

        if (!Number.isFinite(lowerFt) || lowerFt < 0) {
            errors.push(`${label}: lower limit must be a non-negative number`);
        }
        if (upperFt !== Infinity && (!Number.isFinite(upperFt) || lowerFt >= upperFt)) {
            errors.push(`${label}: lower limit (${vol.floor}) must be less than upper limit (${vol.ceiling})`);
        }

        const cls = String(vol.airspace_class || '').toUpperCase();
        if (!VALID_CLASSES.has(cls)) {
            errors.push(`${label}: unsupported airspace classification "${vol.airspace_class}"`);
        }

        if (vol.geometryType === 'circle') {
            if (!Number.isFinite(Number(vol.radiusNm)) || Number(vol.radiusNm) <= 0) {
                errors.push(`${label}: circle radius must be greater than 0 NM`);
            }
            if (!Array.isArray(vol.centerGps) || !isValidGpsCoordinatePair(vol.centerGps)) {
                errors.push(`${label}: invalid circle center coordinates`);
            }
        } else {
            const poly = vol.poly || [];
            if (!Array.isArray(poly) || poly.length < 3) {
                errors.push(`${label}: polygon must have at least 3 vertices`);
            } else {
                for (let j = 0; j < poly.length; j += 1) {
                    if (!isValidGpsCoordinatePair(poly[j])) {
                        errors.push(`${label}: vertex ${j + 1} has invalid coordinates`);
                        break;
                    }
                }
                if (isPolygonSelfIntersecting(poly)) {
                    errors.push(`${label}: polygon boundary cannot self-intersect`);
                }
            }
        }

        if (vol.type === 'CTR' && mode === DELEGATION_MODE.UNCONTROLLED && vol.active !== false) {
            errors.push(`${label}: active controlled CTR contradicts uncontrolled aerodrome mode`);
        }
    }

    // Check ambiguous overlapping fictional volumes with identical class/type/limits
    for (let i = 0; i < activeVolumes.length; i += 1) {
        for (let j = i + 1; j < activeVolumes.length; j += 1) {
            const a = activeVolumes[i];
            const b = activeVolumes[j];
            if (a.type === b.type && a.floor === b.floor && a.ceiling === b.ceiling &&
                a.assignedController !== b.assignedController) {
                errors.push(`Ambiguous overlap between ${a.name || a.volumeId} and ${b.name || b.volumeId} with conflicting controllers`);
            }
        }
    }

    if (Array.isArray(options.publishedVolumes) && options.publishedVolumes.length > 0 && !config.explicitPrecedence) {
        warnings.push('Published neighbouring airspace exists; published volumes will retain precedence unless explicit delegation is enabled.');
    }

    return {
        valid: errors.length === 0,
        errors,
        warnings
    };
}
