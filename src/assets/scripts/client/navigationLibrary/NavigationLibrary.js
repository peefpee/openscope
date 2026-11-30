import _filter from 'lodash/filter';
import _flatten from 'lodash/flatten';
import _forEach from 'lodash/forEach';
import _isNil from 'lodash/isNil';
import _isEmpty from 'lodash/isEmpty';
import _map from 'lodash/map';
import _without from 'lodash/without';
import _uniq from 'lodash/uniq';
import { radio_spellOut } from '../utilities/radioUtilities';
import AirwayModel from './AirwayModel';
import FixCollection from './FixCollection';
import HoldCollection from './HoldCollection';
import ProcedureModel from './ProcedureModel';
import StaticPositionModel from '../base/StaticPositionModel';
import { AUSTRALIAN_AIRPORT_SPOKEN_NAMES } from '../constants/controllerConstants';
import { PROCEDURE_TYPE } from '../constants/routeConstants';
import { degreesToRadians } from '../utilities/unitConverters';
import { INVALID_INDEX } from '../constants/globalConstants';

/**
 *
 *
 * @class NavigationLibrary
 */
class NavigationLibrary {
    /**
     * @constructor
     * @for NavigationLibrary
     * @param airportJson {object}
     */
    constructor() {
        this._airwayCollection = {};

        /**
         * Collection of all `HoldModel`s for the airport region
         *
         * @property holdCollection
         * @type {HoldCollection}
         * @default HoldCollection()
         */
        this._holdCollection = new HoldCollection();

        // /**
        //  *
        //  *
        //  * @property _sidCollection
        //  * @type {StandardRoute}
        //  * @default null
        //  */
        // this._sidCollection = null;
        //
        // /**
        //  *
        //  *
        //  * @property _starCollection
        //  * @type {StandardRoute}
        //  * @default null
        //  */
        // this._starCollection = null;

        /**
         *
         *
         * @property _procedureCollection
         * @type {array}
         * @default {}
         */
        this._procedureCollection = {};
        this._proceduresByAirport = {};
        this._procedureLinesByAirport = {};
        this._runwayFixesByAirport = {};
        this._procedureRunways = {};
        this._procedureFixes = new Set();
        this._approachFixes = new Set();
        this._airportIcao = '';
        this._spokenAirportName = '';

        /**
         *
         *
         * @property _referencePosition
         * @type {StaticPositionModel}
         * @default null
         */
        this._referencePosition = null;

        /**
         * additional information to draw the procedures on the screen
         *
         * @property _procedureLines
         * @type {array}
         * @default {}
         */
        this._procedureLines = {};
    }

    /**
     *
     * @for NavigationLibrary
     * @property hasSids
     * @type {boolean}
     */
    get hasSids() {
        const sidProcedureModels = _filter(this._procedureCollection, (procedure) => {
            return procedure.procedureType === PROCEDURE_TYPE.SID;
        });

        return sidProcedureModels.length > 0;
    }

    /**
     *
     * @for NavigationLibrary
     * @property hasStars
     * @type {boolean}
     */
    get hasStars() {
        const starProcedureModels = _filter(this._procedureCollection, (procedure) => {
            return procedure.procedureType === PROCEDURE_TYPE.STAR;
        });

        return starProcedureModels.length > 0;
    }

    // get sidCollection() {
    //     return _filter(this._procedureCollection, (procedure) => procedure.procedureType === PROCEDURE_TYPE.SID);
    // }
    //
    // get starCollection() {
    //     return _filter(this._procedureCollection, (procedure) => procedure.procedureType === PROCEDURE_TYPE.STAR);
    // }

    /**
     *
     * @for NavigationLibrary
     * @property realFixes
     * @type {array<FixModel>}
     */
    get realFixes() {
        return FixCollection.findRealFixes();
    }

