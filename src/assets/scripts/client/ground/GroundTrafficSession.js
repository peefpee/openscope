import GroundAirportModel from './models/GroundAirportModel';
import GroundCommandParser from './GroundCommandParser';
import GroundAircraftModel from './GroundAircraftModel';
import { GROUND_FEATURE_TYPE, GROUND_ERROR } from './constants/groundConstants';

const HELP_TEXT = [
    'Stage 1 debug commands; no traffic is generated automatically.',
    'Ground commands:',
    '  SPAWN [CALLSIGN] [AIRCRAFT_TYPE] [BAY] [optional DESTINATION]',
    '  BAYS - list parking bays and occupancy',
    '  DESPAWN [CALLSIGN] - remove a ground aircraft and release its bay',
    '  CLEARTRAFFIC - remove all ground aircraft and release all bays',
    '  HELP - show this list'
].join('\n');

/**
 * @function normaliseCode
 * @param {*} value
 * @returns {string|null}
 */
function normaliseCode(value) {
    if (value == null || String(value).trim() === '') return null;

    return String(value).trim().toUpperCase();
}

/**
 * @function parseHeading
 * Extract a heading from OSM-style tags. Missing or invalid values default to
 * zero so spawning remains deterministic.
 *
 * @param {*} value
 * @returns {number}
 */
function parseHeading(value) {
    if (value == null) return 0;
    const match = String(value).match(/-?\d+(?:\.\d+)?/);
    if (!match) return 0;

    const heading = Number(match[0]);
    if (!Number.isFinite(heading)) return 0;

    return ((heading % 360) + 360) % 360;
}

/**
 * @function response
 * @param {boolean} success
 * @param {string} message
 * @param {object} data
 * @returns {object}
 */
function response(success, message, data = {}) {
    return { success, message, data };
}

/**
 * @function failure
 * @param {string} message
 * @param {string} code
 * @param {object} data
 * @returns {object}
 */
function failure(message, code = GROUND_ERROR.INVALID_REQUEST, data = {}) {
    return response(false, message, { code, ...data });
}

/**
 * @class GroundAircraftCollection
 * Ground-only aircraft collection. Kept intentionally small and independent
 * from approach aircraft collections.
 */
export class GroundAircraftCollection {
    constructor() {
        this._items = [];
    }

    get aircraft() {
        return this._items;
    }

    get list() {
        return this._items;
    }

    add(aircraft) {
        if (!(aircraft instanceof GroundAircraftModel)) {
            throw new TypeError('GroundAircraftCollection accepts GroundAircraftModel instances only');
        }
        if (this.hasCallsign(aircraft.callsign)) {
            throw new Error(`Ground aircraft callsign ${aircraft.callsign} is already in use.`);
        }

        this._items.push(aircraft);

        return aircraft;
    }

    findByCallsign(callsign) {
        const key = normaliseCode(callsign);
        if (!key) return null;

        return this._items.find((aircraft) => aircraft.callsign === key) || null;
    }

    hasCallsign(callsign) {
        return Boolean(this.findByCallsign(callsign));
    }

    removeByCallsign(callsign) {
        const key = normaliseCode(callsign);
        const index = this._items.findIndex((aircraft) => aircraft.callsign === key);
        if (index === -1) return null;

        return this._items.splice(index, 1)[0];
    }

    clear() {
        const removed = this._items.slice();
        this._items = [];

        return removed;
    }
}

/**
 * @class GroundTrafficSession
 * Single source of truth for ground traffic, parking bays, radar targets and
 * strips. All mutations happen through command execution so invalid commands
 * cannot partially change state.
 */
