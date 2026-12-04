import { createGroundError, GROUND_ERROR } from './constants/groundConstants';

const CALLSIGN_PATTERN = /^[A-Z0-9-]{2,12}$/;
const AIRCRAFT_TYPE_PATTERN = /^[A-Z0-9-]{1,10}$/;
const BAY_PATTERN = /^[A-Z0-9-]+$/;
const ICAO_PATTERN = /^[A-Z]{3,4}$/;
const RUNWAY_PATTERN = /^\d{1,2}[LCRW]?$/;

const SESSION_COMMANDS = new Set([
    'SPAWN',
    'BAYS',
    'BAYINFO',
    'SETBAY',
    'RESETBAY',
    'REQCROSS',
    'CANCELREQ',
    'REQRELEASE',
    'RETURNRWY',
    'APPROVECROSS',
    'DENYCROSS',
    'STANDBYCROSS',
    'APPROVERELEASE',
    'DENYRELEASE',
    'REQRWYRETURN',
    'COORD',
    'RWYSTATUS',
    'DESPAWN',
    'CLEARTRAFFIC',
    'HELP',
    'ARRIVE',
    'SPEED',
    'CLOSE',
    'OPEN',
    'WAKESTATUS',
    'SETACTIVE',
    'ATIS',
    'SETATIS',
    'STATS'
]);

const CARDINAL_HEADINGS = Object.freeze({
    N: 0,
    NORTH: 0,
    NE: 45,
    E: 90,
    EAST: 90,
    SE: 135,
    S: 180,
    SOUTH: 180,
    SW: 225,
    W: 270,
    WEST: 270,
    NW: 315
});

const CALLSIGN_ACTION_ALIASES = Object.freeze({
    START: 'STARTUP',
    STARTUP: 'STARTUP',
    STARTDENIED: 'STARTDENIED',
    PUSH: 'PUSHBACK',
    PUSHBACK: 'PUSHBACK',
    PUSHSTART: 'PUSHSTART',
    TAXI: 'TAXI',
    HOLD: 'HOLD_POSITION',
    HOLDPOSITION: 'HOLD_POSITION',
    STOP: 'HOLD_POSITION',
    CONTINUE: 'RESUME',
    RESUME: 'RESUME',
    HS: 'HOLD_SHORT',
    CROSS: 'CROSS_RUNWAY',
    GIVEWAY: 'GIVEWAY',
    FOLLOW: 'FOLLOW',
    LUW: 'LINE_UP',
    LINEUP: 'LINE_UP',
    LINEUPANDWAIT: 'LINE_UP',
    TO: 'TAKEOFF',
    TAKEOFF: 'TAKEOFF',
    CLEAREDFORTAKEOFF: 'TAKEOFF',
    CANCELTO: 'CANCEL_TAKEOFF',
    ABORT: 'REJECT_TAKEOFF',
    LAND: 'LAND',
    CLEAREDTOLAND: 'LAND',
    GA: 'GO_AROUND',
    GOAROUND: 'GO_AROUND',
    VACATE: 'VACATE',
    BAY: 'REASSIGN_BAY',
    CONTACT: 'CONTACT',
    BACKTRACK: 'BACKTRACK',
    EXPECT: 'EXPECT_RUNWAY',
    EXPEDITE: 'EXPEDITE',
    CLR: 'CLEARANCE_DELIVERY',
    CLEARANCE: 'CLEARANCE_DELIVERY'
});

function normaliseToken(value) {
    return String(value == null ? '' : value).trim().toUpperCase();
}

function parseFacing(tokens) {
    if (!tokens.length) return null;
    if (tokens[0] === 'FACE' && tokens[1]) {
        const dir = tokens[1];
        if (CARDINAL_HEADINGS[dir] != null) return CARDINAL_HEADINGS[dir];
        const deg = Number(dir);
        if (Number.isFinite(deg)) return ((deg % 360) + 360) % 360;
        throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Invalid pushback facing: ${dir}`);
    }
    throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Unexpected pushback argument: ${tokens.join(' ')}`);
}

/**
 * @class GroundCommandParser
 * Ground and Tower command parser isolated from approach simulation.
 * Supports both Stage 1 debug commands and Stage 2 callsign-first ATC clearances.
 */
