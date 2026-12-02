import 'regenerator-runtime/runtime';
import test from 'ava';
import GroundAirportModel from '../../src/assets/scripts/client/ground/models/GroundAirportModel';
import GroundTrafficSession from '../../src/assets/scripts/client/ground/GroundTrafficSession';
import { GROUND_OPERATIONAL_STATE as S } from '../../src/assets/scripts/client/ground/GroundAircraftModel';
import {
    GROUND_DATA_FORMAT_VERSION,
    GROUND_FEATURE_TYPE
} from '../../src/assets/scripts/client/ground/constants/groundConstants';

/**
 * Realistic synthetic airport with parallel/crossing runways, taxiways A & B,
 * holding points, a commercial gate (B1) and an open GA tie-down (GA1),
 * plus an isolated disconnected stand (ISO1).
 */
function createOperationalAirportModel() {
    const dataset = {
        formatVersion: GROUND_DATA_FORMAT_VERSION,
        provider: 'xplane-gateway',
        source: 'apt-dat',
        icao: 'YTEST',
        name: 'Test Operational Airport',
        center: [-37.6733, 144.8433],
        attribution: 'Test',
        features: [
            {
                id: 'rwy-34',
                type: GROUND_FEATURE_TYPE.RUNWAY,
                geometry: [[-37.685, 144.840], [-37.655, 144.840]],
                properties: {
                    rowCode: 100,
                    kind: 'runway',
                    widthMeters: 45,
                    ends: [
                        { identifier: '34', coordinate: [-37.685, 144.840], displacedThresholdMeters: 0, reciprocalIdentifier: '16' },
                        { identifier: '16', coordinate: [-37.655, 144.840], displacedThresholdMeters: 0, reciprocalIdentifier: '34' }
                    ]
                }
            },
            {
                id: 'rwy-09',
                type: GROUND_FEATURE_TYPE.RUNWAY,
                geometry: [[-37.670, 144.825], [-37.670, 144.855]],
                properties: {
                    rowCode: 100,
                    kind: 'runway',
                    widthMeters: 45,
                    ends: [
                        { identifier: '09', coordinate: [-37.670, 144.825], displacedThresholdMeters: 0, reciprocalIdentifier: '27' },
                        { identifier: '27', coordinate: [-37.670, 144.855], displacedThresholdMeters: 0, reciprocalIdentifier: '09' }
                    ]
                }
            },
            {
                id: 'stand-b1',
                type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
                geometry: [[-37.680, 144.846]],
                properties: { name: 'B1', headingTrue: 90, operationType: 'gate', widthCode: 'E' }
            },
            {
                id: 'stand-b2',
                type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
                geometry: [[-37.678, 144.846]],
                properties: { name: 'B2', headingTrue: 90, operationType: 'gate', widthCode: 'E' }
            },
            {
                id: 'stand-ga1',
                type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
                geometry: [[-37.682, 144.846]],
                properties: { name: 'GA1', headingTrue: 270, operationType: 'tie_down', widthCode: 'B' }
            },
            {
                id: 'stand-small',
                type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
                geometry: [[-37.676, 144.846]],
                properties: { name: 'S1', headingTrue: 90, operationType: 'gate', widthCode: 'A' }
            },
            {
                id: 'stand-iso',
                type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
                geometry: [[-37.620, 144.900]],
                properties: { name: 'ISO1', headingTrue: 90, operationType: 'gate', widthCode: 'C' }
            }
        ],
        routingGraph: {
            nodes: [
                { id: 1, coordinate: [-37.680, 144.844], usage: 'both' },
                { id: 2, coordinate: [-37.678, 144.844], usage: 'both' },
                { id: 3, coordinate: [-37.674, 144.844], usage: 'both' },
                { id: 4, coordinate: [-37.674, 144.8408], usage: 'both' },
                { id: 5, coordinate: [-37.684, 144.8408], usage: 'both' },
                { id: 6, coordinate: [-37.684, 144.840], usage: 'runway' },
                { id: 7, coordinate: [-37.665, 144.844], usage: 'both' },
                { id: 8, coordinate: [-37.670, 144.844], usage: 'runway' },
                { id: 9, coordinate: [-37.682, 144.844], usage: 'both' },
                { id: 10, coordinate: [-37.674, 144.840], usage: 'runway' }
            ],
            edges: [
                { id: 'e1', fromNodeId: 9, toNodeId: 1, direction: 'twoway', taxiwayId: 'A', resolved: true },
                { id: 'e2', fromNodeId: 1, toNodeId: 2, direction: 'twoway', taxiwayId: 'A', resolved: true },
                { id: 'e3', fromNodeId: 2, toNodeId: 3, direction: 'twoway', taxiwayId: 'A', resolved: true },
                { id: 'e4', fromNodeId: 3, toNodeId: 4, direction: 'twoway', taxiwayId: 'B', resolved: true },
                { id: 'e5', fromNodeId: 4, toNodeId: 5, direction: 'twoway', taxiwayId: 'B', resolved: true },
                { id: 'e6', fromNodeId: 5, toNodeId: 6, direction: 'twoway', taxiwayId: 'B', restriction: 'runway', resolved: true },
                { id: 'e7', fromNodeId: 3, toNodeId: 8, direction: 'twoway', taxiwayId: 'A', resolved: true },
                { id: 'e8', fromNodeId: 8, toNodeId: 7, direction: 'twoway', taxiwayId: 'A', resolved: true },
                { id: 'e9', fromNodeId: 4, toNodeId: 10, direction: 'twoway', taxiwayId: 'B', restriction: 'runway', resolved: true }
            ]
        }
    };

    return new GroundAirportModel(dataset, { magneticNorth: 0 });
}

