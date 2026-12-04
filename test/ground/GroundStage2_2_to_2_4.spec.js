import 'regenerator-runtime/runtime';
import test from 'ava';
import GroundAirportModel from '../../src/assets/scripts/client/ground/models/GroundAirportModel';
import GroundTrafficSession from '../../src/assets/scripts/client/ground/GroundTrafficSession';
import GroundParkingConfigStore from '../../src/assets/scripts/client/ground/sim/GroundParkingConfigStore';
import GroundVoiceAdapter, { parseSpokenGroundCommand } from '../../src/assets/scripts/client/ground/GroundVoiceAdapter';
import GroundWeatherService from '../../src/assets/scripts/client/ground/sim/GroundWeatherService';
import { getWakeCategory, getRequiredWakeSeparationSec } from '../../src/assets/scripts/client/ground/sim/GroundWakeTurbulence';
import { getAirportTrafficProfile } from '../../src/assets/scripts/client/ground/sim/GroundTrafficProfiles';
import { GROUND_OPERATIONAL_STATE as S } from '../../src/assets/scripts/client/ground/GroundAircraftModel';
import {
    GROUND_DATA_FORMAT_VERSION,
    GROUND_FEATURE_TYPE
} from '../../src/assets/scripts/client/ground/constants/groundConstants';

function createRichAirportModel() {
    const dataset = {
        formatVersion: GROUND_DATA_FORMAT_VERSION,
        provider: 'xplane-gateway',
        source: 'apt-dat',
        icao: 'YTEST',
        name: 'Stage 2.2-2.4 Test Airport',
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
                id: 'rwy-34r',
                type: GROUND_FEATURE_TYPE.RUNWAY,
                geometry: [[-37.685, 144.855], [-37.655, 144.855]],
                properties: {
                    rowCode: 100,
                    kind: 'runway',
                    widthMeters: 45,
                    ends: [
                        { identifier: '34R', coordinate: [-37.685, 144.855], displacedThresholdMeters: 0, reciprocalIdentifier: '16L' },
                        { identifier: '16L', coordinate: [-37.655, 144.855], displacedThresholdMeters: 0, reciprocalIdentifier: '34R' }
                    ]
                }
            },
            // MARS group D10, D10A, D10B
            {
                id: 'stand-d10',
                type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
                geometry: [[-37.680, 144.846]],
                properties: { name: 'D10', headingTrue: 90, operationType: 'gate', widthCode: 'F' }
            },
            {
                id: 'stand-d10a',
                type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
                geometry: [[-37.6803, 144.8461]],
                properties: { name: 'D10A', headingTrue: 90, operationType: 'gate', widthCode: 'C' }
            },
            {
                id: 'stand-d10b',
                type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
                geometry: [[-37.6797, 144.8461]],
                properties: { name: 'D10B', headingTrue: 90, operationType: 'gate', widthCode: 'C' }
            },
            // Commercial stand B2 (further away)
            {
                id: 'stand-b2',
                type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
                geometry: [[-37.675, 144.846]],
                properties: { name: 'B2', headingTrue: 90, operationType: 'gate', widthCode: 'E' }
            },
            // GA stand
            {
                id: 'stand-ga1',
                type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
                geometry: [[-37.682, 144.846]],
                properties: { name: 'GA1', headingTrue: 270, operationType: 'tie_down', widthCode: 'B' }
            },
            // Military stand
            {
                id: 'stand-mil1',
                type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
                geometry: [[-37.672, 144.846]],
                properties: { name: 'MIL1', headingTrue: 270, operationType: 'tie_down', rampOperationType: 'military', widthCode: 'E' }
            }
        ],
        routingGraph: {
            nodes: [
                { id: 1, coordinate: [-37.680, 144.844], usage: 'both' },
                { id: 2, coordinate: [-37.675, 144.844], usage: 'both' },
                { id: 3, coordinate: [-37.672, 144.844], usage: 'both' },
                { id: 4, coordinate: [-37.672, 144.8408], usage: 'both', isHoldingPoint: true, holdingPointName: 'A3' },
                { id: 5, coordinate: [-37.684, 144.8408], usage: 'both', isHoldingPoint: true, holdingPointName: 'A1' },
                { id: 6, coordinate: [-37.684, 144.840], usage: 'runway' },
                { id: 7, coordinate: [-37.672, 144.840], usage: 'runway' },
                { id: 8, coordinate: [-37.682, 144.844], usage: 'both' }
            ],
            edges: [
                { id: 'e1', fromNodeId: 8, toNodeId: 1, direction: 'twoway', taxiwayId: 'A', resolved: true },
                { id: 'e2', fromNodeId: 1, toNodeId: 2, direction: 'twoway', taxiwayId: 'A', resolved: true },
                { id: 'e3', fromNodeId: 2, toNodeId: 3, direction: 'twoway', taxiwayId: 'A', resolved: true },
                { id: 'e4', fromNodeId: 3, toNodeId: 4, direction: 'twoway', taxiwayId: 'A3', resolved: true },
                { id: 'e5', fromNodeId: 4, toNodeId: 7, direction: 'twoway', taxiwayId: 'A3', resolved: true },
                { id: 'e6', fromNodeId: 8, toNodeId: 5, direction: 'twoway', taxiwayId: 'A', resolved: true },
                { id: 'e7', fromNodeId: 5, toNodeId: 6, direction: 'twoway', taxiwayId: 'A1', resolved: true },
                { id: 'e8', fromNodeId: 6, toNodeId: 7, direction: 'twoway', isRunwayEdge: true, runwayIndex: 0, resolved: true }
            ]
        }
    };

    return new GroundAirportModel(dataset);
}