    /**
     * Set initial instance properties
     *
     * May be run multiple times on an instance. Subsequent calls to this method
     * should happen only after a call to `.reset()`
     *
     * @for NavigationLibrary
     * @method init
     */
    init(airportJson) {
        const {
            airways, fixes, holds, sids, stars
        } = airportJson;

        this._initializeReferencePosition(airportJson);
        this._initializeFixCollection(fixes);
        this._initializeAirwayCollection(airways);
        this._initializeHoldCollection(holds);
        this._initializeProcedureCollection(sids, stars);
        const groups = airportJson.fixGroups || {};
        const procedureFixes = Object.values(this._procedureCollection).map((procedure) => procedure.getAllFixNamesInUse());
        const names = groups.procedure || _flatten(procedureFixes);
        this._procedureFixes = new Set(names.filter(Boolean).map((fix) => fix.toUpperCase()));
        this._approachFixes = new Set((groups.approach || []).map((name) => name.toUpperCase()));
        this._airportIcao = (airportJson.icao || '').toUpperCase();
        this._airportName = airportJson.name || '';
        this._spokenAirportName = airportJson.spokenAirportName || (!airportJson.isDatImport && airportJson.name);
        this._initializeSidLines();
        this._initializeStarLines();
        this._indexRunwayFixes(airportJson);
        this._showConsoleWarningForUndefinedFixes();
    }

    /**
     * Register an additional airport's navigation data into the shared sector library.
     * Uses the shared sector reference position so all fixes align on the same radar grid.
     *
     * @for NavigationLibrary
     * @method addAirport
     * @param airportJson {object}
     * @param sectorReferencePosition {StaticPositionModel|null}
     */
    addAirport(airportJson, sectorReferencePosition = null) {
        if (!airportJson) {
            return;
        }

        const {
            airways, fixes, holds, sids, stars
        } = airportJson;
        const icao = (airportJson.icao || '').toUpperCase();
        const coordRef = sectorReferencePosition || this._referencePosition || new StaticPositionModel(
            airportJson.position,
            null,
            degreesToRadians(airportJson.magnetic_north || 0)
        );

        if (!this._referencePosition) {
            this._referencePosition = coordRef;
            this._airportIcao = icao;
            this._airportName = airportJson.name || '';
            this._spokenAirportName = airportJson.spokenAirportName || (!airportJson.isDatImport && airportJson.name);
        }

        FixCollection.appendItems(fixes, coordRef);

        _forEach(airways, (fixNames, airwayName) => {
            if (!(airwayName in this._airwayCollection)) {
                this._airwayCollection[airwayName] = new AirwayModel(airwayName, fixNames, this);
            }
        });

        if (holds) {
            this._holdCollection.populateHolds(holds);
        }

        if (!this._proceduresByAirport[icao]) {
            this._proceduresByAirport[icao] = {};
        }

        const airportProcedures = [];
        _forEach(sids, (sid, sidId) => {
            const proc = new ProcedureModel(PROCEDURE_TYPE.SID, sid);
            this._proceduresByAirport[icao][sidId] = proc;
            if (!(sidId in this._procedureCollection)) {
                this._procedureCollection[sidId] = proc;
            }
            airportProcedures.push(proc);
        });
        _forEach(stars, (star, starId) => {
            const proc = new ProcedureModel(PROCEDURE_TYPE.STAR, star);
            this._proceduresByAirport[icao][starId] = proc;
            if (!(starId in this._procedureCollection)) {
                this._procedureCollection[starId] = proc;
            }
            airportProcedures.push(proc);
        });

        const groups = airportJson.fixGroups || {};
        const procedureFixes = airportProcedures.map((procedure) => procedure.getAllFixNamesInUse());
        const names = groups.procedure || _flatten(procedureFixes);
        for (const fix of names.filter(Boolean)) {
            this._procedureFixes.add(fix.toUpperCase());
        }
        for (const name of (groups.approach || [])) {
            this._approachFixes.add(name.toUpperCase());
        }

        const airportSids = airportProcedures.filter((p) => p.procedureType === PROCEDURE_TYPE.SID);
        const airportStars = airportProcedures.filter((p) => p.procedureType === PROCEDURE_TYPE.STAR);
        this._procedureLinesByAirport[icao] = {
            [PROCEDURE_TYPE.SID]: this._buildProcedureLine(airportSids),
            [PROCEDURE_TYPE.STAR]: this._buildProcedureLine(airportStars)
        };

        this._initializeSidLines();
        this._initializeStarLines();
    }

