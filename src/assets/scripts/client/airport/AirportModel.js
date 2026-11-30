/* eslint-disable max-len */
import _ceil from 'lodash/ceil';
import _chunk from 'lodash/chunk';
import _clamp from 'lodash/clamp';
import _forEach from 'lodash/forEach';
import _get from 'lodash/get';
import _map from 'lodash/map';
import AirportController from './AirportController';
import { firstEntry, trajectory } from '../aircraft/Pilot/Trajectory';
import AirspaceIndex, { controlled, authorised } from './AirspaceIndex';
import { australianShelves } from './dat/australianAirspace';
import navData from './dat/NavDataCache';
import AirspaceModel from './AirspaceModel';
import DynamicPositionModel from '../base/DynamicPositionModel';
import EventBus from '../lib/EventBus';
import GameController from '../game/GameController';
import MapCollection from './MapCollection';
import RunwayCollection from './runway/RunwayCollection';
import StaticPositionModel from '../base/StaticPositionModel';
import TimeKeeper from '../engine/TimeKeeper';
import { isValidGpsCoordinatePair } from '../base/positionModelHelpers';
import { degreesToRadians, parseElevation } from '../utilities/unitConverters';
import {
    sin,
    cos,
    round
} from '../math/core';
import {
    point_in_poly,
    vectorize2dFromRadians,
    vlen,
    vsub,
    vadd,
    vscale
} from '../math/vector';
import {
    FLIGHT_CATEGORY,
    PERFORMANCE
} from '../constants/aircraftConstants';
import { ENVIRONMENT } from '../constants/environmentConstants';
import { EVENT } from '../constants/eventNames';
import { STORAGE_KEY } from '../constants/storageKeys';
import { distance2d } from '../math/distance';
import { isAustralianAirport } from '../constants/controllerConstants';
import ControllerConfigModel from '../controller/ControllerConfigModel';
import TowerController from '../controller/TowerController';
import CentreController from '../controller/CentreController';

const DEFAULT_CTR_RADIUS_KM = 80;
const DEFAULT_CTR_CEILING_FT = 10000;
const DEFAULT_INITIAL_ALTITUDE_FT = 5000;
const DEFAULT_RANGE_RINGS = {
    enabled: false,
    radius_nm: 0,
    center: [0, 0]
};

/**
 * @class AirportModel
 */
