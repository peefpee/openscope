import AirportController from './AirportController';
import {
    AUSTRALIAN_AIRSPACE_RULES,
    CONTROLLER_TYPE
} from '../constants/controllerConstants';
import { FLIGHT_RULES } from '../constants/aircraftConstants';
import { km } from '../utilities/unitConverters';
import { point_in_poly, distance_to_poly } from '../math/vector';
import { distance2d } from '../math/distance';

/**
 * Hysteresis tolerances to prevent rapid airspace/controller oscillation
 * caused by floating-point jitter near lateral or vertical boundaries.
 */
export const ALTITUDE_HYSTERESIS_FT = 25;
export const LATERAL_HYSTERESIS_KM = 0.05;

/**
 * Australian transition altitude (10,000 ft AMSL) used for FL <-> ft conversion.
 * Simulation approximation: assumes standard QNH 1013.25 hPa (1 FL = 100 ft).
 */
export const TRANSITION_ALTITUDE_FT = 10000;

const CLASS_PRIORITY = {
    A: 5,
    C: 4,
    D: 3,
    E: 2,
    G: 1
};

const SPECIAL_TYPES = new Set(['P', 'R', 'Q']);

/**
 * Resolve a vertical limit descriptor or numeric altitude (in feet) at a given point.
 *
 * @function resolveVerticalLimitFt
 * @param {number|object} limit
 * @param {number} terrainElevationFt
 * @param {number} fallbackFt
 * @return {number}
 */
export function resolveVerticalLimitFt(limit, terrainElevationFt = 0, fallbackFt = 0) {
    if (limit == null) {
        return fallbackFt;
    }
    if (typeof limit === 'number') {
        return Number.isFinite(limit) ? limit : fallbackFt;
    }
    if (typeof limit === 'object') {
        if (limit.unlimited || limit.ref === 'UNL') {
            return Infinity;
        }
        if (limit.sfc || limit.ref === 'SFC') {
            return terrainElevationFt;
        }
        if (limit.ref === 'FL' && Number.isFinite(limit.fl)) {
            return limit.fl * 100;
        }
        if (limit.agl || limit.ref === 'AGL') {
            return (Number(limit.feet) || 0) + terrainElevationFt;
        }
        if (Number.isFinite(limit.feet)) {
            return limit.feet;
        }
    }
    return fallbackFt;
}

function kmToNm(k) {
    return k / 1.852;
}

/**
 * Check if a 2D point [x, y] (in sector km) is inside a volume's horizontal boundary.
 * Supports both polygon (`relativePoly`) and circular (`centerKm` + `radiusNm`) volumes.
 *
 * @function isPointInVolumeHorizontal
 * @param {object} volume
 * @param {Array<number>} point
 * @param {number} [toleranceKm=0]
 * @return {boolean}
 */
export function isPointInVolumeHorizontal(volume, point, toleranceKm = 0) {
    if (!volume || !Array.isArray(point) || point.length < 2) {
        return false;
    }

    if (volume.geometryType === 'circle' && Array.isArray(volume.centerKm) && Number.isFinite(volume.radiusNm)) {
        const radiusKm = km(volume.radiusNm) + toleranceKm;
        return distance2d(point, volume.centerKm) <= radiusKm;
    }

    const poly = volume.relativePoly;
    if (Array.isArray(poly) && poly.length >= 3) {
        if (point_in_poly(point, poly)) {
            return true;
        }
        if (toleranceKm > 0 && distance_to_poly(point, poly) <= kmToNm(toleranceKm)) {
            return true;
        }
        return false;
    }

    if (typeof volume.isPointInside2D === 'function') {
        return volume.isPointInside2D(point);
    }

    return false;
}

/**
 * Compute terrain elevation in feet at a given [x, y] point across session airports.
 *
 * @function getTerrainElevationAtPoint
 * @param {Array<number>} point
 * @param {AirportModel|null} preferredAirport
 * @return {number}
 */
