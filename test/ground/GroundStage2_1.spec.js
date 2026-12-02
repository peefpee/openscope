import test from 'ava';
import GroundAirportModel from '../../src/assets/scripts/client/ground/models/GroundAirportModel';
import GroundTrafficSession from '../../src/assets/scripts/client/ground/GroundTrafficSession';
import { GROUND_FEATURE_TYPE } from '../../src/assets/scripts/client/ground/constants/groundConstants';
import { GROUND_OPERATIONAL_STATE as S } from '../../src/assets/scripts/client/ground/GroundAircraftModel';
import {
    classifyWingspanCode,
    getAircraftCharacteristics
} from '../../src/assets/scripts/client/ground/sim/GroundAircraftCharacteristics';
import { getAircraftPerformance } from '../../src/assets/scripts/client/ground/sim/GroundAircraftPerformance';
import {
    DEPARTURE_PROCEDURE,
    normalizeDepartureProcedure,
    STAND_OPERATION_TYPE
} from '../../src/assets/scripts/client/ground/sim/GroundParkingManager';
import GroundParkingConfigStore from '../../src/assets/scripts/client/ground/sim/GroundParkingConfigStore';
import { RUNWAY_OWNERSHIP } from '../../src/assets/scripts/client/ground/sim/GroundRunwayManager';
import { CONTROLLER_ROLE } from '../../src/assets/scripts/client/ground/sim/GroundControllerDelegation';
import { speakCallsign } from '../../src/assets/scripts/client/ground/sim/GroundRadioManager';

function makeStage21Dataset() {
    // Runway 09/27 runs West-East at lat -37.675, lon 144.835..144.865
    // Intersecting Runway 16/34 runs North-South at lon 144.850, lat -37.665..-37.685
    return {
        icao: 'YMML',
        name: 'Melbourne Stage 2.1 Fixture',
        provider: 'xplane-gateway',
        center: [-37.675, 144.850],
        features: [
            {
                id: 'rwy-09-27',
                type: GROUND_FEATURE_TYPE.RUNWAY,
                geometry: [[-37.675, 144.835], [-37.675, 144.865]],
                properties: { name: '09/27', widthMeters: 45, surface: 'asphalt' }
            },
            {
                id: 'rwy-16-34',
                type: GROUND_FEATURE_TYPE.RUNWAY,
                geometry: [[-37.665, 144.850], [-37.685, 144.850]],
                properties: { name: '16/34', widthMeters: 45, surface: 'asphalt' }
            },
            {
                id: 'stand-f1',
                type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
                geometry: [[-37.681, 144.840]],
                properties: { name: 'F1', headingTrue: 90, operationType: 'gate', rampOperationType: 'airline', widthCode: 'F' }
            },
            {
                id: 'stand-e1',
                type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
                geometry: [[-37.681, 144.842]],
                properties: { name: 'E1', headingTrue: 90, operationType: 'gate', rampOperationType: 'airline', widthCode: 'E' }
            },
            {
                id: 'stand-c1',
                type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
                geometry: [[-37.681, 144.844]],
                properties: { name: 'C1', headingTrue: 90, operationType: 'gate', rampOperationType: 'airline', widthCode: 'C' }
            },
            {
                id: 'stand-ga1',
                type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
                geometry: [[-37.681, 144.844]],
                properties: { name: 'GA1', headingTrue: 270, operationType: 'tie_down', rampOperationType: 'general_aviation', widthCode: 'B' }
            },
            {
                id: 'stand-m1',
                type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
                geometry: [[-37.681, 144.846]],
                properties: { name: 'M1', headingTrue: 270, operationType: 'tie_down', rampOperationType: 'military', widthCode: 'E' }
            },
            {
                id: 'stand-u1',
                type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
                geometry: [[-37.681, 144.848]],
                properties: { name: 'U1', headingTrue: 90, operationType: 'misc', rampOperationType: 'none' }
            },
            {
                id: 'stand-dup-1',
                type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
                geometry: [[-37.682, 144.840]],
                properties: { name: 'DUP1', headingTrue: 90, operationType: 'gate', widthCode: 'C' }
            },
            {
                id: 'stand-dup-2',
                type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
                geometry: [[-37.682, 144.842]],
                properties: { name: 'DUP1', headingTrue: 90, operationType: 'gate', widthCode: 'C' }
            }
        ],
        routingGraph: {
            nodes: [
                { id: 1, coordinate: [-37.680, 144.842], usage: 'both', name: 'A1' },
                { id: 2, coordinate: [-37.680, 144.844], usage: 'both', name: 'A2' },
                { id: 3, coordinate: [-37.681, 144.846], usage: 'both', name: 'A3' },
                { id: 4, coordinate: [-37.6757, 144.844], usage: 'hold', name: 'H1', isHoldingPoint: true, holdingPointName: 'HP 09', holdingPointRunways: ['09', '27'] },
                { id: 5, coordinate: [-37.6735, 144.844], usage: 'both', name: 'A4' },
                { id: 6, coordinate: [-37.675, 144.844], usage: 'both', name: 'R09W' },
                { id: 7, coordinate: [-37.675, 144.854], usage: 'both', name: 'R09E' },
                { id: 8, coordinate: [-37.6735, 144.854], usage: 'both', name: 'B1' },
                { id: 9, coordinate: [-37.6765, 144.854], usage: 'both', name: 'B2' },
                { id: 10, coordinate: [-37.675, 144.836], usage: 'both', name: 'THR09' }
            ],
            edges: [
                { id: 'e1', fromNodeId: 1, toNodeId: 2, direction: 'twoway', taxiwayId: 'A', widthCode: 'F', resolved: true },
                { id: 'e2', fromNodeId: 2, toNodeId: 3, direction: 'twoway', taxiwayId: 'A', widthCode: 'E', resolved: true },
                { id: 'e3', fromNodeId: 2, toNodeId: 4, direction: 'twoway', taxiwayId: 'A', widthCode: 'F', resolved: true },
                { id: 'e4', fromNodeId: 4, toNodeId: 6, direction: 'twoway', taxiwayId: 'A', widthCode: 'F', resolved: true },
                { id: 'e5', fromNodeId: 6, toNodeId: 5, direction: 'twoway', taxiwayId: 'A', widthCode: 'F', resolved: true },
                { id: 'e6', fromNodeId: 6, toNodeId: 7, direction: 'twoway', taxiwayId: null, widthCode: 'F', restriction: 'runway', resolved: true },
                { id: 'e7', fromNodeId: 6, toNodeId: 10, direction: 'twoway', taxiwayId: null, widthCode: 'F', restriction: 'runway', resolved: true },
                { id: 'e8', fromNodeId: 7, toNodeId: 8, direction: 'twoway', taxiwayId: 'B', widthCode: 'F', resolved: true },
                { id: 'e9', fromNodeId: 7, toNodeId: 9, direction: 'twoway', taxiwayId: 'B', widthCode: 'F', resolved: true },
                { id: 'e10', fromNodeId: 5, toNodeId: 8, direction: 'twoway', taxiwayId: 'C', widthCode: 'F', resolved: true }
            ]
        }
    };
}