export default class AirportModel {
    /**
     * @constructor
     * @param options {object}
     */
    // istanbul ignore next
    constructor(options = {}) {
        /**
         * @property EventBus
         * @type {EventBus}
         */
        this.eventBus = EventBus;

        /**
         * cache of airport json data
         *
         * used externally when changing airports
         *
         * @property data
         * @type {object}
         * @default {}
         */
        this.data = {};

        /**
         * @property arrivalRunwayModel
         * @type {RunwayModel}
         * @default null
         */
        this.arrivalRunwayModel = null;

        /**
         * @property departureRunwayModel
         * @type {RunwayModel}
         * @default null
         */
        this.departureRunwayModel = null;

        /**
         * All active arrival runway names (supports multiple simultaneous runways in use)
         * @type {Set<string>}
         */
        this.activeArrivalRunways = new Set();

        /**
         * All active departure runway names (supports multiple simultaneous runways in use)
         * @type {Set<string>}
         */
        this.activeDepartureRunways = new Set();

        /**
         * Flag for is an airport has been loaded successfully
         *
         * @property loaded
         * @type {boolean}
         * @default false
         */
        this.loaded = false;

        /**
         * Flag for if an airport is in the process of loading
         *
         * @property loading
         * @type {boolean}
         * @default false
         */
        this.loading = false;

        /**
         * Name of the airport
         *
         * @property name
         * @type {string}
         * @default null
         */
        this.name = null;

        /**
         * ICAO identifier of the airport
         *
         * @property icao
         * @type {string}
         * @default null
         */
        this.icao = null;

        /**
         * AIRAC cycle from which data for the airport was taken
         *
         * @property airac
         * @type {number}
         * @default null
        */
        this.airac = null;

        /**
         * @property radio
         * @type
         * @default null
         */
        this.radio = null;

        /**
         * @property level
         * @type
         * @default null
         */
        this.level = null;

        /**
         * @property _positionModel
         * @type {StaticPositionModel}
         * @default null
         */
        this._positionModel = null;

        /**
         * Shared sector coordinate reference (when operating in a multi-airport sector)
         *
         * @property _sectorReferencePosition
         * @type {StaticPositionModel|null}
         * @default null
         */
        this._sectorReferencePosition = options.sectorReferencePosition || null;

        /**
         * Shared sector magnetic north (radians east)
         *
         * @property _sectorMagneticNorth
         * @type {number|null}
         * @default null
         */
        this._sectorMagneticNorth = typeof options.sectorMagneticNorth === 'number'
            ? options.sectorMagneticNorth
            : null;

        /**
         * Collection of all airport `RunwayModel` objects
         *
         * @property _runwayCollection
         * @type {RunwayCollection}
         * @default null
         */
        this._runwayCollection = null;

        /**
         * Collection of all `MapModel`s available to be displayed on the scope
         *
         * @property mapCollection
         * @type {MapCollection}
         * @default null
         */
        this.mapCollection = null;

        /**
         * @property restricted_areas
         * @type {array}
         * @default []
         */
        this.restricted_areas = [];

        /**
         * areas under this sector's control. If null, draws circle with diameter of 'ctr_radius'
         *
         * @property airspace
         * @type {object}
         * @default null
         */
        this.airspace = null;

        // TODO: this should really be its own class possibly separate from the `AirportModel`
        /**
         * Container for airport terrain definition
         *
         * @property terrain
         * @type {object}
         * @default {}
         */
        this.terrain = {};

        /**
         * Controller configuration for this airport
         *
         * @property controllerConfig
         * @type {ControllerConfigModel}
         */
        this.controllerConfig = new ControllerConfigModel();

        /**
         * Simulated Tower controller (Australian airports only)
         *
         * @property towerController
         * @type {TowerController|null}
         */
        this.towerController = null;

        /**
         * Simulated Centre controller (Australian airports only)
         *
         * @property centreController
         * @type {CentreController|null}
         */
        this.centreController = null;

        /**
         * @property timeout
         * @type {object}
         */
        this.timeout = {
            runway: null,
            departure: null
        };

        /**
         * current wind settings for an airport
         *
         * @property wind
         * @type {object}
         */
        this.wind = {
            speed: 10,
            angle: 0
        };

        /**
         * default wind settings for an airport
         * to preserve initial configuration
         *
         * @property wind
         * @type {object}
         */
        this.defaultWind = {
            speed: 10,
            angle: 0
        };

        /**
         * @for AirportModel
         * @property ctr_radius
         * @type {nunmber}
         */
        this.ctr_radius = null;

        /**
         * @for AirportModel
         * @property ctr_ceiling
         * @type {nunmber}
         */
        this.ctr_ceiling = null;

        /**
         * @for AirportModel
         * @property initial_alt
         * @type {nunmber}
         */
        this.initial_alt = null;

        /**
         * @for AirportModel
         * @property rangeRings
         * @type {object}
         */
        this.rangeRings = null;

        this.init(options);
    }

    /**
     * @property elevation
     * @return {number}
     */
    get elevation() {
        return this._positionModel.elevation;
    }

    /**
     * Coordinate reference used for all child models (runways, airspace, maps, terrain).
     * Defaults to this airport's own positionModel in single-airport mode.
     *
     * @for AirportModel
     * @property coordinateReferencePosition
     * @return {StaticPositionModel}
     */
    get coordinateReferencePosition() {
        return this._sectorReferencePosition || this._positionModel;
    }

    /**
     * Magnetic declination used for coordinate transformations in the active sector.
     *
     * @for AirportModel
     * @property coordinateMagneticNorth
     * @return {number}
     */
    get coordinateMagneticNorth() {
        if (this._sectorMagneticNorth != null) {
            return this._sectorMagneticNorth;
        }

        return this._positionModel ? this._positionModel.magneticNorth : 0;
    }

    /**
     * Assign a shared sector coordinate reference and re-parse if already loaded.
     *
     * @for AirportModel
     * @method setSectorReference
     * @param referencePosition {StaticPositionModel|null}
     * @param magneticNorth {number|null}
     */
    setSectorReference(referencePosition, magneticNorth = null) {
        this._sectorReferencePosition = referencePosition || null;
        this._sectorMagneticNorth = typeof magneticNorth === 'number' ? magneticNorth : null;

        if (this.loaded && this.data && this.data.position) {
            this.restricted_areas = [];
            this.parse(this.data);
        }
    }

    /**
     * Provide read-only public access to this._positionModel
     *
     * @for SpawnPatternModel
     * @property position
     * @type {StaticPositionModel}
     */
    get positionModel() {
        return this._positionModel;
    }

