import GroundAirportModel from './models/GroundAirportModel';
import GroundCommandParser from './GroundCommandParser';
import GroundAircraftModel, {
    ENGINE_STATE,
    GROUND_OPERATIONAL_STATE as S,
    MOVEMENT_STATE,
    OPERATIONAL_PHASE
} from './GroundAircraftModel';
import { GROUND_FEATURE_TYPE, GROUND_ERROR } from './constants/groundConstants';
import { distanceKm, getAircraftPerformance, headingDegrees, normalizeHeading } from './sim/GroundAircraftPerformance';
import GroundRoutingGraph from './sim/GroundRoutingGraph';
import GroundRoutePlanner from './sim/GroundRoutePlanner';
import GroundRunwayManager from './sim/GroundRunwayManager';
import GroundParkingManager from './sim/GroundParkingManager';
import GroundParkingConfigStore from './sim/GroundParkingConfigStore';
import GroundClearanceManager, { CLEARANCE_TYPE } from './sim/GroundClearanceManager';
import GroundConflictManager from './sim/GroundConflictManager';
import GroundMovementEngine from './sim/GroundMovementEngine';
import GroundRadioManager, { speakRunway, speakTaxiway, speakCallsign } from './sim/GroundRadioManager';
import GroundTrafficGenerator from './sim/GroundTrafficGenerator';
import GroundControllerDelegation, { CONTROLLER_ROLE } from './sim/GroundControllerDelegation';
import GroundTowerCoordinationManager from './sim/GroundTowerCoordinationManager';
import GroundSimulationClock from './sim/GroundSimulationClock';

const HELP_TEXT = [
    'Operational Ground & Tower commands (in Sandbox mode, no traffic is generated automatically):',
    '  <CS> START | STARTUP | STARTDENIED',
    '  <CS> PUSHSTART [FACE <N|E|S|W|DEG>]',
    '  <CS> TAXI [RWY <R>|BAY <B>|TWY <T>|HOLDINGPOINT <H>] [VIA <T1> <T2>...] [HS <TARGET>]',
    '  <CS> HOLD | CONTINUE | RESUME | HOLD SHORT [RWY|TWY] <TARGET>',
    '  <CS> CROSS [RWY] <R> | GIVEWAY <TARGET_CS> | FOLLOW <TARGET_CS>',
    '  <CS> LUW <R> | TO <R> | CANCELTO | ABORT',
    '  <CS> LAND <R> | GA | VACATE <TWY|LEFT|RIGHT|WHENABLE> | BAY <B> | CONTACT <GND|TWR|DEP>',
    '  Session: ARRIVE [R] | SPEED <1|2|4> | CLOSE/OPEN <RWY|TWY> <ID> | BAYS | SPAWN [CALLSIGN] [AIRCRAFT_TYPE] [BAY]',
    '  Parking: BAYINFO <B> | SETBAY <B> <TYPE|SIZE|PROCEDURE> <V> | RESETBAY <B>',
    '  Coordination: REQCROSS <CS> <R> | CANCELREQ <CS> <R> | REQRELEASE <R> | RETURNRWY <R> | COORD | RWYSTATUS',
    '  Tower Coord: APPROVECROSS <CS> <R> | DENYCROSS <CS> <R> | STANDBYCROSS <CS> <R> | APPROVERELEASE <R> | DENYRELEASE <R> | REQRWYRETURN <R>'
].join('\n');

function normaliseCode(value) {
    if (value == null || String(value).trim() === '') return null;

    return String(value).trim().toUpperCase();
}

function parseHeading(value) {
    if (value == null) return 0;
    const match = String(value).match(/-?\d+(?:\.\d+)?/);
    if (!match) return 0;
    const heading = Number(match[0]);
    if (!Number.isFinite(heading)) return 0;

    return ((heading % 360) + 360) % 360;
}

function response(success, message, data = {}) {
    return { success, message, data };
}