    /**
     * Get procedure lines for a specific airport ICAO, or all airports if omitted.
     *
     * @for NavigationLibrary
     * @method getProcedureLinesForAirport
     * @param procedureType {string}
     * @param airportIcao {string}
     * @return {array}
     */
    getProcedureLinesForAirport(procedureType, airportIcao) {
        const key = (airportIcao || '').toUpperCase();
        if (key && this._procedureLinesByAirport[key]) {
            return this._procedureLinesByAirport[key][procedureType] || [];
        }
        return this._procedureLines[procedureType] || [];
    }

    _indexRunwayFixes(airportJson) {
        if (!airportJson) return;
        const icao = (airportJson.icao || '').toUpperCase();
        if (!this._runwayFixesByAirport[icao]) {
            this._runwayFixesByAirport[icao] = {
                sid: new Map(),
                star: new Map(),
                approach: new Map()
            };
        }
        const bucket = this._runwayFixesByAirport[icao];
        const addFixToMap = (map, rwyName, fixName) => {
            if (!rwyName || !fixName) return;
            const rwy = String(rwyName).toUpperCase();
            const fix = String(fixName).replace('*', '').toUpperCase();
            if (!map.has(rwy)) map.set(rwy, new Set());
            map.get(rwy).add(fix);
        };
        const extractFixName = (entry) => (Array.isArray(entry) ? entry[0] : entry);

        const indexProcs = (procs, map) => {
            _forEach(procs, (proc, procId) => {
                if (!proc || !proc.rwy) return;
                const procKey = String(proc.icao || procId || '').toUpperCase();
                if (!this._procedureRunways[procKey]) this._procedureRunways[procKey] = new Set();
                _forEach(proc.rwy, (entries, rwyName) => {
                    const rwy = String(rwyName).toUpperCase();
                    this._procedureRunways[procKey].add(rwy);
                    if (Array.isArray(entries)) {
                        entries.forEach((e) => addFixToMap(map, rwy, extractFixName(e)));
                    }
                    if (Array.isArray(proc.body)) {
                        proc.body.forEach((e) => addFixToMap(map, rwy, extractFixName(e)));
                    }
                    if (proc.entryPoints) {
                        _forEach(proc.entryPoints, (epList) => {
                            if (Array.isArray(epList)) epList.forEach((e) => addFixToMap(map, rwy, extractFixName(e)));
                        });
                    }
                    if (proc.exitPoints) {
                        _forEach(proc.exitPoints, (exList) => {
                            if (Array.isArray(exList)) exList.forEach((e) => addFixToMap(map, rwy, extractFixName(e)));
                        });
                    }
                });
            });
        };

        indexProcs(airportJson.sids, bucket.sid);
        indexProcs(airportJson.stars, bucket.star);

        _forEach(airportJson.approaches, (app) => {
            if (!app || !app.runway) return;
            const rwy = String(app.runway).toUpperCase();
            const legs = [...(app.legs || []), ...(app.missed || [])];
            legs.forEach((leg) => addFixToMap(bucket.approach, rwy, extractFixName(leg)));
        });
    }

    isProcedureVisibleForActiveRunways(procId, activeRunwaysSet) {
        if (!activeRunwaysSet || activeRunwaysSet.size === 0) return true;
        const rwySet = this._procedureRunways[String(procId || '').toUpperCase()];
        if (!rwySet || rwySet.size === 0) return true;
        for (const rwy of rwySet) {
            if (activeRunwaysSet.has(rwy)) return true;
        }
        return false;
    }

