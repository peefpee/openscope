import AirportController from '../airport/AirportController';
import DelegationManager from './DelegationManager';
import {
    CONTROLLER_TYPE,
    DELEGATION_MODE,
    FREQUENCY_SOURCE,
    frequencyToKhz
} from '../constants/controllerConstants';

/**
 * Central session-wide registry of all controller frequencies across all active airports.
 * Supports multiple airports having independent Tower/Ground controllers while
 * deduplicating shared Centre sectors and respecting Tower delegation states.
 *
 * @class FrequencyRegistry
 */
class FrequencyRegistry {
    /**
     * Build the full list of frequency entries for the active session.
     *
     * @method getAllEntries
     * @return {Array<object>}
     */
    getAllEntries() {
        const airports = AirportController.getSessionAirports();
        const entries = [];
        const seenCentreSectors = new Set();

        for (let i = 0; i < airports.length; i += 1) {
            const airport = airports[i];
            if (!airport || !airport.controllerConfig) {
                continue;
            }

            const icao = airport.icao.toUpperCase();
            const config = airport.controllerConfig;
            const delegationMode = DelegationManager.getMode(airport.icao);
            const isDelegated = delegationMode === DELEGATION_MODE.DELEGATED_TOWER;
            const isUncontrolled = delegationMode === DELEGATION_MODE.UNCONTROLLED;

            // Centre (deduplicated by sectorId/callsign across the session)
            const primaryCentre = Array.isArray(config.centre) && config.centre.length > 0 ? config.centre[0] : null;
            if (primaryCentre && primaryCentre.frequency !== null) {
                const sectorKey = String(primaryCentre.sectorId || primaryCentre.callsign || '').toUpperCase();
                if (!seenCentreSectors.has(sectorKey)) {
                    seenCentreSectors.add(sectorKey);
                    entries.push({
                        controllerId: `CTR:${primaryCentre.sectorId || primaryCentre.callsign}`,
                        role: CONTROLLER_TYPE.CTR,
                        airportIcao: null,
                        sectorId: primaryCentre.sectorId || primaryCentre.callsign,
                        callsign: primaryCentre.callsign || primaryCentre.sectorId,
                        spokenName: primaryCentre.radioName,
                        frequency: primaryCentre.frequency,
                        frequencyKhz: primaryCentre.frequencyKhz,
                        active: true,
                        delegated: false,
                        playerControlled: false,
                        automated: true,
                        source: primaryCentre.source || FREQUENCY_SOURCE.SIMULATED
                    });
                }
            }

            // Approach (player-controlled)
            if (config.approach && config.approach.frequency !== null) {
                entries.push({
                    controllerId: `${icao}:APP`,
                    role: CONTROLLER_TYPE.APP,
                    airportIcao: icao,
                    sectorId: icao,
                    callsign: config.approach.callsign || `${icao}_APP`,
                    spokenName: config.approach.radioName,
                    frequency: config.approach.frequency,
                    frequencyKhz: config.approach.frequencyKhz,
                    active: true,
                    delegated: isDelegated,
                    playerControlled: true,
                    automated: false,
                    source: config.approach.source || FREQUENCY_SOURCE.SIMULATED
                });
            }

            // Tower (active only when independent Tower is enabled; hidden/inactive when delegated or uncontrolled)
            const activeRunways = [
                airport.arrivalRunwayModel && airport.arrivalRunwayModel.name,
                airport.departureRunwayModel && airport.departureRunwayModel.name
            ].filter(Boolean);
            const validTowers = (config.tower || []).filter((t) => t.frequency !== null);
            let relevantTowers = validTowers;
            if (activeRunways.length > 0 && validTowers.length > 1) {
                const matched = validTowers.filter((t) => !t.runways.length ||
                    t.runways.some((r) => activeRunways.includes(r)));
                if (matched.length > 0) {
                    relevantTowers = matched;
                }
            }

            if (!isDelegated && !isUncontrolled) {
                for (let j = 0; j < relevantTowers.length; j += 1) {
                    const t = relevantTowers[j];
                    entries.push({
                        controllerId: `${icao}:TWR:${t.callsign || j}`,
                        role: CONTROLLER_TYPE.TWR,
                        airportIcao: icao,
                        sectorId: icao,
                        callsign: t.callsign || `${icao}_TWR`,
                        spokenName: t.radioName,
                        frequency: t.frequency,
                        frequencyKhz: t.frequencyKhz,
                        runways: [...(t.runways || [])],
                        active: true,
                        delegated: false,
                        playerControlled: false,
                        automated: true,
                        source: t.source || FREQUENCY_SOURCE.SIMULATED
                    });
                }
            }

            // Ground (available for both independent and delegated Tower airports)
            if (!isUncontrolled && Array.isArray(config.ground)) {
                for (let j = 0; j < config.ground.length; j += 1) {
                    const g = config.ground[j];
                    if (g.frequency === null) {
                        continue;
                    }
                    entries.push({
                        controllerId: `${icao}:GND:${g.callsign || j}`,
                        role: CONTROLLER_TYPE.GND,
                        airportIcao: icao,
                        sectorId: icao,
                        callsign: g.callsign || `${icao}_GND`,
                        spokenName: g.radioName,
                        frequency: g.frequency,
                        frequencyKhz: g.frequencyKhz,
                        active: true,
                        delegated: false,
                        playerControlled: false,
                        automated: true,
                        source: g.source || FREQUENCY_SOURCE.SIMULATED
                    });
                }
            }

            // CTAF (when uncontrolled)
            if (isUncontrolled && config.ctaf && config.ctaf.frequency !== null) {
                entries.push({
                    controllerId: `${icao}:CTAF`,
                    role: CONTROLLER_TYPE.CTAF,
                    airportIcao: icao,
                    sectorId: icao,
                    spokenName: config.ctaf.radioName || `${icao} CTAF`,
                    frequency: config.ctaf.frequency,
                    frequencyKhz: config.ctaf.frequencyKhz,
                    active: true,
                    delegated: false,
                    playerControlled: false,
                    automated: false,
                    source: config.ctaf.source || FREQUENCY_SOURCE.SIMULATED
                });
            }
        }

        return entries;
    }

