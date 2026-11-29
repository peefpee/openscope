import ava from 'ava';
import AirportController from '../../src/assets/scripts/client/airport/AirportController';
import DelegationManager from '../../src/assets/scripts/client/controller/DelegationManager';
import RunwayOccupancyManager, {
    RUNWAY_OCCUPANCY_STATE,
    getPhysicalRunwayKey
} from '../../src/assets/scripts/client/airport/runway/RunwayOccupancyManager';
import CommandParser from '../../src/assets/scripts/client/commands/parsers/CommandParser';
import AircraftCommander from '../../src/assets/scripts/client/aircraft/AircraftCommander';
import { FLIGHT_PHASE } from '../../src/assets/scripts/client/constants/aircraftConstants';
import { AIRPORT_JSON_KLAS_MOCK } from './_mocks/airportJsonMock';

ava.beforeEach(() => {
    AirportController.reset();
    DelegationManager.reset();
    RunwayOccupancyManager.reset();
});

ava('RunwayOccupancyManager shares physical runway across reciprocal directions and checks intersecting conflicts', (t) => {
    const data = {
        ...AIRPORT_JSON_KLAS_MOCK,
        icao: 'YBNA',
        name: 'Ballina Byron',
        isDatImport: true,
        fictional: true,
        position: ['S28d50m02.00', 'E153d33m45.00', '7ft'],
        magnetic_north: 11.0,
        runways: [
            {
                name: ['06', '24'],
                name_offset: [[0, 0], [0, 0]],
                end: [
                    ['S28d50m20.00', 'E153d33m10.00', '7ft'],
                    ['S28d49m45.00', 'E153d34m20.00', '7ft']
                ],
                delay: [2, 2],
                ils: [false, false]
            },
            {
                name: ['14', '32'],
                name_offset: [[0, 0], [0, 0]],
                end: [
                    ['S28d49m45.00', 'E153d33m25.00', '7ft'],
                    ['S28d50m20.00', 'E153d34m05.00', '7ft']
                ],
                delay: [2, 2],
                ils: [false, false]
            }
        ]
    };

    AirportController.init('ybna', data, [{ icao: 'ybna', level: 'easy', name: 'Ballina' }]);
    const airport = AirportController.airport_get('ybna');
    const rwy06 = airport.getRunway('06');
    const rwy24 = airport.getRunway('24');
    const rwy14 = airport.getRunway('14');

    t.is(getPhysicalRunwayKey(rwy06), getPhysicalRunwayKey(rwy24));

    const ac1 = { id: 'ac-1', callsign: 'JST461' };
    const ac2 = { id: 'ac-2', callsign: 'QFA540' };

    RunwayOccupancyManager.setOccupancy('ybna', rwy06, RUNWAY_OCCUPANCY_STATE.HOLDING_ON_RUNWAY, ac1);

    // Reciprocal runway 24 sees the same occupancy
    t.is(RunwayOccupancyManager.getOccupancy('ybna', rwy24).aircraftId, 'ac-1');

    // Takeoff on 24 is blocked
    const to24 = RunwayOccupancyManager.canClearForTakeoff(airport, rwy24, ac2, []);
    t.false(to24.allowed);

    // Intersecting runway 14 is also blocked if intersecting
    const rel0614 = airport.getRunwayRelationshipForRunwayNames(rwy06.name, rwy14.name);
    if (rel0614 && rel0614.intersecting) {
        t.false(RunwayOccupancyManager.canClearForTakeoff(airport, rwy14, ac2, []).allowed);
    }

    // Anticipated separation when ac1 is TAKING_OFF and arrival is > 3 NM out
    RunwayOccupancyManager.setOccupancy('ybna', rwy06, RUNWAY_OCCUPANCY_STATE.TAKING_OFF, ac1);
    const farArrival = {
        id: 'ac-3',
        callsign: 'VOZ101',
        relativePosition: [rwy06.relativePosition[0] - 10, rwy06.relativePosition[1] - 10]
    };
    const landCheck = RunwayOccupancyManager.canClearToLand(airport, rwy06, farArrival, []);
    t.true(landCheck.allowed);
    t.true(landCheck.anticipated);

    RunwayOccupancyManager.releaseAircraft('ybna', 'ac-1');
    t.is(RunwayOccupancyManager.getOccupancy('ybna', rwy06).state, RUNWAY_OCCUPANCY_STATE.AVAILABLE);
});