function makeSession(extra = {}) {
    return new GroundTrafficSession({
        groundAirport: createRichAirportModel(),
        activeRunways: [{ direction: '34' }],
        seed: 42,
        ...extra
    });
}

test('MARS & adjacent stand restrictions block child/parent stands and persist overrides', (t) => {
    const storeMap = new Map();
    const storage = {
        getItem: (k) => (storeMap.has(k) ? storeMap.get(k) : null),
        setItem: (k, v) => storeMap.set(k, String(v)),
        removeItem: (k) => storeMap.delete(k)
    };
    const session = makeSession({ parkingConfigOptions: { storage } });

    // Occupying D10 with A388 blocks D10A and D10B
    t.true(session.execute('SPAWN QFA1 A388 D10').success);
    const rejChild = session.execute('SPAWN JST2 A320 D10A');
    t.false(rejChild.success);
    t.true(rejChild.message.includes('MARS') || rejChild.message.includes('overlap'));

    // Despawn D10, occupy D10A -> blocks D10
    t.true(session.execute('DESPAWN QFA1').success);
    t.true(session.execute('SPAWN JST2 A320 D10A').success);
    const rejParent = session.execute('SPAWN QFA1 A388 D10');
    t.false(rejParent.success);

    // Explicit SETBAY ADJACENT override persists
    t.true(session.execute('SETBAY B2 ADJACENT GA1').success);
    const store = new GroundParkingConfigStore({ storage });
    const loaded = store.loadAirportOverrides('YTEST', 'xplane-gateway');
    t.true(Object.values(loaded.overrides).some((o) => Array.isArray(o.adjacentBlockedBy) && o.adjacentBlockedBy.length > 0));
});

test('Conflicting simultaneous pushbacks are rejected when envelopes overlap', (t) => {
    const session = makeSession();
    t.true(session.execute('SPAWN QFA1 B738 D10').success);
    t.true(session.execute('SPAWN VOZ2 B738 B2').success);

    t.true(session.execute('QFA1 PUSHSTART FACE W').success);
    // D10 and B2 pushback onto different nodes so B2 succeeds; test overlapping pushback on D10A after despawn
    t.true(session.execute('DESPAWN VOZ2').success);
    t.true(session.execute('DESPAWN QFA1').success);

    t.true(session.execute('SPAWN QFA1 B738 D10A').success);
    t.true(session.execute('SPAWN VOZ2 B738 D10B').success);
    t.true(session.execute('QFA1 PUSHSTART').success);
    const conflictPush = session.execute('VOZ2 PUSHSTART');
    t.false(conflictPush.success);
    t.true(conflictPush.message.includes('conflicts'));
});

test('Circular give-way deadlock is detected and safely recovered in TRAINING mode', (t) => {
    const session = makeSession({ difficulty: 'TRAINING' });
    t.true(session.execute('SPAWN QFA1 B738 D10').success);
    t.true(session.execute('SPAWN VOZ2 B738 B2').success);
    t.true(session.execute('QFA1 PUSHSTART').success);
    t.true(session.execute('VOZ2 PUSHSTART').success);
    session.stepSeconds(140);

    t.true(session.execute('QFA1 GIVEWAY VOZ2').success);
    t.true(session.execute('VOZ2 GIVEWAY QFA1').success);
    const report = session.conflictManager.evaluate(session.aircraft.list, session.runwayManager);

    t.true(report.deadlocks.some((d) => d.type === 'CIRCULAR_GIVEWAY'));
    t.true(report.deadlockRecoveries.length >= 1);
});