    isFixVisible(name, layers, activeAirports = null) {
        const upper = String(name || '').toUpperCase();
        const procedure = this._procedureFixes.has(upper);
        const approach = this._approachFixes.has(upper);

        if (!procedure && !approach) {
            return Boolean(layers.other);
        }

        const checkRunwayMatch = (kind) => {
            if (!Array.isArray(activeAirports) || activeAirports.length === 0) {
                return true;
            }
            let hasAnyRunwayIndex = false;
            for (let i = 0; i < activeAirports.length; i += 1) {
                const apt = activeAirports[i];
                if (!apt || !apt.icao) continue;
                const bucket = this._runwayFixesByAirport[apt.icao.toUpperCase()];
                if (!bucket) continue;
                const map = bucket[kind];
                if (!map || map.size === 0) continue;
                hasAnyRunwayIndex = true;
                const activeRwys = kind === 'sid'
                    ? apt.activeDepartureRunways
                    : apt.activeArrivalRunways;
                const rwyList = activeRwys && activeRwys.size > 0
                    ? Array.from(activeRwys)
                    : (apt.getActiveRunwayNames ? apt.getActiveRunwayNames() : []);
                for (let j = 0; j < rwyList.length; j += 1) {
                    const fixSet = map.get(String(rwyList[j]).toUpperCase());
                    if (fixSet && fixSet.has(upper)) {
                        return true;
                    }
                }
            }
            return !hasAnyRunwayIndex;
        };

        if (procedure && layers.procedure) {
            if (checkRunwayMatch('sid') || checkRunwayMatch('star')) {
                return true;
            }
        }
        if (approach && layers.approach) {
            if (checkRunwayMatch('approach')) {
                return true;
            }
        }
        return false;
    }

    /**
     *
     * @for NavigationLibrary
     * @method _initializeAirwayCollection
     * @param airways {object} - airways to add to the collection.
     */
    _initializeAirwayCollection(airways) {
        _forEach(airways, (fixNames, airwayName) => {
            if (airwayName in this._airwayCollection) {
                throw new TypeError(`Expected single definition for "${airwayName}" airway, but received multiple`);
            }

            this._airwayCollection[airwayName] = new AirwayModel(airwayName, fixNames, this);
        });
    }

    /**
     *
     * @for NavigationLibrary
     * @method _initializeFixCollection
     * @param fixes {object} - fixes to add to the collection.
     */
    _initializeFixCollection(fixes) {
        FixCollection.addItems(fixes, this._referencePosition);
    }

    /**
     *
     * @for NavigationLibrary
     * @method _initializeHoldCollection
     * @param holds {object} - non-procedural holds to add to the collection.
     */
    _initializeHoldCollection(holds) {
        this._holdCollection.populateHolds(holds);
    }

    /**
     *
     * @for NavigationLibrary
     * @method _initializeProcedureCollection
     * @param sids {object} - SIDs to add to the collection
     * @param stars {object} - STARs to add to the collection
     */
    _initializeProcedureCollection(sids, stars) {
        _forEach(sids, (sid, sidId) => {
            if (sidId in this._procedureCollection) {
                throw new TypeError(`Expected single definition for '${sidId}' procedure, but received multiple`);
            }

            this._procedureCollection[sidId] = new ProcedureModel(PROCEDURE_TYPE.SID, sid);
        });

        _forEach(stars, (star, starId) => {
            if (starId in this._procedureCollection) {
                throw new TypeError(`Expected single definition for '${starId}' procedure, but received multiple`);
            }

            this._procedureCollection[starId] = new ProcedureModel(PROCEDURE_TYPE.STAR, star);
        });
    }

    /**
     *
     * @for NavigationLibrary
     * @method _initializeReferencePosition
     * @param airportJson {object}
     */
    _initializeReferencePosition(airportJson) {
        this._referencePosition = new StaticPositionModel(
            airportJson.position,
            null,
            degreesToRadians(airportJson.magnetic_north)
        );
    }

    /**
     * Generate lines for SIDs and add them to the procedure lines
     *
     * @for NavigationLibrary
     * @method _initializeSidLines
     */
    _initializeSidLines() {
        const sids = this.getProceduresByType(PROCEDURE_TYPE.SID);
        this._procedureLines[PROCEDURE_TYPE.SID] = this._buildProcedureLine(sids);
    }