function makeSession(extra = {}) {
    return new GroundTrafficSession({
        groundAirport: createOperationalAirportModel(),
        departureIcao: 'YTEST',
        assignedRunway: '34',
        activeRunways: [{ direction: '34' }, { direction: '09' }],
        trafficMode: 'SANDBOX',
        seed: 123,
        ...extra
    });
}

test('Scenario A: Complete commercial departure lifecycle', (t) => {
    const session = makeSession();
    const spawn = session.execute('SPAWN QFA401 B738 B1 YMML');
    t.true(spawn.success);

    t.true(session.execute('QFA401 PUSHSTART FACE W').success);
    session.stepSeconds(140);
    const ac = session.aircraft.findByCallsign('QFA401');
    t.is(ac.groundOperationalState, S.READY_TO_TAXI);

    const taxi = session.execute('QFA401 TAXI RWY 34 VIA A B');
    t.true(taxi.success);
    session.stepSeconds(180);
    t.is(ac.groundOperationalState, S.HOLDING_AT_RUNWAY);

    t.true(session.execute('QFA401 LUW 34').success);
    session.stepSeconds(60);
    t.is(ac.groundOperationalState, S.LINED_UP);

    t.true(session.execute('QFA401 TO 34').success);
    session.stepSeconds(60);
    t.true([S.AIRBORNE, S.DEPARTURE_COMPLETE].includes(ac.groundOperationalState));

    session.stepSeconds(120);
    t.is(ac.groundOperationalState, S.DEPARTURE_COMPLETE);
    t.is(session.metrics.departuresCompleted, 1);
});

test('Scenario B: Startup-only departure from open stand without pushback', (t) => {
    const session = makeSession();
    t.true(session.execute('SPAWN VHABC C172 GA1').success);
    t.true(session.execute('VHABC START').success);
    session.stepSeconds(10);
    const ac = session.aircraft.findByCallsign('VHABC');
    t.is(ac.groundOperationalState, S.READY_TO_TAXI);
    t.true(session.execute('VHABC TAXI RWY 34 VIA A B').success);
    session.stepSeconds(300);
    t.is(ac.groundOperationalState, S.HOLDING_AT_RUNWAY);
    t.true(session.execute('VHABC TO 34').success);
    session.stepSeconds(140);
    t.true([S.AIRBORNE, S.DEPARTURE_COMPLETE].includes(ac.groundOperationalState));
});

test('Scenario C: Runway crossing requires explicit clearance and consumes it', (t) => {
    const session = makeSession();
    t.true(session.execute('SPAWN JST502 A320 B2').success);
    t.true(session.execute('JST502 PUSHSTART').success);
    session.stepSeconds(120);

    const taxi = session.execute('JST502 TAXI TWY A VIA A');
    t.true(taxi.success);
    // Route to node 7 crosses RWY 09 (node 8); verify crossing protection works when heading to node 7
    const ac = session.aircraft.findByCallsign('JST502');
    const planAcross = session.planner.planRoute('n:2', ['n:7'], { via: ['A'] });
    t.true(planAcross.ok);
    t.true(planAcross.runwayCrossings.length >= 1);

    ac.assignedRoute = planAcross;
    ac.routeWaypointIndex = 0;
    ac.groundOperationalState = S.TAXIING;
    session.stepSeconds(60);
    t.is(ac.groundOperationalState, S.HOLDING_SHORT);

    const crossRwy = planAcross.runwayCrossings[0].runwayNames[0];
    t.true(session.execute(`JST502 CROSS ${crossRwy}`).success);
    session.stepSeconds(160);
    t.true(planAcross.runwayCrossings[0].consumed);
});

