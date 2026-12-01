import GroundDataCache from './cache/GroundDataCache';
import GroundAirportModel from './models/GroundAirportModel';
import OsmGroundProvider from './providers/OsmGroundProvider';
import XPlaneGatewayProvider from './providers/XPlaneGatewayProvider';
import { assertValidGroundDataset } from './GroundDatasetValidator';
import {
    GROUND_DATA_FORMAT_VERSION,
    GROUND_ERROR,
    XPLANE_GATEWAY_PROVIDER,
    createGroundError
} from './constants/groundConstants';

/**
 * Coordinates ground data providers, validation and caching.
 *
 * This service is intentionally self-contained; it does not import from
 * airport/approach modules and has no side effects on simulation state.
 */
export default class GroundDataService {
    constructor(options = {}) {
        this.providers = new Map();
        this.cache = options.cache === null ? null : (options.cache || new GroundDataCache());
        this.validateDataset = options.validateDataset !== false;
        this._inFlight = new Map();

        const providers = options.providers || [
            new XPlaneGatewayProvider(options.gatewayOptions || {}),
            new OsmGroundProvider(options.providerOptions || {})
        ];
        providers.forEach((provider) => this.registerProvider(provider));
        this.explicitDefaultProvider = Boolean(options.defaultProvider);
        this.defaultProviderName = options.defaultProvider ||
            (providers[0] && providers[0].name) ||
            XPLANE_GATEWAY_PROVIDER;
    }

    /**
     * @param {GroundDataProvider} provider
     * @returns {GroundDataService}
     */
    registerProvider(provider) {
        if (!provider || !provider.name || typeof provider.fetchAirport !== 'function') {
            throw new TypeError('Invalid ground data provider');
        }
        this.providers.set(provider.name, provider);

        return this;
    }

    /**
     * @returns {Array<string>}
     */
    listProviders() {
        return [...this.providers.keys()];
    }

    /**
     * @private
     * @param {string} name
     * @returns {GroundDataProvider}
     */
    _provider(name) {
        let providerName = name || this.defaultProviderName;
        if (!name && !this.explicitDefaultProvider) {
            const firstAvailable = [...this.providers.values()]
                .find((candidate) => typeof candidate.isAvailable !== 'function' || candidate.isAvailable());
            if (firstAvailable) {
                providerName = firstAvailable.name;
            }
        }

        const provider = this.providers.get(providerName);
        if (!provider) {
            throw createGroundError(GROUND_ERROR.PROVIDER_UNAVAILABLE, `Unknown ground provider: ${name}`);
        }
        if (typeof provider.isAvailable === 'function' && !provider.isAvailable()) {
            throw createGroundError(GROUND_ERROR.PROVIDER_UNAVAILABLE, `Ground provider unavailable: ${provider.name}`);
        }

        return provider;
    }

    /**
     * @private
     * @param {string} icao
     * @param {string} providerName
     * @returns {string}
     */
    _cacheKey(icao, providerName) {
        return `${String(icao).trim().toUpperCase()}:${providerName}`;
    }

