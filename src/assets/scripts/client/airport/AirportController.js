import _has from 'lodash/has';
import AirportModel from './AirportModel';
import SectorManager from './SectorManager';
import EventBus from '../lib/EventBus';
import { EVENT } from '../constants/eventNames';
import { STORAGE_KEY } from '../constants/storageKeys';

/**
 * Responsible for maintaining references to all the available airports
 *
 * @class AirportController
 */
class AirportController {
    /**
     * @constructor
     */
    constructor() {
        /**
         * @property _eventBus
         * @type {EventBus}
         */
        this._eventBus = EventBus;

        /**
         * Local reference to `window.AIRPORT_LOAD_LIST`
         *
         * This is defined in `assets/airports/airportLoadList.json`
         * This property is the only way the possible list of airports
         * makes its way into the app.
         *
         * @property _airportListToLoad
         * @type {Array<object>}
         * @default []
         */
        this._airportListToLoad = [];

        /**
         * Dictionary of available airports
         *
         * @property airports
         * @type {Object<string, AirportModel>}
         * @default {}
         */
        this.airports = {};

        /**
         * The current airport
         *
         * This is a mutable property that will change based on
         * the currently selected airport
         *
         * @property current
         * @type {AirportModel}
         * @default null
         */
        this.current = null;
    }

    /**
     * Lifecycle method. Should run only once on App initialiazation
     *
     * Load each airport in the `airportLoadList`
     *
     * @for AirportController
     * @method init
     * @param InitialAirportIcao {string}
     * @param initialAirportData {object}
     * @param airportLoadList {array<object>}  List of airports to load
     */
    init(initialAirportIcao, initialAirportData, airportLoadList) {
        this._airportListToLoad = airportLoadList;

        for (let i = 0; i < this._airportListToLoad.length; i++) {
            const airport = this._airportListToLoad[i];

            this.airport_load(airport);
        }

        this.airport_set(initialAirportIcao, initialAirportData);
    }

    /**
     * Create a new `AirportModel` flyweight
     *
     * This will create a minimal `AirportModel` with just enough data to
     * create a valid instance. When switching airports, this model will
     * be filled in with the rest of the airport data if it does
     * not exist already
     *
     * @for AirportController
     * @method airport_load
     * @param icao {string}
     * @param level {string}
     * @param name {string}
     */
    airport_load({ icao, level, name }) {
        icao = icao.toLowerCase();

        if (this.hasAirport(icao)) {
            console.log(`${icao}: already loaded`);

            return null;
        }

        const airportModel = new AirportModel({ icao, level, name });

        this.airport_add(airportModel);
    }

    /**
     * Add an airport config to the `#airports` dictionary
     *
     * @for AirportController
     * @method airport_add
     * @param airport {object}
     */
    airport_add(airport) {
        this.airports[airport.icao] = airport;
    }

    /**
     * Reset the instance
     *
     * Placeholder method, currently not in use
     *
     * @for AircraftController
     * @method reset
     */
    reset() {
        this._eventBus = EventBus;
        this._airportListToLoad = [];
        this.airports = {};
        this.current = null;
        SectorManager.reset();
    }

    /**
     * Set a given `icao` as the `#current` airport
     *
     * @for AirportController
     * @method airport_set
     * @param icao {string}
     * @param airportJson {object} [default=null]
     */
    airport_set(icao, airportJson = null) {
        if (this.hasStoredIcao(icao)) {
            icao = localStorage[STORAGE_KEY.ATC_LAST_AIRPORT];
        }

        icao = icao.toLowerCase();

        if (!this.airports[icao]) {
            console.warn(`${icao}: no such airport`);

            return;
        }

        const nextAirportModel = this.airports[icao];
        this._selectAirport(nextAirportModel);

        // if loaded is true, we wont need to load any data thus the call to `onAirportChange` within the
        // success callback will never fire so we do that here.
        if (nextAirportModel.loaded) {
            this._eventBus.trigger(EVENT.AIRPORT_CHANGE, nextAirportModel.data);
        }

        nextAirportModel.set(airportJson);
        SectorManager.initSession(nextAirportModel);
    }