    /**
     * Fascade to access relative position
     *
     * @for AirportModel
     * @property relativePosition
     * @type {array<number>} [kilometersNorth, kilometersEast]
     */
    get relativePosition() {
        return this._positionModel.relativePosition;
    }

    /**
     * Fascade to access the airport's position's magnetic declination value
     *
     * @for AirportModel
     * @property magneticNorth
     * @return {number}
     */
    get magneticNorth() {
        return this._positionModel.magneticNorth;
    }

    /**
     * Minimum altitude an aircraft can be assigned to.
     *
     * @property minAssignableAltitude
     * @return {number}
     */
    get minAssignableAltitude() {
        return _ceil(this.elevation + 1000, -2);
    }

    /**
     * This will return an array of two-value arrays containing a `RunwayModel`
     * for each end of a runway.
     *
     * This should only be used by the `CanvasController` for drawing runways.
     * This returns data in this shape in an effort to maintain a previous api.
     *
     * @property runways
     * @return {array<array<RunwayModel>>}
     */
    get runways() {
        return _chunk(this._runwayCollection.runways, 2);
    }

    /**
     * Minimum descent altitude of an instrument approach
     *
     * This is 200 feet AGL but every airport is at a different elevation
     * This provides easy access to the correct value from within an aircraft
     *
     * @property minDescentAltitude
     * @return {number}
     */
    get minDescentAltitude() {
        return Math.floor(this.elevation + PERFORMANCE.INSTRUMENT_APPROACH_MINIMUM_DESCENT_ALTITUDE);
    }

    /**
     * Maximum altitude an aircraft can be assigned to.
     *
     * @property maxAssignableAltitude
     * @return {number}
     */
    get maxAssignableAltitude() {
        return this.ctr_ceiling;
    }

    /**
     * @for AirportModel
     * @method init
     * @param data {object}
     */
    init(data) {
        this.name = _get(data, 'name', this.name);
        this.icao = _get(data, 'icao', this.icao).toLowerCase();
        this.level = _get(data, 'level', this.level);
        // exit early if `position` doesn't exist in data. on app initialiazation, we loop through every airport
        // in the `airportLoadList` and instantiate a model for each but wont have the full data set until the
        // airport json file is loaded.
        if (!data.position) {
            return;
        }

        this.setCurrentPosition(data.position, degreesToRadians(data.magnetic_north));

        this.airac = _get(data, 'airac', this.airac);
        this.radio = _get(data, 'radio', this.radio);
        this.has_terrain = _get(data, 'has_terrain', false);
        this.ctr_radius = _get(data, 'ctr_radius', DEFAULT_CTR_RADIUS_KM);
        this.ctr_ceiling = _get(data, 'ctr_ceiling', DEFAULT_CTR_CEILING_FT);
        this.initial_alt = _get(data, 'initial_alt', DEFAULT_INITIAL_ALTITUDE_FT);
        this._runwayCollection = new RunwayCollection(data.runways, this.coordinateReferencePosition);
        this.mapCollection = new MapCollection(
            data.maps,
            data.defaultMaps,
            this.coordinateReferencePosition,
            this.coordinateMagneticNorth
        );
        this.defaultWind.speed = data.wind.speed;
        this.defaultWind.angle = degreesToRadians(data.wind.angle);

        this._initRangeRings(data.rangeRings);
        this.terrain = {};
        this._terrainLevels = [];
        if (data.terrainGeoJson && Array.isArray(data.terrainGeoJson.features)) {
            this.attachTerrainGeoJson(data.terrainGeoJson);
        } else {
            this.loadTerrain();
        }
        this.buildAirspace(data.airspace);
        if (isAustralianAirport(this.icao)) {
            this._australianData = data;
            this._controlledShelves = null;
            navData.load();
        }
        this.setActiveRunwaysFromNames(data.arrivalRunway, data.departureRunway);
        this.buildRestrictedAreas(data.restricted);
        this.updateCurrentWind(data.wind);

        if (this._onWindChange) {
            this.releaseWindListener();
        }

        this._onWindChange = this.updateCurrentWind.bind(this);
        this.eventBus.on(EVENT.WIND_CHANGE, this._onWindChange);

        // Initialize controller configuration from airport data (with Australian simulated fallback)
        this.controllerConfig = new ControllerConfigModel(data.controllers || null, {
            icao: this.icao,
            radio: this.radio,
            runways: data.runways,
            controllerRadioNames: data.controllerRadioNames
        });
        this._syncControllerActiveRunways();

        // Initialize simulated AI controllers for Australian airports
        if (isAustralianAirport(this.icao)) {
            this.towerController = new TowerController(this);
            this.centreController = new CentreController(this);
        } else {
            this.towerController = null;
            this.centreController = null;
        }
    }

