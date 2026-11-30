const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const KM_PER_DEGREE_LAT = 110.574;
const KM_PER_DEGREE_LON = 111.320;

/**
 * Experimental ground mode uses the same relative-position convention as the
 * approach scope: [east/west, north/south] in kilometres, aligned to magnetic north.
 *
 * These helpers work directly with airport JSON coordinate strings such as
 * `S33d56m37.32` / `E151d9m50.41`, without needing to boot the simulator.
 */

/**
 * Parse one latitude or longitude value from an airport coordinate array.
 *
 * @function parseCoordinateValue
 * @param {string|number} value
 * @returns {number|null} decimal degrees (negative for south/west)
 */
export function parseCoordinateValue(value) {
    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : null;
    }
    if (typeof value !== 'string') {
        return null;
    }

    const match = value.trim().match(/^([NSEWnsew])?\s*(\d+(?:\.\d+)?)(?:[d:]\s*(\d+(?:\.\d+)?))?(?:['m:]\s*(\d+(?:\.\d+)?))?$/);
    if (!match) {
        const numeric = Number(value);
        return Number.isFinite(numeric) ? numeric : null;
    }

    const degrees = Number(match[2]) + Number(match[3] || 0) / 60 + Number(match[4] || 0) / 3600;
    const hemisphere = (match[1] || '').toUpperCase();

    return hemisphere === 'S' || hemisphere === 'W' ? -degrees : degrees;
}

/**
 * Extract `[latitude, longitude]` from an airport/runway position array.
 *
 * @function parseLatLon
 * @param {Array<string|number>} position
 * @returns {Array<number>|null}
 */
export function parseLatLon(position) {
    if (!Array.isArray(position) || position.length < 2) {
        return null;
    }
    const latitude = parseCoordinateValue(position[0]);
    const longitude = parseCoordinateValue(position[1]);
    if (latitude === null || longitude === null) {
        return null;
    }

    return [latitude, longitude];
}

/**
 * Convert a geographic position into kilometres relative to an airport centre.
 *
 * @function toRelativePosition
 * @param {Array<string|number>|Array<number>} position
 * @param {Array<string|number>|Array<number>} centre
 * @param {number} magneticNorthDegrees magnetic variation, degrees east
 * @returns {Array<number>|null} `[x, y]` relative position in kilometres
 */
export function toRelativePosition(position, centre, magneticNorthDegrees = 0) {
    const point = parseLatLon(position);
    const origin = parseLatLon(centre);
    if (!point || !origin) {
        return null;
    }

    const north = (point[0] - origin[0]) * KM_PER_DEGREE_LAT;
    const east = (point[1] - origin[1]) * KM_PER_DEGREE_LON * Math.cos(origin[0] * DEG_TO_RAD);
    const variation = (Number(magneticNorthDegrees) || 0) * DEG_TO_RAD;
    const cos = Math.cos(variation);
    const sin = Math.sin(variation);

    return [east * cos - north * sin, east * sin + north * cos];
}

/**
 * Convert a kilometre offset from an airport centre back to latitude/longitude.
 * This is the inverse of `toRelativePosition` and keeps ground aircraft GPS
 * coordinates consistent with the approach scope transform.
 *
 * @function relativeToLatLon
 * @param {Array<number>} position `[x, y]` relative position in kilometres
 * @param {Array<string|number>|Array<number>} centre airport centre position
 * @param {number} magneticNorthDegrees magnetic variation, degrees east
 * @returns {Array<number>|null} `[latitude, longitude]`
 */
export function relativeToLatLon(position, centre, magneticNorthDegrees = 0) {
    if (!Array.isArray(position) || position.length < 2 || !position.every(Number.isFinite)) return null;
    const origin = parseLatLon(centre);
    if (!origin) return null;

    const variation = (Number(magneticNorthDegrees) || 0) * DEG_TO_RAD;
    const cos = Math.cos(variation);
    const sin = Math.sin(variation);
    const east = position[0] * cos + position[1] * sin;
    const north = -position[0] * sin + position[1] * cos;
    const latitude = origin[0] + north / KM_PER_DEGREE_LAT;
    const longitude = origin[1] + east / (KM_PER_DEGREE_LON * Math.cos(latitude * DEG_TO_RAD));

    return [latitude, longitude];
}

/**
 * True bearing, in degrees, from one geographic position to another.
 *
 * @function bearingBetween
 * @param {Array<string|number>} from
 * @param {Array<string|number>} to
 * @returns {number|null}
 */
export function bearingBetween(from, to) {
    const start = parseLatLon(from);
    const end = parseLatLon(to);
    if (!start || !end) {
        return null;
    }

    const north = (end[0] - start[0]) * KM_PER_DEGREE_LAT;
    const east = (end[1] - start[1]) * KM_PER_DEGREE_LON * Math.cos(start[0] * DEG_TO_RAD);
    const bearing = Math.atan2(east, north) * RAD_TO_DEG;

    return (bearing + 360) % 360;
}

/**
 * Round a bearing to the nearest ten degrees and normalise to `01`-`36`.
 *
 * @function runwayHeadingFromBearing
 * @param {number} bearing
 * @returns {string}
 */
export function runwayHeadingFromBearing(bearing) {
    if (!Number.isFinite(bearing)) {
        return '';
    }
    const rounded = Math.round(bearing / 10) * 10;

    return String((rounded || 360) / 10).padStart(2, '0');
}
