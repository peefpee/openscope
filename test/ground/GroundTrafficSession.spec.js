import test from 'ava';
import GroundTrafficSession from '../../src/assets/scripts/client/ground/GroundTrafficSession';
import {
    GROUND_AIRCRAFT_DEFAULTS,
    GROUND_OPERATIONAL_STATE,
    STRIP_QUEUE_STATE
} from '../../src/assets/scripts/client/ground/constants/groundAircraftConstants';
import {
    GROUND_ERROR,
    GROUND_FEATURE_TYPE
} from '../../src/assets/scripts/client/ground/constants/groundConstants';

const bay = (id, latitude, longitude, heading, occupiedBy = null) => ({
    id: `node/${id}`,
    type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
    center: [latitude, longitude],
    geometry: [[latitude, longitude]],
    tags: {
        aeroway: 'parking_position',
        ref: id,
        heading: String(heading),
        occupiedBy
    },
    properties: {
        ref: id,
        name: id,
        operationType: 'gate',
        widthCode: 'E'
    }
});

const dataset = {
    icao: 'kjfk',
    name: 'John F Kennedy International Airport',
    center: [40.65, -73.77],
    features: [
        bay('A1', 40.649, -73.781, 270),
        bay('A2', 40.651, -73.779, 90),
        bay('A3', 40.652, -73.778, 180, 'OTHER123')
    ]
};

const session = (options = {}) => new GroundTrafficSession({ dataset, ...options });

test('spawn creates a stationary aircraft at bay coordinates with canonical defaults', (t) => {
    const traffic = session();
    const result = traffic.execute('spawn aal123 b738 a1');

    t.true(result.success);
    t.regex(result.message, /Spawned AAL123 \(B738\) at bay A1 bound for TBD/);
    t.is(result.data.aircraft, traffic.aircraft.list[0]);

    const aircraft = traffic.aircraft.list[0];
    t.is(aircraft.id, 'ground_ac_1');
    t.is(aircraft.callsign, 'AAL123');
    t.is(aircraft.aircraftType, 'B738');
    t.is(aircraft.departureIcao, 'KJFK');
    t.is(aircraft.destinationIcao, GROUND_AIRCRAFT_DEFAULTS.destinationIcao);
    t.is(aircraft.parkingBayIdentifier, 'A1');
    t.is(aircraft.latitude, 40.649);
    t.is(aircraft.longitude, -73.781);
    t.is(aircraft.heading, 270);
    const bayFeature = traffic.groundAirport
        .getFeaturesByType(GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION)
        .find((feature) => feature.properties.ref === 'A1');
    t.deepEqual(aircraft.localRadarCoordinates, bayFeature.localCenter);
    t.is(aircraft.groundSpeed, 0);
    t.is(aircraft.speed, 0);
    t.is(aircraft.groundOperationalState, GROUND_OPERATIONAL_STATE.PARKED);
    t.is(aircraft.state, GROUND_OPERATIONAL_STATE.PARKED);
    t.is(aircraft.status, GROUND_OPERATIONAL_STATE.PARKED.toLowerCase());
    t.is(aircraft.stripQueue, STRIP_QUEUE_STATE.PREACTIVE);
    t.is(traffic.radarTargets.size, 1);
    t.is(traffic.strips.size, 1);
    t.is(traffic.listBays().find((item) => item.identifier === 'A1').occupiedBy, 'AAL123');

    const strip = traffic.getStrips()[0];
    t.is(strip.stripQueue, STRIP_QUEUE_STATE.PREACTIVE);
    t.is(strip.departureIcao, 'KJFK');
    t.is(strip.parkingBayIdentifier, 'A1');
    t.is(strip.flightRules, GROUND_AIRCRAFT_DEFAULTS.flightRules);
    t.is(strip.clearanceStatus, GROUND_AIRCRAFT_DEFAULTS.clearanceStatus);
});

test('spawn normalizes an optional destination and preserves bay case', (t) => {
    const traffic = session();
    const result = traffic.execute('SPAWN aal123 B738 a2 kjfk');

    t.true(result.success);
    t.is(traffic.aircraft.list[0].destinationIcao, 'KJFK');
    t.is(traffic.aircraft.list[0].parkingBayIdentifier, 'A2');
    t.regex(result.message, /bound for KJFK/);
});

test('spawn rejects a duplicate callsign case-insensitively without touching the second bay', (t) => {
    const traffic = session();
    traffic.execute('SPAWN AAL123 B738 A1');
    const result = traffic.execute('SPAWN aal123 b738 A2');

    t.false(result.success);
    t.is(result.data.code, GROUND_ERROR.INVALID_REQUEST);
    t.regex(result.message, /callsign is already in use/);
    t.is(traffic.aircraft.list.length, 1);
    t.is(traffic.listBays().find((item) => item.identifier === 'A2').occupiedBy, null);
});

test('spawn rejects nonexistent and occupied bays with descriptive responses', (t) => {
    const traffic = session();
    const missing = traffic.execute('SPAWN AAL123 B738 Z99');
    const occupied = traffic.execute('SPAWN AAL456 B738 A3');

    t.false(missing.success);
    t.regex(missing.message, /bay Z99 does not exist/);
    t.false(occupied.success);
    t.regex(occupied.message, /bay A3 is occupied by OTHER123/);
    t.is(traffic.aircraft.list.length, 0);
});