export default class GroundCommandParser {
    constructor(rawCommand = '', options = {}) {
        this.rawCommand = String(rawCommand == null ? '' : rawCommand).trim();
        this.defaultCallsign = options.defaultCallsign ? normaliseToken(options.defaultCallsign) : null;
        this.segments = this.rawCommand.split(/\s+/).filter(Boolean);
        this.command = this.segments.length > 0 ? normaliseToken(this.segments[0]) : '';
        this.args = this.segments.slice(1);
    }

    parse() {
        if (!this.command) {
            throw createGroundError(GROUND_ERROR.INVALID_REQUEST, 'Empty ground command');
        }

        if (SESSION_COMMANDS.has(this.command)) {
            switch (this.command) {
                case 'SPAWN':
                    return this._parseSpawn(this.args);
                case 'BAYS':
                case 'CLEARTRAFFIC':
                case 'HELP':
                case 'COORD':
                case 'RWYSTATUS':
                    return this._parseNoArgs(this.command);
                case 'REQCROSS':
                case 'CANCELREQ':
                case 'APPROVECROSS':
                case 'DENYCROSS':
                case 'STANDBYCROSS': {
                    const callsign = normaliseToken(this.args[0]);
                    const rwy = normaliseToken(this.args[1] === 'RWY' || normaliseToken(this.args[1]) === 'RWY' ? this.args[2] : this.args[1]);
                    if (!callsign || !CALLSIGN_PATTERN.test(callsign) || !rwy || !RUNWAY_PATTERN.test(rwy)) {
                        throw createGroundError(
                            GROUND_ERROR.INVALID_REQUEST,
                            `Usage: ${this.command} <CALLSIGN> <RUNWAY>`
                        );
                    }
                    return { command: this.command, args: { callsign, runway: rwy } };
                }
                case 'REQRELEASE':
                case 'RETURNRWY':
                case 'APPROVERELEASE':
                case 'DENYRELEASE':
                case 'REQRWYRETURN': {
                    const rwy = normaliseToken(this.args[0] === 'RWY' || normaliseToken(this.args[0]) === 'RWY' ? this.args[1] : this.args[0]);
                    if (!rwy || !RUNWAY_PATTERN.test(rwy)) {
                        throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Usage: ${this.command} <RUNWAY>`);
                    }
                    return { command: this.command, args: { runway: rwy } };
                }
                case 'BAYINFO': {
                    const bay = normaliseToken(this.args[0]);
                    if (!bay || this.args.length !== 1) {
                        throw createGroundError(GROUND_ERROR.INVALID_REQUEST, 'Usage: BAYINFO <BAY>');
                    }
                    return { command: 'BAYINFO', args: { bay } };
                }
                case 'SETBAY': {
                    const bay = normaliseToken(this.args[0]);
                    const field = normaliseToken(this.args[1]);
                    const value = normaliseToken(this.args[2]);
                    if (!bay || !['TYPE', 'SIZE', 'PROCEDURE', 'ADJACENT', 'MARS', 'TERMINAL'].includes(field) || !value || this.args.length !== 3) {
                        throw createGroundError(
                            GROUND_ERROR.INVALID_REQUEST,
                            'Usage: SETBAY <BAY> <TYPE|SIZE|PROCEDURE|ADJACENT|MARS|TERMINAL> <VALUE>'
                        );
                    }
                    return { command: 'SETBAY', args: { bay, field, value } };
                }
                case 'RESETBAY': {
                    const bay = normaliseToken(this.args[0]);
                    if (!bay || this.args.length !== 1) {
                        throw createGroundError(GROUND_ERROR.INVALID_REQUEST, 'Usage: RESETBAY <BAY>');
                    }
                    return { command: 'RESETBAY', args: { bay } };
                }
                case 'DESPAWN':
                    return this._parseDespawn(this.args);
                case 'ARRIVE':
                    return {
                        command: 'ARRIVE',
                        args: { runway: this.args[0] ? normaliseToken(this.args[0]) : null }
                    };
                case 'SPEED': {
                    const scale = Number(this.args[0]);
                    if (![1, 2, 4].includes(scale)) {
                        throw createGroundError(GROUND_ERROR.INVALID_REQUEST, 'Usage: SPEED <1|2|4>');
                    }
                    return { command: 'SPEED', args: { scale } };
                }
                case 'CLOSE':
                case 'OPEN': {
                    const kind = normaliseToken(this.args[0]);
                    const target = normaliseToken(this.args[1]);
                    if (!['RWY', 'TWY'].includes(kind) || !target) {
                        throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Usage: ${this.command} <RWY|TWY> <ID>`);
                    }
                    return { command: this.command, args: { kind, target } };
                }
                case 'WAKESTATUS': {
                    const rwy = this.args[0] ? normaliseToken(this.args[0]) : null;
                    if (rwy && !RUNWAY_PATTERN.test(rwy)) {
                        throw createGroundError(GROUND_ERROR.INVALID_REQUEST, 'Usage: WAKESTATUS [RUNWAY]');
                    }
                    return { command: 'WAKESTATUS', args: { runway: rwy } };
                }
                case 'SETACTIVE': {
                    if (this.args.length === 0) {
                        throw createGroundError(GROUND_ERROR.INVALID_REQUEST, 'Usage: SETACTIVE [DEP <R1,...>] [ARR <R2,...>] or SETACTIVE <R1> [R2...]');
                    }
                    const deps = [];
                    const arrs = [];
                    let mode = 'BOTH';
                    for (let i = 0; i < this.args.length; i += 1) {
                        const tok = normaliseToken(this.args[i]);
                        if (tok === 'DEP') { mode = 'DEP'; continue; }
                        if (tok === 'ARR') { mode = 'ARR'; continue; }
                        const parts = tok.split(',').map((s) => s.trim()).filter(Boolean);
                        for (let p = 0; p < parts.length; p += 1) {
                            if (!RUNWAY_PATTERN.test(parts[p])) {
                                throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Invalid runway designator: ${parts[p]}`);
                            }
                            if (mode === 'DEP' || mode === 'BOTH') deps.push(parts[p]);
                            if (mode === 'ARR' || mode === 'BOTH') arrs.push(parts[p]);
                        }
                    }
                    return { command: 'SETACTIVE', args: { departures: deps, arrivals: arrs } };
                }
                case 'ATIS':
                case 'STATS':
                    return this._parseNoArgs(this.command);
                case 'SETATIS': {
                    if (this.args.length === 0) {
                        throw createGroundError(
                            GROUND_ERROR.INVALID_REQUEST,
                            'Usage: SETATIS [WIND <DIR/SPD>] [QNH <HPA>] [VIS <KM>] [TEMP <C>] [LETTER <A-Z>]'
                        );
                    }
                    const updates = {};
                    for (let i = 0; i < this.args.length; i += 1) {
                        const tok = normaliseToken(this.args[i]);
                        const val = this.args[i + 1] ? normaliseToken(this.args[i + 1]) : null;
                        if (tok === 'WIND' && val && /^\d{3}\/\d{2,3}(?:G\d{2,3})?$/.test(val)) {
                            const [d, spdPart] = val.split('/');
                            const [s, g] = spdPart.split('G');
                            updates.windDirDeg = Number(d);
                            updates.windSpeedKts = Number(s);
                            if (g) updates.windGustKts = Number(g);
                            i += 1;
                        } else if (tok === 'QNH' && val && /^\d{3,4}$/.test(val)) {
                            updates.qnhHpa = Number(val);
                            i += 1;
                        } else if (tok === 'VIS' && val && /^\d+(?:\.\d+)?$/.test(val)) {
                            updates.visibilityKm = Number(val);
                            i += 1;
                        } else if (tok === 'TEMP' && val && /^-?\d+$/.test(val)) {
                            updates.temperatureC = Number(val);
                            i += 1;
                        } else if (tok === 'LETTER' && val && /^[A-Z]$/.test(val)) {
                            updates.atisLetter = val;
                            i += 1;
                        } else if (tok === 'WX' && val) {
                            updates.phenomena = val;
                            i += 1;
                        } else {
                            throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Invalid SETATIS argument: ${tok}`);
                        }
                    }
                    return { command: 'SETATIS', args: updates };
                }
                default:
                    break;
            }
        }