export function getTerrainElevationAtPoint(point, preferredAirport = null) {
    if (preferredAirport && typeof preferredAirport.terrainElevationAt === 'function') {
        const elev = preferredAirport.terrainElevationAt(point);
        if (Number.isFinite(elev)) {
            return elev;
        }
    }
    const airports = AirportController.getSessionAirports();
    for (let i = 0; i < airports.length; i += 1) {
        const apt = airports[i];
        if (apt && typeof apt.terrainElevationAt === 'function') {
            const elev = apt.terrainElevationAt(point);
            if (Number.isFinite(elev) && elev > 0) {
                return elev;
            }
        }
    }
    return preferredAirport ? (preferredAirport.elevation || 0) : 0;
}

/**
 * Compute the vertical limits [lowerFt, upperFt] of a volume at a 2D point.
 *
 * @function getVolumeVerticalLimitsAt
 * @param {object} volume
 * @param {Array<number>} point
 * @param {AirportModel|null} airport
 * @return {[number, number]}
 */
export function getVolumeVerticalLimitsAt(volume, point, airport = null) {
    const terrainFt = getTerrainElevationAtPoint(point, airport);

    if (volume.verticalLimits) {
        const lower = resolveVerticalLimitFt(volume.verticalLimits.lower, terrainFt, volume.floor || 0);
        const upper = resolveVerticalLimitFt(volume.verticalLimits.upper, terrainFt, volume.ceiling || Infinity);
        return [lower, upper];
    }

    const ref = volume.verticalReference || 'AMSL';
    const lowerBase = Number.isFinite(volume.floor) ? volume.floor : 0;
    let upperBase = Infinity;
    if (volume.ceiling !== Infinity && ref !== 'UNL') {
        upperBase = Number.isFinite(volume.ceiling) ? volume.ceiling : Infinity;
    }

    if (ref === 'SFC') {
        return [terrainFt, upperBase === Infinity ? Infinity : upperBase + terrainFt];
    }
    if (ref === 'AGL') {
        return [lowerBase + terrainFt, upperBase === Infinity ? Infinity : upperBase + terrainFt];
    }
    return [lowerBase, upperBase];
}

/**
 * Deterministic comparator for selecting the governing volume when multiple volumes overlap.
 * Never relies on array order.
 *
 * @function compareVolumePrecedence
 * @param {object} a
 * @param {object} b
 * @return {number} negative if `a` has higher precedence than `b`
 */
export function compareVolumePrecedence(a, b) {
    const aSpecial = SPECIAL_TYPES.has(a.type) ? 1 : 0;
    const bSpecial = SPECIAL_TYPES.has(b.type) ? 1 : 0;
    if (aSpecial !== bSpecial) {
        return bSpecial - aSpecial;
    }

    const aPublished = a.source === 'imported' || a.source === 'published' ? 1 : 0;
    const bPublished = b.source === 'imported' || b.source === 'published' ? 1 : 0;
    if (aPublished !== bPublished) {
        return bPublished - aPublished;
    }

    const aClass = CLASS_PRIORITY[String(a.airspace_class || '').toUpperCase()] || 0;
    const bClass = CLASS_PRIORITY[String(b.airspace_class || '').toUpperCase()] || 0;
    if (aClass !== bClass) {
        return bClass - aClass;
    }

    const aIsCtr = a.type === 'CTR' || /\bCTR\b/i.test(a.name || '') ? 1 : 0;
    const bIsCtr = b.type === 'CTR' || /\bCTR\b/i.test(b.name || '') ? 1 : 0;
    if (aIsCtr !== bIsCtr) {
        return bIsCtr - aIsCtr;
    }

    const aFloor = Number.isFinite(a.floor) ? a.floor : 0;
    const bFloor = Number.isFinite(b.floor) ? b.floor : 0;
    if (aFloor !== bFloor) {
        return aFloor - bFloor;
    }

    const aId = String(a.volumeId || a.id || a.name || '');
    const bId = String(b.volumeId || b.id || b.name || '');
    return aId.localeCompare(bId);
}

/**
 * Central 3D Airspace Membership & Classification Resolution Engine.
 *
 * @class AirspaceResolver
 */