    /**
     * Group active session frequencies into `{ centre: [...], airports: [{ icao, name, delegationMode, entries: [...] }] }`.
     *
     * @method getGroupedFrequencies
     * @return {object}
     */
    getGroupedFrequencies() {
        const all = this.getAllEntries();
        const centre = all.filter((e) => e.role === CONTROLLER_TYPE.CTR);
        const airports = AirportController.getSessionAirports().map((apt) => {
            const icao = apt.icao.toUpperCase();
            return {
                icao,
                name: apt.name || icao,
                delegationMode: DelegationManager.getMode(apt.icao),
                entries: all.filter((e) => e.airportIcao === icao)
            };
        });

        return { centre, airports };
    }

    /**
     * Look up a Ground frequency entry for a specific airport.
     *
     * @method getGroundForAirport
     * @param {string} icao
     * @return {object|null}
     */
    getGroundForAirport(icao) {
        if (!icao) {
            return null;
        }
        const upper = String(icao).trim().toUpperCase();
        return this.getAllEntries().find((e) => e.airportIcao === upper && e.role === CONTROLLER_TYPE.GND) || null;
    }

    /**
     * Find a controller entry matching a frequency (in MHz or kHz) and optional airport ICAO.
     *
     * @method findByFrequency
     * @param {string|number} freq
     * @param {string} [airportIcao=null]
     * @return {object|null}
     */
    findByFrequency(freq, airportIcao = null) {
        const khz = frequencyToKhz(freq);
        if (khz === null) {
            return null;
        }

        const all = this.getAllEntries();
        if (airportIcao) {
            const upper = String(airportIcao).trim().toUpperCase();
            const scoped = all.find((e) => e.airportIcao === upper && e.frequencyKhz === khz);
            if (scoped) {
                return scoped;
            }
        }

        return all.find((e) => e.frequencyKhz === khz) || null;
    }
}

export default new FrequencyRegistry();