    /**
     * Generate lines for STARs and add them to the procedure lines
     *
     * @for NavigationLibrary
     * @method _initializeStarLines
     */
    _initializeStarLines() {
        const stars = this.getProceduresByType(PROCEDURE_TYPE.STAR);
        this._procedureLines[PROCEDURE_TYPE.STAR] = this._buildProcedureLine(stars);
    }

    /**
     * Generate lines for prodecures and return the resulting lines.
     *
     * @for NavigationLibrary
     * @method _buildProcedureLine
     * @param procedures {array<ProcedureModel>}
     * @return {array<object>}
     */
    _buildProcedureLine(procedures) {
        const procedureLines = [];

        // TODO: simplify/rector these nested loops.
        for (let i = 0; i < procedures.length; i++) {
            const procedure = procedures[i];
            const lines = [];
            const exits = [];
            let firstFixName = null;
            let mostRecentFixName = '';

            for (let j = 0; j < procedure.draw.length; j++) {
                const fixList = procedure.draw[j];
                const positions = [];

                for (let k = 0; k < fixList.length; k++) {
                    const fixName = fixList[k];
                    mostRecentFixName = fixName;

                    if (fixName.indexOf('*') !== INVALID_INDEX) {
                        mostRecentFixName = fixName.replace('*', '');
                        exits.push(mostRecentFixName);
                    }

                    const fixPosition = this.getFixRelativePosition(mostRecentFixName);

                    if (!fixPosition) {
                        console.warn(`Unable to draw line to '${fixName}' because its position is not defined!`);
                        continue;
                    }

                    if (firstFixName === null) {
                        firstFixName = mostRecentFixName;
                    }

                    positions.push(fixPosition);
                }

                if (positions.length > 1) {
                    lines.push(positions);
                }
            }

            procedureLines.push({
                identifier: procedure.icao,
                lines: lines,
                firstFixName: firstFixName,
                lastFixName: mostRecentFixName,
                exits: exits
            });
        }

        return procedureLines;
    }

    /**
     * Tear down the instance
     *
     * @for NavigationLibrary
     * @method reset
     */
    reset() {
        FixCollection.removeItems();
        this._holdCollection.reset();

        this._airwayCollection = {};
        this._procedureCollection = {};
        this._proceduresByAirport = {};
        this._procedureLinesByAirport = {};
        this._runwayFixesByAirport = {};
        this._procedureRunways = {};
        this._procedureFixes = new Set();
        this._approachFixes = new Set();
        this._airportIcao = '';
        this._spokenAirportName = '';
        this._referencePosition = null;
        this._procedureLines = {};
    }

