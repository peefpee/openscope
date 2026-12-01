/**
 * Standalone parser for X-Plane apt.dat airport data (APT.DAT 1100/1130/1200,
 * with backwards compatibility for the legacy 850/1000 header layout).
 *
 * The parser has no I/O and no third-party dependencies: it converts apt.dat
 * text into the same normalized Ground Mode dataset shape produced by
 * `OverpassParser`. Only the shared ground constants are imported so every
 * feature `type` remains one of `GROUND_FEATURE_TYPE`.
 *
 * Source: X-Plane airport data format specification
 * https://developer.x-plane.com/article/airport-data-apt-dat-12-00-file-format-specification/
 */
import {
    GROUND_DATA_FORMAT_VERSION,
    GROUND_ERROR,
    GROUND_FEATURE_TYPE,
    createGroundError
} from '../constants/groundConstants';

/** Provider identifier used in normalized datasets. */
export const APT_DAT_PROVIDER = 'apt-dat';

/** Attribution for datasets derived from a locally supplied apt.dat file. */
export const APT_DAT_ATTRIBUTION = 'X-Plane apt.dat airport data ' +
    '(https://developer.x-plane.com/docs/specs/). Source data remains the property of its contributors.';

const FEET_TO_METRES = 0.3048;
const EARTH_RADIUS_M = 6371008.8;
const DEFAULT_CURVE_SEGMENTS = 8;

const AIRPORT_ROW_CODES = new Set([1, 16, 17]);
const CHAIN_ROW_CODES = new Set([110, 120, 130]);
const NODE_ROW_CODES = new Set([111, 112, 113, 114, 115, 116]);
const BEZIER_NODE_CODES = new Set([112, 114, 116]);
const CLOSING_NODE_CODES = new Set([113, 114]);
const TERMINAL_NODE_CODES = new Set([115, 116]);
const STYLED_NODE_CODES = new Set([111, 112, 113, 114]);
const HOLD_LINE_TYPES = new Set([4, 5, 6, 103, 104]);

/** X-Plane surface type codes; unknown codes are preserved as `null`. */
const SURFACE_TYPES = Object.freeze({
    1: 'asphalt',
    2: 'concrete',
    3: 'turf',
    4: 'dirt',
    5: 'gravel',
    12: 'dry-lakebed',
    13: 'water',
    14: 'snow',
    15: 'transparent'
});

const METADATA_ALIASES = Object.freeze({
    icao_code: 'icao',
    icao_id: 'icao',
    faa_code: 'faa',
    faa_id: 'faa',
    iata_code: 'iata',
    iata_id: 'iata',
    local_id: 'local',
    local_authorithy: 'localAuthority',
    datum_latitude: 'datum_lat',
    datum_longitude: 'datum_lon'
});

/**
 * @function toNumber
 * @param {*} value
 * @returns {number|null}
 */
function toNumber(value) {
    if (value == null || value === '') return null;
    const number = Number(String(value).replace(/\\/g, ''));

    return Number.isFinite(number) ? number : null;
}

/**
 * @function toInteger
 * @param {*} value
 * @returns {number|null}
 */
function toInteger(value) {
    const number = toNumber(value);

    return number == null || !Number.isInteger(number) ? null : number;
}

/**
 * @function isValidCoordinate
 * @param {Array<number>} coordinate [lat, lon]
 * @returns {boolean}
 */
function isValidCoordinate(coordinate) {
    return Array.isArray(coordinate) && coordinate.length >= 2 &&
        Number.isFinite(coordinate[0]) && Number.isFinite(coordinate[1]) &&
        coordinate[0] >= -90 && coordinate[0] <= 90 && coordinate[1] >= -180 && coordinate[1] <= 180;
}

/**
 * @function tokenize
 * Split an apt.dat file into non-comment rows, retaining source line numbers.
 * @param {string|Array<string>} input
 * @returns {Array<object>}
 */
function tokenize(input) {
    if (typeof input !== 'string' && !Array.isArray(input)) {
        throw createGroundError(GROUND_ERROR.INVALID_REQUEST, 'apt.dat input must be a string or an array of lines');
    }

    const text = Array.isArray(input) ? input.join('\n') : input;

    return text
        .split(/\r?\n/)
        .map((line, index) => ({
            lineNumber: index + 1,
            tokens: line.trim().split(/\s+/).filter(Boolean)
        }))
        .filter((record) => record.tokens.length > 0 && !record.tokens[0].startsWith('#'));
}

/**
 * @function readFileVersion
 * @param {Array<object>} records
 * @returns {number|null}
 */
function readFileVersion(records) {
    const header = records.find((record) => record.tokens[0].toUpperCase() === 'I');

    return header ? toInteger(header.tokens[1]) : null;
}

/**
 * @function malformed
 * @param {number} lineNumber
 * @param {string} message
 * @returns {Error}
 */