    releaseWindListener() {
        this.eventBus.off(EVENT.WIND_CHANGE, this._onWindChange);
    }

    /**
     * Initialize the range ring position model
     *
     * @for AirportModel
     * @method _initRangeRings
     * @param {object} rangeRingData
     * @private
     */
    _initRangeRings(rangeRingData) {
        if (!rangeRingData) {
            this.rangeRings = DEFAULT_RANGE_RINGS;
        }

        this.rangeRings = {
            enabled: rangeRingData.enabled,
            center: new DynamicPositionModel(
                rangeRingData.center,
                this.positionModel,
                this.magneticNorth
            ),
            radius_nm: rangeRingData.radius_nm
        };
    }

    /**
     * @for AirportModel
     * @method setCurrentPosition
     * @param gpsCoordinates {array<number>}  [latitude, longitude]
     * @param magneticNorth {number}          magnetic declination (variation), in radians
     */
    setCurrentPosition(gpsCoordinates, magneticNorth) {
        if (!isValidGpsCoordinatePair(gpsCoordinates)) {
            return;
        }

        const effectiveMagNorth = this._sectorMagneticNorth != null ? this._sectorMagneticNorth : magneticNorth;
        this._positionModel = new StaticPositionModel(gpsCoordinates, this._sectorReferencePosition, effectiveMagNorth);
    }

    /**
     * create 3d polygonal airspace
     *
     * @for AirportModel
     * @method buildAirspace
     * @param airspace
     */
    buildAirspace(airspace) {
        if (!airspace) {
            return;
        }

        const coordRef = this.coordinateReferencePosition;
        const coordMagNorth = this.coordinateMagneticNorth;

        // for each area
        this.airspace = _map(airspace, (airspaceSection) => {
            return new AirspaceModel(
                airspaceSection,
                coordRef,
                coordMagNorth
            );
        });

        this.ctr_radius = 0;

        for (const airspaceModel of this.airspace) {
            this.ctr_radius = Math.max(
                this.ctr_radius,
                ..._map(airspaceModel.poly, (vertexPosition) => vlen(
                    vsub(vertexPosition.relativePosition, this.rangeRings.center.relativePosition)
                ))
            );
        }
    }

    /**
     * @for AirportModel
     * @method buildRestrictedAreas
     * @param data
     */
    buildRestrictedAreas(data) {
        if (!data) {
            return;
        }

        const coordRef = this.coordinateReferencePosition;
        const coordMagNorth = this.coordinateMagneticNorth;

        _forEach(data, (areaData) => {
            const restrictedArea = {};

            if (areaData.name) {
                restrictedArea.name = areaData.name;
            }

            restrictedArea.height = parseElevation(areaData.height);
            restrictedArea.poly = areaData.poly.map((gps) => {
                return DynamicPositionModel.calculateRelativePosition(gps, coordRef, coordMagNorth);
            });

            let coords_max = restrictedArea.poly[0];
            let coords_min = restrictedArea.poly[0];

            _forEach(restrictedArea.poly, (v) => {
                coords_max = [
                    Math.max(v[0], coords_max[0]),
                    Math.max(v[1], coords_max[1])
                ];
                coords_min = [
                    Math.min(v[0], coords_min[0]),
                    Math.min(v[1], coords_min[1])
                ];
            });

            let labelRelativePositions = [vscale(vadd(coords_max, coords_min), 0.5)];

            if (areaData.labelPositions) {
                labelRelativePositions = areaData.labelPositions.map((v) => {
                    return DynamicPositionModel.calculateRelativePosition(v, coordRef, coordMagNorth);
                });
            }

            restrictedArea.labelRelativePositions = labelRelativePositions;

            this.restricted_areas.push(restrictedArea);
        });
    }

    /**
     * Return an altitude clamped within the min/max assignable altitudes for this airport
     *
     * @for AirportModel
     * @method clampWithinAssignableAltitudes
     * @param altitude
     * @return {number}
     */
    clampWithinAssignableAltitudes(altitude) {
        return _clamp(altitude, this.minAssignableAltitude, this.maxAssignableAltitude);
    }

    /**
     * @for AirportModel
     * @method updateCurrentWind
     * @param currentWind
     */
    updateCurrentWind(currentWind) {
        if (!currentWind) {
            return;
        }

        this.wind.speed = currentWind.speed;
        this.wind.angle = degreesToRadians(currentWind.angle);
    }