    // /**
    //  * Given a `procedureRouteSegment`, find and assemble a list
    //  * of `WaypointModel` objects to be used with a `LegModel`
    //  * in the Fms.
    //  *
    //  * @for NavigationLibrary
    //  * @method buildWaypointModelsForProcedure
    //  * @param procedureRouteSegment {string}  of the shape `ENTRY.PROCEDURE_NAME.EXIT`
    //  * @param runway {string}                 assigned runway
    //  * @param flightPhase {string}            current phase of flight
    //  * @return {array<WaypointModel>}
    //  */
    // buildWaypointModelsForProcedure(procedureRouteSegment, runway, flightPhase) {
    //     const routeModel = new RouteModel(procedureRouteSegment);
    //     let standardRouteWaypointModelList;
    //
    //     if (this.isGroundedFlightPhase(flightPhase)) {
    //         standardRouteWaypointModelList = this.sidCollection.generateFmsWaypointModelsForRoute(
    //             routeModel.procedure,
    //             runway,
    //             routeModel.exit
    //         );
    //     } else {
    //         standardRouteWaypointModelList = this.starCollection.generateFmsWaypointModelsForRoute(
    //             routeModel.procedure,
    //             routeModel.entry,
    //             runway
    //         );
    //     }
    //
    //     return standardRouteWaypointModelList;
    // }
    //
    // /**
    //  * Find the `StandardRouteWaypointModel` objects for a given route.
    //  *
    //  * @for NavigationLibrary
    //  * @method findWaypointModelsForSid
    //  * @param id {string}
    //  * @param runway {string}
    //  * @param exit {string}
    //  * @return {array<StandardWaypointModel>}
    //  */
    // findWaypointModelsForSid(id, runway, exit) {
    //     return this.sidCollection.findRouteWaypointsForRouteByEntryAndExit(id, runway, exit);
    // }
    //
    // /**
    //  * Find the `StandardRouteWaypointModel` objects for a given route.
    //  *
    //  * @for NavigationLibrary
    //  * @method findWaypointModelsForStar
    //  * @param id {string}
    //  * @param entry {string}
    //  * @param runway {string}
    //  * @param isPreSpawn {boolean} flag used to determine if distances between waypoints should be calculated
    //  * @return {array<StandardWaypointModel>}
    //  */
    // findWaypointModelsForStar(id, entry, runway, isPreSpawn = false) {
    //     return this.starCollection.findRouteWaypointsForRouteByEntryAndExit(id, entry, runway, isPreSpawn);
    // }
    //
    // /**
    //  * Finds the collectionName a given `procedureId` belongs to.
    //  *
    //  * This is useful when trying to find a particular route without
    //  * knowing, first, what collection it may be a part of. Like when
    //  * validating a user entered route.
    //  *
    //  * @for NavigationLibrary
    //  * @method findCollectionNameForProcedureId
    //  * @param procedureId {string}
    //  * @return collectionName {string}
    //  */
    // findCollectionNameForProcedureId(procedureId) {
    //     let collectionName = '';
    //
    //     if (this.sidCollection.hasRoute(procedureId)) {
    //         collectionName = 'sidCollection';
    //     } else if (this.starCollection.hasRoute(procedureId)) {
    //         collectionName = 'starCollection';
    //     }
    //
    //     return collectionName;
    // }

    /**
     * Facade for `HoldCollection.findHoldParametersByFix`
     *
     * @for NavigationLibrary
     * @method findHoldParametersByFix
     * @param fixName {string}
     * @return {object|null}
     */
    findHoldParametersByFix(fixName) {
        return this._holdCollection.findHoldParametersByFix(fixName);
    }

    /**
     * Facade Method
     *
     * @for NavigationLibrary
     * @method findFixByName
     * @param fixName {string}
     * @return {FixModel|undefined}
     */
    findFixByName(fixName) {
        return FixCollection.findFixByName(fixName);
    }

    /**
     * Return the corresponding AirwayModel with the specified identifier
     *
     * @for NavigationLibrary
     * @method getAirway
     * @return {AirwayModel}
     */
    getAirway(airwayId) {
        if (!this.hasAirway(airwayId)) {
            return null;
        }

        return this._airwayCollection[airwayId];
    }

    /**
     * Return the corresponding ProcedureModel with the specified identifier
     *
     * @for NavigationLibrary
     * @method getProcedure
     * @param procedureId {string}
     * @return {ProcedureModel}
     */
    getProcedure(procedureId) {
        if (!this.hasProcedure(procedureId)) {
            return null;
        }

        return this._procedureCollection[procedureId];
    }

    /**
    * Return a list of ProcedureModel with the specified procedure type
    *
    * @for NavigationLibrary
    * @method getProceduresByType
    * @param procedureType {string}
    * @return {array<ProcedureModel>}
    */
    getProceduresByType(procedureType) {
        return _filter(this._procedureCollection, (procedureModel) => {
            return !_isEmpty(procedureModel) && procedureModel.procedureType === procedureType;
        });
    }

    /**
     * Facade Method
     *
     * @for NavigationLibrary
     * @method getFixRelativePosition
     * @param fixName {string}
     * @return {array<number>}
     */
    getFixRelativePosition(fixName) {
        return FixCollection.getFixRelativePosition(fixName);
    }

