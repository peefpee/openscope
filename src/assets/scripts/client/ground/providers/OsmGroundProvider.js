/* Retries are intentionally sequential so backoff is observable and deterministic. */
/* eslint-disable no-await-in-loop */

import GroundDataProvider from './GroundDataProvider';
import { parseOverpassResponse } from './OverpassParser';
import {
    AEROWAY_FEATURES,
    DEFAULT_OVERPASS_ENDPOINT,
    DEFAULT_REQUEST_TIMEOUT_MS,
    DEFAULT_MAX_RETRIES,
    DEFAULT_RETRY_BASE_DELAY_MS,
    DEFAULT_SEARCH_RADIUS_M,
    MAX_SEARCH_RADIUS_M,
    OSM_ATTRIBUTION,
    createGroundError,
    GROUND_ERROR
} from '../constants/groundConstants';

const AEROWAY_REGEX = Object.values(AEROWAY_FEATURES).join('|');
const ICAO_PATTERN = /^[A-Z0-9]{3,4}$/i;

/**
 * Overpass API implementation of `GroundDataProvider`.
 *
 * Supports ICAO lookup first, then a bbox/radius fallback that is filtered to
 * the selected aerodrome so adjacent airports are not mixed into the result.
 */
export default class OsmGroundProvider extends GroundDataProvider {
    constructor(options = {}) {
        super();
        this.endpoint = options.endpoint || DEFAULT_OVERPASS_ENDPOINT;
        this.timeoutMs = options.timeoutMs || DEFAULT_REQUEST_TIMEOUT_MS;
        this.maxRetries = options.maxRetries == null ? DEFAULT_MAX_RETRIES : options.maxRetries;
        const retryBaseDelayMs = options.retryBaseDelayMs == null ?
            DEFAULT_RETRY_BASE_DELAY_MS :
            options.retryBaseDelayMs;
        this.retryBaseDelayMs = retryBaseDelayMs;
        this.attribution = options.attribution || OSM_ATTRIBUTION;
        this.defaultRadiusM = options.defaultRadiusM || DEFAULT_SEARCH_RADIUS_M;
        this.maxRadiusM = options.maxRadiusM || MAX_SEARCH_RADIUS_M;
        this.fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(window) : null);
        this.sleepImpl = options.sleepImpl || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
        this.abortControllerFactory = options.abortControllerFactory ||
            (typeof AbortController === 'function' ? () => new AbortController() : null);
    }

    get name() {
        return 'overpass';
    }

    isAvailable() {
        return Boolean(this.fetchImpl);
    }

    /**
     * @param {string} icao
     * @param {object} options
     * @returns {Promise<object>} normalized dataset
     */
    async fetchAirport(icao, options = {}) {
        const code = String(icao || '').trim().toUpperCase();
        if (!ICAO_PATTERN.test(code)) {
            throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Invalid ICAO identifier: ${icao}`);
        }

        if (typeof options.onProgress === 'function') {
            options.onProgress('checking-openstreetmap', { icao: code, provider: this.name });
        }

        const lookupQuery = this._buildIcaoQuery(code);
        const lookupPayload = await this._request(lookupQuery, options);
        const lookupDataset = parseOverpassResponse(lookupPayload, {
            icao: code,
            providerName: this.name,
            attribution: this.attribution,
            includeRawElement: Boolean(options.includeRawElement)
        });

        const radiusM = this._clampRadius(options.radiusM);
        const bounds = options.bounds || lookupDataset.bounds;
        const featureQuery = this._buildFeatureQuery({ bounds, center: lookupDataset.center, radiusM });
        const featurePayload = await this._request(featureQuery, options);
        const merged = this._mergeElements(lookupPayload.elements, featurePayload.elements);

        return parseOverpassResponse({ elements: merged }, {
            icao: code,
            radiusM,
            providerName: this.name,
            attribution: this.attribution,
            includeRawElement: Boolean(options.includeRawElement)
        });
    }

    /**
     * @param {Array<number>} coords [lat, lon]
     * @param {object} options
     * @returns {Promise<object>} normalized dataset
     */
    async fetchByCoordinates(coords, options = {}) {
        if (!Array.isArray(coords) || coords.length < 2 ||
            !Number.isFinite(Number(coords[0])) || !Number.isFinite(Number(coords[1]))) {
            throw createGroundError(GROUND_ERROR.INVALID_REQUEST, 'Coordinates must be [latitude, longitude]');
        }

        const center = [Number(coords[0]), Number(coords[1])];
        const radiusM = this._clampRadius(options.radiusM);
        const featureQuery = this._buildFeatureQuery({
            bounds: options.bounds || null,
            center,
            radiusM
        });
        const payload = await this._request(featureQuery, options);

        return parseOverpassResponse(payload, {
            icao: options.icao ? String(options.icao).toUpperCase() : null,
            center,
            radiusM,
            providerName: this.name,
            attribution: this.attribution,
            includeRawElement: Boolean(options.includeRawElement)
        });
    }

    /**
     * @private
     * @param {number} radiusM
     * @returns {number}
     */
    _clampRadius(radiusM) {
        const value = radiusM == null ? this.defaultRadiusM : Number(radiusM);
        if (!Number.isFinite(value) || value <= 0) {
            throw createGroundError(GROUND_ERROR.INVALID_REQUEST, 'radiusM must be a positive number');
        }

        return Math.min(value, this.maxRadiusM);
    }

    /**
     * @private
     * @param {string} icao
     * @returns {string} Overpass QL
     */
    _buildIcaoQuery(icao) {
        const escaped = icao.replace(/[^\w]/g, '');

        return `[out:json][timeout:${Math.ceil(this.timeoutMs / 1000)}];\n` +
            `(\n  nwr["aeroway"="aerodrome"]["icao"~"^${escaped}$",i];\n);\n` +
            'out body;\n>;\nout skel qt;';
    }

    /**
     * @private
     * @param {object} options { bounds, center, radiusM }
     * @returns {string} Overpass QL
     */
    _buildFeatureQuery({ bounds, center, radiusM }) {
        let selector;
        if (bounds && [bounds.minLat, bounds.minLon, bounds.maxLat, bounds.maxLon].every(Number.isFinite)) {
            selector = `${bounds.minLat},${bounds.minLon},${bounds.maxLat},${bounds.maxLon}`;
        } else if (center) {
            selector = `around:${radiusM},${center[0]},${center[1]}`;
        } else {
            throw createGroundError(GROUND_ERROR.INVALID_REQUEST, 'bounds or center are required to query ground features');
        }

        return `[out:json][timeout:${Math.ceil(this.timeoutMs / 1000)}];\n` +
            `(\n  nwr(${selector})["aeroway"~"^(${AEROWAY_REGEX})$"];\n);\n` +
            'out body;\n>;\nout skel qt;';
    }

    /**
     * @private
     * Merge element arrays by OSM type/id, preferring the first occurrence.
     * @param {Array<object>} left
     * @param {Array<object>} right
     * @returns {Array<object>}
     */
    _mergeElements(left, right) {
        const seen = new Set();
        const merged = [];
        [...left, ...right].forEach((element) => {
            const key = `${element.type}/${element.id}`;
            if (seen.has(key)) return;
            seen.add(key);
            merged.push(element);
        });

        return merged;
    }

    /**
     * Execute an Overpass query with timeout, cancellation and retries.
     *
     * @private
     * @param {string} query Overpass QL
     * @param {object} options { signal }
     * @returns {Promise<object>} raw Overpass JSON payload
     */
    async _request(query, options = {}) {
        if (!this.isAvailable()) {
            throw createGroundError(GROUND_ERROR.PROVIDER_UNAVAILABLE, 'No fetch implementation available');
        }

        const externalSignal = options.signal || null;
        const attempts = this.maxRetries + 1;
        let lastError = null;

        for (let attempt = 0; attempt < attempts; attempt++) {
            if (externalSignal && externalSignal.aborted) {
                throw createGroundError(GROUND_ERROR.NETWORK, 'Ground data request was aborted');
            }

            const controller = this.abortControllerFactory ? this.abortControllerFactory() : null;
            const onExternalAbort = () => controller.abort();
            if (externalSignal && controller) externalSignal.addEventListener('abort', onExternalAbort);
            const timeoutId = controller ? setTimeout(() => controller.abort(), this.timeoutMs) : null;

            try {
                const response = await this.fetchImpl(this.endpoint, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
                    body: `data=${encodeURIComponent(query)}`,
                    signal: controller ? controller.signal : undefined
                });

                if (!response.ok) {
                    const retryable = response.status === 429 || response.status >= 500;
                    const error = createGroundError(
                        retryable ? GROUND_ERROR.PROVIDER_UNAVAILABLE : GROUND_ERROR.MALFORMED_RESPONSE,
                        `Overpass API returned HTTP ${response.status}`,
                        { status: response.status, retryable }
                    );
                    throw error;
                }

                const payload = await response.json();
                if (!payload || !Array.isArray(payload.elements)) {
                    throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE, 'Overpass response has no elements array',
                        { retryable: false });
                }

                return payload;
            } catch (error) {
                if (externalSignal && externalSignal.aborted) {
                    throw createGroundError(GROUND_ERROR.NETWORK, 'Ground data request was aborted', { cause: error });
                }

                const timedOut = Boolean(controller && controller.signal.aborted);
                const retryable = error.retryable !== false && (
                    timedOut || error.code === GROUND_ERROR.PROVIDER_UNAVAILABLE || !error.code
                );

                lastError = timedOut && !error.code ?
                    createGroundError(GROUND_ERROR.TIMEOUT, `Overpass request timed out after ${this.timeoutMs}ms`, {
                        retryable: true,
                        cause: error
                    }) :
                    error;

                if (!retryable || attempt === attempts - 1) throw lastError;
                await this.sleepImpl(this.retryBaseDelayMs * (2 ** attempt));
            } finally {
                if (timeoutId) clearTimeout(timeoutId);
                if (externalSignal && controller) externalSignal.removeEventListener('abort', onExternalAbort);
            }
        }

        throw lastError || createGroundError(GROUND_ERROR.NETWORK, 'Ground data request failed');
    }
}