    /**
     * @for AirportModel
     * @method set
     * @param airportJson {object}
     */
    set(airportJson) {
        if (!this.loaded) {
            this.load(airportJson);

            return;
        }

        if (!this.data.isDatImport) {
            localStorage[STORAGE_KEY.ATC_LAST_AIRPORT] = this.icao;
        }

        // TODO: this should live elsewhere and be called by a higher level controller
        GameController.game_reset_score_and_events();

        this.start = TimeKeeper.accumulatedDeltaTime;

        this.eventBus.trigger(EVENT.PAUSE_UPDATE_LOOP, true);
    }

    /**
     * Get the wind at the specified altitude.
     * When the altitude is not specified, the airport's surface wind is given.
     *
     * @for AirportModel
     * @method getWindAtAltitude
     * @param {number} altitude
     * @returns {object<angle, speed>}
     */
    getWindAtAltitude(altitude = this.elevation) {
        const windTravelSpeedAtSurface = this.wind.speed;
        const altitudeAboveSurface = altitude - this.elevation;
        const windIncreaseFactor = altitudeAboveSurface * ENVIRONMENT.WIND_INCREASE_FACTOR_PER_FT;
        const windTravelSpeedAtAltitude = windTravelSpeedAtSurface * (1 + windIncreaseFactor);
        const wind = {
            angle: this.wind.angle,
            speed: windTravelSpeedAtAltitude
        };

        return wind;
    }

    /**
     * @for AirportModel
     * @method getWindForRunway
     * @param runway {runwayModel}
     * @return {object} headwind and crosswind
     */
    getWindForRunway(runway) {
        const crosswindAngle = runway.calculateCrosswindAngleForRunway(this.wind.angle);

        return {
            cross: sin(crosswindAngle) * this.wind.speed,
            head: cos(crosswindAngle) * this.wind.speed
        };
    }

    /**
     * Generates a vector representation of the wind at a given altitude.
     * When the altitude is not specified, the airport elevation is used as the assumed altitude.
     *
     * @for AirportModel
     * @method getWindVectorAtAltitude
     * @param {number} altitude
     * @returns {array<number, number>}
     */
    getWindVectorAtAltitude(altitude) {
        const { angle, speed } = this.getWindAtAltitude(altitude);
        const windTravelDirection = angle + Math.PI;
        const windVector = vscale(vectorize2dFromRadians(windTravelDirection), speed);

        return windVector;
    }

    /**
     * Set active arrival/departure runways from the runway names
     *
     * @for AirportModel
     * @method setActiveRunwaysFromNames
     * @param arrivalRunwayName {string}
     * @param departureRunwayName {string}
     */
    setActiveRunwaysFromNames(arrivalRunwayName, departureRunwayName) {
        const arrivalRunwayModel = this.getRunway(arrivalRunwayName);
        const departureRunwayModel = this.getRunway(departureRunwayName);

        this.setArrivalRunway(arrivalRunwayModel);
        this.setDepartureRunway(departureRunwayModel);
    }

    /**
     * Set the airport's active arrival runway
     *
     * @for AirportModel
     * @method setArrivalRunway
     * @param runwayModel {RunwayModel}
     */
    setArrivalRunway(runwayModel) {
        const previousName = this.arrivalRunwayModel && this.arrivalRunwayModel.name;
        if (previousName) {
            this.activeArrivalRunways.delete(previousName.toUpperCase());
        }
        this.arrivalRunwayModel = runwayModel;
        if (runwayModel && runwayModel.name) {
            this.activeArrivalRunways.add(runwayModel.name.toUpperCase());
        }
        this._syncControllerActiveRunways();
    }

    /**
     * Set the airport's active departure runway
     *
     * @for AirportModel
     * @method setDepartureRunway
     * @param runwayModel {RunwayModel}
     */
    setDepartureRunway(runwayModel) {
        const previousName = this.departureRunwayModel && this.departureRunwayModel.name;
        if (previousName) {
            this.activeDepartureRunways.delete(previousName.toUpperCase());
        }
        this.departureRunwayModel = runwayModel;
        if (runwayModel && runwayModel.name) {
            this.activeDepartureRunways.add(runwayModel.name.toUpperCase());
        }
        this._syncControllerActiveRunways();
    }