function makeSession(options = {}) {
    const airport = new GroundAirportModel(makeStage21Dataset());
    return new GroundTrafficSession({
        groundAirport: airport,
        activeRunways: [{ direction: '09' }],
        trafficMode: 'SANDBOX',
        seed: 7,
        ...options
    });
}

test('Aircraft characteristics catalogue classifies ICAO wingspan codes accurately', (t) => {
    t.is(classifyWingspanCode(14.99), 'A');
    t.is(classifyWingspanCode(15.0), 'B');
    t.is(classifyWingspanCode(24.0), 'C');
    t.is(classifyWingspanCode(36.0), 'D');
    t.is(classifyWingspanCode(52.0), 'E');
    t.is(classifyWingspanCode(65.0), 'F');

    t.is(getAircraftCharacteristics('C172').widthCode, 'A');
    t.is(getAircraftCharacteristics('PA28').widthCode, 'A');
    t.is(getAircraftCharacteristics('B738').widthCode, 'C');
    t.is(getAircraftCharacteristics('A320').widthCode, 'C');
    t.is(getAircraftCharacteristics('DH8D').widthCode, 'C');
    t.is(getAircraftCharacteristics('B763').widthCode, 'D');
    t.is(getAircraftCharacteristics('A333').widthCode, 'E');
    t.is(getAircraftCharacteristics('B77W').widthCode, 'E');
    t.is(getAircraftCharacteristics('B789').widthCode, 'E');
    t.is(getAircraftCharacteristics('A388').widthCode, 'F');
    t.is(getAircraftCharacteristics('B748').widthCode, 'F');

    const unknown = getAircraftPerformance('ZZZZ');
    t.true(unknown.isUnknown);
    t.is(unknown.widthCode, null);
    t.deepEqual(unknown.operationProfiles, []);
});

