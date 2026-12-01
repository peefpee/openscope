/**
 * Ground Mode data-layer constants.
 *
 * This module is deliberately isolated from approach simulation: it only
 * describes external airport geometry providers and how their data is
 * normalised for future Ground Mode consumers.
 */

/** Version of the normalised Ground Mode payload format. */
export const GROUND_DATA_FORMAT_VERSION = 2;

/** Cache schema version. Increment when the shape of cached records changes. */
export const GROUND_CACHE_VERSION = 2;

/** Default maximum age of a cached ground dataset (7 days, in ms). */
export const DEFAULT_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Default Overpass request timeout (ms). */
export const DEFAULT_REQUEST_TIMEOUT_MS = 45000;

/** Default number of attempts for transient Overpass failures. */
export const DEFAULT_MAX_RETRIES = 3;

/** Default base delay for exponential retry backoff (ms). */
export const DEFAULT_RETRY_BASE_DELAY_MS = 1000;

/** Radius (metres) used when only a centre point is known. */
export const DEFAULT_SEARCH_RADIUS_M = 8000;

/** Maximum radius (metres) accepted by the bbox/radius fallback. */
export const MAX_SEARCH_RADIUS_M = 25000;

/** OSM aeroway values requested from Overpass. */
export const AEROWAY_FEATURES = Object.freeze({
    AERODROME: 'aerodrome',
    RUNWAY: 'runway',
    TAXIWAY: 'taxiway',
    TAXILANE: 'taxilane',
    PARKING_POSITION: 'parking_position',
    APRON: 'apron',
    GATE: 'gate',
    HOLDING_POSITION: 'holding_position',
    TERMINAL: 'terminal'
});

/** Normalised ground feature types (stable keys for consumers). */
export const GROUND_FEATURE_TYPE = Object.freeze({
    AERODROME_BOUNDARY: 'aerodromeBoundary',
    RUNWAY: 'runway',
    HELIPAD: 'helipad',
    TAXIWAY: 'taxiway',
    TAXILANE: 'taxilane',
    AIRCRAFT_PARKING_POSITION: 'aircraftParkingPosition',
    APRON: 'apron',
    PASSENGER_GATE: 'passengerGate',
    HOLDING_POSITION: 'holdingPosition',
    TERMINAL_BUILDING: 'terminalBuilding',
    SURFACE_MARKING: 'surfaceMarking'
});

/**
 * Mapping from OSM aeroway tags to normalised feature types.
 *
 * `aeroway=gate` is deliberately mapped to a passenger gate while
 * `aeroway=parking_position` maps to an aircraft stand. These are distinct
 * concepts in OSM and must not be conflated.
 */
export const AEROWAY_TO_FEATURE_TYPE = Object.freeze({
    [AEROWAY_FEATURES.AERODROME]: GROUND_FEATURE_TYPE.AERODROME_BOUNDARY,
    [AEROWAY_FEATURES.RUNWAY]: GROUND_FEATURE_TYPE.RUNWAY,
    [AEROWAY_FEATURES.TAXIWAY]: GROUND_FEATURE_TYPE.TAXIWAY,
    [AEROWAY_FEATURES.TAXILANE]: GROUND_FEATURE_TYPE.TAXILANE,
    [AEROWAY_FEATURES.PARKING_POSITION]: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
    [AEROWAY_FEATURES.APRON]: GROUND_FEATURE_TYPE.APRON,
    [AEROWAY_FEATURES.GATE]: GROUND_FEATURE_TYPE.PASSENGER_GATE,
    [AEROWAY_FEATURES.HOLDING_POSITION]: GROUND_FEATURE_TYPE.HOLDING_POSITION,
    [AEROWAY_FEATURES.TERMINAL]: GROUND_FEATURE_TYPE.TERMINAL_BUILDING
});

/** Attribution required whenever OSM-derived data is displayed. */
export const OSM_ATTRIBUTION = '© OpenStreetMap contributors (https://www.openstreetmap.org/copyright). ' +
    'Ground data via Overpass API (https://overpass-api.de/).';

/** Default Overpass API endpoint. */
export const DEFAULT_OVERPASS_ENDPOINT = 'https://overpass-api.de/api/interpreter';

/**
 * X-Plane Scenery Gateway is the primary airport surface data provider.
 * Set `window.XPLANE_GATEWAY_ENABLED = false` or pass `{ enabled: false }`
 * to `XPlaneGatewayProvider` to disable it explicitly.
 */
export const XPLANE_GATEWAY_ENABLED = true;

/** Default X-Plane Scenery Gateway API base URL (direct server-side/Node). */
export const DEFAULT_XPLANE_GATEWAY_ENDPOINT = 'https://gateway.x-plane.com/apiv1';

/** Default same-origin browser proxy base URL for X-Plane Scenery Gateway. */
export const DEFAULT_XPLANE_GATEWAY_PROXY_ENDPOINT = '/api/ground/gateway';

/** Provider identifier used in datasets sourced from the Gateway. */
export const XPLANE_GATEWAY_PROVIDER = 'xplane-gateway';

/** Attribution for geometry obtained through the X-Plane Scenery Gateway. */
export const XPLANE_GATEWAY_ATTRIBUTION =
    'X-Plane apt.dat airport data via the X-Plane Scenery Gateway ' +
    '(https://gateway.x-plane.com/). Gateway airport data is licensed under the GNU GPL; ' +
    'source data remains the property of its contributors.';

/** Error codes emitted by ground data providers/services. */
export const GROUND_ERROR = Object.freeze({
    INVALID_REQUEST: 'GROUND_INVALID_REQUEST',
    PROVIDER_UNAVAILABLE: 'GROUND_PROVIDER_UNAVAILABLE',
    NOT_FOUND: 'GROUND_NOT_FOUND',
    AMBIGUOUS_AIRPORT: 'GROUND_AMBIGUOUS_AIRPORT',
    TIMEOUT: 'GROUND_TIMEOUT',
    NETWORK: 'GROUND_NETWORK',
    MALFORMED_RESPONSE: 'GROUND_MALFORMED_RESPONSE',
    CACHE_UNAVAILABLE: 'GROUND_CACHE_UNAVAILABLE'
});

/**
 * Create an error carrying a stable machine-readable ground error code.
 *
 * @param {string} code value from GROUND_ERROR
 * @param {string} message human readable detail
 * @param {object} extra additional context (cause, status, etc.)
 * @returns {Error}
 */
export function createGroundError(code, message, extra = {}) {
    const error = new Error(message);
    error.code = code;
    Object.keys(extra).forEach((key) => { error[key] = extra[key]; });
    return error;
}