class AirspaceResolver {
    /**
     * Collect all active airspace volumes from all airports in the current session,
     * or from an explicitly supplied list of airports/volumes.
     *
     * @method getAllActiveVolumes
     * @param {object} [options={}]
     * @return {Array<object>}
     */
    getAllActiveVolumes(options = {}) {
        if (Array.isArray(options.volumes)) {
            return options.volumes.filter((v) => v && v.active !== false);
        }

        const airports = Array.isArray(options.airports) ?
            options.airports :
            AirportController.getSessionAirports();

        const seen = new Set();
        const result = [];

        for (let i = 0; i < airports.length; i += 1) {
            const airport = airports[i];
            if (!airport) {
                continue;
            }
            const shelves = Array.isArray(airport.controlledShelves) && airport.controlledShelves.length > 0 ?
                airport.controlledShelves :
                (airport.airspace || []);

            for (let j = 0; j < shelves.length; j += 1) {
                const vol = shelves[j];
                if (!vol || vol.active === false) {
                    continue;
                }
                const key = vol.volumeId || `${airport.icao}:${vol.name || j}:${vol.floor}:${vol.ceiling}`;
                if (seen.has(key)) {
                    continue;
                }
                seen.add(key);
                if (!vol.airportIcao) {
                    vol.airportIcao = airport.icao;
                }
                result.push(vol);
            }
        }

        return result;
    }

    /**
     * Query 3D airspace membership at a given [x, y] (sector km) and altitude (feet).
     *
     * @method queryPoint
     * @param {Array<number>} point
     * @param {number} altitudeFt
     * @param {object} [options={}]
     * @return {object}
     */
    queryPoint(point, altitudeFt, options = {}) {
        const volumes = this.getAllActiveVolumes(options);
        const previousVolumeId = options.previousVolumeId || null;
        const matching = [];

        for (let i = 0; i < volumes.length; i += 1) {
            const vol = volumes[i];
            const volId = vol.volumeId || vol.id || vol.name;
            const isSameAsPrev = previousVolumeId && volId === previousVolumeId;
            const latTol = isSameAsPrev ? LATERAL_HYSTERESIS_KM : 0;
            const altTol = isSameAsPrev ? ALTITUDE_HYSTERESIS_FT : 0;

            if (!isPointInVolumeHorizontal(vol, point, latTol)) {
                continue;
            }

            const airport = vol.airportIcao ? AirportController.airport_get(vol.airportIcao) : null;
            const [lower, upper] = getVolumeVerticalLimitsAt(vol, point, airport);
            if (altitudeFt < (lower - altTol) || altitudeFt > (upper + altTol)) {
                continue;
            }

            matching.push(vol);
        }

        matching.sort(compareVolumePrecedence);

        const restrictedVolumes = matching.filter((v) => SPECIAL_TYPES.has(v.type));
        const nonRestricted = matching.filter((v) => !SPECIAL_TYPES.has(v.type));
        const governingVolume = nonRestricted[0] || restrictedVolumes[0] || null;
        const airspaceClass = governingVolume && governingVolume.airspace_class ?
            String(governingVolume.airspace_class).toUpperCase() :
            'G';
        const rules = AUSTRALIAN_AIRSPACE_RULES[airspaceClass] || AUSTRALIAN_AIRSPACE_RULES.G;
        const isControlled = Boolean(governingVolume && rules.controlled && !SPECIAL_TYPES.has(governingVolume.type));

        let responsibleController = CONTROLLER_TYPE.NONE;
        if (governingVolume) {
            if (governingVolume.assignedController || governingVolume.controller) {
                responsibleController = String(governingVolume.assignedController || governingVolume.controller).toUpperCase();
            } else if (governingVolume.type === 'CTR' || /\bCTR\b/i.test(governingVolume.name || '')) {
                responsibleController = CONTROLLER_TYPE.TWR;
            } else if (isControlled) {
                responsibleController = CONTROLLER_TYPE.APP;
            }
        }

        return {
            volumes: matching,
            governingVolume,
            restrictedVolumes,
            airspaceClass,
            isControlled,
            rules,
            responsibleController,
            airportIcao: governingVolume ? (governingVolume.airportIcao || null) : null
        };
    }

