import { createGroundError, GROUND_ERROR } from './constants/groundConstants';

const CALLSIGN_PATTERN = /^[A-Z0-9-]{2,12}$/;
const AIRCRAFT_TYPE_PATTERN = /^[A-Z0-9-]{1,10}$/;
const BAY_PATTERN = /^[A-Z0-9-]+$/;
const ICAO_PATTERN = /^[A-Z]{3,4}$/;

/**
 * @function normaliseToken
 * @param {*} value
 * @returns {string}
 */
function normaliseToken(value) {
    return String(value == null ? '' : value).trim().toUpperCase();
}

/**
 * @class GroundCommandParser
 * Ground-specific command parser isolated from approach.
 *
 * Supported commands:
 * - SPAWN [CALLSIGN] [AIRCRAFT_TYPE] [BAY] [optional DESTINATION]
 * - BAYS
 * - DESPAWN [CALLSIGN]
 * - CLEARTRAFFIC
 * - HELP
 *
 * Parsing is pure: the parser never receives or mutates session state.
 */
export default class GroundCommandParser {
    constructor(rawCommand = '') {
        this.rawCommand = String(rawCommand == null ? '' : rawCommand).trim();
        this.segments = this.rawCommand.split(/\s+/).filter(Boolean);
        this.command = this.segments.length > 0 ? normaliseToken(this.segments[0]) : '';
        this.args = this.segments.slice(1);
    }

    parse() {
        if (!this.command) {
            throw createGroundError(GROUND_ERROR.INVALID_REQUEST, 'Empty ground command');
        }

        switch (this.command) {
            case 'SPAWN':
                return this._parseSpawn(this.args);
            case 'BAYS':
                return this._parseNoArgs('BAYS');
            case 'DESPAWN':
                return this._parseDespawn(this.args);
            case 'CLEARTRAFFIC':
                return this._parseNoArgs('CLEARTRAFFIC');
            case 'HELP':
                return this._parseNoArgs('HELP');
            default:
                throw createGroundError(
                    GROUND_ERROR.INVALID_REQUEST,
                    `Unknown ground command: ${this.command}`
                );
        }
    }

    /**
     * Validate a pre-parsed command without trusting its contents. This keeps
     * `GroundTrafficSession.execute()` safe for callers that already parsed a
     * command but still prevents invariant bypass.
     *
     * @param {object} parsedCommand
     * @returns {object}
     */
    parseObject(parsedCommand = {}) {
        const command = normaliseToken(parsedCommand && parsedCommand.command);
        const args = parsedCommand && parsedCommand.args && typeof parsedCommand.args === 'object' ?
            parsedCommand.args :
            {};

        switch (command) {
            case 'SPAWN':
                return this._parseSpawn([
                    args.callsign,
                    args.aircraftType,
                    args.bay,
                    args.destination
                ].filter((value) => value != null && String(value).trim() !== ''));
            case 'DESPAWN':
                return this._parseDespawn([args.callsign]);
            case 'BAYS':
            case 'CLEARTRAFFIC':
            case 'HELP':
                if (Object.keys(args).length > 0) {
                    throw createGroundError(
                        GROUND_ERROR.INVALID_REQUEST,
                        `${command} command takes no arguments`
                    );
                }

                return { command, args: [] };
            default:
                throw createGroundError(
                    GROUND_ERROR.INVALID_REQUEST,
                    `Unknown ground command: ${command || 'UNKNOWN'}`
                );
        }
    }

    /**
     * @private
     * @param {string} command
     * @returns {object}
     */
    _parseNoArgs(command) {
        if (this.args.length > 0) {
            throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `${command} command takes no arguments`);
        }

        return { command, args: [] };
    }

    /**
     * @private
     * @param {Array<*>} args
     * @returns {object}
     */
    _parseSpawn(args) {
        if (args.length < 3 || args.length > 4) {
            throw createGroundError(
                GROUND_ERROR.INVALID_REQUEST,
                'Usage: SPAWN [CALLSIGN] [AIRCRAFT_TYPE] [BAY] [optional DESTINATION]'
            );
        }

        const callsign = normaliseToken(args[0]);
        const aircraftType = normaliseToken(args[1]);
        const bay = normaliseToken(args[2]);
        const destination = args.length === 4 ? normaliseToken(args[3]) : null;

        if (!CALLSIGN_PATTERN.test(callsign)) {
            throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Invalid callsign format: ${callsign || 'EMPTY'}`);
        }
        if (!AIRCRAFT_TYPE_PATTERN.test(aircraftType)) {
            throw createGroundError(
                GROUND_ERROR.INVALID_REQUEST,
                `Invalid aircraft type format: ${aircraftType || 'EMPTY'}`
            );
        }
        if (!BAY_PATTERN.test(bay)) {
            throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Invalid parking bay format: ${bay || 'EMPTY'}`);
        }
        if (destination && !ICAO_PATTERN.test(destination)) {
            throw createGroundError(
                GROUND_ERROR.INVALID_REQUEST,
                `Invalid destination ICAO format: ${destination}`
            );
        }

        return {
            command: 'SPAWN',
            args: {
                callsign,
                aircraftType,
                bay,
                destination
            }
        };
    }

    /**
     * @private
     * @param {Array<*>} args
     * @returns {object}
     */
    _parseDespawn(args) {
        if (args.length !== 1) {
            throw createGroundError(GROUND_ERROR.INVALID_REQUEST, 'Usage: DESPAWN [CALLSIGN]');
        }

        const callsign = normaliseToken(args[0]);
        if (!CALLSIGN_PATTERN.test(callsign)) {
            throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Invalid callsign format: ${callsign || 'EMPTY'}`);
        }

        return {
            command: 'DESPAWN',
            args: { callsign }
        };
    }
}