ava('CommandParser and AircraftCommander support delegated runway commands and validation', (t) => {
    const data = {
        ...AIRPORT_JSON_KLAS_MOCK,
        icao: 'YBNA',
        name: 'Ballina Byron',
        isDatImport: true,
        fictional: true,
        position: ['S28d50m02.00', 'E153d33m45.00', '7ft'],
        magnetic_north: 11.0,
        runways: [
            {
                name: ['06', '24'],
                name_offset: [[0, 0], [0, 0]],
                end: [
                    ['S28d50m20.00', 'E153d33m10.00', '7ft'],
                    ['S28d49m45.00', 'E153d34m20.00', '7ft']
                ],
                delay: [2, 2],
                ils: [false, false]
            }
        ]
    };

    AirportController.init('ybna', data, [{ icao: 'ybna', level: 'easy', name: 'Ballina' }]);
    DelegationManager.setTowerEnabled('ybna', false);
    const airport = AirportController.airport_get('ybna');
    const rwy24 = airport.getRunway('24');

    // Verify CommandParser parses all new commands cleanly
    for (const cmd of [
        'JST461 lineup 24',
        'JST461 holdshort 24',
        'JST461 holdposition',
        'JST461 takeoff 24',
        'JST461 canceltakeoff',
        'QFA540 land 24',
        'QFA540 cancelland',
        'QFA540 continue',
        'QFA540 goaround',
        'QFA540 contact gnd 121.7'
    ]) {
        const parsed = new CommandParser(cmd).parse();
        t.true(parsed.args.length >= 1, `Failed to parse: ${cmd}`);
    }

    const commander = new AircraftCommander();
    const dep = {
        id: 'dep-1',
        callsign: 'JST461',
        flightPhase: FLIGHT_PHASE.WAITING,
        groundState: 'HOLDING_SHORT',
        fms: {
            departureRunwayModel: rwy24,
            isRunwayModelValidForSid: () => true,
            getSidIcao: () => 'BNA1',
            getSidName: () => 'Ballina One'
        },
        pilot: { hasDepartureClearance: true },
        isDeparture: () => true,
        isArrival: () => false,
        isAirborne: () => false,
        isOnGround: () => true,
        getOperationalAirport: () => airport,
        lineUpOnRunway: () => { dep.groundState = 'LINED_UP'; },
        takeoff: () => { dep.flightPhase = FLIGHT_PHASE.TAKEOFF; dep.groundState = 'TAKEOFF_ROLL'; },
        abortTakeoff: () => { dep.flightPhase = FLIGHT_PHASE.WAITING; dep.groundState = 'LINED_UP'; }
    };

    // Wrong runway rejected
    const [badRwyOk] = commander.runLineUp(dep, ['16R']);
    t.false(badRwyOk);

    // Line up & takeoff succeed
    const [luOk, luMsg] = commander.runLineUp(dep, ['24']);
    t.true(luOk, JSON.stringify(luMsg));
    t.is(dep.groundState, 'LINED_UP');

    const [toOk] = commander.runTakeoff(dep, ['24']);
    t.true(toOk);
    t.is(dep.flightPhase, FLIGHT_PHASE.TAKEOFF);

    // Cancel takeoff during roll aborts cleanly
    const [abortOk] = commander.runCancelTakeoff(dep);
    t.true(abortOk);
    t.is(dep.flightPhase, FLIGHT_PHASE.WAITING);

    // Arrival Ground handoff validation
    const arr = {
        id: 'arr-1',
        callsign: 'QFA540',
        flightPhase: FLIGHT_PHASE.LANDING,
        vacatedReported: false,
        fms: { arrivalRunwayModel: rwy24 },
        controllerState: { currentController: 'APP' },
        isDeparture: () => false,
        isArrival: () => true,
        isAirborne: () => false,
        isOnGround: () => true,
        isPlayerControlled: () => true,
        getOperationalAirport: () => airport,
        setControllerState: (s) => { arr.controllerState = { ...arr.controllerState, ...s }; },
        setIsRemovable: () => { arr.removable = true; }
    };

    // Cannot transfer to Ground before vacating
    const [earlyGndOk] = commander.runContact(arr, ['gnd', '121.7']);
    t.false(earlyGndOk);

    // Wrong frequency rejected
    arr.vacatedReported = true;
    const [wrongFreqOk] = commander.runContact(arr, ['gnd', '119.9']);
    t.false(wrongFreqOk);

    // Correct Ground frequency succeeds and marks removable
    const [gndOk] = commander.runContact(arr, ['gnd', '121.7']);
    t.true(gndOk);
    t.true(arr.removable);
});
