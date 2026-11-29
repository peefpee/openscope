import SectorManager from '../airport/SectorManager';
import {
    CONTROLLER_TYPE,
    DELEGATION_MODE,
    getAustralianControllerPreset
} from '../constants/controllerConstants';

const VALID_MODES = new Set(Object.values(DELEGATION_MODE));

/**
 * Manages per-airport Tower/Approach/Uncontrolled controller delegation
 * and protects published real-world airport configurations from modification.
 *
 * @class DelegationManager
 */
class DelegationManager {
    constructor() {
        this.reset();
    }

    /**
     * Reset all delegation state.
     *
     * @method reset
     */
    reset() {
        /**
         * Delegation mode per airport (lowercase ICAO -> DELEGATION_MODE)
         * @type {Map<string, string>}
         */
        this._modes = new Map();
    }

    /**
     * Determine whether an airport has a protected real-world configuration
     * (published bundled airport with real-world Tower/airspace).
     *
     * @method isPublishedProtected
     * @param {AirportModel|object} airport
     * @return {boolean}
     */
    isPublishedProtected(airport) {
        if (!airport) {
            return false;
        }
        const data = airport.data || airport;
        if (data.fictional === true || data.isDatImport === true) {
            return false;
        }
        if (data.publishedProtected === true) {
            return true;
        }
        const icao = String(airport.icao || data.icao || '').trim().toUpperCase();
        if (getAustralianControllerPreset(icao)) {
            return true;
        }
        // Any non-DAT bundled airport with explicit published tower or airspace is protected
        return Boolean(
            (data.controllers && Array.isArray(data.controllers.tower) && data.controllers.tower.length > 0) ||
            (Array.isArray(data.airspace) && data.airspace.length > 0 && data.airspaceCoverage === 'complete')
        );
    }

    /**
     * Check whether an airport is eligible for fictional airspace/delegation editing.
     *
     * @method isEligibleForFictionalConfig
     * @param {AirportModel|object} airport
     * @return {boolean}
     */
    isEligibleForFictionalConfig(airport) {
        return !this.isPublishedProtected(airport);
    }

    /**
     * Get the effective delegation mode for an airport.
     *
     * @method getMode
     * @param {string} icao
     * @return {string}
     */
    getMode(icao, airportOverride = null) {
        if (!icao) {
            return DELEGATION_MODE.INDEPENDENT_TOWER;
        }
        const key = String(icao).trim().toLowerCase();
        if (this._modes.has(key)) {
            return this._modes.get(key);
        }

        const airport = airportOverride || SectorManager.getAirport(key);
        const config = airport && airport.controllerConfig;
        if (config && Array.isArray(config.tower) && config.tower.length === 0) {
            return config.approach ? DELEGATION_MODE.DELEGATED_TOWER : DELEGATION_MODE.UNCONTROLLED;
        }
        return DELEGATION_MODE.INDEPENDENT_TOWER;
    }

    /**
     * Set delegation mode for an eligible airport.
     * Protected real-world airports cannot have their Tower availability overridden.
     *
     * @method setMode
     * @param {string} icao
     * @param {string} mode
     * @return {{ ok: boolean, mode: string, reason: string|null }}
     */
    setMode(icao, mode) {
        if (!icao || !VALID_MODES.has(mode)) {
            return { ok: false, mode: this.getMode(icao), reason: 'Invalid airport or delegation mode' };
        }

        const key = String(icao).trim().toLowerCase();
        const airport = SectorManager.getAirport(key);
        if (airport && this.isPublishedProtected(airport) && mode !== DELEGATION_MODE.INDEPENDENT_TOWER) {
            return {
                ok: false,
                mode: DELEGATION_MODE.INDEPENDENT_TOWER,
                reason: `${key.toUpperCase()} has a protected real-world Tower configuration`
            };
        }

        this._modes.set(key, mode);
        return { ok: true, mode, reason: null };
    }

    /**
     * Convenience toggle for fictional Tower on/off.
     * Disabling fictional Tower defaults to delegating responsibility to Approach.
     *
     * @method setTowerEnabled
     * @param {string} icao
     * @param {boolean} enabled
     * @param {string} [disabledMode=DELEGATION_MODE.DELEGATED_TOWER]
     * @return {{ ok: boolean, mode: string, reason: string|null }}
     */
    setTowerEnabled(icao, enabled, disabledMode = DELEGATION_MODE.DELEGATED_TOWER) {
        const targetMode = enabled ? DELEGATION_MODE.INDEPENDENT_TOWER : disabledMode;
        return this.setMode(icao, targetMode);
    }

    /**
     * Whether independent AI Tower is active at this airport.
     *
     * @method hasIndependentTower
     * @param {string} icao
     * @return {boolean}
     */
    hasIndependentTower(icao, airportOverride = null) {
        return this.getMode(icao, airportOverride) === DELEGATION_MODE.INDEPENDENT_TOWER;
    }

    /**
     * Whether Tower responsibility at this airport is delegated to the player (Approach).
     *
     * @method isTowerDelegatedToPlayer
     * @param {string} icao
     * @param {AirportModel|null} [airportOverride=null]
     * @return {boolean}
     */
    isTowerDelegatedToPlayer(icao, airportOverride = null) {
        return this.getMode(icao, airportOverride) === DELEGATION_MODE.DELEGATED_TOWER;
    }

    /**
     * Whether this airport is operating in uncontrolled (CTAF) mode.
     *
     * @method isUncontrolled
     * @param {string} icao
     * @param {AirportModel|null} [airportOverride=null]
     * @return {boolean}
     */
    isUncontrolled(icao, airportOverride = null) {
        return this.getMode(icao, airportOverride) === DELEGATION_MODE.UNCONTROLLED;
    }

    /**
     * Resolve the effective controller role for an airspace volume considering delegation.
     *
     * @method resolveControllerForVolume
     * @param {object} volume
     * @param {string} [airportIcao]
     * @return {string}
     */
    resolveControllerForVolume(volume, airportIcao = null) {
        if (!volume) {
            return CONTROLLER_TYPE.NONE;
        }
        const icao = airportIcao || volume.airportIcao;
        const isCtr = volume.type === 'CTR' || /\bCTR\b/i.test(volume.name || '');

        if (isCtr && icao) {
            const mode = this.getMode(icao);
            if (mode === DELEGATION_MODE.DELEGATED_TOWER) {
                return CONTROLLER_TYPE.APP;
            }
            if (mode === DELEGATION_MODE.UNCONTROLLED) {
                return CONTROLLER_TYPE.CTAF;
            }
            return CONTROLLER_TYPE.TWR;
        }

        if (volume.assignedController || volume.controller) {
            return String(volume.assignedController || volume.controller).toUpperCase();
        }
        return CONTROLLER_TYPE.APP;
    }
}

export default new DelegationManager();