    /**
     * Validate the shape of a normalized dataset before returning or caching it.
     * @private
     * @param {object} dataset
     * @param {string} expectedIcao
     */
    _assertValidDataset(dataset, expectedIcao = null) {
        if (!this.validateDataset) return null;
        if (!dataset || dataset.formatVersion !== GROUND_DATA_FORMAT_VERSION || !Array.isArray(dataset.features)) {
            throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE, 'Invalid normalized ground dataset');
        }
        if (!Array.isArray(dataset.center) || dataset.center.length < 2 ||
            !Number.isFinite(Number(dataset.center[0])) || !Number.isFinite(Number(dataset.center[1]))) {
            throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE, 'Ground dataset has no valid center coordinate');
        }
        if (dataset.source === 'osm' && !dataset.attribution) {
            throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE, 'OSM ground data is missing attribution');
        }
        if (expectedIcao && dataset.icao && String(dataset.icao).toUpperCase() !== String(expectedIcao).toUpperCase()) {
            throw createGroundError(GROUND_ERROR.NOT_FOUND,
                `Ground data for ${dataset.icao} does not match requested airport ${expectedIcao}`);
        }

        // Run full capability-based validation when the dataset contains features
        // (or if it claims to be a full airport dataset).
        if (dataset.features.length > 0) {
            const report = assertValidGroundDataset(dataset, { expectedIcao });
            dataset.quality = report;
            return report;
        }

        return null;
    }

    /**
     * Load a normalized dataset by ICAO, using the cache when possible.
     *
     * @param {string} icao
     * @param {object} options
     * @param {string} options.provider provider name override
     * @param {boolean} options.forceRefresh bypass cache
     * @param {boolean} options.useCache disable cache when false
     * @param {AbortSignal} options.signal cancellation signal
     * @returns {Promise<object>} normalized dataset
     */
    async loadDataset(icao, options = {}) {
        const code = String(icao || '').trim().toUpperCase();
        if (!/^[A-Z0-9]{3,4}$/.test(code)) {
            throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Invalid ICAO identifier: ${icao}`);
        }

        const provider = this._provider(options.provider);
        const cacheKey = this._cacheKey(code, provider.name);
        const notify = typeof options.onProgress === 'function' ? options.onProgress : () => {};

        if (this.cache && options.useCache !== false && !options.forceRefresh) {
            notify('checking-cached-airport-data', { icao: code, provider: provider.name });
            try {
                const cached = await this.cache.get(cacheKey);
                if (cached) {
                    this._assertValidDataset(cached, code);
                    cached.fromCache = true;
                    notify('airport-ready', { icao: code, provider: provider.name, fromCache: true });

                    return cached;
                }
            } catch (error) {
                // Cache failures must not prevent a network fetch.
            }
        }

        const inflightKey = options.forceRefresh ? null : cacheKey;
        if (inflightKey && this._inFlight.has(inflightKey) && !options.signal) {
            return this._inFlight.get(inflightKey);
        }

        const fetchPromise = (async() => {
            const dataset = await provider.fetchAirport(code, options);
            notify('validating-airport-data', { icao: code, provider: provider.name });
            this._assertValidDataset(dataset, code);
            dataset.fromCache = false;

            if (this.cache && options.useCache !== false) {
                try {
                    await this.cache.save(cacheKey, dataset);
                } catch (error) {
                    // Cache persistence is best-effort; the dataset is still valid.
                }
            }

            notify('airport-ready', { icao: code, provider: provider.name, fromCache: false });

            return dataset;
        })();

        if (inflightKey) {
            this._inFlight.set(inflightKey, fetchPromise);
        }
        try {
            return await fetchPromise;
        } finally {
            if (inflightKey && this._inFlight.get(inflightKey) === fetchPromise) {
                this._inFlight.delete(inflightKey);
            }
        }
    }

    /**
     * Try each registered provider in registration order and return the first
     * dataset that validates. Unavailable and failing providers are recorded
     * so a total failure can be reported with a single aggregated error.
     *
     * @param {string} icao
     * @param {object} options forwarded to every attempt (signal, cache flags, etc.)
     * @returns {Promise<object>} normalized dataset
     */
    async loadDatasetWithFallback(icao, options = {}) {
        const errors = [];
        const names = this.listProviders();

        for (let index = 0; index < names.length; index += 1) {
            const providerName = names[index];
            const provider = this.providers.get(providerName);

            try {
                if (typeof provider.isAvailable === 'function' && !provider.isAvailable()) {
                    throw createGroundError(GROUND_ERROR.PROVIDER_UNAVAILABLE,
                        `Ground provider ${providerName} is unavailable`);
                }

                // eslint-disable-next-line no-await-in-loop
                return await this.loadDataset(icao, { ...options, provider: providerName });
            } catch (error) {
                errors.push({
                    provider: providerName,
                    code: error.code || GROUND_ERROR.PROVIDER_UNAVAILABLE,
                    message: error.message || String(error)
                });
            }
        }

        const code = errors.length > 0 && errors.every((entry) => entry.code === GROUND_ERROR.NOT_FOUND) ?
            GROUND_ERROR.NOT_FOUND :
            GROUND_ERROR.PROVIDER_UNAVAILABLE;
        const details = errors.map((entry) => `${entry.provider}: ${entry.message}`).join('; ');
        const suffix = details ? ` (tried: ${details})` : ' (no providers registered)';
        const message = `Could not load ground data for ${String(icao || '').trim().toUpperCase()}${suffix}`;

        throw createGroundError(code, message, { errors });
    }

    /**
     * Load a ground airport model with simulator-compatible local positions.
     * @param {string} icao
     * @param {object} options forwarded to `loadDataset` and `GroundAirportModel`
     * @returns {Promise<GroundAirportModel>}
     */
    async getAirport(icao, options = {}) {
        const dataset = await this.loadDataset(icao, options);

        return new GroundAirportModel(dataset, options);
    }

    /**
     * Load a ground airport model using the ordered provider fallback.
     * @param {string} icao
     * @param {object} options forwarded to `loadDatasetWithFallback` and `GroundAirportModel`
     * @returns {Promise<GroundAirportModel>}
     */
    async getAirportWithFallback(icao, options = {}) {
        const dataset = await this.loadDatasetWithFallback(icao, options);

        return new GroundAirportModel(dataset, options);
    }

    /**
     * Load a normalized dataset near a coordinate pair (no ICAO known).
     * @param {Array<number>} coords
     * @param {object} options
     * @returns {Promise<object>}
     */
    async fetchDatasetByCoordinates(coords, options = {}) {
        const provider = this._provider(options.provider);
        if (typeof provider.fetchByCoordinates !== 'function') {
            throw createGroundError(GROUND_ERROR.PROVIDER_UNAVAILABLE,
                `Provider ${provider.name} does not support coordinate lookup`);
        }

        const dataset = await provider.fetchByCoordinates(coords, options);
        this._assertValidDataset(dataset, options.icao || null);

        return dataset;
    }

    /**
     * Invalidate all cached datasets for an airport ICAO.
     * @param {string} icao
     * @returns {Promise<void>}
     */
    async invalidateCache(icao) {
        if (!this.cache || typeof this.cache.invalidateAirport !== 'function') return;
        await this.cache.invalidateAirport(icao);
    }

    /**
     * @param {string} icao
     * @param {string} providerName optional provider scope
     * @returns {Promise<void>}
     */
    async clearCache(icao, providerName = null) {
        if (!this.cache) return;
        if (icao) {
            const names = providerName ? [providerName] : this.listProviders();
            await Promise.all(names.map((name) => this.cache.delete(this._cacheKey(icao, name))));

            return;
        }

        this.cache.memory.clear();
    }
}
