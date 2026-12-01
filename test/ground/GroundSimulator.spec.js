import 'regenerator-runtime/runtime';
import test from 'ava';
import GroundSimulator from '../../src/assets/scripts/client/ground/GroundSimulator';
import GroundTrafficSession from '../../src/assets/scripts/client/ground/GroundTrafficSession';
import { installDomAndGlobals } from '../e2e/helpers/domEnv';

const domEnv = installDomAndGlobals();

test.after(() => domEnv.restore());

function makeSession() {
    return {
        airport: {
            icao: 'YSSY',
            position: ['S33d56m45.95', 'E151d10m37.21', '21ft'],
            magnetic_north: 13
        },
        runways: [
            { direction: '07' }
        ],
        traffic: { rate: 1 }
    };
}

test('GroundSimulator builds a bay catalogue and executes commands through the traffic session', (t) => {
    const session = makeSession();
    const root = document.createElement('div');
    document.body.append(root);

    const simulator = new GroundSimulator(session, root);
    simulator._buildShell();
    simulator.geometry = {
        icao: 'YSSY',
        centre: ['S33d56m45.95', 'E151d10m37.21'],
        parkingBays: [
            { id: 'bay-1', name: 'B1', position: [0, 0], heading: 90 },
            { id: 'bay-2', name: 'B2', position: [0.1, -0.1], heading: 180 }
        ]
    };

    const airport = simulator._buildTrafficAirport();
    t.is(airport.icao, 'YSSY');
    t.is(airport.aircraftParkingPositions.length, 2);
    t.is(airport.aircraftParkingPositions[0].properties.ref, 'B1');

    simulator.traffic = new GroundTrafficSession({
        groundAirport: airport,
        departureIcao: 'YSSY',
        assignedRunway: '07'
    });

    const spawned = simulator.runCommand('spawn qfa1 a320 b1 ybbn');
    t.true(spawned.success);
    t.is(simulator.aircraft.length, 1);
    t.is(simulator.aircraft[0].callsign, 'QFA1');
    t.is(simulator.aircraft[0].aircraftType, 'A320');
    t.is(simulator.aircraft[0].destinationIcao, 'YBBN');
    t.is(simulator.aircraft[0].groundSpeed, 0);
    t.is(simulator.aircraft[0].groundOperationalState, 'PARKED');
    t.is(simulator.aircraft[0].stripQueue, 'PREACTIVE');
    t.regex(simulator.commandLog.textContent, /Spawned QFA1/);

    const duplicate = simulator.runCommand('SPAWN QFA1 A320 B2');
    t.false(duplicate.success);
    t.is(simulator.aircraft.length, 1);

    const despawned = simulator.runCommand('despawn qfa1');
    t.true(despawned.success);
    t.is(simulator.aircraft.length, 0);
    t.is(simulator.traffic.listBays().find((bay) => bay.identifier === 'B1').occupied, false);

    const cleared = simulator.runCommand('CLEARTRAFFIC');
    t.true(cleared.success);

    root.remove();
});

test('GroundSimulator spawns aircraft at the bay local radar position rather than [0, 0]', (t) => {
    const session = makeSession();
    const root = document.createElement('div');
    document.body.append(root);

    const simulator = new GroundSimulator(session, root);
    simulator._buildShell();
    simulator.geometry = {
        icao: 'YSSY',
        centre: ['S33d56m45.95', 'E151d10m37.21'],
        parkingBays: [
            { id: 'bay-2', name: 'B2', position: [0.42, -0.31], heading: 180 }
        ]
    };

    const airport = simulator._buildTrafficAirport();
    simulator.traffic = new GroundTrafficSession({
        groundAirport: airport,
        departureIcao: 'YSSY',
        assignedRunway: '07'
    });

    const spawned = simulator.runCommand('spawn abc b738 b2');
    t.true(spawned.success);
    t.deepEqual(simulator.aircraft[0].relativePosition, [0.42, -0.31]);

    root.remove();
});

test('GroundSimulator excludes bays without a source identifier', (t) => {
    const session = makeSession();
    const root = document.createElement('div');
    document.body.append(root);

    const simulator = new GroundSimulator(session, root);
    simulator._buildShell();
    simulator.geometry = {
        icao: 'YSSY',
        parkingBays: [
            { id: 'bay-1', name: 'A1', position: [0, 0] },
            { id: 'bay-2', position: [0.1, 0.1] }
        ]
    };

    const airport = simulator._buildTrafficAirport();
    t.is(airport.aircraftParkingPositions.length, 1);
    t.is(airport.aircraftParkingPositions[0].properties.ref, 'A1');

    root.remove();
});

test('GroundSimulator leaves traffic empty until explicit debug commands', (t) => {
    const session = makeSession();
    const root = document.createElement('div');
    document.body.append(root);

    const simulator = new GroundSimulator(session, root);
    simulator._buildShell();
    simulator.geometry = {
        icao: 'YSSY',
        centre: ['S33d56m45.95', 'E151d10m37.21'],
        parkingBays: [
            { id: 'bay-1', name: 'B1', position: [0, 0], heading: 90 },
            { id: 'bay-2', name: 'B2', position: [0.1, -0.1], heading: 180 }
        ]
    };
    simulator.traffic = new GroundTrafficSession({
        groundAirport: simulator._buildTrafficAirport(),
        departureIcao: 'YSSY',
        assignedRunway: '07'
    });

    t.is(typeof simulator._createTraffic, 'undefined');
    t.is(simulator.aircraft.length, 0);
    t.regex(simulator.commandInput.placeholder, /DEBUG: SPAWN/);
    t.regex(simulator.footer.textContent, /Stage 1 debug only/);

    const help = simulator.runCommand('HELP');
    t.true(help.success);
    t.is(simulator.aircraft.length, 0);
    t.regex(simulator.commandLog.textContent, /DEBUG OK HELP/);
    t.regex(help.message, /no traffic is generated automatically/);

    root.remove();
});

test('GroundSimulator displays active runway identifiers in the top bar', (t) => {
    const session = makeSession();
    session.runways = [{ direction: '07' }, { direction: '16L' }];
    const root = document.createElement('div');
    document.body.append(root);

    const simulator = new GroundSimulator(session, root);
    simulator._buildShell();

    t.is(root.querySelector('[data-ground-active-runways]').textContent, 'ACTIVE RWY: 07, 16L');

    root.remove();
});

test('GroundSimulator command input submits through the form', (t) => {
    const session = makeSession();
    const root = document.createElement('div');
    document.body.append(root);

    const simulator = new GroundSimulator(session, root);
    simulator._buildShell();
    simulator.geometry = {
        icao: 'YSSY',
        centre: ['S33d56m45.95', 'E151d10m37.21'],
        parkingBays: [
            { id: 'bay-1', name: 'B1', position: [0, 0], heading: 90 }
        ]
    };
    simulator.traffic = new GroundTrafficSession({
        groundAirport: simulator._buildTrafficAirport(),
        departureIcao: 'YSSY',
        assignedRunway: '07'
    });

    simulator.commandInput.value = 'BAYS';
    simulator.commandForm.dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
    t.regex(simulator.commandLog.textContent, /Parking bays/);
    t.is(simulator.commandInput.value, '');

    root.remove();
});