export class GroundTrafficSession {
    constructor(options = {}) {
        const groundAirport = options.groundAirport ||
            (options.airport && options.airport.groundAirport) ||
            (options.airport && options.airport.data ?
                new GroundAirportModel(options.airport.data, options) :
                null) ||
            (options.dataset ? new GroundAirportModel(options.dataset, options) : null);

        if (!groundAirport) {
            throw new TypeError('GroundTrafficSession requires a groundAirport, dataset, or airport');
        }

        this.groundAirport = groundAirport;
        this.departureIcao = normaliseCode(options.departureIcao || groundAirport.icao) || 'UNKNOWN';
        this.assignedRunway = normaliseCode(options.assignedRunway) || null;
        this.onChange = typeof options.onChange === 'function' ? options.onChange : null;
        this.aircraft = new GroundAircraftCollection();
        this.radarTargets = new Map();
        this.strips = new Map();
        this._bays = new Map();
        this._bayAliases = new Map();
        this._nextAircraftNumber = 1;

        this._buildBayCatalog();
        this._syncViews();
    }

    /** Backwards-friendly alias. */
    runCommand(command) {
        return this.execute(command);
    }

    /**
     * Parse and execute one ground command against this session.
     * Parse and validation errors are returned as descriptive failure
     * responses and never mutate session state.
     *
     * @param {string|object} command raw command string or pre-parsed command
     * @returns {{success: boolean, message: string, data: object}}
     */
    execute(command) {
        let parsed;
        try {
            parsed = typeof command === 'string' || command == null ?
                new GroundCommandParser(command).parse() :
                new GroundCommandParser().parseObject(command);
        } catch (error) {
            return failure(
                error.message || `Invalid ground command: ${command}`,
                error.code || GROUND_ERROR.INVALID_REQUEST
            );
        }

        try {
            switch (parsed.command) {
                case 'SPAWN':
                    return this._spawn(parsed.args);
                case 'BAYS':
                    return this._listBays();
                case 'DESPAWN':
                    return this._despawn(parsed.args);
                case 'CLEARTRAFFIC':
                    return this._clearTraffic();
                case 'HELP':
                    return response(true, HELP_TEXT, {
                        commands: ['SPAWN', 'BAYS', 'DESPAWN', 'CLEARTRAFFIC', 'HELP']
                    });
                default:
                    return failure(`Unknown ground command: ${parsed.command}`, GROUND_ERROR.INVALID_REQUEST);
            }
        } catch (error) {
            return failure(
                error.message || 'Ground command failed',
                error.code || GROUND_ERROR.INVALID_REQUEST
            );
        }
    }

    /**
     * @returns {Array<object>}
     */
    listBays() {
        return [...this._bays.values()]
            .sort((first, second) => first.identifier.localeCompare(second.identifier))
            .map((bay) => ({
                identifier: bay.identifier,
                latitude: bay.latitude,
                longitude: bay.longitude,
                x: bay.x,
                y: bay.y,
                heading: bay.heading,
                occupiedBy: bay.occupiedBy,
                occupied: Boolean(bay.occupiedBy)
            }));
    }

    /**
     * @returns {Array<GroundAircraftModel>}
     */
    getAircraft() {
        return this.aircraft.list.slice();
    }

    /**
     * @returns {Array<object>}
     */
    getRadarTargets() {
        return [...this.radarTargets.values()];
    }

    /**
     * @returns {Array<object>}
     */
    getStrips() {
        return [...this.strips.values()];
    }

    /**
     * @private
     * Build case-insensitive bay lookup from normalized ground features.
     */
    _buildBayCatalog() {
        this._getParkingFeatures().forEach((feature) => {
            const properties = feature.properties || {};
            const tags = feature.tags || {};
            const identifier = normaliseCode(properties.ref || properties.name || feature.name || feature.id);
            if (!identifier) return;

            const position = feature.localCenter || feature.positionModel || { x: 0, y: 0 };
            const [latitude = 0, longitude = 0] = feature.center || [];
            const bay = {
                identifier,
                featureId: feature.id || null,
                latitude: Number(latitude),
                longitude: Number(longitude),
                x: Number(position.x || 0),
                y: Number(position.y || 0),
                heading: parseHeading(
                    properties.headingTrue != null ? properties.headingTrue :
                        (properties.heading || properties.direction || properties.orientation ||
                        tags.heading || tags.direction || tags.orientation)
                ),
                occupiedBy: normaliseCode(properties.occupiedBy || tags.occupiedBy || null)
            };

            this._bays.set(identifier, bay);
            this._registerBayAlias(identifier, identifier);
            [properties.ref, properties.name, feature.name, feature.id].forEach((alias) => {
                this._registerBayAlias(alias, identifier);
            });
        });
    }