    /**
     * Keep controllerConfig activeRunways synchronized with airport active runways.
     *
     * @for AirportModel
     * @method _syncControllerActiveRunways
     * @private
     */
    _syncControllerActiveRunways() {
        if (!this.controllerConfig || typeof this.controllerConfig.setActiveRunways !== 'function') {
            return;
        }
        if (this.arrivalRunwayModel && this.arrivalRunwayModel.name && this.activeArrivalRunways.size === 0) {
            this.activeArrivalRunways.add(this.arrivalRunwayModel.name.toUpperCase());
        }
        if (this.departureRunwayModel && this.departureRunwayModel.name && this.activeDepartureRunways.size === 0) {
            this.activeDepartureRunways.add(this.departureRunwayModel.name.toUpperCase());
        }
        const active = this.getActiveRunwayNames();
        this.controllerConfig.setActiveRunways(active);
    }

    /**
     * Get all active arrival and departure runway names for this airport.
     *
     * @for AirportModel
     * @method getActiveRunwayNames
     * @return {Array<string>}
     */
    getActiveRunwayNames() {
        const set = new Set([
            ...this.activeArrivalRunways,
            ...this.activeDepartureRunways
        ]);
        if (this.arrivalRunwayModel && this.arrivalRunwayModel.name) {
            set.add(this.arrivalRunwayModel.name.toUpperCase());
        }
        if (this.departureRunwayModel && this.departureRunwayModel.name) {
            set.add(this.departureRunwayModel.name.toUpperCase());
        }
        return Array.from(set);
    }

    /**
     * Add or remove a runway in use for arrivals or departures.
     *
     * @for AirportModel
     * @method setRunwayInUse
     * @param runwayName {string}
     * @param category {'arrival'|'departure'}
     * @param enabled {boolean}
     */
    setRunwayInUse(runwayName, category, enabled) {
        const name = String(runwayName || '').trim().toUpperCase();
        const rwy = this.getRunway(name);
        if (!rwy) return;
        const targetSet = category === 'departure' ? this.activeDepartureRunways : this.activeArrivalRunways;
        if (enabled) {
            targetSet.add(rwy.name.toUpperCase());
            if (category === 'departure' && !this.departureRunwayModel) {
                this.departureRunwayModel = rwy;
            } else if (category === 'arrival' && !this.arrivalRunwayModel) {
                this.arrivalRunwayModel = rwy;
            }
        } else {
            targetSet.delete(rwy.name.toUpperCase());
            if (category === 'departure' && this.departureRunwayModel === rwy) {
                const nextName = Array.from(targetSet)[0];
                if (nextName) this.departureRunwayModel = this.getRunway(nextName);
            } else if (category === 'arrival' && this.arrivalRunwayModel === rwy) {
                const nextName = Array.from(targetSet)[0];
                if (nextName) this.arrivalRunwayModel = this.getRunway(nextName);
            }
        }
        this._syncControllerActiveRunways();
    }

    /**
     * Get RunwayModel in use for 'arrival' or 'departure', as specified in call
     *
     * @for AirportModel
     * @method getActiveRunwayForCategory
     * @param category {string} whether the arrival or departure runway is being queried
     * @return {RunwayModel}
     */
    getActiveRunwayForCategory(category) {
        if (category === FLIGHT_CATEGORY.ARRIVAL) {
            return this.arrivalRunwayModel;
        }

        if (category === FLIGHT_CATEGORY.DEPARTURE) {
            return this.departureRunwayModel;
        }

        if (category === FLIGHT_CATEGORY.OVERFLIGHT) {
            return;
        }

        console.warn('Did not expect a query for runway that applies to aircraft of category ' +
            `'${category}'! Returning the arrival runway (${this.arrivalRunwayModel.name})`);

        return this.arrivalRunwayModel;
    }

    /**
     * Return a `RunwayRelationshipModel` given two runway names
     *
     * @for AirportModel
     * @method getRunwayRelationshipForRunwayNames
     * @param  primaryRunwayName {string}
     * @param  comparatorRunwayName {string}
     * @return {RunwayRelationshipModel|undefined}
     */
    getRunwayRelationshipForRunwayNames(primaryRunwayName, comparatorRunwayName) {
        return this._runwayCollection.getRunwayRelationshipForRunwayNames(primaryRunwayName, comparatorRunwayName);
    }

    // TODO: Implement changing winds, then bring this method back to life
    /**
     * @for AirportModel
     * @method updateRunway
     */
    updateRunway() {
        // const bestRunwayForWind = this._runwayCollection.findBestRunwayForWind(this.getWind);
        //
        // this.setArrivalRunway(bestRunwayForWind);
        // this.setDepartureRunway(bestRunwayForWind);
    }