    /**
     * Evaluate whether an aircraft requires an entry clearance for a given airspace volume
     * under Australian AIP / CASA rules.
     *
     * @method evaluateEntryRequirement
     * @param {object} aircraft { rules: 'ifr'|'vfr', entryClearance? }
     * @param {object} volume
     * @return {{ permitted: boolean, clearanceRequired: boolean, hasValidClearance: boolean, reason: string|null }}
     */
    evaluateEntryRequirement(aircraft, volume) {
        if (!volume) {
            return {
                permitted: true,
                clearanceRequired: false,
                hasValidClearance: true,
                reason: null
            };
        }

        if (volume.type === 'P' || volume.type === 'R') {
            return {
                permitted: false,
                clearanceRequired: true,
                hasValidClearance: false,
                reason: `${volume.type === 'P' ? 'Prohibited' : 'Restricted'} airspace ${volume.name || ''}`.trim()
            };
        }

        const cls = String(volume.airspace_class || 'G').toUpperCase();
        const rules = AUSTRALIAN_AIRSPACE_RULES[cls] || AUSTRALIAN_AIRSPACE_RULES.G;
        const isVfr = aircraft && aircraft.rules === FLIGHT_RULES.VFR;

        if (isVfr && !rules.vfrPermitted) {
            return {
                permitted: false,
                clearanceRequired: true,
                hasValidClearance: false,
                reason: `Class ${cls} airspace does not permit ordinary VFR operations`
            };
        }

        const clearanceRequired = isVfr ? rules.vfrClearanceRequired : rules.ifrClearanceRequired;
        if (!clearanceRequired) {
            return {
                permitted: true,
                clearanceRequired: false,
                hasValidClearance: true,
                reason: null
            };
        }

        const clearance = aircraft && aircraft.entryClearance;
        const hasValidClearance = Boolean(
            clearance &&
            clearance.valid !== false &&
            (!clearance.status || clearance.status === 'active') &&
            (!Array.isArray(clearance.airspaceClasses) || clearance.airspaceClasses.includes(cls))
        );

        return {
            permitted: true,
            clearanceRequired: true,
            hasValidClearance: isVfr ? hasValidClearance : true,
            reason: clearanceRequired && isVfr && !hasValidClearance ?
                `Entry clearance required for Class ${cls}` :
                null
        };
    }

    /**
     * Check whether a straight-line 3D segment crosses any controlled or restricted volume.
     *
     * @method checkTrajectoryCrossing
     * @param {Array<number>} startPoint
     * @param {Array<number>} endPoint
     * @param {number} startAltFt
     * @param {number} endAltFt
     * @param {object} aircraft
     * @param {object} [options={}]
     * @return {Array<{ volume: object, point: Array<number>, altitudeFt: number, requirement: object }>}
     */
    checkTrajectoryCrossing(startPoint, endPoint, startAltFt, endAltFt, aircraft, options = {}) {
        const steps = Math.max(4, options.steps || 12);
        const seen = new Set();
        const crossings = [];

        for (let i = 0; i <= steps; i += 1) {
            const t = i / steps;
            const pt = [
                startPoint[0] + ((endPoint[0] - startPoint[0]) * t),
                startPoint[1] + ((endPoint[1] - startPoint[1]) * t)
            ];
            const alt = startAltFt + ((endAltFt - startAltFt) * t);
            const res = this.queryPoint(pt, alt, options);

            for (let j = 0; j < res.volumes.length; j += 1) {
                const vol = res.volumes[j];
                const key = vol.volumeId || vol.id || `${vol.name}:${vol.floor}:${vol.ceiling}`;
                if (seen.has(key)) {
                    continue;
                }
                seen.add(key);
                const req = this.evaluateEntryRequirement(aircraft, vol);
                if (req.clearanceRequired || !req.permitted) {
                    crossings.push({
                        volume: vol,
                        point: pt,
                        altitudeFt: alt,
                        requirement: req
                    });
                }
            }
        }

        return crossings;
    }
}

export default new AirspaceResolver();