    /**
     * @private
     * @returns {Array<object>}
     */
    _getParkingFeatures() {
        if (typeof this.groundAirport.getFeaturesByType === 'function') {
            return this.groundAirport.getFeaturesByType(GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION);
        }
        if (Array.isArray(this.groundAirport.aircraftParkingPositions)) {
            return this.groundAirport.aircraftParkingPositions;
        }

        return [];
    }

    /**
     * @private
     * @param {*} alias
     * @param {string} identifier
     */
    _registerBayAlias(alias, identifier) {
        const key = normaliseCode(alias);
        if (!key || this._bayAliases.has(key)) return;
        this._bayAliases.set(key, identifier);
    }

    /**
     * @private
     * @param {string} identifier
     * @returns {object|null}
     */
    _findBay(identifier) {
        const key = this._bayAliases.get(normaliseCode(identifier));

        return key ? this._bays.get(key) : null;
    }

    /**
     * @private
     */
    _listBays() {
        const bays = this.listBays();
        if (bays.length === 0) {
            return response(true, 'No parking bays are available for this airport.', { bays });
        }

        const lines = bays.map((bay) => {
            const occupancy = bay.occupiedBy ? `occupied by ${bay.occupiedBy}` : 'available';

            return `  ${bay.identifier} (${occupancy})`;
        });

        return response(true, `Parking bays:\n${lines.join('\n')}`, { bays });
    }

    /**
     * @private
     * @param {object} args
     */
    _spawn(args) {
        const callsign = normaliseCode(args.callsign);
        const aircraftType = normaliseCode(args.aircraftType);
        const bayIdentifier = normaliseCode(args.bay);
        const destinationIcao = normaliseCode(args.destination);

        if (!callsign) {
            return failure('Cannot spawn aircraft: a callsign is required.');
        }
        if (!aircraftType) {
            return failure(`Cannot spawn ${callsign}: an aircraft type is required.`);
        }
        if (this.aircraft.hasCallsign(callsign)) {
            return failure(`Cannot spawn ${callsign}: callsign is already in use.`);
        }

        const bay = this._findBay(bayIdentifier);
        if (!bay) {
            return failure(
                `Cannot spawn ${callsign}: bay ${bayIdentifier || 'UNKNOWN'} does not exist. Use BAYS to list parking bays.`
            );
        }
        if (bay.occupiedBy) {
            return failure(`Cannot spawn ${callsign}: bay ${bay.identifier} is occupied by ${bay.occupiedBy}.`);
        }

        const aircraftNumber = this._nextAircraftNumber;
        this._nextAircraftNumber += 1;
        const aircraft = new GroundAircraftModel({
            id: `ground_ac_${aircraftNumber}`,
            callsign,
            aircraftType,
            departureIcao: this.departureIcao,
            destinationIcao,
            latitude: bay.latitude,
            longitude: bay.longitude,
            localRadarCoordinates: { x: bay.x, y: bay.y },
            heading: bay.heading,
            parkingBayIdentifier: bay.identifier,
            assignedRunway: this.assignedRunway
        });

        // All validation is complete; mutation starts here.
        this.aircraft.add(aircraft);
        bay.occupiedBy = callsign;
        this._syncViews();

        const destinationText = destinationIcao || 'TBD';

        return response(
            true,
            `Spawned ${callsign} (${aircraftType}) at bay ${bay.identifier} bound for ${destinationText}.`,
            { aircraft }
        );
    }

