/**
 * Interface contract for ground airport data providers.
 *
 * Implementations may fetch data from a remote API (e.g. Overpass) or read a
 * local apt.dat import. The service consumes only this contract, so adding a
 * new provider does not affect approach simulation or existing airport code.
 *
 * All providers must return data in the normalized Ground Dataset shape:
 * {
 *   icao: string,
 *   name: string|null,
 *   center: [lat, lon],
 *   bounds: { minLat, minLon, maxLat, maxLon }|null,
 *   features: Array<{
 *     id: string,                // stable OSM/apt.dat identifier
 *     type: string,              // one of GROUND_FEATURE_TYPE
 *     kind: 'node'|'way'|'relation'|'local',
 *     geometry: Array<[lat, lon]>,
 *     tags: object,              // original source tags/attributes
 *     properties: object         // normalized attributes (width, name, etc.)
 *   }>,
 *   attribution: string,
 *   provider: string,
 *   fetchedAt: string            // ISO-8601 timestamp
 * }
 */
export default class GroundDataProvider {
    /**
     * @returns {string} Unique provider identifier, e.g. 'overpass' or 'apt-dat'
     */
    get name() {
        throw new Error('GroundDataProvider.name must be implemented');
    }

    /**
     * Report whether the provider can currently serve requests.
     * @returns {boolean}
     */
    isAvailable() {
        throw new Error('GroundDataProvider.isAvailable() must be implemented');
    }

    /**
     * Fetch normalized ground data for an airport.
     *
     * @param {string} icao ICAO identifier, e.g. 'KJFK'
     * @param {object} options
     * @param {Array<number>} options.center [lat, lon] fallback search center
     * @param {number} options.radiusM fallback search radius in metres
     * @param {AbortSignal} options.signal cancellation signal
     * @returns {Promise<object>} Normalized ground dataset
     */
    fetchAirport() {
        throw new Error('GroundDataProvider.fetchAirport() must be implemented');
    }

    /**
     * Optional: resolve an airport by coordinates when ICAO is unknown.
     * @param {Array<number>} coords [lat, lon]
     * @returns {Promise<object>} Normalized ground dataset
     */
    fetchByCoordinates() {
        throw new Error('GroundDataProvider.fetchByCoordinates() must be implemented');
    }
}
