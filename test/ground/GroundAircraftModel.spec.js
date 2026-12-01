import test from 'ava';
import GroundAircraftModel, {
    GROUND_AIRCRAFT_DEFAULTS,
    GROUND_OPERATIONAL_STATE,
    GROUND_STATE,
    STRIP_QUEUE_STATE,
    STRIP_QUEUE
} from '../../src/assets/scripts/client/ground/GroundAircraftModel';

test('new aircraft uses constants as the single source of truth for defaults', (t) => {
    const aircraft = new GroundAircraftModel();

    t.is(aircraft.callsign, GROUND_AIRCRAFT_DEFAULTS.callsign);
    t.is(aircraft.aircraftType, GROUND_AIRCRAFT_DEFAULTS.aircraftType);
    t.is(aircraft.groundSpeed, 0);
    t.is(aircraft.groundOperationalState, GROUND_OPERATIONAL_STATE.PARKED);
    t.is(aircraft.stripQueue, STRIP_QUEUE_STATE.PREACTIVE);
    t.deepEqual(aircraft.localRadarCoordinates, { x: 0, y: 0 });
    t.is(aircraft.departureIcao, null);
    t.is(aircraft.destinationIcao, null);
    t.is(aircraft.assignedRunway, null);
    t.is(aircraft.parkingBayIdentifier, null);
    t.is(aircraft.flightRules, GROUND_AIRCRAFT_DEFAULTS.flightRules);
    t.is(aircraft.clearanceStatus, GROUND_AIRCRAFT_DEFAULTS.clearanceStatus);
    t.is(aircraft.assignedSid, GROUND_AIRCRAFT_DEFAULTS.assignedSid);
    t.is(aircraft.clearedFlightLevel, GROUND_AIRCRAFT_DEFAULTS.clearedFlightLevel);
    t.is(aircraft.taxiInstruction, GROUND_AIRCRAFT_DEFAULTS.taxiInstruction);
    t.is(aircraft.holdingPoint, GROUND_AIRCRAFT_DEFAULTS.holdingPoint);
});

test('compatibility aliases expose the canonical constants', (t) => {
    ['PARKED', 'TAXIING', 'HOLDING_SHORT', 'LINED_UP'].forEach((value) => {
        t.is(GROUND_OPERATIONAL_STATE[value], value);
    });
    t.is(STRIP_QUEUE, STRIP_QUEUE_STATE);

    const aircraft = new GroundAircraftModel({ callsign: 'aal123', bay: 'a1', speed: 8, state: 'taxiing' });

    t.is(aircraft.callsign, 'AAL123');
    t.is(aircraft.bay, 'A1');
    t.is(aircraft.gate, 'A1');
    t.is(aircraft.speed, 8);
    t.is(aircraft.state, 'TAXIING');
    t.is(aircraft.status, 'taxiing');
    t.is(aircraft.type, 'UNKNOWN');
    t.deepEqual(aircraft.relativePosition, [0, 0]);
});

test('aircraft identifiers are unique and coordinate objects are not shared with defaults', (t) => {
    const first = new GroundAircraftModel();
    const second = new GroundAircraftModel();

    t.not(first.id, second.id);
    first.localRadarCoordinates.x = 42;
    t.is(GROUND_AIRCRAFT_DEFAULTS.localRadarCoordinates.x, 0);
    t.is(second.localRadarCoordinates.x, 0);
});

test('update changes dynamic values without changing identity fields', (t) => {
    const aircraft = new GroundAircraftModel({ callsign: 'AAL123', parkingBayIdentifier: 'A1' });

    aircraft.update({
        callsign: 'DAL456',
        parkingBayIdentifier: 'A2',
        groundSpeed: 14,
        heading: 90,
        localRadarCoordinates: { x: 1.5, y: -2.5 }
    });

    t.is(aircraft.callsign, 'AAL123');
    t.is(aircraft.parkingBayIdentifier, 'A1');
    t.is(aircraft.groundSpeed, 14);
    t.is(aircraft.heading, 90);
    t.deepEqual(aircraft.localRadarCoordinates, { x: 1.5, y: -2.5 });
});