test('Wake turbulence categories, intersection penalty, WAKESTATUS, and enforcement', (t) => {
    t.is(getWakeCategory('A388'), 'SUPER');
    t.is(getWakeCategory('B752'), 'HEAVY');
    t.is(getWakeCategory('B738'), 'MEDIUM');
    t.is(getWakeCategory('C172'), 'LIGHT');

    t.is(getRequiredWakeSeparationSec({ leaderWake: 'SUPER', followerWake: 'MEDIUM', isIntersection: false }), 180);
    t.is(getRequiredWakeSeparationSec({ leaderWake: 'HEAVY', followerWake: 'MEDIUM', isIntersection: false }), 120);
    t.is(getRequiredWakeSeparationSec({ leaderWake: 'HEAVY', followerWake: 'MEDIUM', isIntersection: true }), 180);

    const session = makeSession();
    t.true(session.execute('SPAWN QFA1 A388 D10').success);
    t.true(session.execute('SPAWN VOZ2 B738 B2').success);
    t.true(session.execute('QFA1 PUSHSTART').success);
    t.true(session.execute('VOZ2 PUSHSTART').success);
    session.stepSeconds(140);
    t.true(session.execute('QFA1 TAXI RWY 34 VIA A').success);
    t.true(session.execute('VOZ2 TAXI RWY 34 VIA A A3').success);
    session.stepSeconds(220);

    const toRes = session.execute('QFA1 TO 34');
    t.true(toRes.success, toRes.message);
    session.stepSeconds(80);

    // Record wake on RWY 34 and check WAKESTATUS
    const status = session.execute('WAKESTATUS 34');
    t.true(status.success);

    // Next medium departure immediately after A388 should be blocked by wake separation
    const earlyTo = session.execute('VOZ2 TO 34');
    t.false(earlyTo.success);
    t.true(earlyTo.message.includes('Wake turbulence'), earlyTo.message);
});

test('Intersection departure validates holding point and rejects insufficient takeoff distance', (t) => {
    const session = makeSession();
    t.true(session.execute('SPAWN VHABC C172 GA1').success);
    t.true(session.execute('VHABC START').success);
    session.stepSeconds(10);
    t.true(session.execute('VHABC TAXI RWY 34 VIA A A3').success);
    session.stepSeconds(240);
    const ac = session.aircraft.findByCallsign('VHABC');
    t.is(ac.groundOperationalState, S.HOLDING_AT_RUNWAY);

    // C172 needs 450m, A3 has > 1000m TORA -> succeeds
    const luw = session.execute('VHABC LUW 34 VIA A3');
    t.true(luw.success, luw.message);
    session.stepSeconds(20);
    t.is(ac.groundOperationalState, S.LINED_UP);

    // A388 needs 2200m -> rejected at intermediate intersection A3
    t.true(session.execute('SPAWN QFA1 A388 D10').success);
    t.true(session.execute('QFA1 PUSHSTART').success);
    session.stepSeconds(140);
    t.true(session.execute('QFA1 TAXI RWY 34 VIA A A3').success);
    session.stepSeconds(200);
    const heavyLuw = session.execute('QFA1 LUW 34 VIA A3');
    t.false(heavyLuw.success);
    t.true(heavyLuw.message.includes('Insufficient takeoff distance'));
});

test('Runway backtracking lines up aircraft and blocks conflicting operations', (t) => {
    const session = makeSession();
    t.true(session.execute('SPAWN VHABC C172 GA1').success);
    t.true(session.execute('VHABC START').success);
    session.stepSeconds(10);
    t.true(session.execute('VHABC TAXI RWY 34 VIA A A3').success);
    session.stepSeconds(180);

    const bt = session.execute('VHABC BACKTRACK 34');
    t.true(bt.success, bt.message);
    const ac = session.aircraft.findByCallsign('VHABC');
    t.is(ac.groundOperationalState, S.BACKTRACKING);

    // Conflicting arrival landing must be blocked while backtracking
    const arr = session.execute('ARRIVE 34');
    t.true(arr.success);
    const land = session.execute(`${arr.data.aircraft.callsign} LAND 34`);
    t.false(land.success);

    session.stepSeconds(260);
    t.is(ac.groundOperationalState, S.LINED_UP);
});