    /**
     * @private
     * @param {object} args
     */
    _despawn(args) {
        const callsign = normaliseCode(args.callsign);
        const aircraft = callsign ? this.aircraft.findByCallsign(callsign) : null;

        if (!aircraft) {
            return failure(`Cannot despawn ${callsign || 'UNKNOWN'}: no ground aircraft with that callsign.`);
        }

        this.aircraft.removeByCallsign(callsign);
        const bay = this._findBay(aircraft.parkingBayIdentifier);
        if (bay && bay.occupiedBy === callsign) bay.occupiedBy = null;
        this._syncViews();

        return response(
            true,
            `Despawned ${callsign}; bay ${aircraft.parkingBayIdentifier || 'UNKNOWN'} is available.`,
            { aircraft }
        );
    }

    /**
     * @private
     */
    _clearTraffic() {
        const removed = this.aircraft.clear();
        this._bays.forEach((bay) => { bay.occupiedBy = null; });
        this._syncViews();

        return response(
            true,
            `Cleared ${removed.length} ground aircraft. All bays are available.`,
            { aircraft: removed }
        );
    }

    /**
     * Rebuild radar target and strip views from the authoritative aircraft collection.
     *
     * @private
     */
    _syncViews() {
        this.radarTargets = new Map();
        this.strips = new Map();

        this.aircraft.list.forEach((aircraft) => {
            this.radarTargets.set(aircraft.callsign, {
                id: aircraft.id,
                callsign: aircraft.callsign,
                aircraftType: aircraft.aircraftType,
                latitude: aircraft.latitude,
                longitude: aircraft.longitude,
                localRadarCoordinates: { ...aircraft.localRadarCoordinates },
                heading: aircraft.heading,
                groundSpeed: aircraft.groundSpeed,
                operationalState: aircraft.groundOperationalState,
                bay: aircraft.parkingBayIdentifier
            });

            this.strips.set(aircraft.callsign, {
                id: aircraft.id,
                callsign: aircraft.callsign,
                aircraftType: aircraft.aircraftType,
                departureIcao: aircraft.departureIcao,
                destinationIcao: aircraft.destinationIcao,
                assignedRunway: aircraft.assignedRunway,
                parkingBayIdentifier: aircraft.parkingBayIdentifier,
                bay: aircraft.parkingBayIdentifier,
                stripQueue: aircraft.stripQueue,
                flightRules: aircraft.flightRules,
                clearanceStatus: aircraft.clearanceStatus,
                assignedSid: aircraft.assignedSid,
                clearedFlightLevel: aircraft.clearedFlightLevel,
                taxiInstruction: aircraft.taxiInstruction,
                holdingPoint: aircraft.holdingPoint,
                operationalState: aircraft.groundOperationalState
            });
        });

        if (this.onChange) {
            this.onChange({
                aircraft: this.getAircraft(),
                radarTargets: this.getRadarTargets(),
                strips: this.getStrips(),
                bays: this.listBays()
            });
        }
    }

    /**
     * Update dynamic state for one aircraft and refresh views. Identity fields
     * are immutable so bay ownership and callsign uniqueness stay consistent.
     *
     * @param {string} callsign
     * @param {object} updates
     * @returns {object}
     */
    updateAircraft(callsign, updates = {}) {
        const key = normaliseCode(callsign);
        const aircraft = key ? this.aircraft.findByCallsign(key) : null;

        if (!aircraft) {
            return failure(`Cannot update ${key || 'UNKNOWN'}: no ground aircraft with that callsign.`);
        }

        const immutableKeys = ['callsign', 'aircraftType', 'parkingBayIdentifier', 'bay', 'type'];
        const attemptedImmutableUpdate = immutableKeys.find((field) => updates[field] != null);
        if (attemptedImmutableUpdate) {
            return failure(`Cannot update ${key}: ${attemptedImmutableUpdate} is immutable for ground aircraft.`);
        }

        aircraft.update(updates);
        this._syncViews();

        return response(true, `Updated ${aircraft.callsign}.`, { aircraft });
    }
}

/** Alias matching the requested GroundSession terminology. */
export const GroundSession = GroundTrafficSession;
export const GroundSessionController = GroundTrafficSession;

export default GroundTrafficSession;