        // Check if command omits callsign because a selected aircraft is active
        const tokens = this.segments.map(normaliseToken);
        if (CALLSIGN_ACTION_ALIASES[tokens[0]] || (tokens[0] === 'HOLD' && tokens[1] === 'SHORT')) {
            if (!this.defaultCallsign) {
                throw createGroundError(
                    GROUND_ERROR.INVALID_REQUEST,
                    `Unknown ground command: ${tokens[0]} (select an aircraft or prefix with CALLSIGN)`
                );
            }

            return this._parseCallsignCommand(this.defaultCallsign, tokens);
        }

        const callsign = tokens[0];
        if (!CALLSIGN_PATTERN.test(callsign) || tokens.length < 2) {
            throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Unknown ground command: ${this.command}`);
        }

        return this._parseCallsignCommand(callsign, tokens.slice(1));
    }

    _parseCallsignCommand(callsign, rest) {
        if (!CALLSIGN_PATTERN.test(callsign)) {
            throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Invalid callsign format: ${callsign}`);
        }

        const verb = rest[0];
        if (verb === 'HOLD' && rest[1] === 'SHORT') {
            return this._parseHoldShort(callsign, rest.slice(2));
        }

        const action = CALLSIGN_ACTION_ALIASES[verb];
        if (!action) {
            throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Unknown instruction for ${callsign}: ${verb}`);
        }

        const params = rest.slice(1);
        switch (action) {
            case 'STARTUP':
            case 'STARTDENIED':
            case 'HOLD_POSITION':
            case 'RESUME':
            case 'GO_AROUND':
            case 'CANCEL_TAKEOFF':
            case 'REJECT_TAKEOFF':
            case 'EXPEDITE':
                if (params.length > 0) {
                    throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `${verb} takes no additional arguments`);
                }
                return { command: action, args: { callsign } };

            case 'PUSHBACK':
                throw createGroundError(
                    GROUND_ERROR.INVALID_REQUEST,
                    'Standalone pushback is not supported. Use PUSHSTART for pushback and startup approval.'
                );

            case 'PUSHSTART':
                return {
                    command: action,
                    args: {
                        callsign,
                        facing: parseFacing(params)
                    }
                };

            case 'TAXI':
                return this._parseTaxi(callsign, params);

            case 'HOLD_SHORT':
                return this._parseHoldShort(callsign, params);

            case 'CROSS_RUNWAY': {
                const rwy = params[0] === 'RWY' ? params[1] : params[0];
                if (!rwy || !RUNWAY_PATTERN.test(rwy)) {
                    throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Usage: ${callsign} CROSS [RWY] <RUNWAY>`);
                }
                return { command: 'CROSS_RUNWAY', args: { callsign, runway: rwy } };
            }

            case 'GIVEWAY':
            case 'FOLLOW': {
                const target = params[0];
                if (!target || !CALLSIGN_PATTERN.test(target) || target === callsign) {
                    throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Usage: ${callsign} ${verb} <TARGET_CALLSIGN>`);
                }
                return { command: action, args: { callsign, targetCallsign: target } };
            }

            case 'LINE_UP':
            case 'TAKEOFF': {
                let idx = 0;
                if (params[0] === 'RWY') idx += 1;
                const rwy = params[idx];
                if (!rwy || !RUNWAY_PATTERN.test(rwy)) {
                    throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Usage: ${callsign} ${verb} <RUNWAY> [VIA <HP>]${action === 'LINE_UP' ? ' [BEHIND <CALLSIGN>]' : ''}`);
                }
                idx += 1;
                let via = null;
                let behind = null;
                while (idx < params.length) {
                    const tok = params[idx];
                    if (tok === 'VIA' && params[idx + 1]) {
                        via = params[idx + 1];
                        idx += 2;
                    } else if (action === 'LINE_UP' && (tok === 'BEHIND' || tok === 'AFTER') && params[idx + 1]) {
                        behind = params[idx + 1];
                        if (!CALLSIGN_PATTERN.test(behind)) {
                            throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Invalid referenced callsign: ${behind}`);
                        }
                        idx += 2;
                    } else {
                        throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Unexpected argument for ${verb}: ${tok}`);
                    }
                }
                return { command: action, args: { callsign, runway: rwy, via, behind } };
            }

            case 'BACKTRACK':
            case 'EXPECT_RUNWAY':
            case 'LAND': {
                const rwy = params[0] === 'RWY' ? params[1] : params[0];
                if (!rwy || !RUNWAY_PATTERN.test(rwy)) {
                    throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Usage: ${callsign} ${verb} <RUNWAY>`);
                }
                return { command: action, args: { callsign, runway: rwy } };
            }

            case 'CLEARANCE_DELIVERY': {
                const out = { callsign };
                for (let i = 0; i < params.length; i += 1) {
                    const tok = params[i];
                    const val = params[i + 1];
                    if (tok === 'DEST' && val && ICAO_PATTERN.test(val)) { out.destination = val; i += 1; }
                    else if (tok === 'RWY' && val && RUNWAY_PATTERN.test(val)) { out.runway = val; i += 1; }
                    else if (tok === 'SID' && val) { out.sid = val; i += 1; }
                    else if (tok === 'ALT' && val && /^\d+$/.test(val)) { out.altitudeFt = Number(val); i += 1; }
                    else if ((tok === 'SQ' || tok === 'SQUAWK') && val && /^[0-7]{4}$/.test(val)) { out.squawk = val; i += 1; }
                    else {
                        throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Invalid CLR argument: ${tok}`);
                    }
                }
                return { command: 'CLEARANCE_DELIVERY', args: out };
            }

            case 'VACATE': {
                const target = params[0];
                if (!target) {
                    throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Usage: ${callsign} VACATE <TWY|LEFT|RIGHT|WHENABLE>`);
                }
                return { command: 'VACATE', args: { callsign, target } };
            }

            case 'REASSIGN_BAY': {
                const bay = params[0];
                if (!bay || !BAY_PATTERN.test(bay)) {
                    throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Usage: ${callsign} BAY <BAY>`);
                }
                return { command: 'REASSIGN_BAY', args: { callsign, bay } };
            }

            case 'CONTACT': {
                const facility = params[0];
                const frequency = params[1] || null;
                if (!['GND', 'TWR', 'DEP'].includes(facility)) {
                    throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Usage: ${callsign} CONTACT <GND|TWR|DEP> [FREQ]`);
                }
                return { command: 'CONTACT', args: { callsign, facility, frequency } };
            }

            default:
                throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Unsupported instruction: ${verb}`);
        }
    }

    _parseHoldShort(callsign, params) {
        if (!params.length) {
            throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Usage: ${callsign} HOLD SHORT [RWY|TWY] <TARGET>`);
        }
        let targetType = null;
        let target = params[0];
        if (['RWY', 'TWY'].includes(params[0]) && params[1]) {
            [targetType, target] = params;
        }
        return {
            command: 'HOLD_SHORT',
            args: { callsign, targetType, target }
        };
    }

    _parseTaxi(callsign, params) {
        if (!params.length) {
            throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Usage: ${callsign} TAXI <RWY|BAY|TWY|HOLDINGPOINT|VIA> ...`);
        }

        let targetType = null;
        let target = null;
        const via = [];
        let holdShort = null;
        let i = 0;

        if (['RWY', 'BAY', 'TWY', 'HOLDINGPOINT'].includes(params[0]) && params[1]) {
            targetType = params[0];
            target = params[1];
            i = 2;
        }

        while (i < params.length) {
            const tok = params[i];
            if (tok === 'VIA') {
                i += 1;
                while (i < params.length && params[i] !== 'HOLD' && params[i] !== 'HS') {
                    if (params[i] === 'RWY' && params[i + 1]) {
                        via.push(`RWY:${params[i + 1]}`);
                        i += 2;
                    } else {
                        via.push(params[i]);
                        i += 1;
                    }
                }
            } else if (tok === 'HS' || (tok === 'HOLD' && params[i + 1] === 'SHORT')) {
                i += tok === 'HS' ? 1 : 2;
                const hs = this._parseHoldShort(callsign, params.slice(i));
                holdShort = hs.args;
                break;
            } else if (!targetType && !via.length) {
                via.push(tok);
                i += 1;
            } else {
                throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Unexpected TAXI token: ${tok}`);
            }
        }

        if (!target && via.length === 0) {
            throw createGroundError(GROUND_ERROR.INVALID_REQUEST, 'TAXI requires a destination or VIA route');
        }

        return {
            command: 'TAXI',
            args: {
                callsign,
                targetType,
                target,
                via,
                holdShort
            }
        };
    }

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

    _parseNoArgs(command) {
        if (this.args.length > 0) {
            throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `${command} command takes no arguments`);
        }

        return { command, args: [] };
    }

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