test('BAYS lists bay identifiers, coordinates, headings and occupancy', (t) => {
    const traffic = session();
    const result = traffic.execute('bays');

    t.true(result.success);
    t.is(result.data.bays.length, 3);
    t.regex(result.message, /A1 \(available\)/);
    t.regex(result.message, /A3 \(occupied by OTHER123\)/);

    const first = result.data.bays[0];
    t.is(first.identifier, 'A1');
    t.is(first.latitude, 40.649);
    t.is(first.longitude, -73.781);
    t.is(first.heading, 270);
    t.false(first.occupied);
});

test('DESPAWN is case-insensitive and releases the bay for reuse', (t) => {
    const traffic = session();
    traffic.execute('SPAWN aal123 b738 a1');
    const despawn = traffic.execute('despawn aal123');

    t.true(despawn.success);
    t.is(traffic.aircraft.list.length, 0);
    t.is(traffic.radarTargets.size, 0);
    t.is(traffic.listBays().find((item) => item.identifier === 'A1').occupiedBy, null);

    const respawn = traffic.execute('SPAWN AAL456 B738 A1');
    t.true(respawn.success);
    t.is(traffic.aircraft.list[0].callsign, 'AAL456');
});

test('DESPAWN reports an unknown callsign without mutating traffic', (t) => {
    const traffic = session();
    traffic.execute('SPAWN AAL123 B738 A1');
    const result = traffic.execute('DESPAWN UNKNOWN');

    t.false(result.success);
    t.regex(result.message, /no ground aircraft with that callsign/);
    t.is(traffic.aircraft.list.length, 1);
});

test('CLEARTRAFFIC removes all aircraft and releases every bay', (t) => {
    const traffic = session();
    traffic.execute('SPAWN AAL123 B738 A1');
    traffic.execute('SPAWN DAL456 B738 A2');
    const result = traffic.execute('CLEARTRAFFIC');

    t.true(result.success);
    t.regex(result.message, /Cleared 2 ground aircraft/);
    t.is(traffic.aircraft.list.length, 0);
    t.is(traffic.radarTargets.size, 0);
    t.is(traffic.strips.size, 0);
    t.true(traffic.listBays().every((item) => !item.occupied));
});

test('HELP returns all supported ground commands', (t) => {
    const result = session().execute('help');

    t.true(result.success);
    t.regex(result.message, /no traffic is generated automatically/);
    t.regex(result.message, /SPAWN \[CALLSIGN\]/);
    t.deepEqual(result.data.commands, ['SPAWN', 'BAYS', 'DESPAWN', 'CLEARTRAFFIC', 'HELP']);
});

test('invalid commands return stable error codes and never mutate state', (t) => {
    const traffic = session();
    const invalid = [
        'SPAWN A! B738 A1',
        'SPAWN AAL123 B738 A1 KJ1',
        'DESPAWN',
        'HOLD AAL123',
        'BAYS EXTRA'
    ];

    invalid.forEach((command) => {
        const result = traffic.execute(command);

        t.false(result.success);
        t.is(result.data.code, GROUND_ERROR.INVALID_REQUEST);
    });
    t.is(traffic.aircraft.list.length, 0);
    t.true(traffic.listBays().every((item) => !item.occupiedBy || item.occupiedBy === 'OTHER123'));
});

test('pre-parsed command objects are still validated by execute', (t) => {
    const traffic = session();
    const result = traffic.execute({
        command: 'SPAWN',
        args: { callsign: 'A!', aircraftType: 'B738', bay: 'A1' }
    });

    t.false(result.success);
    t.is(result.data.code, GROUND_ERROR.INVALID_REQUEST);
    t.is(traffic.aircraft.list.length, 0);
});

test('updateAircraft allows dynamic changes but rejects identity changes', (t) => {
    const traffic = session();
    traffic.execute('SPAWN AAL123 B738 A1');

    const dynamic = traffic.updateAircraft('aal123', {
        groundSpeed: 12,
        groundOperationalState: GROUND_OPERATIONAL_STATE.TAXIING,
        stripQueue: STRIP_QUEUE_STATE.ACTIVE
    });
    t.true(dynamic.success);
    t.is(traffic.aircraft.list[0].groundSpeed, 12);
    t.is(traffic.aircraft.list[0].groundOperationalState, GROUND_OPERATIONAL_STATE.TAXIING);
    t.is(traffic.getRadarTargets()[0].operationalState, GROUND_OPERATIONAL_STATE.TAXIING);
    t.is(traffic.getStrips()[0].stripQueue, STRIP_QUEUE_STATE.ACTIVE);

    const identity = traffic.updateAircraft('AAL123', { parkingBayIdentifier: 'A2' });
    t.false(identity.success);
    t.is(traffic.aircraft.list[0].parkingBayIdentifier, 'A1');
    t.is(traffic.listBays().find((item) => item.identifier === 'A1').occupiedBy, 'AAL123');
    t.is(traffic.listBays().find((item) => item.identifier === 'A2').occupiedBy, null);
});

test('onChange receives refreshed aircraft, radar, strip and bay views', (t) => {
    let snapshot = null;
    const traffic = session({ onChange: (next) => { snapshot = next; } });

    traffic.execute('SPAWN AAL123 B738 A1');

    t.is(snapshot.aircraft.length, 1);
    t.is(snapshot.radarTargets.length, 1);
    t.is(snapshot.strips.length, 1);
    t.is(snapshot.bays.length, 3);
});
