import {
    AEROWAY_FEATURES,
    AEROWAY_TO_FEATURE_TYPE,
    GROUND_DATA_FORMAT_VERSION,
    GROUND_ERROR,
    createGroundError
} from '../constants/groundConstants';

const EARTH_RADIUS_M = 6371008.8;
const DEFAULT_BOUNDARY_PADDING_M = 500;
const FEET_TO_METRES = 0.3048;

/**
 * @function toRadians
 * @param {number} degrees
 * @returns {number}
 */
function toRadians(degrees) {
    return (degrees * Math.PI) / 180;
}

/**
 * @function distanceMeters
 * @param {Array<number>} a [lat, lon]
 * @param {Array<number>} b [lat, lon]
 * @returns {number}
 */
export function distanceMeters(a, b) {
    const dLat = toRadians(b[0] - a[0]);
    const dLon = toRadians(b[1] - a[1]);
    const lat1 = toRadians(a[0]);
    const lat2 = toRadians(b[0]);
    const sinLat = Math.sin(dLat / 2);
    const sinLon = Math.sin(dLon / 2);
    const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;

    return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * @function boundsOf
 * @param {Array<Array<number>>} geometry array of [lat, lon]
 * @returns {object|null}
 */
function boundsOf(geometry) {
    if (!geometry.length) return null;
    let minLat = Infinity;
    let minLon = Infinity;
    let maxLat = -Infinity;
    let maxLon = -Infinity;

    geometry.forEach(([lat, lon]) => {
        minLat = Math.min(minLat, lat);
        minLon = Math.min(minLon, lon);
        maxLat = Math.max(maxLat, lat);
        maxLon = Math.max(maxLon, lon);
    });

    return {
        minLat,
        minLon,
        maxLat,
        maxLon
    };
}

/**
 * @function centroidOf
 * @param {Array<Array<number>>} geometry array of [lat, lon]
 * @returns {Array<number>|null}
 */
export function centroidOf(geometry) {
    if (!geometry.length) return null;
    const sum = geometry.reduce((acc, [lat, lon]) => [acc[0] + lat, acc[1] + lon], [0, 0]);

    return [sum[0] / geometry.length, sum[1] / geometry.length];
}

/**
 * @function elementCenter
 * Overpass `out center` supplies a center for ways/relations. Fall back to centroid.
 * @param {object} element
 * @param {Array<Array<number>>} geometry
 * @returns {Array<number>|null}
 */
function elementCenter(element, geometry) {
    if (Array.isArray(element.center) && element.center.length >= 2) {
        return [Number(element.center[0]), Number(element.center[1])];
    }
    if (element.center && Number.isFinite(Number(element.center.lat)) && Number.isFinite(Number(element.center.lon))) {
        return [Number(element.center.lat), Number(element.center.lon)];
    }
    if (typeof element.lat === 'number' && typeof element.lon === 'number') {
        return [element.lat, element.lon];
    }

    // Closed OSM ways repeat their first node; exclude it from the centroid.
    const first = geometry[0];
    const last = geometry[geometry.length - 1];
    if (geometry.length > 1 && first && last && first[0] === last[0] && first[1] === last[1]) {
        return centroidOf(geometry.slice(0, -1));
    }

    return centroidOf(geometry);
}

/**
 * @function indexElements
 * @param {Array<object>} elements Overpass elements
 * @returns {{nodes: Map, ways: Map, relations: Map}}
 */
function indexElements(elements) {
    const nodes = new Map();
    const ways = new Map();
    const relations = new Map();

    elements.forEach((element) => {
        if (!element || element.id == null) return;
        if (element.type === 'node') nodes.set(element.id, element);
        else if (element.type === 'way') ways.set(element.id, element);
        else if (element.type === 'relation') relations.set(element.id, element);
    });

    return { nodes, ways, relations };
}

/**
 * @function geometryFromElement
 * Resolves node references and Overpass `geometry` arrays into [lat, lon] pairs.
 * @param {object} element
 * @param {{nodes: Map, ways: Map, relations: Map}} index
 * @param {Set} seen cycle guard
 * @returns {Array<Array<number>>}
 */
function geometryFromElement(element, index, seen = new Set()) {
    if (!element || seen.has(`${element.type}/${element.id}`)) return [];
    seen.add(`${element.type}/${element.id}`);

    if (element.type === 'node') {
        return typeof element.lat === 'number' && typeof element.lon === 'number' ?
            [[element.lat, element.lon]] :
            [];
    }

    if (Array.isArray(element.geometry) && element.geometry.length) {
        return element.geometry
            .filter((point) => typeof point.lat === 'number' && typeof point.lon === 'number')
            .map((point) => [point.lat, point.lon]);
    }

    if (element.type === 'way') {
        return (element.nodes || [])
            .map((ref) => index.nodes.get(ref))
            .filter((node) => node && typeof node.lat === 'number' && typeof node.lon === 'number')
            .map((node) => [node.lat, node.lon]);
    }

    if (element.type === 'relation') {
        const geometry = [];
        (element.members || []).forEach((member) => {
            let memberElement = null;
            if (member.type === 'node') {
                memberElement = index.nodes.get(member.ref);
            } else if (member.type === 'way') {
                memberElement = index.ways.get(member.ref);
            } else if (member.type === 'relation') {
                memberElement = index.relations.get(member.ref);
            }
            geometry.push(...geometryFromElement(memberElement, index, seen));
        });

        return geometry;
    }

    return [];
}

/**
 * @function parseWidth
 * Converts an OSM width tag to metres. Returns null when unavailable or invalid.
 * OSM width values are commonly metres, sometimes with an explicit unit.
 * @param {*} value
 * @returns {number|null}
 */
export function parseWidth(value) {
    if (value == null || value === '') return null;
    const match = String(value).trim().match(/^([0-9]+(?:\.[0-9]+)?)\s*(m|ft|feet|meter|meters|metre|metres)?$/i);
    if (!match) return null;

    const amount = Number(match[1]);
    if (!Number.isFinite(amount) || amount <= 0) return null;
    const unit = (match[2] || 'm').toLowerCase();

    return unit === 'ft' || unit === 'feet' ? amount * FEET_TO_METRES : amount;
}

/**
 * @function pointInPolygon
 * @param {Array<number>} point [lat, lon]
 * @param {Array<Array<number>>} polygon [lat, lon][]
 * @returns {boolean}
 */
export function pointInPolygon(point, polygon) {
    if (!point || !Array.isArray(polygon) || polygon.length < 3) return false;
    let inside = false;
    let j = polygon.length - 1;
    for (let i = 0; i < polygon.length; i += 1) {
        const yi = polygon[i][0]; // latitude acts as y
        const xi = polygon[i][1]; // longitude acts as x
        const yj = polygon[j][0];
        const xj = polygon[j][1];
        const intersects = ((yi > point[0]) !== (yj > point[0])) &&
            (point[1] < ((xj - xi) * (point[0] - yi)) / (yj - yi) + xi);
        if (intersects) inside = !inside;
        j = i;
    }

    return inside;
}

/**
 * @function boundsContainPoint
 * @param {object} bounds
 * @param {Array<number>} point [lat, lon]
 * @param {number} paddingDeg approximate padding
 * @returns {boolean}
 */
function boundsContainPoint(bounds, point, paddingDeg = 0) {
    return Boolean(bounds) && point[0] >= bounds.minLat - paddingDeg && point[0] <= bounds.maxLat + paddingDeg &&
        point[1] >= bounds.minLon - paddingDeg && point[1] <= bounds.maxLon + paddingDeg;
}

/**
 * @function normalizeFeature
 * @param {object} element
 * @param {object} index
 * @param {object} options
 * @returns {object|null}
 */
function normalizeFeature(element, index, options = {}) {
    const tags = element.tags || {};
    const featureType = AEROWAY_TO_FEATURE_TYPE[tags.aeroway];
    if (!featureType) return null;

    const geometry = geometryFromElement(element, index);
    const center = elementCenter(element, geometry);
    if (!center) return null;

    const bounds = boundsOf(geometry);
    const widthMeters = parseWidth(tags.width);
    const isClosedArea = geometry.length > 2 &&
        geometry[0][0] === geometry[geometry.length - 1][0] &&
        geometry[0][1] === geometry[geometry.length - 1][1];
    const isAreaTag = tags.area === 'yes' || (isClosedArea && featureType !== 'taxiway');
    let geometryKind = null;
    if (isAreaTag) {
        geometryKind = 'polygon';
    } else if (featureType === 'taxiway' || featureType === 'taxilane') {
        geometryKind = 'centreline';
    }
    const properties = {
        name: tags.name || null,
        ref: tags.ref || null,
        surface: tags.surface || null,
        lit: tags.lit === 'yes',
        widthMeters,
        geometryKind,
        provenance: `osm:${element.type}/${element.id}`
    };

    // Width is only reported when the source explicitly provides it; never inferred.
    properties.widthSource = widthMeters == null ? null : 'osm:width';

    const normalized = {
        id: `${element.type}/${element.id}`,
        osmId: element.id,
        osmType: element.type,
        type: featureType,
        aeroway: tags.aeroway,
        geometry,
        center,
        bounds,
        tags,
        properties
    };

    if (element.type === 'relation') {
        normalized.members = (element.members || []).map((member) => ({
            type: member.type,
            ref: member.ref,
            role: member.role || null
        }));
    }

    if (options.includeRawElement) normalized.rawElement = element;

    return normalized;
}

/**
 * @function pickAerodrome
 * Selects the aerodrome element matching the ICAO or closest to a fallback center.
 * @param {Array<object>} aerodromes
 * @param {object} options { icao, center, radiusM }
 * @returns {object}
 */
function pickAerodrome(aerodromes, options = {}) {
    if (!aerodromes.length) {
        throw createGroundError(GROUND_ERROR.NOT_FOUND, 'No aerodrome features returned by Overpass');
    }

    const icao = String(options.icao || '').trim().toUpperCase();
    if (icao) {
        const matches = aerodromes.filter((aerodrome) => {
            return String((aerodrome.tags || {}).icao || '').trim().toUpperCase() === icao;
        });
        if (matches.length === 0) {
            throw createGroundError(GROUND_ERROR.NOT_FOUND, `No OSM aerodrome found with ICAO ${icao}`);
        }
        if (matches.length > 1) {
            throw createGroundError(GROUND_ERROR.AMBIGUOUS_AIRPORT, `Multiple OSM aerodromes match ICAO ${icao}`);
        }

        return matches[0];
    }

    if (!options.center) {
        throw createGroundError(GROUND_ERROR.INVALID_REQUEST, 'ICAO or center coordinates are required');
    }

    // Prefer an aerodrome whose boundary contains the requested center.
    const containing = aerodromes.filter((aerodrome) => {
        return boundsContainPoint(aerodrome.bounds, options.center) &&
            (!aerodrome.polygon || pointInPolygon(options.center, aerodrome.polygon));
    });
    if (containing.length === 1) return containing[0];

    const ranked = aerodromes
        .map((aerodrome) => ({ aerodrome, distance: distanceMeters(aerodrome.center, options.center) }))
        .sort((a, b) => a.distance - b.distance);
    const radius = options.radiusM || Infinity;
    const inRange = ranked.filter((entry) => entry.distance <= radius);
    if (inRange.length === 0) {
        throw createGroundError(GROUND_ERROR.NOT_FOUND, 'No aerodrome found within the search radius');
    }
    if (inRange.length > 1 && inRange[1].distance - inRange[0].distance < Math.min(radius, 2000)) {
        throw createGroundError(GROUND_ERROR.AMBIGUOUS_AIRPORT, 'Multiple aerodromes near the requested coordinates');
    }

    return inRange[0].aerodrome;
}

/**
 * Parse and normalize an Overpass JSON response.
 *
 * @param {object} payload Overpass JSON response
 * @param {object} options
 * @param {string} options.icao ICAO filter
 * @param {Array<number>} options.center fallback [lat, lon]
 * @param {number} options.radiusM fallback search radius in metres
 * @param {string} options.providerName provider identifier
 * @param {string} options.attribution attribution string
 * @param {boolean} options.includeRawElement keep raw element for debugging
 * @returns {object} normalized ground dataset
 */
export function parseOverpassResponse(payload, options = {}) {
    if (!payload || !Array.isArray(payload.elements)) {
        throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE, 'Overpass response has no elements array');
    }

    const index = indexElements(payload.elements);
    const aerodromes = [];
    const allFeatures = [];

    payload.elements.forEach((element) => {
        if (!element || !element.tags || element.tags.aeroway !== AEROWAY_FEATURES.AERODROME) return;
        const geometry = geometryFromElement(element, index);
        const center = elementCenter(element, geometry);
        if (!center) return;

        const polygon = geometry.length > 2 ? geometry : null;
        aerodromes.push({
            element,
            geometry,
            polygon,
            center,
            bounds: boundsOf(geometry),
            tags: element.tags
        });
    });

    const selected = pickAerodrome(aerodromes, options);
    const selectedIcao = String(selected.tags.icao || '').trim().toUpperCase() || null;

    payload.elements.forEach((element) => {
        const normalized = normalizeFeature(element, index, options);
        if (normalized) allFeatures.push(normalized);
    });

    const paddingDeg = DEFAULT_BOUNDARY_PADDING_M / EARTH_RADIUS_M * (180 / Math.PI);
    const radiusM = options.radiusM || 0;
    const features = allFeatures.filter((feature) => {
        if (feature.aeroway === AEROWAY_FEATURES.AERODROME) {
            return feature.osmType === selected.element.type && feature.osmId === selected.element.id;
        }

        // Drop features explicitly tagged for a different aerodrome.
        const taggedAerodrome = String(feature.tags.aerodrome || '').trim().toUpperCase();
        if (taggedAerodrome && selectedIcao && taggedAerodrome !== selectedIcao) return false;

        // Discard features contained by another aerodrome boundary.
        const insideOther = aerodromes.some((aerodrome) => {
            return aerodrome !== selected &&
                boundsContainPoint(aerodrome.bounds, feature.center) &&
                (!aerodrome.polygon || pointInPolygon(feature.center, aerodrome.polygon));
        });
        if (insideOther) return false;

        return boundsContainPoint(selected.bounds, feature.center, paddingDeg) ||
            (radiusM > 0 && distanceMeters(selected.center, feature.center) <= radiusM);
    });

    return {
        formatVersion: GROUND_DATA_FORMAT_VERSION,
        schemaVersion: GROUND_DATA_FORMAT_VERSION,
        provider: options.providerName || 'overpass',
        source: 'osm',
        primarySource: options.providerName || 'overpass',
        supplementalSources: [],
        sourceRevision: null,
        icao: selectedIcao,
        name: selected.tags.name || null,
        center: selected.center,
        bounds: selected.bounds,
        boundaryGeometryType: selected.polygon ? 'polygon' : 'point',
        features,
        routingGraph: null,
        attribution: options.attribution || '',
        fetchedAt: new Date().toISOString(),
        query: {
            lookup: options.icao ? 'icao' : 'coordinates',
            radiusM: radiusM || null
        }
    };
}

export default parseOverpassResponse;