test('Parking compatibility enforces operation types, ICAO size codes, unknown metadata and duplicate IDs', (t) => {
    const session = makeSession();
    const pm = session.parkingManager;

    // Commercial B738 rejected at GA-only stand
    const b738AtGa = session.execute('SPAWN QFA401 B738 GA1');
    t.false(b738AtGa.success);
    t.regex(b738AtGa.message, /Code C|general aviation/i);
    const dh8dAtGa = session.execute('SPAWN QFA401 C172 GA1');
    t.false(dh8dAtGa.success);
    t.regex(dh8dAtGa.message, /restricted to general aviation/i);

    // Civilian aircraft rejected at military-only stand
    const civAtMil = session.execute('SPAWN QFA402 B738 M1');
    t.false(civAtMil.success);
    t.regex(civAtMil.message, /restricted to military/i);

    // Military aircraft rejected at commercial stand
    const milAtCom = session.execute('SPAWN ASY101 C130 E1');
    t.false(milAtCom.success);

    // A388 rejected at Code E and C stands, accepted at Code F
    const a388AtE1 = session.execute('SPAWN QFA1 A388 E1');
    t.false(a388AtE1.success);
    t.regex(a388AtE1.message, /Code F.*Code E/);

    const b748AtE1 = session.execute('SPAWN QFA748 B748 E1');
    t.false(b748AtE1.success);

    const a388AtF1 = session.execute('SPAWN QFA1 A388 F1');
    t.true(a388AtF1.success);

    // Unknown aircraft and unclassified stand rejected conservatively
    const unkAtE1 = session.execute('SPAWN QFA999 ZZZZ E1');
    t.false(unkAtE1.success);
    const b738AtU1 = session.execute('SPAWN QFA403 B738 U1');
    t.false(b738AtU1.success);

    // Duplicate display names in GroundAirportModel are disambiguated; GroundParkingManager also handles raw duplicates safely
    t.true(pm.resolveStand('DUP1 1').ok);
    t.true(pm.resolveStand('DUP1 2').ok);
    t.true(pm.resolveStand('stand-dup-1').ok);
});

test('Traffic generator produces coherent operation profiles and never spawns incompatible aircraft', (t) => {
    const session = makeSession({ trafficMode: 'OPERATIONAL', initialParked: 4, departuresPerHour: 20 });
    session.trafficGenerator.initialize(session);
    const list = session.getAircraft();
    t.true(list.length > 0);
    list.forEach((ac) => {
        const stand = session.parkingManager.stands.get(ac.occupiedStandId);
        t.truthy(stand);
        t.true(session.parkingManager.isCompatible(stand, ac, {
            callsign: ac.callsign,
            operationCategory: ac.operationCategory,
            ignoreOccupancy: true
        }));
        if (stand.operationType === STAND_OPERATION_TYPE.GA) {
            t.regex(ac.callsign, /^(VH-|N)/);
        }
        if (stand.operationType === STAND_OPERATION_TYPE.MILITARY) {
            t.regex(ac.callsign, /^(ASY|RAAF|RCH)/);
        }
    });
});

test('Departure procedures enforce STARTUP_ONLY vs PUSH_AND_START and reject standalone PUSH/PUSHBACK', (t) => {
    const session = makeSession();

    // Standalone PUSH and PUSHBACK rejected with exact message
    t.true(session.execute('SPAWN QFA401 B738 E1').success);
    const pushErr = session.execute('QFA401 PUSH');
    t.false(pushErr.success);
    t.regex(pushErr.message, /Standalone pushback is not supported\. Use PUSHSTART/);
    const pushbackErr = session.execute('QFA401 PUSHBACK FACE W');
    t.false(pushbackErr.success);
    t.regex(pushbackErr.message, /Standalone pushback is not supported\. Use PUSHSTART/);

    // START rejected at PUSH_AND_START stand E1
    const startAtGate = session.execute('QFA401 START');
    t.false(startAtGate.success);
    t.regex(startAtGate.message, /PUSHSTART/);

    // TAXI rejected before readiness
    const earlyTaxi = session.execute('QFA401 TAXI RWY 09');
    t.false(earlyTaxi.success);

    // PUSHSTART moves aircraft in reverse + starts engines, keeping stand occupied until vacated
    const pushstart = session.execute('QFA401 PUSHSTART FACE W');
    t.true(pushstart.success, pushstart.message);
    const qfa = session.aircraft.findByCallsign('QFA401');
    t.is(qfa.groundOperationalState, S.PUSHING_BACK_AND_STARTING);
    session.stepSeconds(120);
    t.is(qfa.groundOperationalState, S.READY_TO_TAXI);
    t.is(Math.round(qfa.heading), 270);
    t.is(session.parkingManager.stands.get('stand-e1').occupiedBy, null);

    // STARTUP_ONLY stand GA1: accepts START (including ABC / VHABC aliases for VH-ABC), rejects PUSHSTART, remains stationary until TAXI
    t.is(speakCallsign('VH-ABC'), 'VH-ABC');
    t.true(session.execute('SPAWN VH-ABC C172 GA1').success);
    const pushAtGa = session.execute('VH-ABC PUSHSTART');
    t.false(pushAtGa.success);
    t.true(session.execute('ABC START').success);
    const ga = session.aircraft.findByCallsign('VH-ABC');
    const gaStartPos = { ...ga.localRadarCoordinates };
    session.stepSeconds(10);
    t.is(ga.groundOperationalState, S.READY_TO_TAXI);
    t.deepEqual(ga.localRadarCoordinates, gaStartPos);
    t.is(session.parkingManager.stands.get('stand-ga1').occupiedBy, 'VH-ABC');
});