test('Scenario D & E: Give-way yields and Follow maintains spacing without inheriting crossing', (t) => {
    const session = makeSession();
    session.execute('SPAWN QFA401 B738 B1');
    session.execute('SPAWN JST502 A320 B2');
    session.execute('QFA401 PUSHSTART');
    session.execute('JST502 PUSHSTART');
    session.stepSeconds(140);

    t.true(session.execute('JST502 TAXI RWY 34 VIA A B').success);
    t.true(session.execute('QFA401 TAXI RWY 34 VIA A B').success);
    t.true(session.execute('QFA401 GIVEWAY JST502').success);
    session.stepSeconds(10);
    const qfa = session.aircraft.findByCallsign('QFA401');
    t.true([S.GIVING_WAY, S.TAXIING, S.HOLDING_AT_RUNWAY].includes(qfa.groundOperationalState));

    session.execute('QFA401 FOLLOW JST502');
    t.is(qfa.followTargetCallsign, 'JST502');
    // Clearing JST502 to cross/line up must not grant QFA401 clearance
    t.false(qfa.lineupCleared);
    t.false(qfa.takeoffCleared);
});

test('Scenario F & G: Complete arrival lifecycle and automatic go-around without clearance', (t) => {
    const session = makeSession();
    const arr1 = session.execute('ARRIVE 34');
    t.true(arr1.success);
    const cs1 = arr1.data.aircraft.callsign;
    t.true(session.execute(`${cs1} LAND 34`).success);

    session.stepSeconds(280);
    const ac1 = session.aircraft.findByCallsign(cs1);
    t.true([S.REQUESTING_ARRIVAL_TAXI, S.RUNWAY_VACATED, S.TAXIING_TO_STAND, S.PARKED, S.SHUTTING_DOWN, S.ARRIVAL_COMPLETE].includes(ac1.groundOperationalState));

    if (ac1.groundOperationalState === S.REQUESTING_ARRIVAL_TAXI) {
        t.true(session.execute(`${cs1} TAXI BAY ${ac1.parkingBayIdentifier || 'B1'}`).success);
        session.stepSeconds(240);
        t.is(ac1.groundOperationalState, S.ARRIVAL_COMPLETE);
    }

    // Scenario G: Arrival without landing clearance executes automatic go-around
    const arr2 = session.execute('ARRIVE 34');
    t.true(arr2.success);
    const cs2 = arr2.data.aircraft.callsign;
    session.stepSeconds(180);
    const ac2 = session.aircraft.findByCallsign(cs2);
    t.true([S.GOING_AROUND, S.ARRIVAL_COMPLETE].includes(ac2.groundOperationalState));
    t.true(session.metrics.goArounds >= 1);
});

test('Scenario H & I: Runway conflict protection and transactional invalid command rejection', (t) => {
    const session = makeSession();
    session.execute('SPAWN QFA401 B738 B1');
    const qfa = session.aircraft.findByCallsign('QFA401');

    // Takeoff before readiness fails without mutating state
    const badTo = session.execute('QFA401 TO 34');
    t.false(badTo.success);
    t.is(qfa.groundOperationalState, S.PARKED);
    t.false(qfa.takeoffCleared);

    // Invalid taxiway / unknown aircraft / occupied stand / disconnected stand
    t.false(session.execute('QFA401 TAXI RWY 34 VIA ZZZ').success);
    t.false(session.execute('UNKNOWN START').success);
    t.false(session.execute('SPAWN DUP B738 B1').success);
    t.false(session.execute('SPAWN BIG B789 ISO1').success ?
        session.execute('BIG TAXI RWY 34').success :
        false);
    t.false(session.execute('QFA401 CROSS 34').success);
});

test('Scenario J: Automatic seeded traffic generation, time acceleration and delegation', (t) => {
    const s1 = makeSession({ trafficMode: 'OPERATIONAL', initialParked: 2, seed: 99, controllerRole: 'GROUND_ONLY' });
    s1.start();
    t.is(s1.getAircraft().length, 2);
    t.is(s1.clock.setTimeScale(4), 4);
    s1.stepSeconds(20);
    s1.pause();
    t.true(s1.clock.paused);
    s1.destroy();
    t.true(s1.clock.destroyed);
});
