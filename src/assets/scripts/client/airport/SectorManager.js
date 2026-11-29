import EventBus from '../lib/EventBus';
import { EVENT } from '../constants/eventNames';
import { distance2d } from '../math/distance';

/**
 * Manages the active multi-airport sector session, shared coordinate reference,
 * per-airport configurations, and focused airport state.
 *
 * @class SectorManager
 */
class SectorManager {
    constructor() {
        this._eventBus = EventBus;
        this.reset();
    }

    /**
     * Reset all sector session state.
     *
     * @method reset
     */
    reset() {
        if (this._airports) {
            for (const airport of this._airports.values()) {
                if (airport.towerController && typeof airport.towerController.reset === 'function') {
                    airport.towerController.reset();
                }
                if (airport.centreController && typeof airport.centreController.reset === 'function') {
                    airport.centreController.reset();
                }
                if (typeof airport.releaseWindListener === 'function') {
                    airport.releaseWindListener();
                }
            }
        }

        /**
         * Active airports in the current session, keyed by lowercase ICAO.
         *
         * @property _airports
         * @type {Map<string, AirportModel>}
         */
        this._airports = new Map();

        /**
         * Per-airport session configuration, keyed by lowercase ICAO.
         *
         * @property _perAirportConfig
         * @type {Map<string, object>}
         */
        this._perAirportConfig = new Map();

        /**
         * Primary airport ICAO (defines the shared sector coordinate origin).
         *
         * @property primaryIcao
         * @type {string|null}
         */
        this.primaryIcao = null;

        /**
         * Currently focused airport ICAO in the radar UI.
         *
         * @property focusedIcao
         * @type {string|null}
         */
        this.focusedIcao = null;

        /**
         * Shared coordinate origin (StaticPositionModel with reference = null).
         *
         * @property sectorReferencePosition
         * @type {StaticPositionModel|null}
         */
        this.sectorReferencePosition = null;

        /**
         * Shared magnetic declination (radians east) for the radar scope.
         *
         * @property sectorMagneticNorth
         * @type {number}
         */
        this.sectorMagneticNorth = 0;

        /**
         * Metadata about the active sector preset or custom configuration.
         *
         * @property sectorMeta
         * @type {object}
         */
        this.sectorMeta = {
            id: null,
            name: null,
            fictional: false
        };
    }

    /**
     * Initialize a single- or multi-airport session.
     *
     * @method initSession
     * @param primaryAirport {AirportModel}
     * @param additionalAirports {Array<AirportModel>}
     * @param options {object}
     */
    initSession(primaryAirport, additionalAirports = [], options = {}) {
        this.reset();

        if (!primaryAirport) {
            return;
        }

        const primaryKey = primaryAirport.icao.toLowerCase();
        this.primaryIcao = primaryKey;
        this.focusedIcao = primaryKey;
        this.sectorReferencePosition = primaryAirport.positionModel || null;
        this.sectorMagneticNorth = primaryAirport.magneticNorth || 0;
        this.sectorMeta = {
            id: options.sectorId || null,
            name: options.sectorName || null,
            fictional: Boolean(options.fictional)
        };

        const perAirportConfigs = options.perAirportConfigs || {};
        const primaryCfg = perAirportConfigs[primaryKey] || perAirportConfigs[primaryAirport.icao.toUpperCase()];
        this._registerAirport(primaryAirport, primaryCfg);

        for (const airport of additionalAirports) {
            if (!airport || !airport.icao) {
                continue;
            }
            const key = airport.icao.toLowerCase();
            this._registerAirport(airport, perAirportConfigs[key] || perAirportConfigs[airport.icao.toUpperCase()]);
        }
    }

    /**
     * Register a single airport into the active session.
     *
     * @method addAirport
     * @param airport {AirportModel}
     * @param config {object}
     */
    addAirport(airport, config = {}) {
        if (!airport || !airport.icao) {
            return;
        }

        if (!this.primaryIcao) {
            this.initSession(airport, [], { perAirportConfigs: { [airport.icao.toLowerCase()]: config } });
            return;
        }

        this._registerAirport(airport, config);
    }