test('Parking config store persists overrides by standId, migrates legacy procedures and reports unmatched', (t) => {
    const store = new GroundParkingConfigStore({
        storage: (() => {
            const m = new Map();
            return { getItem: (k) => m.get(k) || null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
        })()
    });

    t.is(normalizeDepartureProcedure('START_ONLY'), DEPARTURE_PROCEDURE.STARTUP_ONLY);
    t.is(normalizeDepartureProcedure('PUSHSTART'), DEPARTURE_PROCEDURE.PUSH_AND_START);
    t.is(normalizeDepartureProcedure('PUSH_ONLY'), DEPARTURE_PROCEDURE.PUSH_AND_START);
    t.is(normalizeDepartureProcedure('EITHER'), DEPARTURE_PROCEDURE.UNCLASSIFIED);

    const session = makeSession({ parkingConfigOptions: { storage: store.storage } });
    t.true(session.execute('SETBAY U1 TYPE GA').success);
    t.true(session.execute('SETBAY U1 SIZE B').success);
    t.true(session.execute('SETBAY U1 PROCEDURE STARTUP_ONLY').success);

    // Reload session with same storage -> override persists
    const session2 = makeSession({ parkingConfigOptions: { storage: store.storage } });
    const u1 = session2.parkingManager.stands.get('stand-u1');
    t.is(u1.operationType, STAND_OPERATION_TYPE.GA);
    t.is(u1.maxWidthCode, 'B');
    t.is(u1.departureProcedure, DEPARTURE_PROCEDURE.STARTUP_ONLY);

    // Export and import with an unmatched standId
    const exported = JSON.parse(session2.exportParkingConfig());
    exported.overrides['missing-stand-999'] = { operationType: 'COMMERCIAL', maxWidthCode: 'C', identifierSnapshot: 'Z99' };
    const imported = session2.importParkingConfig(JSON.stringify(exported));
    t.true(imported.ok);
    t.is(imported.unmatchedOverrides.length, 1);
    t.is(imported.unmatchedOverrides[0].standId, 'missing-stand-999');

    t.true(session2.execute('RESETBAY U1').success);
    t.is(session2.parkingManager.stands.get('stand-u1').operationType, STAND_OPERATION_TYPE.UNCLASSIFIED);
});

test('Ground-to-Tower crossing coordination separates approval from CROSS, enforces expiry and route revision', (t) => {
    const session = makeSession({ controllerRole: CONTROLLER_ROLE.GROUND_ONLY });
    t.true(session.execute('SPAWN QFA401 B738 C1').success);
    const ps = session.execute('QFA401 PUSHSTART');
    t.true(ps.success, ps.message);
    session.stepSeconds(80);
    t.true(session.execute('QFA401 TAXI TWY C VIA A').success);

    const qfa = session.aircraft.findByCallsign('QFA401');
    // Step until holding short of 09/27; AI Tower must NOT auto-issue CROSS
    session.stepSeconds(60);
    t.is(qfa.groundOperationalState, S.HOLDING_SHORT);
    t.false(session.execute('QFA401 CROSS 09').success);

    // Request crossing while an arrival is on final -> STANDBY
    const arr = session.execute('ARRIVE 09');
    t.true(arr.success);
    const arrCs = arr.data.aircraft.callsign;
    session.runwayManager.reserve(0, arr.data.aircraft, 'LANDING');
    t.true(session.execute('REQCROSS QFA401 09').success);
    session.stepSeconds(1);
    const req = session.coordinationManager.getCrossingForAircraft(qfa.id, 0);
    t.is(req.status, 'STANDBY');

    // Clear landing reservation -> AI Tower approves, aircraft STILL stationary until Ground issues CROSS
    session.runwayManager.releaseReservation(arr.data.aircraft.id, 0);
    session.stepSeconds(1);
    t.is(req.status, 'APPROVED');
    t.is(qfa.groundOperationalState, S.HOLDING_SHORT);

    // Route amendment invalidates obsolete approval
    t.true(session.execute('QFA401 TAXI TWY C VIA A').success);
    t.is(req.status, 'CANCELLED');
    t.false(session.execute('QFA401 CROSS 09').success);

    // Re-request, approve, then let approval expire
    t.true(session.execute('REQCROSS QFA401 09').success);
    session.stepSeconds(1);
    const req2 = session.coordinationManager.getCrossingForAircraft(qfa.id, 0);
    t.is(req2.status, 'APPROVED');
    session.stepSeconds(65);
    t.is(req2.status, 'EXPIRED');
    t.false(session.execute('QFA401 CROSS 09').success);

    // Re-request, approve, issue CROSS, cross and complete
    t.true(session.execute('REQCROSS QFA401 09').success);
    session.stepSeconds(1);
    t.true(session.execute('QFA401 CROSS 09').success);
    session.stepSeconds(90);
    const req3 = session.coordinationManager.crossingRequests.find((r) => r.aircraftId === qfa.id && r.status === 'COMPLETED');
    t.truthy(req3);
});

test('Runway release shares ownership across reciprocals, allows taxiing along runway, protects intersecting Tower runway and waits on return', (t) => {
    const session = makeSession({ controllerRole: CONTROLLER_ROLE.GROUND_ONLY });
    const rwy09 = session.runwayManager.getPhysicalRunway('09');
    const rwy27 = session.runwayManager.getPhysicalRunway('27');
    t.is(rwy09, rwy27);

    // Release 09 -> 27 also becomes GROUND_RELEASED
    t.true(session.execute('REQRELEASE 09').success);
    t.is(rwy27.ownership, RUNWAY_OWNERSHIP.GROUND_RELEASED);

    // Arrivals/takeoffs blocked on released runway
    t.false(session.runwayManager.checkAvailability('09', 'test_ac', 'TAKEOFF').ok);
    t.false(session.runwayManager.checkAvailability('27', 'test_ac', 'LANDING').ok);

    // Spawn aircraft and taxi along released RWY 09 to TWY B (crosses intersecting Tower-controlled 16/34!)
    t.true(session.execute('SPAWN QFA401 B738 C1').success);
    const ps = session.execute('QFA401 PUSHSTART');
    t.true(ps.success, ps.message);
    session.stepSeconds(80);
    const taxiRes = session.execute('QFA401 TAXI TWY B VIA A RWY 09 B');
    t.true(taxiRes.success, taxiRes.message);
    const qfa = session.aircraft.findByCallsign('QFA401');

    // Step until aircraft is actively on RWY 09; verify crossing 16/34 is detected
    session.stepSeconds(50);
    const has1634Crossing = (qfa.assignedRoute.runwayCrossings || []).some((c) => c.runwayIndex === 1);
    t.true(has1634Crossing);

    // Request return while aircraft is on RWY 09 -> RETURN_PENDING blocks new entries until clear
    const ret = session.execute('RETURNRWY 09');
    t.true(ret.success);
    t.is(rwy09.ownership, RUNWAY_OWNERSHIP.RETURN_PENDING);
    t.false(session.runwayManager.checkAvailability('09', 'other_ac', 'CROSSING').ok);

    // Once aircraft reaches 16/34 holding short, approve & cross 16/34 so it vacates RWY 09
    for (let step = 0; step < 50 && rwy09.ownership !== RUNWAY_OWNERSHIP.TOWER; step += 1) {
        session.stepSeconds(5);
        if (qfa.groundOperationalState === S.HOLDING_SHORT) {
            t.true(session.execute('REQCROSS QFA401 16').success);
            session.stepSeconds(1);
            const cross16 = session.execute('QFA401 CROSS 16');
            t.true(cross16.success, cross16.message);
        }
    }
    t.is(rwy09.ownership, RUNWAY_OWNERSHIP.TOWER);
    t.true(session.runwayManager.checkAvailability('09', 'test_ac', 'TAKEOFF').ok);
});