function malformed(lineNumber, message) {
    return createGroundError(GROUND_ERROR.MALFORMED_RESPONSE, `apt.dat line ${lineNumber}: ${message}`);
}

/**
 * @function surfaceName
 * @param {number|null} code
 * @returns {string|null}
 */
function surfaceName(code) {
    return code == null ? null : (SURFACE_TYPES[code] || null);
}

/**
 * @function splitPipeList
 * @param {string|null} value
 * @returns {Array<string>}
 */
function splitPipeList(value) {
    if (!value) return [];

    return String(value).split('|').map((entry) => entry.trim()).filter(Boolean);
}

/**
 * @function distanceMeters
 * @param {Array<number>} a [lat, lon]
 * @param {Array<number>} b [lat, lon]
 * @returns {number}
 */
function distanceMeters(a, b) {
    const dLat = (b[0] - a[0]) * Math.PI / 180;
    const dLon = (b[1] - a[1]) * Math.PI / 180;
    const lat1 = a[0] * Math.PI / 180;
    const lat2 = b[0] * Math.PI / 180;
    const sinLat = Math.sin(dLat / 2);
    const sinLon = Math.sin(dLon / 2);
    const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;

    return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * @function centroidOf
 * @param {Array<Array<number>>} coordinates
 * @returns {Array<number>|null}
 */
function centroidOf(coordinates) {
    if (!coordinates.length) return null;
    const total = coordinates.reduce((sum, point) => [sum[0] + point[0], sum[1] + point[1]], [0, 0]);

    return [total[0] / coordinates.length, total[1] / coordinates.length];
}

/**
 * @function boundsOf
 * @param {Array<Array<number>>} coordinates
 * @returns {object|null}
 */
function boundsOf(coordinates) {
    if (!coordinates.length) return null;
    const bounds = {
        minLat: Infinity,
        minLon: Infinity,
        maxLat: -Infinity,
        maxLon: -Infinity
    };
    coordinates.forEach(([lat, lon]) => {
        bounds.minLat = Math.min(bounds.minLat, lat);
        bounds.minLon = Math.min(bounds.minLon, lon);
        bounds.maxLat = Math.max(bounds.maxLat, lat);
        bounds.maxLon = Math.max(bounds.maxLon, lon);
    });

    return bounds;
}

/**
 * @function allCoordinates
 * @param {Array<object>} features
 * @returns {Array<Array<number>>}
 */
function allCoordinates(features) {
    const coordinates = [];
    features.forEach((feature) => {
        (feature.geometry || []).forEach((point) => coordinates.push(point));
        const holes = feature.properties && feature.properties.holes;
        if (Array.isArray(holes)) {
            holes.forEach((ring) => ring.forEach((point) => coordinates.push(point)));
        }
    });

    return coordinates;
}

/**
 * @function featureId
 * @param {number} airportIndex
 * @param {number} lineNumber
 * @returns {string}
 */
function featureId(airportIndex, lineNumber) {
    return `${APT_DAT_PROVIDER}/${airportIndex}/${lineNumber}`;
}

/**
 * @function isLegacyHeader
 * Legacy apt.dat 850 headers carry latitude/longitude before elevation; modern
 * headers carry two deprecated integer fields in those positions.
 * @param {Array<string>} tokens
 * @param {number|null} fileVersion
 * @returns {boolean}
 */
function isLegacyHeader(tokens, fileVersion) {
    if (fileVersion != null && fileVersion < 1000) return true;
    if (fileVersion != null) return false;

    return String(tokens[1] || '').includes('.') && String(tokens[2] || '').includes('.') &&
        String(tokens[3] || '').length > 0;
}

/**
 * @function parseAirportHeader
 * @param {object} record
 * @param {number|null} fileVersion
 * @returns {object}
 */
function parseAirportHeader(record, fileVersion) {
    const { tokens } = record;
    const elevation = toNumber(tokens[1]);
    if (elevation == null) throw malformed(record.lineNumber, 'airport header has no elevation');

    const legacy = isLegacyHeader(tokens, fileVersion);
    let center = null;
    if (legacy) {
        const lat = toNumber(tokens[1]);
        const lon = toNumber(tokens[2]);
        const legacyElevation = toNumber(tokens[3]);
        if (!isValidCoordinate([lat, lon]) || legacyElevation == null) {
            throw malformed(record.lineNumber, 'legacy airport header has invalid coordinates or elevation');
        }
        center = [lat, lon];
    }

    return {
        rowCode: Number(tokens[0]),
        elevation: legacy ? toNumber(tokens[3]) : elevation,
        identifier: tokens[4] || null,
        name: tokens.length > 5 ? tokens.slice(5).join(' ') : null,
        center,
        lineNumber: record.lineNumber
    };
}

/**
 * @function normalizeMetadataKey
 * @param {string} key
 * @returns {string}
 */
function normalizeMetadataKey(key) {
    const lower = String(key || '').toLowerCase();

    return METADATA_ALIASES[lower] || lower;
}

/**
 * @function parseMetadataRecord
 * Row 1302 supplies the real ICAO code and the airport reference coordinates
 * in modern apt.dat files.
 * @param {object} record
 * @param {object} airport
 */
function parseMetadataRecord(record, airport) {
    const { tokens } = record;
    const key = normalizeMetadataKey(tokens[1]);
    if (!key) return;
    airport.metadata[key] = tokens.length > 2 ? tokens.slice(2).join(' ') : '';

    if (key === 'datum_lat' || key === 'datum_lon') {
        const value = toNumber(tokens[2]);
        if (value == null) airport.warnings.push(`apt.dat line ${record.lineNumber}: invalid ${key}`);
    }
}

/**
 * @function parseChainNode
 * Parse one node of a pavement/linear/boundary chain (row codes 111-116).
 * @param {object} record
 * @returns {object|null}
 */
function parseChainNode(record) {
    const { tokens } = record;
    const code = Number(tokens[0]);
    const coordinate = [toNumber(tokens[1]), toNumber(tokens[2])];
    if (!isValidCoordinate(coordinate)) {
        throw malformed(record.lineNumber, `node ${code} has invalid coordinates`);
    }

    const hasControlPoint = BEZIER_NODE_CODES.has(code) && tokens.length > 4;
    const controlPoint = hasControlPoint ? [toNumber(tokens[3]), toNumber(tokens[4])] : null;
    if (hasControlPoint && !isValidCoordinate(controlPoint)) {
        throw malformed(record.lineNumber, `node ${code} has an invalid Bezier control point`);
    }

    const styleOffset = hasControlPoint ? 5 : 3;
    const styled = STYLED_NODE_CODES.has(code);

    return {
        code,
        coordinate,
        controlPoint,
        lineType: styled ? toInteger(tokens[styleOffset]) : null,
        lightingType: styled ? toInteger(tokens[styleOffset + 1]) : null,
        closesLoop: CLOSING_NODE_CODES.has(code),
        terminatesString: TERMINAL_NODE_CODES.has(code),
        lineNumber: record.lineNumber
    };
}

/**
 * @function quadraticPoint
 * @param {Array<number>} start [lat, lon]
 * @param {Array<number>} control [lat, lon]
 * @param {Array<number>} end [lat, lon]
 * @param {number} t
 * @returns {Array<number>}
 */
function quadraticPoint(start, control, end, t) {
    const inverse = 1 - t;
    const a = inverse * inverse;
    const b = 2 * inverse * t;
    const c = t * t;

    return [
        a * start[0] + b * control[0] + c * end[0],
        a * start[1] + b * control[1] + c * end[1]
    ];
}

/**
 * @function flattenRing
 * Convert a chain of apt.dat nodes to a [lat, lon] polyline. Bezier segments
 * are sampled so consumers only ever see plain coordinate arrays.
 * @param {Array<object>} nodes
 * @param {number} curveSegments
 * @returns {{geometry: Array<Array<number>>, closed: boolean, hasBezier: boolean, segmentStyles: Array<object>}}
 */
function flattenRing(nodes, curveSegments) {
    const geometry = [];
    const segmentStyles = [];
    if (!nodes.length) {
        return {
            geometry, closed: false, hasBezier: false, segmentStyles
        };
    }

    const closed = nodes[nodes.length - 1].closesLoop;
    const hasBezier = nodes.some((node) => Boolean(node.controlPoint));
    geometry.push(nodes[0].coordinate.slice());

    nodes.forEach((node, index) => {
        const next = nodes[index + 1] || (closed ? nodes[0] : null);
        if (!next) return;

        segmentStyles.push({
            lineType: node.lineType,
            lightingType: node.lightingType
        });

        if (node.controlPoint) {
            for (let step = 1; step <= curveSegments; step += 1) {
                geometry.push(quadraticPoint(node.coordinate, node.controlPoint, next.coordinate, step / curveSegments));
            }
        } else {
            geometry.push(next.coordinate.slice());
        }
    });

    const first = geometry[0];
    const last = geometry[geometry.length - 1];
    if (closed && (first[0] !== last[0] || first[1] !== last[1])) {
        geometry.push(first.slice());
    }

    return {
        geometry, closed, hasBezier, segmentStyles
    };
}

/**
 * @function createChain
 * @param {object} record
 * @param {number} airportIndex
 * @returns {object}
 */
function createChain(record, airportIndex) {
    const { tokens } = record;
    const rowCode = Number(tokens[0]);

    const descriptionOffset = rowCode === 110 ? 4 : 1;

    return {
        rowCode,
        lineNumber: record.lineNumber,
        id: featureId(airportIndex, record.lineNumber),
        description: tokens.length > descriptionOffset ? tokens.slice(descriptionOffset).join(' ') : null,
        surfaceCode: rowCode === 110 ? toInteger(tokens[1]) : null,
        smoothness: rowCode === 110 ? toNumber(tokens[2]) : null,
        textureHeading: rowCode === 110 ? toNumber(tokens[3]) : null,
        rings: [],
        currentRing: []
    };
}

/**
 * @function chainKind
 * @param {number} rowCode
 * @returns {string}
 */
function chainKind(rowCode) {
    if (rowCode === 130) return 'airportBoundary';
    if (rowCode === 110) return 'pavement';

    return 'linearFeature';
}

/**
 * @function classifyChain
 * @param {object} chain
 * @param {object} flattened
 * @returns {string} one of GROUND_FEATURE_TYPE
 */
function classifyChain(chain, flattened) {
    if (chain.rowCode === 130) return GROUND_FEATURE_TYPE.AERODROME_BOUNDARY;
    if (chain.rowCode === 120) {
        const isHoldLine = flattened.segmentStyles.some((style) => HOLD_LINE_TYPES.has(style.lineType));

        return isHoldLine ? GROUND_FEATURE_TYPE.HOLDING_POSITION : GROUND_FEATURE_TYPE.SURFACE_MARKING;
    }

    // apt.dat does not flag 110 chunks as apron vs taxiway; the free-text
    // description is the only discriminator available in the source data.
    const apronDescription = /apron|ramp|parking|stand/i.test(chain.description || '');

    return apronDescription ? GROUND_FEATURE_TYPE.APRON : GROUND_FEATURE_TYPE.TAXIWAY;
}

/**
 * @function finalizeChain
 * Complete a header + nodes chain and append the normalized feature.
 * @param {object} airport
 * @param {object|null} chain
 * @param {object} options
 */
function finalizeChain(airport, chain, options) {
    if (!chain) return;
    if (chain.currentRing.length) {
        chain.rings.push(chain.currentRing);
        chain.currentRing = [];
    }
    if (!chain.rings.length) {
        airport.warnings.push(`apt.dat line ${chain.lineNumber}: chain has no nodes`);
        return;
    }

    const curveSegments = options.curveSegments || DEFAULT_CURVE_SEGMENTS;
    const flattenedRings = chain.rings.map((ring) => flattenRing(ring, curveSegments));
    const outer = flattenedRings[0];
    if (!outer.geometry.length) return;

    const properties = {
        rowCode: chain.rowCode,
        kind: chainKind(chain.rowCode),
        name: chain.description,
        closed: outer.closed,
        hasBezier: flattenedRings.some((ring) => ring.hasBezier),
        sourceNodeCount: chain.rings.reduce((sum, ring) => sum + ring.length, 0),
        segmentStyles: outer.segmentStyles,
        holes: flattenedRings.slice(1).map((ring) => ring.geometry)
    };

    if (chain.rowCode === 110) {
        properties.geometryKind = 'polygon';
        properties.surfaceCode = chain.surfaceCode;
        properties.surface = surfaceName(chain.surfaceCode);
        properties.smoothness = chain.smoothness;
        properties.textureHeading = chain.textureHeading;
    }

    airport.features.push({
        id: chain.id,
        type: classifyChain(chain, outer),
        geometry: outer.geometry,
        properties
    });
}

/**
 * @function parseRunwayEnd
 * @param {Array<string>} tokens end-of-runway fields
 * @returns {object}
 */
function parseRunwayEnd(tokens) {
    return {
        identifier: tokens[0] || null,
        coordinate: [toNumber(tokens[1]), toNumber(tokens[2])],
        displacedThresholdMeters: toNumber(tokens[3]),
        overrunMeters: toNumber(tokens[4]),
        markingCode: toInteger(tokens[5]),
        approachLightingCode: toInteger(tokens[6]),
        touchdownZoneLights: toInteger(tokens[7]),
        reil: toInteger(tokens[8])
    };
}

/**
 * @function withReciprocals
 * @param {Array<object>} ends
 */
function withReciprocals(ends) {
    ends.forEach((end, index) => {
        end.reciprocalIdentifier = ends[index === 0 ? 1 : 0] ?
            ends[index === 0 ? 1 : 0].identifier :
            null;
    });
}

/**
 * @function parseRunwayRecord
 * @param {object} record
 * @param {object} airport
 */
function parseRunwayRecord(record, airport) {
    const { tokens } = record;
    const rowCode = Number(tokens[0]);

    if (rowCode === 102) {
        const coordinate = [toNumber(tokens[2]), toNumber(tokens[3])];
        if (!isValidCoordinate(coordinate)) throw malformed(record.lineNumber, 'helipad has invalid coordinates');
        const surfaceCode = toInteger(tokens[7]);
        airport.features.push({
            id: featureId(airport.index, record.lineNumber),
            type: GROUND_FEATURE_TYPE.HELIPAD,
            geometry: [coordinate],
            properties: {
                rowCode,
                kind: 'helipad',
                designator: tokens[1] || null,
                name: tokens[1] || null,
                headingTrue: toNumber(tokens[4]),
                lengthMeters: toNumber(tokens[5]),
                widthMeters: toNumber(tokens[6]),
                widthSource: toNumber(tokens[6]) == null ? null : 'apt-dat:102',
                surfaceCode,
                surface: surfaceName(surfaceCode),
                markingCode: toInteger(tokens[8]),
                shoulderCode: toInteger(tokens[9]),
                smoothness: toNumber(tokens[10]),
                edgeLights: toInteger(tokens[11])
            }
        });

        return;
    }

    const widthMeters = toNumber(tokens[1]);
    const ends = [];
    if (rowCode === 101) {
        for (let offset = 3; offset + 2 < tokens.length; offset += 3) {
            ends.push(parseRunwayEnd(tokens.slice(offset, offset + 3)));
        }
    } else {
        for (let offset = 8; offset + 8 < tokens.length; offset += 9) {
            ends.push(parseRunwayEnd(tokens.slice(offset, offset + 9)));
        }
    }

    ends.forEach((end) => {
        if (!isValidCoordinate(end.coordinate)) {
            throw malformed(record.lineNumber, 'runway end has invalid coordinates');
        }
    });
    if (ends.length !== 2) throw malformed(record.lineNumber, 'runway must have exactly two ends');
    withReciprocals(ends);

    const surfaceCode = rowCode === 100 ? toInteger(tokens[2]) : null;
    const shoulderCode = rowCode === 100 ? toInteger(tokens[3]) : null;
    const ref = ends.map((end) => end.identifier).filter(Boolean).join('/');
    airport.features.push({
        id: featureId(airport.index, record.lineNumber),
        type: GROUND_FEATURE_TYPE.RUNWAY,
        geometry: ends.map((end) => end.coordinate.slice()),
        properties: {
            rowCode,
            kind: rowCode === 101 ? 'waterRunway' : 'runway',
            ref: ref || null,
            name: ref || null,
            width: widthMeters,
            widthMeters,
            widthSource: widthMeters == null ? null : `apt-dat:${rowCode}`,
            provenance: `apt-dat:${rowCode}`,
            surfaceCode,
            surface: surfaceName(surfaceCode),
            shoulderCode,
            smoothness: rowCode === 100 ? toNumber(tokens[4]) : null,
            centerlineLights: rowCode === 100 ? toInteger(tokens[5]) : null,
            edgeLights: rowCode === 100 ? toInteger(tokens[6]) : null,
            autoDistanceSigns: rowCode === 100 ? toInteger(tokens[7]) : null,
            perimeterBuoys: rowCode === 101 ? toInteger(tokens[2]) : null,
            identifiers: ends.map((end) => end.identifier),
            thresholdCoordinates: ends.map((end) => end.coordinate.slice()),
            displacedThresholdMeters: ends.map((end) => end.displacedThresholdMeters),
            overrunMeters: ends.map((end) => end.overrunMeters),
            ends
        }
    });
}

/**
 * @function parseRampStart
 * @param {object} record
 * @param {object} airport
 * @returns {object} the appended feature
 */
function parseRampStart(record, airport) {
    const { tokens } = record;
    const coordinate = [toNumber(tokens[1]), toNumber(tokens[2])];
    if (!isValidCoordinate(coordinate)) throw malformed(record.lineNumber, 'ramp start has invalid coordinates');

    const rowCode = Number(tokens[0]);
    const nameOffset = rowCode === 15 ? 4 : 6;
    const name = tokens.length > nameOffset ? tokens.slice(nameOffset).join(' ') : null;
    const feature = {
        id: featureId(airport.index, record.lineNumber),
        type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
        geometry: [coordinate],
        properties: {
            rowCode,
            kind: rowCode === 15 ? 'startupLocation' : 'rampStart',
            name,
            headingTrue: toNumber(tokens[3]),
            operationType: rowCode === 15 ? null : (tokens[4] || null),
            aircraftTypes: rowCode === 15 ? [] : splitPipeList(tokens[5]),
            widthCode: null,
            widthSource: null,
            rampOperationType: null,
            airlines: []
        }
    };
    airport.features.push(feature);

    return feature;
}

/**
 * @function parseRampMetadata
 * Row 1301 augments the immediately preceding row 1300 ramp start.
 * @param {object} record
 * @param {object} airport
 * @param {object|null} lastRamp
 */
function parseRampMetadata(record, airport, lastRamp) {
    const { tokens } = record;
    const widthCode = tokens[1] || null;
    const rampOperationType = tokens[2] || null;
    const airlines = tokens.slice(3).map((code) => code.toUpperCase()).filter(Boolean);

    if (!lastRamp) {
        airport.warnings.push(`apt.dat line ${record.lineNumber}: 1301 metadata has no preceding ramp start`);
        return;
    }

    lastRamp.properties.widthCode = widthCode;
    lastRamp.properties.widthSource = widthCode ? 'apt-dat:1301' : null;
    lastRamp.properties.rampOperationType = rampOperationType;
    lastRamp.properties.airlines = [...new Set([...lastRamp.properties.airlines, ...airlines])];
}

/**
 * @function parseTaxiNode
 * @param {object} record
 * @param {object} airport
 */
function parseTaxiNode(record, airport) {
    const { tokens } = record;
    const coordinate = [toNumber(tokens[1]), toNumber(tokens[2])];
    if (!isValidCoordinate(coordinate)) throw malformed(record.lineNumber, 'taxi node has invalid coordinates');

    const nodeId = toInteger(tokens[4]);
    if (nodeId != null) {
        if (airport.taxiNodes.has(nodeId)) {
            airport.warnings.push(`apt.dat line ${record.lineNumber}: duplicate taxi node ${nodeId}`);
        }
        airport.taxiNodes.set(nodeId, {
            id: nodeId,
            coordinate,
            usage: tokens[3] || null,
            name: tokens.length > 5 ? tokens.slice(5).join(' ') : null,
            lineNumber: record.lineNumber
        });
    }
}

/**
 * @function parseTaxiEdge
 * Row 1202 is an aircraft route; row 1206 is a ground-vehicle route.
 * @param {object} record
 * @returns {object}
 */
function parseTaxiEdge(record) {
    const { tokens } = record;
    const rowCode = Number(tokens[0]);
    const restriction = tokens[4] || null;
    const widthMatch = restriction && restriction.match(/^taxiway_([a-f])$/i);

    return {
        rowCode,
        lineNumber: record.lineNumber,
        fromNodeId: toInteger(tokens[1]),
        toNodeId: toInteger(tokens[2]),
        direction: tokens[3] || null,
        restriction,
        widthCode: widthMatch ? widthMatch[1].toUpperCase() : null,
        taxiwayId: rowCode === 1202 ? (tokens[5] || null) : null,
        activeZones: []
    };
}

/**
 * @function parseActiveZone
 * @param {object} record
 * @param {object|null} lastEdge
 * @param {Array<string>} warnings
 */
function parseActiveZone(record, lastEdge, warnings) {
    const { tokens } = record;
    const zone = {
        classification: tokens[1] || null,
        runways: String(tokens[2] || '').split(',').map((runway) => runway.trim()).filter(Boolean)
    };
    if (!lastEdge) {
        warnings.push(`apt.dat line ${record.lineNumber}: 1204 active zone has no preceding taxi edge`);
        return;
    }
    lastEdge.activeZones.push(zone);
}

/**
 * @function finishTaxiEdges
 * Resolve node references after the whole airport has been read (X-Plane does
 * not guarantee that nodes precede their edges).
 * @param {object} airport
 */
function finishTaxiEdges(airport) {
    airport.taxiEdges.forEach((edge) => {
        const fromNode = airport.taxiNodes.get(edge.fromNodeId);
        const toNode = airport.taxiNodes.get(edge.toNodeId);
        const from = fromNode ? fromNode.coordinate : null;
        const to = toNode ? toNode.coordinate : null;
        const geometry = [];
        if (from) geometry.push(from.slice());
        if (to) geometry.push(to.slice());
        if (geometry.length < 2) {
            airport.warnings.push(`apt.dat line ${edge.lineNumber}: taxi edge references an unknown node`);
        }

        if (edge.rowCode === 1202) {
            airport.routingEdges.push({
                id: featureId(airport.index, edge.lineNumber),
                fromNodeId: edge.fromNodeId,
                toNodeId: edge.toNodeId,
                direction: edge.direction,
                restriction: edge.restriction,
                widthCode: edge.widthCode,
                taxiwayId: edge.taxiwayId,
                activeZones: edge.activeZones,
                resolved: geometry.length === 2
            });

            if (geometry.length === 2) {
                airport.features.push({
                    id: featureId(airport.index, edge.lineNumber),
                    type: GROUND_FEATURE_TYPE.TAXIWAY,
                    geometry,
                    properties: {
                        rowCode: edge.rowCode,
                        kind: 'taxiRouteEdge',
                        geometryKind: 'centreline',
                        ref: edge.taxiwayId || null,
                        name: edge.taxiwayId || null,
                        fromNodeId: edge.fromNodeId,
                        toNodeId: edge.toNodeId,
                        direction: edge.direction,
                        restriction: edge.restriction,
                        widthCode: edge.widthCode,
                        taxiwayId: edge.taxiwayId,
                        activeZones: edge.activeZones,
                        resolved: true,
                        provenance: 'apt-dat:1202'
                    }
                });
            }
        }
    });
}

/**
 * @function createAirport
 * @param {object} record
 * @param {number} index
 * @param {number|null} fileVersion
 * @returns {object}
 */
function createAirport(record, index, fileVersion) {
    return {
        index,
        fileVersion,
        header: parseAirportHeader(record, fileVersion),
        metadata: {},
        features: [],
        taxiNodes: new Map(),
        taxiEdges: [],
        routingEdges: [],
        warnings: []
    };
}

/**
 * @function parseAirports
 * @param {Array<object>} records
 * @param {object} options
 * @returns {Array<object>}
 */
function parseAirports(records, options) {
    const fileVersion = readFileVersion(records);
    const airports = [];
    let airport = null;
    let chain = null;
    let lastRamp = null;
    let lastEdge = null;

    records.forEach((record) => {
        const rowCode = toInteger(record.tokens[0]);

        if (record.tokens[0].toUpperCase() === 'I') return;
        if (rowCode === 99) {
            finalizeChain(airport, chain, options);
            chain = null;
            return;
        }

        if (AIRPORT_ROW_CODES.has(rowCode)) {
            finalizeChain(airport, chain, options);
            airport = createAirport(record, airports.length + 1, fileVersion);
            airports.push(airport);
            chain = null;
            lastRamp = null;
            lastEdge = null;
            return;
        }

        if (!airport) return;

        if (CHAIN_ROW_CODES.has(rowCode)) {
            finalizeChain(airport, chain, options);
            chain = createChain(record, airport.index);
            return;
        }

        if (NODE_ROW_CODES.has(rowCode)) {
            if (!chain) {
                airport.warnings.push(`apt.dat line ${record.lineNumber}: node outside a pavement/linear chain`);
                return;
            }
            const node = parseChainNode(record);
            chain.currentRing.push(node);
            if (node.closesLoop || node.terminatesString) {
                chain.rings.push(chain.currentRing);
                chain.currentRing = [];
            }

            return;
        }

        finalizeChain(airport, chain, options);
        chain = null;

        if (rowCode === 1302) {
            parseMetadataRecord(record, airport);
        } else if (rowCode === 100 || rowCode === 101 || rowCode === 102) {
            parseRunwayRecord(record, airport);
        } else if (rowCode === 1300 || rowCode === 15) {
            lastRamp = parseRampStart(record, airport);
        } else if (rowCode === 1301) {
            parseRampMetadata(record, airport, lastRamp);
        } else if (rowCode === 1201) {
            parseTaxiNode(record, airport);
        } else if (rowCode === 1202 || rowCode === 1206) {
            lastEdge = parseTaxiEdge(record);
            airport.taxiEdges.push(lastEdge);
        } else if (rowCode === 1204) {
            parseActiveZone(record, lastEdge, airport.warnings);
        }
        // Remaining row codes (COM frequencies, signs, beacons, windsocks,
        // traffic flows, service vehicles, jetways) have no Ground Mode type.
    });

    finalizeChain(airport, chain, options);
    airports.forEach(finishTaxiEdges);

    return airports;
}

/**
 * @function deriveCenter
 * Prefer the apt.dat 1302 datum, then a legacy header coordinate, then derive
 * a centroid from parsed geometry. Derived centers are explicitly labelled.
 * @param {object} airport
 * @returns {{center: Array<number>, source: string}}
 */
function deriveCenter(airport) {
    const datum = [toNumber(airport.metadata.datum_lat), toNumber(airport.metadata.datum_lon)];
    if (isValidCoordinate(datum)) {
        return { center: datum, source: 'apt-dat:1302' };
    }
    if (isValidCoordinate(airport.header.center)) {
        return { center: airport.header.center.slice(), source: 'apt-dat:header' };
    }

    const coordinates = allCoordinates(airport.features);
    const centroid = centroidOf(coordinates);
    if (centroid) return { center: centroid, source: 'derived:geometry' };

    throw malformed(airport.header.lineNumber, 'airport has no usable reference coordinates');
}

/**
 * @function resolveIcao
 * @param {object} airport
 * @returns {string|null}
 */
function resolveIcao(airport) {
    const candidates = [airport.metadata.icao, airport.header.identifier];
    const found = candidates.find((value) => typeof value === 'string' && value.trim().length > 0);

    return found ? found.trim().toUpperCase() : null;
}

/**
 * @function airportTypeFor
 * @param {number} rowCode
 * @returns {string}
 */
function airportTypeFor(rowCode) {
    if (rowCode === 16) return 'seaplane';
    if (rowCode === 17) return 'heliport';

    return 'land';
}

/**
 * @function buildDataset
 * @param {object} airport
 * @param {object} options
 * @returns {object}
 */
function buildDataset(airport, options) {
    const { center, source } = deriveCenter(airport);
    const { elevation } = airport.header;

    return {
        formatVersion: GROUND_DATA_FORMAT_VERSION,
        schemaVersion: GROUND_DATA_FORMAT_VERSION,
        provider: APT_DAT_PROVIDER,
        source: APT_DAT_PROVIDER,
        primarySource: APT_DAT_PROVIDER,
        supplementalSources: [],
        sourceRevision: null,
        icao: resolveIcao(airport),
        identifier: airport.header.identifier,
        name: airport.header.name,
        center,
        centerSource: source,
        elevation,
        elevationUnit: 'ft',
        elevationMeters: elevation * FEET_TO_METRES,
        bounds: boundsOf(allCoordinates(airport.features)),
        airportType: airportTypeFor(airport.header.rowCode),
        fileVersion: airport.fileVersion,
        metadata: { ...airport.metadata },
        features: airport.features,
        routingGraph: {
            nodes: Array.from(airport.taxiNodes.values()),
            edges: airport.routingEdges
        },
        attribution: options.attribution || APT_DAT_ATTRIBUTION,
        fetchedAt: options.fetchedAt || new Date().toISOString(),
        warnings: airport.warnings
    };
}

/**
 * @function normalizeLookupCenter
 * @param {*} center
 * @returns {Array<number>|null}
 */
function normalizeLookupCenter(center) {
    if (!Array.isArray(center) || center.length < 2) return null;
    const normalized = [toNumber(center[0]), toNumber(center[1])];

    return isValidCoordinate(normalized) ? normalized : null;
}

/**
 * Parse every airport in an apt.dat file.
 *
 * @param {string|Array<string>} input apt.dat file contents
 * @param {object} options
 * @param {number} options.curveSegments samples per Bezier segment (default 8)
 * @param {string} options.attribution attribution override
 * @param {string} options.fetchedAt ISO timestamp override (useful for tests)
 * @returns {Array<object>} normalized Ground Mode datasets
 */
export function parseAptDatAirports(input, options = {}) {
    return parseAirports(tokenize(input), options).map((airport) => buildDataset(airport, options));
}

/**
 * Parse an apt.dat file and return a single airport, selected by ICAO or by
 * nearest reference coordinate. With no selector the first airport is returned.
 *
 * @param {string|Array<string>} input apt.dat file contents
 * @param {object} options
 * @param {string} options.icao ICAO / local / FAA / IATA identifier filter
 * @param {Array<number>} options.center [lat, lon] fallback selector
 * @param {number} options.radiusM maximum distance for the coordinate selector
 * @param {number} options.curveSegments samples per Bezier segment
 * @param {string} options.attribution attribution override
 * @param {string} options.fetchedAt ISO timestamp override
 * @returns {object} normalized Ground Mode dataset
 */
export function parseAptDat(input, options = {}) {
    const datasets = parseAptDatAirports(input, options);
    if (!datasets.length) {
        throw createGroundError(GROUND_ERROR.NOT_FOUND, 'apt.dat file contains no airports');
    }

    const requestedCode = options.icao ? String(options.icao).trim().toUpperCase() : null;
    if (requestedCode) {
        const matches = datasets.filter((dataset) => {
            return dataset.icao === requestedCode || dataset.identifier === requestedCode ||
                dataset.metadata.faa === requestedCode || dataset.metadata.iata === requestedCode ||
                dataset.metadata.local === requestedCode;
        });
        if (!matches.length) {
            throw createGroundError(GROUND_ERROR.NOT_FOUND, `No apt.dat airport found with identifier ${requestedCode}`);
        }
        if (matches.length > 1) {
            throw createGroundError(GROUND_ERROR.AMBIGUOUS_AIRPORT,
                `Multiple apt.dat airports match identifier ${requestedCode}`);
        }

        return matches[0];
    }

    const center = normalizeLookupCenter(options.center);
    if (center) {
        const radiusM = Number.isFinite(Number(options.radiusM)) && Number(options.radiusM) > 0 ?
            Number(options.radiusM) :
            Infinity;
        const ranked = datasets
            .map((dataset) => ({ dataset, distance: distanceMeters(center, dataset.center) }))
            .filter((entry) => entry.distance <= radiusM)
            .sort((a, b) => a.distance - b.distance);
        if (!ranked.length) {
            throw createGroundError(GROUND_ERROR.NOT_FOUND, 'No apt.dat airport found within the search radius');
        }
        if (ranked.length > 1 && Math.abs(ranked[1].distance - ranked[0].distance) < 1) {
            throw createGroundError(GROUND_ERROR.AMBIGUOUS_AIRPORT,
                'Multiple apt.dat airports are equally close to the requested coordinates');
        }

        return ranked[0].dataset;
    }

    return datasets[0];
}

export default parseAptDat;