    /**
     * @method _registerAirport
     * @param airport {AirportModel}
     * @param config {object}
     * @private
     */
    _registerAirport(airport, config = {}) {
        const key = airport.icao.toLowerCase();
        this._airports.set(key, airport);
        if (config && Object.keys(config).length > 0) {
            this._perAirportConfig.set(key, { ...config });
        } else if (!this._perAirportConfig.has(key)) {
            this._perAirportConfig.set(key, {});
        }
    }

    /**
     * Check whether an airport is active in the current session.
     *
     * @method hasAirport
     * @param icao {string}
     * @return {boolean}
     */
    hasAirport(icao) {
        if (!icao) {
            return false;
        }
        return this._airports.has(icao.toLowerCase());
    }

    /**
     * Get an active airport by ICAO.
     *
     * @method getAirport
     * @param icao {string}
     * @return {AirportModel|null}
     */
    getAirport(icao) {
        if (!icao) {
            return this.getFocusedAirport();
        }
        return this._airports.get(icao.toLowerCase()) || null;
    }

    /**
     * Get all active airports in the current session.
     *
     * @method getAirports
     * @return {Array<AirportModel>}
     */
    getAirports() {
        return Array.from(this._airports.values());
    }

    /**
     * Get the primary airport.
     *
     * @method getPrimaryAirport
     * @return {AirportModel|null}
     */
    getPrimaryAirport() {
        return this.primaryIcao ? (this._airports.get(this.primaryIcao) || null) : null;
    }

    /**
     * Get the currently focused airport.
     *
     * @method getFocusedAirport
     * @return {AirportModel|null}
     */
    getFocusedAirport() {
        if (this.focusedIcao && this._airports.has(this.focusedIcao)) {
            return this._airports.get(this.focusedIcao);
        }
        return this.getPrimaryAirport();
    }

    /**
     * Change the focused airport without resetting traffic or other airports.
     *
     * @method setFocusedAirport
     * @param icao {string}
     * @return {AirportModel|null}
     */
    setFocusedAirport(icao) {
        if (!icao) {
            return this.getFocusedAirport();
        }
        const key = icao.toLowerCase();
        const airport = this._airports.get(key);
        if (!airport) {
            return null;
        }
        this.focusedIcao = key;
        if (this._eventBus) {
            this._eventBus.trigger(EVENT.AIRPORT_FOCUS_CHANGE || 'airport:focus-change', airport);
        }
        return airport;
    }

    /**
     * Get per-airport configuration for a given ICAO.
     *
     * @method getPerAirportConfig
     * @param icao {string}
     * @return {object}
     */
    getPerAirportConfig(icao) {
        if (!icao) {
            return {};
        }
        return this._perAirportConfig.get(icao.toLowerCase()) || {};
    }

    /**
     * Update per-airport configuration for a given ICAO.
     *
     * @method setPerAirportConfig
     * @param icao {string}
     * @param config {object}
     */
    setPerAirportConfig(icao, config = {}) {
        if (!icao) {
            return;
        }
        const key = icao.toLowerCase();
        const existing = this._perAirportConfig.get(key) || {};
        this._perAirportConfig.set(key, { ...existing, ...config });
    }

    /**
     * Find the nearest active airport to a given relative position [x, y] in km.
     *
     * @method findNearestAirport
     * @param relativePosition {Array<number>}
     * @return {{ airport: AirportModel, distanceKm: number }|null}
     */
    findNearestAirport(relativePosition) {
        if (!Array.isArray(relativePosition) || relativePosition.length < 2) {
            return null;
        }

        let best = null;
        for (const airport of this._airports.values()) {
            const pos = airport.positionModel && airport.positionModel.relativePosition;
            if (!pos) {
                continue;
            }
            const d = distance2d(relativePosition, pos);
            if (!best || d < best.distanceKm) {
                best = { airport, distanceKm: d };
            }
        }
        return best;
    }
}

export default new SectorManager();