test('Conditional clearance LUW BEHIND executes after referenced departure and cancels on despawn', (t) => {
    const session = makeSession();
    t.true(session.execute('SPAWN QFA1 B738 D10').success);
    t.true(session.execute('SPAWN VOZ2 B738 B2').success);
    t.true(session.execute('QFA1 PUSHSTART').success);
    t.true(session.execute('VOZ2 PUSHSTART').success);
    session.stepSeconds(140);
    t.true(session.execute('QFA1 TAXI RWY 34 VIA A').success);
    t.true(session.execute('VOZ2 TAXI RWY 34 VIA A').success);
    session.stepSeconds(220);

    const qfaTo = session.execute('QFA1 TO 34');
    t.true(qfaTo.success, qfaTo.message);
    const condRes = session.execute('VOZ2 LUW 34 BEHIND QFA1');
    t.true(condRes.success, condRes.message);
    const voz = session.aircraft.findByCallsign('VOZ2');
    t.is(voz.groundOperationalState, S.HOLDING_AT_RUNWAY);

    session.stepSeconds(60);
    t.true([S.LINING_UP, S.LINED_UP].includes(voz.groundOperationalState));

    // Test cancellation when referenced aircraft despawns
    t.true(session.execute('SPAWN VHABC C172 GA1').success);
    t.true(session.execute('VHABC START').success);
    session.stepSeconds(10);
    t.true(session.execute('VHABC TAXI RWY 34 VIA A A3').success);
    session.stepSeconds(180);
    t.true(session.execute('VHABC LUW 34 BEHIND VOZ2').success);
    t.true(session.execute('DESPAWN VOZ2').success);
    t.is(session.clearanceManager.getPendingConditionals().length, 0);
});

test('Multiple active runway configuration and independent parallel spacing', (t) => {
    const session = makeSession();
    const setAct = session.execute('SETACTIVE DEP 34 ARR 34R');
    t.true(setAct.success, setAct.message);
    t.deepEqual(session.runwayManager.getActiveDirections(), ['34']);
    t.deepEqual(session.runwayManager.getActiveArrivalDirections(), ['34R']);
    t.true(session.runwayManager.areParallelRunwaysIndependent('34', '34R'));
});

test('Airport-specific traffic profiles differentiate YMML, YMMB, YMEN, and YSRI', (t) => {
    const ymml = getAirportTrafficProfile('YMML');
    const ymmb = getAirportTrafficProfile('YMMB');
    const ysri = getAirportTrafficProfile('YSRI');
    t.true(ymml.categories.includes('COMMERCIAL'));
    t.false(ymml.categories.includes('MILITARY'));
    t.deepEqual(ymmb.categories, ['GA']);
    t.deepEqual(ysri.categories, ['MILITARY']);
});

test('Voice command adapter parses Australian phraseology and validates via GroundCommandParser', async (t) => {
    const adapter = new GroundVoiceAdapter();
    const r1 = await adapter.interpret('Qantas four zero one push and start facing west');
    t.true(r1.ok);
    t.is(r1.commandString, 'QFA401 PUSHSTART FACE W');

    const r2 = await adapter.interpret('Victor Hotel Alpha Bravo Charlie taxi runway three four via alpha');
    t.true(r2.ok);
    t.is(r2.commandString, 'VH-ABC TAXI RWY 34 VIA A');

    const r3 = await adapter.interpret('Velocity two zero one line up and wait runway three four behind Qantas four zero one');
    t.true(r3.ok);
    t.is(r3.commandString, 'VOZ201 LUW 34 BEHIND QFA401');
});

test('Weather, ATIS generation, SETATIS updates, and METAR fallback', async (t) => {
    const session = makeSession();
    const atis1 = session.execute('ATIS');
    t.true(atis1.success);
    t.true(atis1.message.includes('YTEST ATIS INFO A'));

    const upd = session.execute('SETATIS WIND 270/18G26 QNH 1008');
    t.true(upd.success);
    t.true(upd.message.includes('INFO B'));
    t.true(upd.message.includes('270/18G26KT'));
    t.true(upd.message.includes('QNH 1008'));

    const wx = new GroundWeatherService({ icao: 'YMML' });
    const metarFail = await wx.fetchLiveMetar(async () => { throw new Error('Offline'); });
    t.false(metarFail.ok);
    t.true(metarFail.fallback);
    t.is(wx.weather.qnhHpa, 1013);
});

test('Optional Clearance Delivery enforces IFR clearance when enabled and allows normal flow when disabled', (t) => {
    const session = makeSession({ clearanceDelivery: { enabled: true } });
    t.true(session.execute('SPAWN QFA401 B738 D10').success);
    const blocked = session.execute('QFA401 PUSHSTART');
    t.false(blocked.success);
    t.true(blocked.message.includes('CLR'));

    const clr = session.execute('QFA401 CLR DEST YSSY RWY 34 SID ML7 ALT 5000 SQ 3102');
    t.true(clr.success, clr.message);
    t.true(session.execute('QFA401 PUSHSTART').success);

    // Helicopter & military types load cleanly
    t.true(session.execute('SPAWN RAAF1 C17 MIL1').success);
    t.true(session.execute('SPAWN VH-POL EC35 GA1').success);

    // Session stats
    const stats = session.execute('STATS');
    t.true(stats.success);
    t.true(stats.message.includes('Session Stats'));
});