    // TODO: leaving this here for when we implement variable winds
    // /**
    //  * @for AirportModel
    //  * @method setRunwayTimeout
    //  */
    // setRunwayTimeout() {
    //     this.timeout.runway = GameController.game_timeout(this.updateRunway, Math.random() * 30, this);
    // }

    /**
     * Return a `RunwayModel` for the provided name
     *
     * @for AirportModel
     * @method getRunway
     * @param name {string} name of the runway, eg '28R'
     * @return {RunwayModel|null}
     */
    getRunway(name) {
        return this._runwayCollection.findRunwayModelByName(name);
    }

    /**
     * Remove an aircraft from all runway queues
     *
     * @for AirportModel
     * @method removeAircraftFromAllRunwayQueues
     * @param  aircraft {AircraftModel}
     */
    removeAircraftFromAllRunwayQueues(aircraftId) {
        return this._runwayCollection.removeAircraftFromAllRunwayQueues(aircraftId);
    }

    /**
     * Reset the queues for ALL runways at once
     *
     * @for AirportModel
     * @method resetAllRunwayQueues
     * @returns undefined
     */
    resetAllRunwayQueues() {
        this._runwayCollection.runways.forEach((runwayModel) => runwayModel.resetQueue());
    }

    /**
     * @for AirportModel
     * @method parseTerrain
     * @param  data {object}
     */
    parseTerrain(data) {
        const GEOMETRY_TYPE = {
            LINE_STRING: 'LineString',
            POLYGON: 'Polygon'
        };

        // reassigning `this` to maintain correct scope wen working in multiple nested `_forEach()` and `_map()` loops
        const apt = this;
        apt.terrain = {};

        _forEach(data.features, (f) => {
            // const f = data.features[i];
            // m => ft, rounded to 1K (but not divided)
            const ele = round(f.properties.elevation / 0.3048, 1000);

            if (!apt.terrain[ele]) {
                apt.terrain[ele] = [];
            }

            let multipoly = f.geometry.coordinates;
            if (f.geometry.type === GEOMETRY_TYPE.LINE_STRING) {
                multipoly = [[multipoly]];
            }

            if (f.geometry.type === GEOMETRY_TYPE.POLYGON) {
                multipoly = [multipoly];
            }

            _forEach(multipoly, (poly) => {
                // multipoly contains several polys
                // each poly has 1st outer ring and other rings are holes
                const terrainAtElevation = _map(poly, (line_string) => {
                    return _map(line_string, (point) => {
                        // `StaticPositionModel` requires [lat,lon] order
                        const latLongPoint = point.slice().reverse();
                        const pos = new StaticPositionModel(
                            latLongPoint,
                            apt.coordinateReferencePosition,
                            apt.coordinateMagneticNorth
                        );

                        return pos.relativePosition;
                    });
                });

                apt.terrain[ele].push(terrainAtElevation);
            });
        });
        this._terrainLevels = Object.keys(this.terrain).map(Number).sort((a, b) => b - a);
    }

    attachTerrainGeoJson(geojson) {
        if (!geojson || !Array.isArray(geojson.features)) {
            return false;
        }
        this.parseTerrain(geojson);
        this.has_terrain = Object.keys(this.terrain || {}).length > 0;
        return this.has_terrain;
    }

    /**
     * @for AirportModel
     * @method loadTerrain
     */
    loadTerrain() {
        if (!this.has_terrain) {
            return;
        }

        // eslint-disable-next-line no-undef
        zlsa.atc.loadAsset({
            url: `assets/airports/terrain/${this.icao.toLowerCase()}.geojson`,
            immediate: true
        }).done((data) => { // TODO: change to onSuccess and onError handler abstractions
            try {
                // eslint-disable-next-line no-undef
                this.parseTerrain(data);
            } catch (e) {
                throw new Error(e.message);
            }
        }).fail((jqXHR, textStatus, errorThrown) => {
            console.error(`Unable to load airport/terrain/${this.icao}: ${textStatus}`);

            this.loading = false;
            AirportController.current.set();
        });
    }

    /**
     * Stop the game loop and Load airport json asyncronously
     *
     * @for AirportModel
     * @method load
     * @param airportJson {object}
     */
    load(airportJson = null) {
        if (this.loaded) {
            return;
        }

        this.loading = true;
        this.eventBus.trigger(EVENT.PAUSE_UPDATE_LOOP, false);

        if (airportJson && airportJson.icao.toLowerCase() === this.icao) {
            this.onLoadIntialAirportFromJson(airportJson);

            return;
        }

        // eslint-disable-next-line no-undef
        zlsa.atc.loadAsset({
            url: `assets/airports/${this.icao.toLowerCase()}.json`,
            immediate: true
        }).done((response) => this.onLoadAirportSuccess(response))
            .fail((...args) => this.onLoadAirportError(...args));
    }

