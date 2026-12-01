import {
    GROUND_DATA_FORMAT_VERSION,
    GROUND_ERROR,
    GROUND_FEATURE_TYPE,
    createGroundError
} from './constants/groundConstants';

export const DATASET_QUALITY_STATUS = Object.freeze({
    READY: 'ready',
    LIMITED: 'limited',
    INVALID: 'invalid'
});

const EARTH_RADIUS_M = 6371008.8;
const MAX_AIRPORT_FEATURE_DISTANCE_M = 50000;

function isValidLatLon(coord) {
    return Array.isArray(coord) &&
        coord.length >= 2 &&
        Number.isFinite(Number(coord[0])) &&
        Number.isFinite(Number(coord[1])) &&
        Number(coord[0]) >= -90 &&
        Number(coord[0]) <= 90 &&
        Number(coord[1]) >= -180 &&
        Number(coord[1]) <= 180;
}

function approxDistanceMeters(a, b) {
    const lat1 = Number(a[0]) * (Math.PI / 180);
    const lat2 = Number(b[0]) * (Math.PI / 180);
    const dLat = lat2 - lat1;
    const dLon = (Number(b[1]) - Number(a[1])) * (Math.PI / 180);
    const sinLat = Math.sin(dLat / 2);
    const sinLon = Math.sin(dLon / 2);
    const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;

    return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

function extractParkingName(feature) {
    const props = feature.properties || {};
    const tags = feature.tags || {};

    return props.ref || props.name || tags.ref || tags.name || feature.name || null;
}

/**
 * Validate a canonical ground airport dataset and produce a capability-based
 * quality report (`ready`, `limited`, or `invalid`).
 *
 * @param {object} dataset
 * @param {object} options
 * @param {string} options.expectedIcao
 * @param {boolean} options.requireTaxiwaysForMultiRunway default true
 * @returns {object} quality report
 */
export function validateGroundDataset(dataset, options = {}) {
    const errors = [];
    const warnings = [];
    const counts = {
        runway: 0,
        helipad: 0,
        taxiway: 0,
        taxiwayPavement: 0,
        taxiwayCentreline: 0,
        taxilane: 0,
        aircraftParkingPosition: 0,
        namedParkingPosition: 0,
        apron: 0,
        terminalBuilding: 0,
        holdingPosition: 0,
        passengerGate: 0,
        aerodromeBoundary: 0
    };

    if (!dataset || typeof dataset !== 'object') {
        errors.push('Dataset is missing or not an object');
    } else {
        if (dataset.formatVersion !== GROUND_DATA_FORMAT_VERSION) {
            errors.push(`Unsupported dataset schema version: ${dataset.formatVersion} (expected ${GROUND_DATA_FORMAT_VERSION})`);
        }
        if (!Array.isArray(dataset.features)) {
            errors.push('Dataset features array is missing');
        }
        if (!isValidLatLon(dataset.center)) {
            errors.push('Dataset has invalid or missing airport reference coordinates');
        }
        if (!dataset.provider && !dataset.source) {
            errors.push('Dataset is missing source provider provenance');
        }
        if (dataset.source === 'osm' && !dataset.attribution) {
            errors.push('OSM dataset is missing required attribution');
        }
        const expectedIcao = options.expectedIcao ? String(options.expectedIcao).trim().toUpperCase() : null;
        if (expectedIcao && dataset.icao && String(dataset.icao).trim().toUpperCase() !== expectedIcao) {
            errors.push(`Dataset ICAO ${dataset.icao} does not match requested airport ${expectedIcao}`);
        }
    }

    const centerValid = dataset && isValidLatLon(dataset.center);
    const seenIds = new Set();
    let validRunwayCount = 0;

    if (dataset && Array.isArray(dataset.features)) {
        dataset.features.forEach((feature, index) => {
            if (!feature || typeof feature !== 'object') {
                errors.push(`Feature at index ${index} is not an object`);
                return;
            }
            if (feature.id) {
                if (seenIds.has(feature.id)) {
                    warnings.push(`Duplicate feature ID: ${feature.id}`);
                } else {
                    seenIds.add(feature.id);
                }
            }

            const geom = Array.isArray(feature.geometry) ? feature.geometry : [];
            const hasInvalidCoord = geom.some((pt) => !isValidLatLon(pt));
            if (hasInvalidCoord) {
                errors.push(`Feature ${feature.id || index} (${feature.type}) contains non-finite or out-of-range coordinates`);
                return;
            }
            if (centerValid && geom.length > 0 && approxDistanceMeters(dataset.center, geom[0]) > MAX_AIRPORT_FEATURE_DISTANCE_M) {
                warnings.push(`Feature ${feature.id || index} (${feature.type}) is >50km from airport reference point`);
            }

            const props = feature.properties || {};
            switch (feature.type) {
                case GROUND_FEATURE_TYPE.RUNWAY: {
                    if (props.kind === 'helipad') {
                        counts.helipad += 1;
                        break;
                    }
                    counts.runway += 1;
                    if (geom.length < 2) {
                        errors.push(`Runway ${feature.id || index} has fewer than 2 endpoints`);
                        break;
                    }
                    const start = geom[0];
                    const end = geom[geom.length - 1];
                    if (approxDistanceMeters(start, end) < 50) {
                        errors.push(`Runway ${feature.id || index} has identical or degenerate threshold coordinates`);
                        break;
                    }
                    validRunwayCount += 1;
                    break;
                }
                case GROUND_FEATURE_TYPE.HELIPAD:
                    counts.helipad += 1;
                    break;
                case GROUND_FEATURE_TYPE.TAXIWAY:
                    if (props.kind === 'taxiRouteNode' || props.kind === 'vehicleRouteEdge') {
                        break;
                    }
                    counts.taxiway += 1;
                    if (props.geometryKind === 'polygon' || props.kind === 'pavement') {
                        counts.taxiwayPavement += 1;
                        if (geom.length < 3) {
                            warnings.push(`Taxiway pavement ${feature.id || index} has fewer than 3 vertices`);
                        }
                    } else {
                        counts.taxiwayCentreline += 1;
                        if (geom.length < 2) {
                            warnings.push(`Taxiway centreline ${feature.id || index} has fewer than 2 vertices`);
                        }
                    }
                    break;
                case GROUND_FEATURE_TYPE.TAXILANE:
                    counts.taxilane += 1;
                    break;
                case GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION:
                    counts.aircraftParkingPosition += 1;
                    if (extractParkingName(feature)) {
                        counts.namedParkingPosition += 1;
                    }
                    break;
                case GROUND_FEATURE_TYPE.APRON:
                    counts.apron += 1;
                    break;
                case GROUND_FEATURE_TYPE.TERMINAL_BUILDING:
                    counts.terminalBuilding += 1;
                    break;
                case GROUND_FEATURE_TYPE.HOLDING_POSITION:
                    counts.holdingPosition += 1;
                    break;
                case GROUND_FEATURE_TYPE.PASSENGER_GATE:
                    counts.passengerGate += 1;
                    break;
                case GROUND_FEATURE_TYPE.AERODROME_BOUNDARY:
                    counts.aerodromeBoundary += 1;
                    break;
                default:
                    break;
            }
        });
    }

    if (dataset && dataset.routingGraph && Array.isArray(dataset.routingGraph.nodes) && Array.isArray(dataset.routingGraph.edges)) {
        const nodeIds = new Set(dataset.routingGraph.nodes.map((node) => node.id));
        const unresolved = dataset.routingGraph.edges.filter((edge) => !nodeIds.has(edge.fromNodeId) || !nodeIds.has(edge.toNodeId));
        if (unresolved.length > 0) {
            warnings.push(`${unresolved.length} taxiway routing edge(s) reference missing nodes`);
        }
    }

    if (validRunwayCount < 1) {
        errors.push('Dataset has no valid fixed-wing runway geometry');
    }

    const hasTaxiways = counts.taxiway > 0 || counts.taxilane > 0;
    const requireTaxiwaysForMultiRunway = options.requireTaxiwaysForMultiRunway !== false;
    if (requireTaxiwaysForMultiRunway && validRunwayCount >= 2 && !hasTaxiways) {
        errors.push(`Multi-runway airport (${validRunwayCount} runways) has no taxiway or taxilane geometry`);
    }

    if (!hasTaxiways) {
        warnings.push('No taxiway or taxilane geometry available in source data');
    }
    if (counts.namedParkingPosition === 0) {
        warnings.push('No named parking stands available; stand-based aircraft spawning is disabled');
    }
    if (counts.apron === 0) {
        warnings.push('No explicit apron polygons available');
    }
    if (counts.terminalBuilding === 0) {
        warnings.push('No terminal building geometry available');
    }
    if (counts.holdingPosition === 0) {
        warnings.push('No explicit holding positions available');
    }

    const capabilities = {
        hasRunways: validRunwayCount > 0,
        hasTaxiways,
        hasParking: counts.aircraftParkingPosition > 0,
        canSpawnAtStand: counts.namedParkingPosition > 0,
        hasRoutingGraph: Boolean(dataset && dataset.routingGraph && dataset.routingGraph.edges && dataset.routingGraph.edges.length > 0),
        hasTerminals: counts.terminalBuilding > 0,
        hasAprons: counts.apron > 0,
        hasHoldingPositions: counts.holdingPosition > 0
    };

    let status = DATASET_QUALITY_STATUS.READY;
    if (errors.length > 0) {
        status = DATASET_QUALITY_STATUS.INVALID;
    } else if (!capabilities.hasTaxiways || !capabilities.canSpawnAtStand) {
        status = DATASET_QUALITY_STATUS.LIMITED;
    }

    return {
        status,
        valid: status !== DATASET_QUALITY_STATUS.INVALID,
        icao: dataset && dataset.icao ? String(dataset.icao).toUpperCase() : null,
        schemaVersion: dataset ? dataset.formatVersion : null,
        provider: dataset ? (dataset.primarySource || dataset.provider || dataset.source || null) : null,
        sceneryId: dataset && dataset.gateway ? dataset.gateway.sceneryId : (dataset && dataset.sourceRevision) || null,
        counts,
        capabilities,
        errors,
        warnings
    };
}

/**
 * Validate a dataset and throw a structured GROUND_ERROR if invalid.
 *
 * @param {object} dataset
 * @param {object} options
 * @returns {object} quality report
 */
export function assertValidGroundDataset(dataset, options = {}) {
    const report = validateGroundDataset(dataset, options);
    if (!report.valid) {
        const expectedIcao = options.expectedIcao ? String(options.expectedIcao).toUpperCase() : null;
        const icaoMismatch = expectedIcao && dataset && dataset.icao &&
            String(dataset.icao).toUpperCase() !== expectedIcao;
        const code = icaoMismatch ? GROUND_ERROR.NOT_FOUND : GROUND_ERROR.MALFORMED_RESPONSE;
        throw createGroundError(code, report.errors.join('; '), { quality: report });
    }

    return report;
}