    /**
     * Facade Method
     *
     * @for NavigationLibrary
     * @method getFixSpokenName
     * @param fixName {string}
     * @return {string}
     */
    getFixSpokenName(fixName, approachEntry = false) {
        const id = fixName.toUpperCase();

        if (/^[A-Z]$/.test(id)) return radio_spellOut(id);

        // Australian coded waypoints encode the airport prefix in positions 1-2
        // and a phonetic suffix in positions 3-5 (eg HB2EF, ML2EA, SY3WF).
        const isAustralian = /^Y/i.test(this._airportIcao || '');
        const isCodedWaypoint = /^[A-Z]{2}\d[A-Z0-9]{2}$/.test(id);

        if (isAustralian && isCodedWaypoint) {
            const airport = this._spokenAirportName ||
                AUSTRALIAN_AIRPORT_SPOKEN_NAMES[this._airportIcao] ||
                String(this._airportName || '').split(/[\s/]/)[0] ||
                radio_spellOut(id.slice(0, 2));

            return `${airport} ${radio_spellOut(id.slice(2))}`;
        }

        // `approachEntry` is retained for callers that already know a fix is
        // part of an approach. Coded waypoints above do not need it.
        if (approachEntry && this._approachFixes.has(id)) {
            return FixCollection.getFixSpokenName(fixName);
        }

        return FixCollection.getFixSpokenName(fixName);
    }

    /**
     *
     *
     * @for NavigationLibrary
     * @method getProcedureLines
     * @param procedureId {string}
     * @return {array}
     */
    getProcedureLines(procedureId) {
        return this._procedureLines[procedureId];
    }

    /**
     * Return whether the specified airway identifier is listed in the #_airwayCollection
     *
     * @for NavigationLibrary
     * @method hasAirway
     * @param airwayId {string}
     * @return {boolean}
     */
    hasAirway(airwayId) {
        return airwayId in this._airwayCollection;
    }

    /**
    * Provides a way to check the `FixCollection` for the existence
    * of a specific `fixName`.
    *
    * @for NavigationLibrary
    * @method hasFixName
    * @param fixName {string}
    * @return {boolean}
    */
    hasFixName(fixName) {
        const fixOrNull = this.findFixByName(fixName);

        return !_isNil(fixOrNull);
    }

    /**
    * Provides a way to check for the existence
    * of a specific `procedureId`.
    *
    * @for NavigationLibrary
    * @method hasProcedure
    * @param procedureId {string}
    * @return {boolean}
    */
    hasProcedure(procedureId) {
        return procedureId in this._procedureCollection;
    }

    /**
     * Check all fixes used in procedures, and gather a list of any fixes that are
     * not defined in the `fixes` section of the airport file, then sort and print
     * that list to the console.
     *
     * @for NavigationLibrary
     * @method _showConsoleWarningForUndefinedFixes
     */
    _showConsoleWarningForUndefinedFixes() {
        const allFixNames = this._getAllFixNamesInUse();
        const missingFixes = allFixNames.filter((fix) => !FixCollection.findFixByName(fix));

        if (missingFixes.length < 1) {
            return;
        }

        console.warn(`The following fixes have yet to be defined in the "fixes" section: \n${missingFixes}`);
    }

    /**
     * Gathers a unique, sorted list of all fixes used in all known procedures
     *
     * @for NavigationLibrary
     * @method _getAllFixNamesInUse
     * @return {array<string>} ['fixxa', 'fixxb', 'fixxc', ...]
     * @private
     */
    _getAllFixNamesInUse() {
        const airwayFixes = _map(this._airwayCollection, (airwayModel) => airwayModel.fixNameCollection);
        const fixGroups = _map(this._procedureCollection, (procedureModel) => procedureModel.getAllFixNamesInUse());
        const uniqueFixNames = _without(_uniq(_flatten([...airwayFixes, ...fixGroups])), undefined);

        return uniqueFixNames.sort();
    }
}

export default new NavigationLibrary();