    /**
     * @method onLoadAirportSuccess
     * @param response {object}
     */
    onLoadAirportSuccess = (response) => {
        // cache of airport.json data to be used to hydrate other classes on airport change
        this.data = response;
        this.loading = false;
        this.loaded = true;

        this.init(response);
        this.eventBus.trigger(EVENT.AIRPORT_CHANGE, this.data);
        this.set();
    };

    /**
     * @for AirportModel
     * @method onLoadAirportError
     * @param textStatus {string}
     */
    onLoadAirportError = ({ textStatus }) => {
        console.error(`Unable to load airport/${this.icao}: ${textStatus}`);

        this.loading = false;
        AirportController.current.set();
    }

    /**
     * Provides a way to get data into the instance with passed in
     * data and without running `.load()`
     *
     * Data received here is identical to data that would be received
     * when changing airports.
     *
     * @for AirportModel
     * @method onLoadIntialAirportFromJson
     * @param response {object}
     */
    onLoadIntialAirportFromJson(response) {
        // TODO: this is extremely similar to `onLoadAirportSuccess()`, consolidate these two methods
        // cache of airport.json data to be used to hydrate other classes on airport change
        this.data = response;
        this.loading = false;
        this.loaded = true;

        this.init(response);
        this.set();
    }

    /**
     * Returns whether or not the provided point (at the specified altitude) is within any
     * airspace area belonging to this airport
     *
     * @for AirportModel
     * @function isPointWithinAirspace
     * @param point {array} x,y
     * @param altitude {number}
     * @return {boolean}
     */
    get airspaceRegions() {
        if (!this._australianData) return this.airspace || [];
        const record = navData.records.get('au-airspace');
        if (!this._controlledShelves || record !== this._airspaceRecord) {
            this._regions = australianShelves(this, this._australianData);
            this._controlledShelves = this._regions.filter(controlled);
            this._airspaceIndex = new AirspaceIndex(this._regions);
            this._airspaceRecord = record;
        }
        return this._regions;
    }

    get controlledShelves() {
        const regions = this.airspaceRegions;
        return this._australianData ? this._controlledShelves : regions;
    }

    get airspaceIndex() {
        const regions = this.airspaceRegions;
        if (!this._airspaceIndex || this._airspaceIndex.regions !== regions) this._airspaceIndex = new AirspaceIndex(regions);
        return this._airspaceIndex;
    }

    getAirspaceAlongRoute(route, altitudeProfile) { return this.airspaceIndex.along(route, altitudeProfile); }

    getNearestAirspaceBoundary(point, altitude) { return this.airspaceIndex.nearest(point, altitude); }

    isAirspaceEntryAuthorised(aircraft, region, altitude) {
        return authorised(aircraft, region, this, altitude);
    }

    getPredictedAirspaceEntry(aircraft, seconds = 90) {
        return firstEntry(this, aircraft, trajectory(aircraft, this, seconds, aircraft.targetHeading, aircraft.target.altitude));
    }

    terrainElevationAt(point) {
        // Terrain files contain elevation contours. Use the highest enclosing contour,
        // respecting holes. Airport elevation approximates terrain outside mapped contours.
        for (const level of this._terrainLevels || []) {
            if (this.terrain[level].some(([outer, ...holes]) => point_in_poly(point, outer) &&
                !holes.some((hole) => point_in_poly(point, hole)))) return level;
        }
        return this.positionModel.elevation;
    }

    getAirspaceAtPosition(point, altitude) {
        return this.airspaceIndex.at(point, altitude);
    }

    isPointWithinAirspace(point, altitude) {
        if (this._australianData) return this.getAirspaceAtPosition(point, altitude).some(controlled);
        const shelves = this.controlledShelves;
        for (let i = 0; i < shelves.length; i++) {
            const airspace = shelves[i];

            if (airspace.isPointInside(point, altitude)) {
                return true;
            }
        }

        return false;
    }

    /**
     *
     * @for AirportModel
     * @function distance2d
     * @param point {array} x,y
     * @return {number} distance in km
     */
    distance2d(point) {
        return distance2d(point, this.relativePosition);
    }
}