    /**
     * Initialize a multi-airport (or single-airport) sector session.
     * All additional airports share the primary airport's coordinate reference.
     *
     * @for AirportController
     * @method initSector
     * @param primaryEntry {{ icao: string, data: object }}
     * @param additionalEntries {Array<{ icao: string, data: object }>}
     * @param options {object}
     * @return {Array<AirportModel>}
     */
    initSector(primaryEntry, additionalEntries = [], options = {}) {
        const buildAirport = ({ icao, data }, sectorRef = null, sectorMagNorth = null) => {
            const key = (icao || (data && data.icao) || '').toLowerCase();
            let model = this.airports[key];
            if (!model) {
                model = new AirportModel({
                    ...(data || {}),
                    icao: key,
                    sectorReferencePosition: sectorRef,
                    sectorMagneticNorth: sectorMagNorth
                });
                this.airport_add(model);
            } else {
                model._sectorReferencePosition = sectorRef;
                model._sectorMagneticNorth = sectorMagNorth;
            }

            if (data) {
                model.data = data;
                model.loaded = false;
                model.load(data);
            }

            return model;
        };

        const primaryModel = buildAirport(primaryEntry);
        const sectorRef = primaryModel.positionModel;
        const sectorMagNorth = primaryModel.magneticNorth;

        const additionalModels = [];
        for (const entry of additionalEntries) {
            if (!entry || (!entry.icao && !(entry.data && entry.data.icao))) {
                continue;
            }
            const entryKey = (entry.icao || entry.data.icao).toLowerCase();
            if (entryKey === primaryModel.icao) {
                continue;
            }
            additionalModels.push(buildAirport(entry, sectorRef, sectorMagNorth));
        }

        SectorManager.initSession(primaryModel, additionalModels, options);
        this.current = primaryModel;
        this._eventBus.trigger(EVENT.SECTOR_CHANGED, {
            primary: primaryModel,
            airports: SectorManager.getAirports()
        });

        return SectorManager.getAirports();
    }

    /**
     * Switch the focused airport in the radar UI without resetting traffic or other airports.
     *
     * @for AirportController
     * @method setFocusedAirport
     * @param icao {string}
     * @return {AirportModel|null}
     */
    setFocusedAirport(icao) {
        const airport = SectorManager.setFocusedAirport(icao);
        if (airport) {
            this.current = airport;
        }
        return airport;
    }

    /**
     * Return all airports active in the current session.
     *
     * @for AirportController
     * @method getSessionAirports
     * @return {Array<AirportModel>}
     */
    getSessionAirports() {
        const sectorAirports = SectorManager.getAirports();
        if (sectorAirports.length > 0) {
            return sectorAirports;
        }
        return this.current ? [this.current] : [];
    }

    openImportedAirport(data) {
        if (this.current && this.current.data === data) {
            return;
        }

        const airport = new AirportModel(data);
        airport.data = data;
        airport.loaded = true;
        this._selectAirport(airport);
        SectorManager.initSession(airport);
        this._eventBus.trigger(EVENT.AIRPORT_CHANGE, data);
        airport.set();
    }

    _selectAirport(airport) {
        if (this.current && this.current.data.isDatImport) {
            this.current.releaseWindListener();
        }

        this.current = airport;
    }

    /**
     * @for AirportController
     * @method getAiracCycle
     * @property airac
     * @return {number}
    */
    getAiracCycle() {
        return this.current.airac;
    }

    /**
     * Retrieve a specific `AirportModel` instance
     *
     * @for AirportController
     * @method airport_get
     * @param icao {string}
     * @return {AirportModel}
     */
    airport_get(icao) {
        if (!icao) {
            if (SectorManager.getAirports().length > 1) {
                return SectorManager.getFocusedAirport() || this.current;
            }
            return this.current;
        }

        const key = icao.toLowerCase();
        const sectorAirport = SectorManager.getAirport(key);
        if (sectorAirport) {
            return sectorAirport;
        }

        if (this.current && this.current.icao === key) {
            return this.current;
        }

        return this.airports[key];
    }

    /**
     * Return the name of the `arrivalRunwayModel`.
     *
     * This should be used only in the `SpawnPatternModel` when determining initial
     * heading for arrival aircraft. We only need the name so we can properly select
     * an exit segment of a STAR.
     *
     * Sometimes route definitions do not contain enough waypoints in the entry and body
     * segments. This gives us a way to guess the runway and grab an exit segment.
     *
     * @for AirportController
     * @method getInitialArrivalRunwayName
     * @return {string}
     */
    getInitialArrivalRunwayName(icao = null) {
        const airport = this.airport_get(icao) || this.current;
        return airport && airport.arrivalRunwayModel ? airport.arrivalRunwayModel.name : '';
    }

    /**
     * Boolean helper used to determine if a given `icao` exists within `localStorage`
     *
     * @for AirportController
     * @method hasStoredIcao
     * @param icao {string}
     * @return {boolean}
     */
    hasStoredIcao(icao) {
        return !icao && _has(localStorage, STORAGE_KEY.ATC_LAST_AIRPORT);
    }

    /**
     * Boolean helper used to determine if a given `icao` exists within `#airports`
     *
     * @for AirportController
     * @method hasAirport
     * @param icao {string}
     * @return {boolean}
     */
    hasAirport(icao) {
        return _has(this.airports, icao);
    }

    /**
     * Remove an aircraft from the queue of any `AirportModel` `RunwayModel`(s)
     *
     * @for AirportModel
     * @method removeAircraftFromAllRunwayQueues
     * @param  aircraft {AircraftModel}
     */
    removeAircraftFromAllRunwayQueues(aircraft) {
        this.current.removeAircraftFromAllRunwayQueues(aircraft.id);
    }
}

export default new AirportController();