function failure(message, code = GROUND_ERROR.INVALID_REQUEST, data = {}) {
    return response(false, message, { code, ...data });
}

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

        const exact = this._items.find((aircraft) => aircraft.callsign === key);
        if (exact) return exact;

        const compactKey = key.replace(/-/g, '');
        const compactMatch = this._items.find(
            (aircraft) => aircraft.callsign.replace(/-/g, '') === compactKey
        );
        if (compactMatch) return compactMatch;

        if (key.length >= 2) {
            const suffixMatches = this._items.filter((aircraft) => {
                const parts = aircraft.callsign.split('-');
                return parts.length > 1 && parts[parts.length - 1] === key;
            });
            if (suffixMatches.length === 1) return suffixMatches[0];
        }

        return null;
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
        this.activeRunways = Array.isArray(options.activeRunways) ? options.activeRunways :
            (this.assignedRunway ? [{ direction: this.assignedRunway }] : []);
        this.onChange = typeof options.onChange === 'function' ? options.onChange : null;
        this.onRadio = typeof options.onRadio === 'function' ? options.onRadio : null;
        this.onRender = typeof options.onRender === 'function' ? options.onRender : null;

        this.aircraft = new GroundAircraftCollection();
        this.radarTargets = new Map();
        this.strips = new Map();
        this._bays = new Map();
        this._bayAliases = new Map();
        this._nextAircraftNumber = 1;
        this.closedTaxiways = new Set();

        this.metrics = {
            departuresCompleted: 0,
            arrivalsCompleted: 0,
            goArounds: 0,
            incursions: 0,
            conflicts: 0,
            invalidCommands: 0
        };

        // Stage 2 operational subsystems (initialized when dataset/model supports routing)
        const hasFullModel = Boolean(groundAirport.dataset);
        this.graph = hasFullModel ? new GroundRoutingGraph(groundAirport) : null;
        this.planner = this.graph ? new GroundRoutePlanner(this.graph) : null;
        this.runwayManager = this.graph ? new GroundRunwayManager(this.graph, this.activeRunways) : null;
        this.parkingManager = hasFullModel ? new GroundParkingManager(groundAirport, this.graph, {
            provider: (groundAirport.dataset && groundAirport.dataset.provider) || options.provider || 'xplane-gateway'
        }) : null;
        this.parkingConfigStore = new GroundParkingConfigStore(options.parkingConfigOptions || {});
        this.unmatchedParkingOverrides = [];
        if (this.parkingManager) {
            const applied = this.parkingConfigStore.applyToParkingManager(
                this.parkingManager,
                this.departureIcao,
                this.parkingManager.provider
            );
            this.unmatchedParkingOverrides = applied.unmatchedOverrides;
        }
        this.clearanceManager = new GroundClearanceManager();
        this.conflictManager = new GroundConflictManager({ difficulty: options.difficulty });
        this.coordinationManager = new GroundTowerCoordinationManager({
            onMessage: (msg) => {
                if (this.onCoordMessage) this.onCoordMessage(msg);
            }
        });
        this.onCoordMessage = typeof options.onCoordMessage === 'function' ? options.onCoordMessage : null;
        this.radioManager = new GroundRadioManager({
            icao: this.departureIcao,
            airportName: groundAirport.name || this.departureIcao,
            speechEnabled: Boolean(options.speechEnabled),
            onMessage: (msg) => {
                if (this.onRadio) this.onRadio(msg);
            }
        });
        this.clock = new GroundSimulationClock({
            seed: options.seed,
            timeScale: options.timeScale || 1,
            paused: Boolean(options.paused),
            onTick: (dtSec, simTimeSec) => this._onTick(dtSec, simTimeSec),
            onRender: () => {
                if (this.onRender) this.onRender();
            }
        });
        this.trafficGenerator = new GroundTrafficGenerator({
            mode: options.trafficMode || 'SANDBOX',
            departuresEnabled: options.departuresEnabled !== false,
            arrivalsEnabled: options.arrivalsEnabled !== false,
            departuresPerHour: options.departuresPerHour,
            arrivalsPerHour: options.arrivalsPerHour,
            maxSimultaneous: options.maxSimultaneous,
            initialParked: options.initialParked,
            random: () => this.clock.random()
        });
        this.delegation = new GroundControllerDelegation(options.controllerRole || CONTROLLER_ROLE.COMBINED);

        this.movementEngine = this.graph ?
            new GroundMovementEngine({
                graph: this.graph,
                planner: this.planner,
                runwayManager: this.runwayManager,
                parkingManager: this.parkingManager,
                clearanceManager: this.clearanceManager,
                conflictManager: this.conflictManager,
                coordinationManager: this.coordinationManager,
                airportCenter: groundAirport.dataset.center,
                magneticNorth: groundAirport.magneticNorth || 0,
                onEvent: (eventType, ac, extra) => this._onAircraftEvent(eventType, ac, extra)
            }) :
            null;

        this._buildBayCatalog();
        this._syncViews();
    }

    start() {
        if (this.trafficGenerator && this.graph) {
            this.trafficGenerator.initialize(this);
        }
        this.clock.start();
    }

    pause() {
        this.clock.pause();
    }

    resume() {
        this.clock.resume();
    }

    destroy() {
        this.clock.destroy();
    }

    stepSeconds(seconds) {
        return this.clock.stepSeconds(seconds);
    }

    _onTick(dtSec, simTimeSec) {
        if (this.trafficGenerator && this.graph) {
            this.trafficGenerator.step(this, dtSec);
        }
        if (this.movementEngine) {
            this.movementEngine.step(this.aircraft.list, dtSec, simTimeSec);
        }
        if (this.coordinationManager && this.graph) {
            this.coordinationManager.step(this, simTimeSec);
        }
        if (this.delegation && this.graph) {
            this.delegation.step(this);
        }
        if (this.radioManager) {
            this.radioManager.step(dtSec);
        }
        this._syncViews();
    }

    _onAircraftEvent(eventType, ac, extra = {}) {
        if (eventType === 'DEPARTURE_COMPLETE') this.metrics.departuresCompleted += 1;
        if (eventType === 'ARRIVAL_COMPLETE') this.metrics.arrivalsCompleted += 1;
        if (eventType === 'GO_AROUND') this.metrics.goArounds += 1;

        if (eventType === 'READY_FOR_DEPARTURE' && this.delegation.role === CONTROLLER_ROLE.GROUND_ONLY) {
            ac.currentController = 'TWR';
        }
        if (eventType === 'RUNWAY_VACATED' && ac.operationalPhase === OPERATIONAL_PHASE.ARRIVAL &&
            this.delegation.role === CONTROLLER_ROLE.TOWER_ONLY) {
            ac.currentController = 'GND';
        }

        const text = this.radioManager.formatPilotCall(eventType, ac, extra);
        this.radioManager.transmit({
            callsign: ac.callsign,
            sender: 'PILOT',
            text,
            priority: eventType === 'GO_AROUND' ? 2 : 0,
            simTimeSec: this.clock.simTimeSec
        });
    }

    runCommand(command, context = {}) {
        return this.execute(command, context);
    }

    execute(command, context = {}) {
        let parsed;
        try {
            parsed = typeof command === 'string' || command == null ?
                new GroundCommandParser(command, { defaultCallsign: context.selectedCallsign }).parse() :
                new GroundCommandParser().parseObject(command);
        } catch (error) {
            this.metrics.invalidCommands += 1;
            return failure(
                error.message || `Invalid ground command: ${command}`,
                error.code || GROUND_ERROR.INVALID_REQUEST
            );
        }

        try {
            const result = this._dispatch(parsed, context);
            if (!result.success) this.metrics.invalidCommands += 1;
            return result;
        } catch (error) {
            this.metrics.invalidCommands += 1;
            return failure(
                error.message || 'Ground command failed',
                error.code || GROUND_ERROR.INVALID_REQUEST
            );
        }
    }

    _dispatch(parsed, context) {
        switch (parsed.command) {
            case 'SPAWN':
                return this._spawn(parsed.args);
            case 'BAYS':
                return this._listBays();
            case 'BAYINFO':
                return this._bayInfo(parsed.args.bay);
            case 'SETBAY':
                return this._setBay(parsed.args);
            case 'RESETBAY':
                return this._resetBay(parsed.args.bay);
            case 'REQCROSS':
                return this._cmdReqCross(parsed.args, context);
            case 'CANCELREQ':
                return this._cmdCancelReq(parsed.args);
            case 'REQRELEASE':
                return this._cmdReqRelease(parsed.args.runway, context);
            case 'RETURNRWY':
                return this._cmdReturnRwy(parsed.args.runway, context);
            case 'APPROVECROSS':
                return this._cmdApproveCross(parsed.args, context);
            case 'DENYCROSS':
                return this._cmdDenyCross(parsed.args, context);
            case 'STANDBYCROSS':
                return this._cmdStandbyCross(parsed.args, context);
            case 'APPROVERELEASE':
                return this._cmdApproveRelease(parsed.args.runway, context);
            case 'DENYRELEASE':
                return this._cmdDenyRelease(parsed.args.runway, context);
            case 'REQRWYRETURN':
                return this._cmdReqRwyReturn(parsed.args.runway, context);
            case 'COORD':
                return this._cmdCoordSummary();
            case 'RWYSTATUS':
                return this._cmdRwyStatus();
            case 'DESPAWN':
                return this._despawn(parsed.args);
            case 'CLEARTRAFFIC':
                return this._clearTraffic();
            case 'HELP':
                return response(true, HELP_TEXT, {
                    commands: ['SPAWN', 'BAYS', 'DESPAWN', 'CLEARTRAFFIC', 'HELP']
                });
            case 'ARRIVE':
                return this._spawnManualArrival(parsed.args);
            case 'SPEED':
                this.clock.setTimeScale(parsed.args.scale);
                return response(true, `Simulation speed set to ${this.clock.timeScale}x.`);
            case 'CLOSE':
            case 'OPEN':
                return this._toggleClosure(parsed.command === 'CLOSE', parsed.args);
            default:
                return this._dispatchAircraftCommand(parsed, context);
        }
    }

    _toggleClosure(close, { kind, target }) {
        if (kind === 'TWY') {
            if (close) this.closedTaxiways.add(target);
            else this.closedTaxiways.delete(target);
            return response(true, `Taxiway ${target} ${close ? 'closed' : 'opened'}.`);
        }
        if (this.runwayManager && this.runwayManager.setClosed(target, close)) {
            return response(true, `Runway ${target} ${close ? 'closed' : 'opened'}.`);
        }

        return failure(`Unknown runway: ${target}`);
    }

    _spawnManualArrival({ runway }) {
        if (!this.graph || !this.runwayManager) {
            return failure('Arrival generation requires a loaded airport routing graph.');
        }
        const savedRunway = runway;
        if (savedRunway && !this.graph.findRunwayCorridor(savedRunway)) {
            return failure(`Unknown arrival runway: ${savedRunway}`);
        }
        const activeDirs = this.runwayManager.getActiveDirections();
        if (savedRunway && !activeDirs.includes(savedRunway)) {
            this.runwayManager.setActiveRunways([{ direction: savedRunway }]);
        }
        const spawned = this.trafficGenerator.spawnArrival(this, savedRunway);
        if (!spawned) {
            return failure('Unable to spawn arrival (no active runway or spacing conflict).');
        }

        return response(true, `Arrival ${spawned.callsign} (${spawned.aircraftType}) established final RWY ${spawned.assignedRunway}.`, {
            aircraft: spawned
        });
    }

    _dispatchAircraftCommand(parsed, context) {
        const ac = this.aircraft.findByCallsign(parsed.args.callsign);
        if (!ac) {
            return failure(`Unknown aircraft callsign: ${parsed.args.callsign}`);
        }

        const actor = context.actor || 'PLAYER';
        const isTowerCmd = ['LINE_UP', 'TAKEOFF', 'CANCEL_TAKEOFF', 'REJECT_TAKEOFF', 'LAND', 'GO_AROUND', 'VACATE'].includes(parsed.command);
        const isGroundCmd = ['STARTUP', 'STARTDENIED', 'PUSHSTART', 'TAXI', 'HOLD_POSITION', 'RESUME', 'HOLD_SHORT', 'GIVEWAY', 'FOLLOW', 'REASSIGN_BAY'].includes(parsed.command);

        if (actor === 'PLAYER') {
            if (this.delegation.role === CONTROLLER_ROLE.GROUND_ONLY && isTowerCmd) {
                return failure(`Tower controls ${parsed.command}; switch role or hand off ${ac.callsign}.`);
            }
            if (this.delegation.role === CONTROLLER_ROLE.TOWER_ONLY && isGroundCmd) {
                return failure(`Ground controls ${parsed.command}; switch role or let Ground manage taxi.`);
            }
        }

        switch (parsed.command) {
            case 'STARTUP':
                return this._cmdStartup(ac);
            case 'STARTDENIED':
                ac.clearanceStatus = 'STARTDENIED';
                this._readback(ac, 'Holding position');
                return response(true, `${ac.callsign}: startup denied, holding at stand.`);
            case 'PUSHSTART':
                return this._cmdPushstart(ac, parsed.args.facing);
            case 'TAXI':
                return this._cmdTaxi(ac, parsed.args);
            case 'HOLD_POSITION':
                return this._cmdHoldPosition(ac);
            case 'RESUME':
                return this._cmdResume(ac);
            case 'HOLD_SHORT':
                return this._cmdHoldShort(ac, parsed.args);
            case 'CROSS_RUNWAY':
                return this._cmdCrossRunway(ac, parsed.args.runway);
            case 'GIVEWAY':
                return this._cmdGiveWay(ac, parsed.args.targetCallsign);
            case 'FOLLOW':
                return this._cmdFollow(ac, parsed.args.targetCallsign);
            case 'LINE_UP':
                return this._cmdLineUp(ac, parsed.args.runway);
            case 'TAKEOFF':
                return this._cmdTakeoff(ac, parsed.args.runway);
            case 'CANCEL_TAKEOFF':
                return this._cmdCancelTakeoff(ac);
            case 'REJECT_TAKEOFF':
                return this._cmdRejectTakeoff(ac);
            case 'LAND':
                return this._cmdLand(ac, parsed.args.runway);
            case 'GO_AROUND':
                return this._cmdGoAround(ac);
            case 'VACATE':
                return this._cmdVacate(ac, parsed.args.target);
            case 'REASSIGN_BAY':
                return this._cmdReassignBay(ac, parsed.args.bay);
            case 'CONTACT':
                return this._cmdContact(ac, parsed.args);
            default:
                return failure(`Unsupported instruction: ${parsed.command}`);
        }
    }

    _readback(ac, text) {
        this.radioManager.transmit({
            callsign: ac.callsign,
            sender: 'PILOT',
            text: `${text}, ${speakCallsign(ac.callsign)}.`,
            simTimeSec: this.clock.simTimeSec
        });
    }

    _cmdStartup(ac) {
        if (![S.PARKED, S.REQUESTING_STARTUP].includes(ac.groundOperationalState)) {
            return failure(`${ac.callsign} cannot start engines in state ${ac.groundOperationalState}.`);
        }
        const stand = ac.occupiedStandId && this.parkingManager
            ? this.parkingManager.stands.get(ac.occupiedStandId)
            : null;
        const proc = ac.departureProcedure || (stand && stand.departureProcedure);
        if (proc === 'PUSH_AND_START') {
            return failure(`${ac.callsign}: stand ${ac.parkingBayIdentifier || ''} requires pushback and startup. Use PUSHSTART.`);
        }
        ac.engineState = ENGINE_STATE.STARTING;
        ac.groundOperationalState = S.STARTING;
        ac.stateTimerSec = ac.performance.startupDurationSec;
        ac.clearanceStatus = 'STARTUP';
        this.clearanceManager.issue({
            aircraftId: ac.id,
            callsign: ac.callsign,
            type: CLEARANCE_TYPE.STARTUP,
            simTimeSec: this.clock.simTimeSec
        });
        this._readback(ac, 'Startup approved');

        return response(true, `${ac.callsign}: startup approved.`);
    }

    _cmdPushstart(ac, facing) {
        if (!this.graph) return failure('Pushback and startup requires an operational routing graph.');
        if (![S.PARKED, S.REQUESTING_PUSHSTART].includes(ac.groundOperationalState)) {
            return failure(`${ac.callsign} cannot pushback and start from state ${ac.groundOperationalState}.`);
        }

        const stand = ac.occupiedStandId && this.parkingManager
            ? this.parkingManager.stands.get(ac.occupiedStandId)
            : null;
        const proc = ac.departureProcedure || (stand && stand.departureProcedure);
        if (proc === 'STARTUP_ONLY') {
            return failure(`${ac.callsign}: stand ${ac.parkingBayIdentifier || ''} is a startup-only stand. Use START or STARTUP.`);
        }
        if (proc === 'UNCLASSIFIED') {
            return failure(`${ac.callsign}: stand ${ac.parkingBayIdentifier || ''} has an unclassified departure procedure.`);
        }

        const conn = stand ? this.graph.getStandConnection(stand.standId) : null;
        const entryNode = (conn && conn.entryNodeId && this.graph.nodes.get(conn.entryNodeId)) ||
            this.graph.findNearestNode(ac.localRadarCoordinates, { excludeRunway: true, excludeDerived: true });

        if (!entryNode) {
            return failure(`Unable to pushback ${ac.callsign}: no connected taxiway access.`);
        }

        const targetPos = { x: entryNode.x, y: entryNode.y };
        const finalHeading = facing != null ? facing : normalizeHeading(headingDegrees(ac.localRadarCoordinates, targetPos) + 180);

        ac.pushbackPlan = { targetPos, finalHeading, entryNodeId: entryNode.id };
        ac.pushbackCompleted = false;
        ac.combinedClearanceGranted = true;
        ac.engineState = ENGINE_STATE.STARTING;
        ac.groundOperationalState = S.PUSHING_BACK_AND_STARTING;
        ac.movementState = MOVEMENT_STATE.PUSHBACK;
        ac.stateTimerSec = ac.performance.startupDurationSec;
        ac.clearanceStatus = 'PUSHSTART';
        this.clearanceManager.issue({
            aircraftId: ac.id,
            callsign: ac.callsign,
            type: CLEARANCE_TYPE.PUSHBACK,
            simTimeSec: this.clock.simTimeSec,
            target: { facing: finalHeading }
        });
        const facingText = facing != null ? `, facing ${Math.round(finalHeading)}` : '';
        this._readback(ac, `Pushback and startup approved${facingText}`);

        return response(true, `${ac.callsign}: pushback and startup approved${facingText}.`);
    }

    _cmdTaxi(ac, args) {
        if (!this.planner || !this.graph) {
            return failure('Taxi routing requires a loaded airport routing graph.');
        }

        if (ac.operationalPhase === OPERATIONAL_PHASE.DEPARTURE &&
            [S.PARKED, S.REQUESTING_STARTUP, S.STARTING, S.REQUESTING_PUSHSTART, S.PUSHING_BACK_AND_STARTING].includes(ac.groundOperationalState)) {
            return failure(`Unable to taxi: ${ac.callsign} is not ready for taxi (${ac.groundOperationalState}).`);
        }

        const startNode = (ac.pushbackPlan && ac.pushbackPlan.entryNodeId &&
            this.graph.nodes.get(ac.pushbackPlan.entryNodeId)) ||
            (ac.occupiedStandId && this.graph.getStandConnection(ac.occupiedStandId)?.standNodeId &&
                this.graph.nodes.get(this.graph.getStandConnection(ac.occupiedStandId).standNodeId)) ||
            this.graph.findNearestNode(ac.localRadarCoordinates, { excludeRunway: true });

        if (!startNode) {
            return failure(`${ac.callsign}: unable to locate position on taxiway graph.`);
        }

        const releasedRunwayIndexes = new Set(
            (this.runwayManager ? this.runwayManager.physicalRunways : [])
                .filter((r) => r.ownership === 'GROUND_RELEASED')
                .map((r) => r.index)
        );
        const options = {
            via: args.via || [],
            widthCode: ac.performance.widthCode,
            closedTaxiways: this.closedTaxiways,
            releasedRunwayIndexes,
            initialHeading: ac.heading
        };

        let plan;
        let destLabel = '';
        if (args.targetType === 'RWY') {
            plan = this.planner.planToRunway(startNode.id, args.target, options);
            destLabel = `RWY ${args.target}`;
        } else if (args.targetType === 'BAY') {
            const resolved = this.parkingManager.resolveStand(args.target);
            if (!resolved.ok) return failure(resolved.error);
            const compat = this.parkingManager.validateCompatibility(resolved.stand, ac, {
                callsign: ac.callsign,
                phase: ac.operationalPhase,
                operationCategory: ac.operationCategory,
                airlineCode: ac.airlineCode
            });
            if (!compat.compatible) {
                return failure(`${ac.callsign}: ${compat.reasons[0]}`);
            }
            plan = this.planner.planToStand(startNode.id, resolved.stand.standId, options);
            if (plan.ok) {
                if (ac.assignedStandId && ac.assignedStandId !== resolved.stand.standId) {
                    this.parkingManager.release(ac.assignedStandId, ac.callsign);
                }
                ac.assignedStandId = resolved.stand.standId;
                ac.parkingBayIdentifier = resolved.stand.identifier;
                this.parkingManager.reserve(resolved.stand.standId, ac.callsign);
            }
            destLabel = `BAY ${resolved.stand.identifier}`;
        } else if (args.targetType === 'TWY') {
            plan = this.planner.planToTaxiway(startNode.id, args.target, options);
            destLabel = `TWY ${args.target}`;
        } else if (args.targetType === 'HOLDINGPOINT') {
            plan = this.planner.planToHoldingPoint(startNode.id, args.target, options);
            destLabel = `HP ${args.target}`;
        } else if (args.via && args.via.length > 0) {
            plan = this.planner.planToTaxiway(startNode.id, args.via[args.via.length - 1], options);
            destLabel = `VIA ${args.via.join(' ')}`;
        } else {
            return failure('TAXI requires a destination.');
        }

        if (!plan || !plan.ok) {
            return failure(`${ac.callsign}: unable — ${(plan && plan.error) || 'no valid route'}.`);
        }

        if (args.holdShort) {
            const hsValid = this._validateHoldShortOnRoute(plan, args.holdShort.target);
            if (!hsValid.ok) return failure(hsValid.error);
            ac.holdShortTarget = hsValid.target;
        } else {
            ac.holdShortTarget = null;
        }

        if (args.targetType === 'RWY') ac.assignedRunway = args.target;
        ac.assignedRoute = plan;
        ac.routeRevision = (ac.routeRevision || 0) + 1;
        ac.routeWaypointIndex = 0;
        ac.manualHold = false;
        ac.lastReportedHoldNodeId = null;
        ac.engineState = ENGINE_STATE.RUNNING;
        ac.groundOperationalState = ac.operationalPhase === OPERATIONAL_PHASE.ARRIVAL ? S.TAXIING_TO_STAND : S.TAXIING;
        ac.taxiInstruction = plan.taxiways.length ? plan.taxiways.join(' ') : destLabel;
        ac.clearanceStatus = 'TAXI';

        if (this.coordinationManager) {
            this.coordinationManager.invalidateRouteCrossings(ac.id, ac.routeRevision, {
                runwayManager: this.runwayManager,
                simTimeSec: this.clock.simTimeSec
            });
        }

        this.clearanceManager.cancelActiveByType(ac.id, [CLEARANCE_TYPE.TAXI, CLEARANCE_TYPE.CROSS_RUNWAY], 'Amended taxi', this.clock.simTimeSec);
        this.clearanceManager.issue({
            aircraftId: ac.id,
            callsign: ac.callsign,
            type: CLEARANCE_TYPE.TAXI,
            simTimeSec: this.clock.simTimeSec,
            target: destLabel,
            route: plan.taxiways
        });

        const viaSpoken = plan.taxiways.length ? ` via ${plan.taxiways.map(speakTaxiway).join(', ')}` : '';
        this._readback(ac, `Taxi ${destLabel}${viaSpoken}`);

        return response(true, `${ac.callsign}: taxi ${destLabel}${plan.taxiways.length ? ` via ${plan.taxiways.join(' ')}` : ''}.`, {
            route: plan
        });
    }

    _validateHoldShortOnRoute(route, target) {
        const clean = String(target || '').trim().toUpperCase().replace(/\s+/g, '');
        const hasRwy = (route.runwayCrossings || []).some((c) => c.runwayNames.includes(clean) || c.runwayName === clean);
        const hasHp = (route.waypoints || []).some((w) => w.isHoldingPoint && w.holdingPointName &&
            w.holdingPointName.toUpperCase().replace(/\s+/g, '') === clean);
        if (!hasRwy && !hasHp) {
            return { ok: false, error: `Hold short target ${target} is not on the assigned taxi route.` };
        }

        return { ok: true, target: clean };
    }

    _cmdHoldPosition(ac) {
        ac.manualHold = true;
        ac.groundSpeed = 0;
        ac.groundOperationalState = S.HOLDING_POSITION;
        ac.movementState = MOVEMENT_STATE.STATIONARY;
        this._readback(ac, 'Holding position');

        return response(true, `${ac.callsign}: holding position.`);
    }

    _cmdResume(ac) {
        if (!ac.assignedRoute || ac.routeWaypointIndex >= ac.assignedRoute.waypoints.length) {
            return failure(`${ac.callsign}: no remaining taxi route to resume.`);
        }
        ac.manualHold = false;
        ac.holdShortTarget = null;
        ac.giveWayTargetCallsign = null;
        ac.groundOperationalState = ac.operationalPhase === OPERATIONAL_PHASE.ARRIVAL ? S.TAXIING_TO_STAND : S.TAXIING;
        this._readback(ac, 'Continuing taxi');

        return response(true, `${ac.callsign}: resuming taxi.`);
    }

    _cmdHoldShort(ac, args) {
        if (!ac.assignedRoute) {
            return failure(`${ac.callsign}: no active taxi route for hold short ${args.target}.`);
        }
        const check = this._validateHoldShortOnRoute(ac.assignedRoute, args.target);
        if (!check.ok) return failure(check.error);

        ac.holdShortTarget = check.target;
        ac.holdingPoint = check.target;
        this._readback(ac, `Hold short ${args.target}`);

        return response(true, `${ac.callsign}: holding short ${args.target}.`);
    }

    _cmdCrossRunway(ac, runway) {
        if (!ac.assignedRoute || !this.runwayManager) {
            return failure(`${ac.callsign}: no active taxi route requiring runway ${runway} crossing.`);
        }
        const corridor = this.graph.findRunwayCorridor(runway);
        if (!corridor) return failure(`Unknown runway ${runway}.`);

        const crossingIdx = (ac.assignedRoute.runwayCrossings || []).findIndex((c) => {
            return !c.consumed && c.runwayIndex === corridor.index;
        });
        if (crossingIdx < 0) {
            return failure(`${ac.callsign}: route does not cross runway ${runway}.`);
        }

        const rwy = this.runwayManager.getPhysicalRunway(corridor.index);
        if (rwy && rwy.ownership === 'RETURN_PENDING') {
            return failure(`Cannot cross runway ${runway}: runway is returning to Tower.`);
        }

        // In split-role mode, crossing a Tower-controlled runway requires valid Tower approval
        if (rwy && rwy.ownership === 'TOWER' && this.delegation && this.delegation.role !== CONTROLLER_ROLE.COMBINED) {
            const approval = this.coordinationManager
                ? this.coordinationManager.getValidApprovalForCross(
                    ac.id,
                    corridor.index,
                    crossingIdx,
                    ac.routeRevision || 0,
                    this.clock.simTimeSec
                )
                : null;
            if (!approval) {
                return failure(
                    `${ac.callsign}: Tower crossing approval required for runway ${runway}. Use REQCROSS ${ac.callsign} ${runway}.`
                );
            }
            this.coordinationManager.markCrossingInProgress(approval.id);
        }

        const avail = this.runwayManager.checkAvailability(corridor.index, ac.id, 'CROSSING');
        if (!avail.ok) {
            return failure(`Cannot cross runway ${runway}: ${avail.reason}.`);
        }

        this.runwayManager.reserve(corridor.index, ac, 'CROSSING');
        this.clearanceManager.issue({
            aircraftId: ac.id,
            callsign: ac.callsign,
            type: CLEARANCE_TYPE.CROSS_RUNWAY,
            controller: rwy && rwy.ownership === 'GROUND_RELEASED' ? 'GND' : 'TWR',
            simTimeSec: this.clock.simTimeSec,
            target: { runwayIndex: corridor.index, runway }
        });
        ac.manualHold = false;
        ac.holdShortTarget = null;
        ac.groundOperationalState = S.CROSSING_RUNWAY;
        this._readback(ac, `Cross runway ${speakRunway(runway)}`);

        return response(true, `${ac.callsign}: cleared to cross runway ${runway}.`);
    }

    _cmdReqCross({ callsign, runway }, context = {}) {
        if (!this.runwayManager || !this.coordinationManager || !this.graph) {
            return failure('Coordination requires an operational runway manager.');
        }
        const ac = this.aircraft.findByCallsign(callsign);
        if (!ac) return failure(`Unknown aircraft callsign: ${callsign}`);
        if (!ac.assignedRoute) return failure(`${ac.callsign} has no active taxi route.`);
        if (ac.currentController !== 'GND') {
            return failure(`${ac.callsign} is not under Ground control.`);
        }
        const corridor = this.graph.findRunwayCorridor(runway);
        if (!corridor) return failure(`Unknown runway ${runway}.`);
        const rwy = this.runwayManager.getPhysicalRunway(corridor.index);
        if (!rwy || rwy.ownership !== 'TOWER') {
            return failure(`Runway ${runway} is not Tower-controlled (${rwy ? rwy.ownership : 'UNKNOWN'}).`);
        }
        const crossingIdx = (ac.assignedRoute.runwayCrossings || []).findIndex(
            (c) => !c.consumed && c.runwayIndex === corridor.index
        );
        if (crossingIdx < 0) {
            return failure(`${ac.callsign}: taxi route does not cross runway ${runway}.`);
        }

        const res = this.coordinationManager.requestCrossing({
            aircraft: ac,
            runway: rwy,
            crossingOccurrenceIndex: crossingIdx,
            routeRevision: ac.routeRevision || 0,
            simTimeSec: this.clock.simTimeSec,
            requestedBy: context.actor === 'AUTO_GND' ? 'AUTO_GND' : 'GND'
        });
        if (!res.ok) return failure(res.error);
        this._syncViews();
        return response(true, `Requested crossing runway ${rwy.name} for ${ac.callsign}.`, { request: res.request });
    }

    _cmdCancelReq({ callsign, runway }) {
        if (!this.runwayManager || !this.coordinationManager || !this.graph) {
            return failure('Coordination unavailable.');
        }
        const ac = this.aircraft.findByCallsign(callsign);
        if (!ac) return failure(`Unknown aircraft callsign: ${callsign}`);
        const corridor = this.graph.findRunwayCorridor(runway);
        if (!corridor) return failure(`Unknown runway ${runway}.`);
        const res = this.coordinationManager.cancelCrossing(ac.id, corridor.index, {
            runwayManager: this.runwayManager,
            simTimeSec: this.clock.simTimeSec
        });
        if (!res.ok) return failure(res.error);
        this._syncViews();
        return response(true, `Cancelled crossing request runway ${corridor.name} for ${ac.callsign}.`, { request: res.request });
    }

    _cmdReqRelease(runway, context = {}) {
        if (!this.runwayManager || !this.coordinationManager) {
            return failure('Runway manager unavailable.');
        }
        const rwy = this.runwayManager.getPhysicalRunway(runway);
        if (!rwy) return failure(`Unknown runway ${runway}.`);
        const check = this.runwayManager.canReleaseToGround(
            rwy.index,
            this.getAircraft(),
            this.coordinationManager.getPendingCrossings()
        );
        if (!check.ok) {
            return failure(`Cannot release runway ${rwy.name}: ${check.reason}`);
        }
        const res = this.coordinationManager.requestRelease({
            runway: rwy,
            runwayManager: this.runwayManager,
            simTimeSec: this.clock.simTimeSec,
            requestedBy: context.actor === 'AUTO_GND' ? 'AUTO_GND' : 'GND'
        });
        if (!res.ok) return failure(res.error);

        // In COMBINED or GROUND_ONLY (AI Tower immediate check), evaluate release if safe
        if (this.delegation && (this.delegation.role === CONTROLLER_ROLE.COMBINED || this.delegation.role === CONTROLLER_ROLE.GROUND_ONLY)) {
            const approved = this.coordinationManager.approveRelease(res.request.id, {
                runwayManager: this.runwayManager,
                aircraftList: this.getAircraft(),
                simTimeSec: this.clock.simTimeSec,
                controller: this.delegation.role === CONTROLLER_ROLE.COMBINED ? 'COMBINED' : 'AUTO_TWR'
            });
            if (!approved.ok) return failure(approved.error);
            this._syncViews();
            return response(true, `Runway ${rwy.name} released to Ground.`, { runway: rwy });
        }

        this._syncViews();
        return response(true, `Requested release of runway ${rwy.name} from Tower.`, { request: res.request });
    }

    _cmdReturnRwy(runway, context = {}) {
        if (!this.runwayManager || !this.coordinationManager) return failure('Runway manager unavailable.');
        const rwy = this.runwayManager.getPhysicalRunway(runway);
        if (!rwy) return failure(`Unknown runway ${runway}.`);
        const res = this.coordinationManager.requestReturnToTower(rwy, {
            runwayManager: this.runwayManager,
            aircraftList: this.getAircraft(),
            simTimeSec: this.clock.simTimeSec,
            initiatedBy: context.actor === 'AUTO_GND' ? 'AUTO_GND' : 'GND'
        });
        if (!res.ok) return failure(res.error);
        this._syncViews();
        return response(
            true,
            res.completed
                ? `Runway ${rwy.name} returned to Tower.`
                : `Runway ${rwy.name} return pending: ${res.reason}`,
            res
        );
    }

    _requireTowerAuthority(context = {}) {
        const actor = context.actor || 'PLAYER';
        if (actor === 'PLAYER' && this.delegation && this.delegation.role === CONTROLLER_ROLE.GROUND_ONLY) {
            return 'Tower controls coordination approvals in Ground-only mode.';
        }
        return null;
    }

    _cmdApproveCross({ callsign, runway }, context = {}) {
        const authErr = this._requireTowerAuthority(context);
        if (authErr) return failure(authErr);
        const ac = this.aircraft.findByCallsign(callsign);
        if (!ac) return failure(`Unknown aircraft callsign: ${callsign}`);
        const corridor = this.graph.findRunwayCorridor(runway);
        if (!corridor) return failure(`Unknown runway ${runway}.`);
        const req = this.coordinationManager.getCrossingForAircraft(ac.id, corridor.index);
        if (!req) return failure(`No pending crossing request for ${ac.callsign} on runway ${runway}.`);
        const res = this.coordinationManager.approveCrossing(req.id, {
            runwayManager: this.runwayManager,
            simTimeSec: this.clock.simTimeSec,
            controller: 'TWR'
        });
        if (!res.ok) return failure(res.error);
        this._syncViews();
        return response(true, `Crossing runway ${corridor.name} approved for ${ac.callsign}.`, { request: res.request });
    }

    _cmdDenyCross({ callsign, runway }, context = {}) {
        const authErr = this._requireTowerAuthority(context);
        if (authErr) return failure(authErr);
        const ac = this.aircraft.findByCallsign(callsign);
        if (!ac) return failure(`Unknown aircraft callsign: ${callsign}`);
        const corridor = this.graph.findRunwayCorridor(runway);
        if (!corridor) return failure(`Unknown runway ${runway}.`);
        const req = this.coordinationManager.getCrossingForAircraft(ac.id, corridor.index);
        if (!req) return failure(`No active crossing request for ${ac.callsign} on runway ${runway}.`);
        const res = this.coordinationManager.denyCrossing(req.id, 'Traffic', {
            runwayManager: this.runwayManager,
            simTimeSec: this.clock.simTimeSec,
            controller: 'TWR'
        });
        if (!res.ok) return failure(res.error);
        this._syncViews();
        return response(true, `Denied crossing runway ${corridor.name} for ${ac.callsign}.`, { request: res.request });
    }

    _cmdStandbyCross({ callsign, runway }, context = {}) {
        const authErr = this._requireTowerAuthority(context);
        if (authErr) return failure(authErr);
        const ac = this.aircraft.findByCallsign(callsign);
        if (!ac) return failure(`Unknown aircraft callsign: ${callsign}`);
        const corridor = this.graph.findRunwayCorridor(runway);
        if (!corridor) return failure(`Unknown runway ${runway}.`);
        const req = this.coordinationManager.getCrossingForAircraft(ac.id, corridor.index);
        if (!req) return failure(`No pending crossing request for ${ac.callsign} on runway ${runway}.`);
        const res = this.coordinationManager.standbyCrossing(req.id, 'Tower standby', this.clock.simTimeSec, 'TWR');
        if (!res.ok) return failure(res.error);
        this._syncViews();
        return response(true, `Standby crossing runway ${corridor.name} for ${ac.callsign}.`, { request: res.request });
    }

    _cmdApproveRelease(runway, context = {}) {
        const authErr = this._requireTowerAuthority(context);
        if (authErr) return failure(authErr);
        const rwy = this.runwayManager.getPhysicalRunway(runway);
        if (!rwy) return failure(`Unknown runway ${runway}.`);
        const res = this.coordinationManager.approveRelease(rwy.index, {
            runwayManager: this.runwayManager,
            aircraftList: this.getAircraft(),
            simTimeSec: this.clock.simTimeSec,
            controller: 'TWR'
        });
        if (!res.ok) return failure(res.error);
        this._syncViews();
        return response(true, `Approved release of runway ${rwy.name} to Ground.`, { runway: rwy });
    }

    _cmdDenyRelease(runway, context = {}) {
        const authErr = this._requireTowerAuthority(context);
        if (authErr) return failure(authErr);
        const rwy = this.runwayManager.getPhysicalRunway(runway);
        if (!rwy) return failure(`Unknown runway ${runway}.`);
        const res = this.coordinationManager.denyRelease(rwy.index, 'Tower traffic', {
            runwayManager: this.runwayManager,
            simTimeSec: this.clock.simTimeSec,
            controller: 'TWR'
        });
        if (!res.ok) return failure(res.error);
        this._syncViews();
        return response(true, `Denied release of runway ${rwy.name}.`, { request: res.request });
    }

    _cmdReqRwyReturn(runway, context = {}) {
        const authErr = this._requireTowerAuthority(context);
        if (authErr) return failure(authErr);
        const rwy = this.runwayManager.getPhysicalRunway(runway);
        if (!rwy) return failure(`Unknown runway ${runway}.`);
        const res = this.coordinationManager.promptReturnFromTower(rwy, {
            simTimeSec: this.clock.simTimeSec,
            controller: 'TWR'
        });
        if (!res.ok) return failure(res.error);
        this._syncViews();
        return response(true, `Requested Ground to return runway ${rwy.name}.`, { runway: rwy });
    }

    _cmdCoordSummary() {
        const crossings = this.coordinationManager ? this.coordinationManager.getPendingCrossings() : [];
        const releases = this.coordinationManager ? this.coordinationManager.getPendingReleases() : [];
        const lines = [
            `Active crossings (${crossings.length}): ${crossings.map((c) => `${c.callsign}@${c.runwayName}[${c.status}]`).join(', ') || 'NONE'}`,
            `Pending releases (${releases.length}): ${releases.map((r) => `${r.runwayName}[${r.status}]`).join(', ') || 'NONE'}`
        ];
        return response(true, lines.join('\n'), { crossings, releases });
    }

    _cmdRwyStatus() {
        const summary = this.runwayManager ? this.runwayManager.getSummary() : [];
        const lines = summary.map((r) => `  RWY ${r.name}: ownership=${r.ownership}, status=${r.status}, occ=[${r.occupants.join(',')}]`);
        return response(true, `Runway status:\n${lines.join('\n') || '  NONE'}`, { runways: summary });
    }

    _cmdGiveWay(ac, targetCallsign) {
        const target = this.aircraft.findByCallsign(targetCallsign);
        if (!target) return failure(`Give-way target ${targetCallsign} does not exist.`);

        ac.giveWayTargetCallsign = target.callsign;
        this.clearanceManager.issue({
            aircraftId: ac.id,
            callsign: ac.callsign,
            type: CLEARANCE_TYPE.GIVE_WAY,
            simTimeSec: this.clock.simTimeSec,
            target: target.callsign
        });
        this._readback(ac, `Giving way to ${speakCallsign(target.callsign)}`);

        return response(true, `${ac.callsign}: give way to ${target.callsign}.`);
    }

    _cmdFollow(ac, targetCallsign) {
        const target = this.aircraft.findByCallsign(targetCallsign);
        if (!target) return failure(`Follow target ${targetCallsign} does not exist.`);

        ac.followTargetCallsign = target.callsign;
        this.clearanceManager.issue({
            aircraftId: ac.id,
            callsign: ac.callsign,
            type: CLEARANCE_TYPE.FOLLOW,
            simTimeSec: this.clock.simTimeSec,
            target: target.callsign
        });
        this._readback(ac, `Following ${speakCallsign(target.callsign)}`);

        return response(true, `${ac.callsign}: following ${target.callsign}.`);
    }

    _cmdLineUp(ac, runway) {
        if (!this.runwayManager || !this.graph) return failure('Runway management unavailable.');
        if (![S.HOLDING_AT_RUNWAY, S.HOLDING_SHORT, S.TAXIING].includes(ac.groundOperationalState)) {
            return failure(`${ac.callsign} is not at a runway holding point (${ac.groundOperationalState}).`);
        }
        const corridor = this.graph.findRunwayCorridor(runway);
        if (!corridor) return failure(`Unknown runway ${runway}.`);
        const avail = this.runwayManager.checkAvailability(corridor.index, ac.id, 'LINEUP');
        if (!avail.ok) return failure(`Cannot line up runway ${runway}: ${avail.reason}.`);

        ac.assignedRunway = runway;
        ac.lineupCleared = true;
        ac.groundOperationalState = S.LINING_UP;
        this.runwayManager.reserve(corridor.index, ac, 'LINEUP');
        this.clearanceManager.issue({
            aircraftId: ac.id,
            callsign: ac.callsign,
            type: CLEARANCE_TYPE.LINE_UP,
            controller: 'TWR',
            simTimeSec: this.clock.simTimeSec,
            target: runway
        });
        this._readback(ac, `Line up and wait runway ${speakRunway(runway)}`);

        return response(true, `${ac.callsign}: line up and wait runway ${runway}.`);
    }

    _cmdTakeoff(ac, runway) {
        if (!this.runwayManager || !this.graph) return failure('Runway management unavailable.');
        if (![S.HOLDING_AT_RUNWAY, S.LINING_UP, S.LINED_UP].includes(ac.groundOperationalState)) {
            return failure(`${ac.callsign} is not ready for takeoff (${ac.groundOperationalState}).`);
        }
        const corridor = this.graph.findRunwayCorridor(runway);
        if (!corridor) return failure(`Unknown runway ${runway}.`);
        if (corridor.lengthMeters < ac.performance.minRunwayLengthM) {
            return failure(`Runway ${runway} (${corridor.lengthMeters}m) is too short for ${ac.aircraftType}.`);
        }
        const avail = this.runwayManager.checkAvailability(corridor.index, ac.id, 'TAKEOFF');
        if (!avail.ok) return failure(`Cannot clear takeoff runway ${runway}: ${avail.reason}.`);

        ac.assignedRunway = runway;
        ac.takeoffCleared = true;
        ac.clearanceStatus = 'TAKEOFF';
        this.runwayManager.reserve(corridor.index, ac, 'TAKEOFF');
        this.clearanceManager.issue({
            aircraftId: ac.id,
            callsign: ac.callsign,
            type: CLEARANCE_TYPE.TAKEOFF,
            controller: 'TWR',
            simTimeSec: this.clock.simTimeSec,
            target: runway
        });

        if (ac.groundOperationalState === S.LINED_UP) {
            ac.groundOperationalState = S.TAKEOFF_ROLL;
            ac.movementState = MOVEMENT_STATE.TAKEOFF;
        } else {
            ac.groundOperationalState = S.LINING_UP;
        }
        this._readback(ac, `Cleared for takeoff runway ${speakRunway(runway)}`);

        return response(true, `${ac.callsign}: cleared for takeoff runway ${runway}.`);
    }

    _cmdCancelTakeoff(ac) {
        if (ac.groundOperationalState === S.AIRBORNE) {
            return failure(`${ac.callsign} is already airborne.`);
        }
        ac.takeoffCleared = false;
        ac.groundSpeed = 0;
        ac.groundOperationalState = S.LINED_UP;
        ac.movementState = MOVEMENT_STATE.STATIONARY;
        this._readback(ac, 'Takeoff clearance cancelled, holding');

        return response(true, `${ac.callsign}: takeoff clearance cancelled.`);
    }

    _cmdRejectTakeoff(ac) {
        if (ac.groundOperationalState !== S.TAKEOFF_ROLL) {
            return failure(`${ac.callsign} is not in takeoff roll.`);
        }
        ac.takeoffCleared = false;
        ac.groundSpeed = 0;
        ac.groundOperationalState = S.LINED_UP;
        ac.movementState = MOVEMENT_STATE.STATIONARY;
        this._readback(ac, 'Stopping, rejecting takeoff');

        return response(true, `${ac.callsign}: rejected takeoff.`);
    }

    _cmdLand(ac, runway) {
        if (!this.runwayManager || !this.graph) return failure('Runway management unavailable.');
        if (ac.operationalPhase !== OPERATIONAL_PHASE.ARRIVAL ||
            ![S.INBOUND, S.FINAL_APPROACH].includes(ac.groundOperationalState)) {
            return failure(`${ac.callsign} is not on approach.`);
        }
        if (ac.assignedRunway && ac.assignedRunway !== runway) {
            return failure(`${ac.callsign} is established on runway ${ac.assignedRunway}, not ${runway}.`);
        }
        const avail = this.runwayManager.checkAvailability(runway, ac.id, 'LANDING');
        if (!avail.ok) {
            return failure(`Cannot clear landing runway ${runway}: ${avail.reason}.`);
        }

        ac.landingCleared = true;
        ac.groundOperationalState = S.LANDING_CLEARED;
        ac.clearanceStatus = 'LAND';
        this.runwayManager.reserve(runway, ac, 'LANDING');
        this.clearanceManager.issue({
            aircraftId: ac.id,
            callsign: ac.callsign,
            type: CLEARANCE_TYPE.LANDING,
            controller: 'TWR',
            simTimeSec: this.clock.simTimeSec,
            target: runway
        });
        this._readback(ac, `Cleared to land runway ${speakRunway(runway)}`);

        return response(true, `${ac.callsign}: cleared to land runway ${runway}.`);
    }

    _cmdGoAround(ac) {
        if (![S.INBOUND, S.FINAL_APPROACH, S.LANDING_CLEARED].includes(ac.groundOperationalState)) {
            return failure(`${ac.callsign} is not on final approach.`);
        }
        ac.landingCleared = false;
        ac.groundOperationalState = S.GOING_AROUND;
        ac.verticalSpeedFpm = 1800;
        if (this.runwayManager) this.runwayManager.releaseReservation(ac.id);
        this.metrics.goArounds += 1;
        this._readback(ac, 'Going around');

        return response(true, `${ac.callsign}: executing go-around.`);
    }

    _cmdVacate(ac, target) {
        if (ac.operationalPhase !== OPERATIONAL_PHASE.ARRIVAL) {
            return failure(`${ac.callsign} is not an arrival.`);
        }
        if (['LEFT', 'RIGHT', 'WHENABLE'].includes(target)) {
            ac.requestedExitSide = target;
        } else {
            ac.requestedExitTaxiway = target;
        }
        this._readback(ac, `Vacate ${target}`);

        return response(true, `${ac.callsign}: vacate ${target} acknowledged.`);
    }

    _cmdReassignBay(ac, bay) {
        if (!this.parkingManager) return failure('Parking manager unavailable.');
        const resolved = this.parkingManager.resolveStand(bay);
        if (!resolved.ok) return failure(resolved.error);
        const compat = this.parkingManager.validateCompatibility(resolved.stand, ac, {
            callsign: ac.callsign,
            phase: ac.operationalPhase,
            operationCategory: ac.operationCategory,
            airlineCode: ac.airlineCode
        });
        if (!compat.compatible) {
            return failure(compat.reasons[0]);
        }
        if (ac.assignedStandId) this.parkingManager.release(ac.assignedStandId, ac.callsign);
        ac.assignedStandId = resolved.stand.standId;
        ac.parkingBayIdentifier = resolved.stand.identifier;
        this.parkingManager.reserve(resolved.stand.standId, ac.callsign);

        return response(true, `${ac.callsign}: reassigned to bay ${resolved.stand.identifier}.`);
    }

    _cmdContact(ac, { facility, frequency }) {
        ac.currentController = facility;
        if (frequency) ac.assignedFrequency = frequency;
        this._readback(ac, `Contacting ${facility}${frequency ? ` ${frequency}` : ''}`);

        return response(true, `${ac.callsign}: contacting ${facility}.`);
    }

    spawnOperationalDeparture({
        callsign,
        aircraftType,
        stand,
        assignedRunway,
        destinationIcao = null,
        operationCategory = null,
        airlineCode = null
    }) {
        this.parkingManager.occupy(stand.standId, callsign);
        const proc = stand.departureProcedure || 'STARTUP_ONLY';
        const initialState = proc === 'PUSH_AND_START' ? S.REQUESTING_PUSHSTART : S.REQUESTING_STARTUP;
        const ac = new GroundAircraftModel({
            id: `ground_ac_${this._nextAircraftNumber}`,
            callsign,
            aircraftType,
            departureIcao: this.departureIcao,
            destinationIcao,
            assignedRunway,
            parkingBayIdentifier: stand.identifier,
            assignedStandId: stand.standId,
            occupiedStandId: stand.standId,
            departureProcedure: proc,
            operationCategory,
            airlineCode,
            latitude: stand.latitude,
            longitude: stand.longitude,
            localRadarCoordinates: { x: stand.x, y: stand.y },
            heading: stand.heading,
            operationalPhase: OPERATIONAL_PHASE.DEPARTURE,
            groundOperationalState: initialState,
            engineState: ENGINE_STATE.OFF,
            movementState: MOVEMENT_STATE.STATIONARY
        });
        this._nextAircraftNumber += 1;
        this.aircraft.add(ac);
        this._onAircraftEvent(proc === 'PUSH_AND_START' ? 'REQUEST_PUSHSTART' : 'REQUEST_STARTUP', ac);
        this._syncViews();

        return ac;
    }

    spawnOperationalArrival({
        callsign,
        aircraftType,
        assignedRunway,
        stand = null,
        localRadarCoordinates,
        heading,
        groundSpeed,
        altitudeFt
    }) {
        if (stand && this.parkingManager) {
            this.parkingManager.reserve(stand.standId, callsign);
        }
        const ac = new GroundAircraftModel({
            id: `ground_ac_${this._nextAircraftNumber}`,
            callsign,
            aircraftType,
            departureIcao: 'ZZZZ',
            destinationIcao: this.departureIcao,
            assignedRunway,
            parkingBayIdentifier: stand ? stand.identifier : null,
            assignedStandId: stand ? stand.standId : null,
            localRadarCoordinates,
            heading,
            groundSpeed,
            altitudeFt,
            operationalPhase: OPERATIONAL_PHASE.ARRIVAL,
            groundOperationalState: S.FINAL_APPROACH,
            engineState: ENGINE_STATE.RUNNING,
            movementState: MOVEMENT_STATE.APPROACH,
            currentController: 'TWR'
        });
        this._nextAircraftNumber += 1;
        this.aircraft.add(ac);
        this._onAircraftEvent('ESTABLISHED_FINAL', ac);
        this._syncViews();

        return ac;
    }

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

    getAircraft() {
        return this.aircraft.list.slice();
    }

    getRadarTargets() {
        return [...this.radarTargets.values()];
    }

    getStrips() {
        return [...this.strips.values()];
    }

    updateAircraft(callsign, updates = {}) {
        const aircraft = this.aircraft.findByCallsign(callsign);
        if (!aircraft) {
            return failure(`Unknown aircraft callsign: ${callsign}`);
        }
        const immutableKeys = ['id', 'callsign', 'aircraftType', 'parkingBayIdentifier', 'bay', 'gate', 'departureIcao'];
        const blocked = immutableKeys.find((key) => updates[key] !== undefined);
        if (blocked) {
            return failure(`Cannot modify immutable aircraft field: ${blocked}`);
        }
        aircraft.update(updates);
        this._syncViews();

        return response(true, `Updated ${aircraft.callsign}.`, { aircraft });
    }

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

    _getParkingFeatures() {
        if (typeof this.groundAirport.getFeaturesByType === 'function') {
            return this.groundAirport.getFeaturesByType(GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION);
        }
        if (Array.isArray(this.groundAirport.aircraftParkingPositions)) {
            return this.groundAirport.aircraftParkingPositions;
        }

        return [];
    }

    _registerBayAlias(alias, identifier) {
        const key = normaliseCode(alias);
        if (!key || this._bayAliases.has(key)) return;
        this._bayAliases.set(key, identifier);
    }

    _findBay(identifier) {
        const key = this._bayAliases.get(normaliseCode(identifier));

        return key ? this._bays.get(key) : null;
    }

    _bayInfo(bayIdentifier) {
        if (!this.parkingManager) return failure('Parking manager unavailable.');
        const resolved = this.parkingManager.resolveStand(bayIdentifier);
        if (!resolved.ok) return failure(resolved.error);
        const s = resolved.stand;
        const overridden = Object.keys(s.userOverrides || {}).length > 0;
        const occ = s.occupiedBy ? `occupied by ${s.occupiedBy}` : (s.reservedBy ? `reserved for ${s.reservedBy}` : 'available');
        const msg = [
            `Bay ${s.identifier} (${s.standId})${overridden ? ' [OVERRIDDEN]' : ''}:`,
            `  Operation: ${s.operationType} (${s.metadataProvenance.operationType})`,
            `  Max Size: Code ${s.maxWidthCode || 'UNCLASSIFIED'} (${s.metadataProvenance.widthCode})`,
            `  Procedure: ${s.departureProcedure} (${s.metadataProvenance.departureProcedure})`,
            `  Airlines: ${s.allowedAirlines.length ? s.allowedAirlines.join(', ') : 'ANY'}`,
            `  Status: ${s.unavailable ? 'UNAVAILABLE' : occ}`
        ].join('\n');

        return response(true, msg, { stand: s });
    }

    _setBay({ bay, field, value }) {
        const updates = {};
        if (field === 'TYPE') updates.operationType = value;
        else if (field === 'SIZE') updates.maxWidthCode = value;
        else if (field === 'PROCEDURE') updates.departureProcedure = value;

        const res = this.updateStandMetadata(bay, updates);
        if (!res.ok) return failure(res.error);
        const s = res.stand;
        return response(
            true,
            `Updated bay ${s.identifier}: type=${s.operationType}, size=${s.maxWidthCode || 'UNCLASSIFIED'}, procedure=${s.departureProcedure}.`,
            { stand: s }
        );
    }

    _resetBay(bayIdentifier) {
        const res = this.resetStandMetadata(bayIdentifier);
        if (!res.ok) return failure(res.error);
        const s = res.stand;
        return response(
            true,
            `Reset bay ${s.identifier} to source defaults (type=${s.operationType}, size=${s.maxWidthCode || 'UNCLASSIFIED'}, procedure=${s.departureProcedure}).`,
            { stand: s }
        );
    }

    updateStandMetadata(identifierOrId, updates = {}) {
        if (!this.parkingManager) return { ok: false, error: 'Parking manager unavailable.' };
        const res = this.parkingManager.setStandMetadata(identifierOrId, updates);
        if (!res.ok) return res;
        this.parkingConfigStore.saveFromParkingManager(
            this.parkingManager,
            this.departureIcao,
            this.parkingManager.provider
        );
        this._syncViews();
        return res;
    }

    resetStandMetadata(identifierOrId) {
        if (!this.parkingManager) return { ok: false, error: 'Parking manager unavailable.' };
        const res = this.parkingManager.resetStandMetadata(identifierOrId);
        if (!res.ok) return res;
        this.parkingConfigStore.saveFromParkingManager(
            this.parkingManager,
            this.departureIcao,
            this.parkingManager.provider
        );
        this._syncViews();
        return res;
    }

    exportParkingConfig() {
        return this.parkingConfigStore.exportConfig(
            this.parkingManager,
            this.departureIcao,
            this.parkingManager ? this.parkingManager.provider : 'xplane-gateway'
        );
    }

    importParkingConfig(jsonInput) {
        const res = this.parkingConfigStore.importConfig(
            jsonInput,
            this.parkingManager,
            this.departureIcao,
            this.parkingManager ? this.parkingManager.provider : 'xplane-gateway'
        );
        if (res.ok) {
            this.unmatchedParkingOverrides = res.unmatchedOverrides || [];
            this._syncViews();
        }
        return res;
    }

    _listBays() {
        const bays = this.listBays();
        if (bays.length === 0) {
            return response(true, 'No parking bays are available for this airport.', { bays });
        }

        const lines = bays.map((bay) => {
            const stand = this.parkingManager ? this.parkingManager.stands.get(bay.id) : null;
            const occupancy = bay.occupiedBy ? `occupied by ${bay.occupiedBy}` : 'available';
            if (!stand) return `  ${bay.identifier} (${occupancy})`;
            const mark = Object.keys(stand.userOverrides || {}).length > 0 ? '*' : '';
            return `  ${bay.identifier}${mark} [${stand.operationType} | Code ${stand.maxWidthCode || '?'} | ${stand.departureProcedure}] (${occupancy})`;
        });

        return response(true, `Parking bays:\n${lines.join('\n')}`, { bays });
    }

    _spawn(args) {
        const {
            callsign,
            aircraftType,
            bay: bayIdentifier,
            destination: destinationIcao
        } = args;

        if (!callsign) return failure('Cannot spawn aircraft: a callsign is required.');
        if (!aircraftType) return failure(`Cannot spawn ${callsign}: an aircraft type is required.`);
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

        let standId = null;
        if (this.parkingManager) {
            const resolved = this.parkingManager.resolveStand(bay.identifier);
            if (resolved.ok) {
                const hasTaxiways = Boolean(this.graph && this.graph.edges && this.graph.edges.length > 0);
                const compat = this.parkingManager.validateCompatibility(resolved.stand, aircraftType, {
                    callsign,
                    phase: 'DEPARTURE',
                    requireConnected: hasTaxiways,
                    devOverride: Boolean(args.devOverride)
                });
                if (!compat.compatible) {
                    return failure(`Cannot spawn ${callsign} (${aircraftType}) at bay ${bay.identifier}: ${compat.reasons[0]}`);
                }
                standId = resolved.stand.standId;
                this.parkingManager.occupy(standId, callsign);
            }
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
            assignedStandId: standId,
            occupiedStandId: standId,
            assignedRunway: this.assignedRunway
        });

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

    _despawn(args) {
        const callsign = normaliseCode(args.callsign);
        const aircraft = callsign ? this.aircraft.findByCallsign(callsign) : null;

        if (!aircraft) {
            return failure(`Cannot despawn ${callsign || 'UNKNOWN'}: no ground aircraft with that callsign.`);
        }

        this.aircraft.removeByCallsign(callsign);
        const bay = this._findBay(aircraft.parkingBayIdentifier);
        if (bay && bay.occupiedBy === callsign) bay.occupiedBy = null;
        if (this.parkingManager && aircraft.occupiedStandId) {
            this.parkingManager.release(aircraft.occupiedStandId, callsign);
        }
        if (this.runwayManager) this.runwayManager.releaseReservation(aircraft.id);
        this._syncViews();

        return response(
            true,
            `Despawned ${callsign}; bay ${aircraft.parkingBayIdentifier || 'UNKNOWN'} is available.`,
            { aircraft }
        );
    }

    _clearTraffic() {
        const removed = this.aircraft.clear();
        this._bays.forEach((bay) => { bay.occupiedBy = null; });
        if (this.parkingManager) {
            this.parkingManager.stands.forEach((s) => {
                s.occupiedBy = null;
                s.reservedBy = null;
            });
        }
        if (this.runwayManager) {
            this.runwayManager.physicalRunways.forEach((r) => {
                r.reservation = null;
                r.occupants.clear();
            });
        }
        this._syncViews();

        return response(
            true,
            `Cleared ${removed.length} ground aircraft. All bays are available.`,
            { aircraft: removed }
        );
    }

    _syncViews() {
        this.radarTargets = new Map();
        this.strips = new Map();

        this.aircraft.list.forEach((aircraft) => {
            if (this.coordinationManager) {
                const activeReq = this.coordinationManager.getCrossingForAircraft(aircraft.id);
                aircraft.crossingStatus = activeReq ? `${activeReq.runwayName}:${activeReq.status}` : null;
            }
            this.radarTargets.set(aircraft.callsign, {
                id: aircraft.id,
                callsign: aircraft.callsign,
                aircraftType: aircraft.aircraftType,
                x: aircraft.localRadarCoordinates.x,
                y: aircraft.localRadarCoordinates.y,
                heading: aircraft.heading,
                groundSpeed: aircraft.groundSpeed,
                altitudeFt: aircraft.altitudeFt,
                status: aircraft.groundOperationalState,
                operationalState: aircraft.groundOperationalState,
                controller: aircraft.currentController,
                bay: aircraft.parkingBayIdentifier,
                warningFlags: aircraft.warningFlags
            });

            this.strips.set(aircraft.callsign, {
                id: aircraft.id,
                callsign: aircraft.callsign,
                aircraftType: aircraft.aircraftType,
                departureIcao: aircraft.departureIcao,
                destinationIcao: aircraft.destinationIcao,
                parkingBayIdentifier: aircraft.parkingBayIdentifier,
                assignedRunway: aircraft.assignedRunway,
                flightRules: aircraft.flightRules,
                assignedSid: aircraft.assignedSid,
                clearedFlightLevel: aircraft.clearedFlightLevel,
                stripQueue: aircraft.stripQueue,
                groundOperationalState: aircraft.groundOperationalState,
                currentController: aircraft.currentController,
                taxiInstruction: aircraft.taxiInstruction,
                holdingPoint: aircraft.holdingPoint,
                clearanceStatus: aircraft.clearanceStatus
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
}

export default GroundTrafficSession;
