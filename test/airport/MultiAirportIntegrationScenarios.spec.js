import ava from 'ava';
import AirportController from '../../src/assets/scripts/client/airport/AirportController';
import SectorManager from '../../src/assets/scripts/client/airport/SectorManager';
import AirspaceResolver from '../../src/assets/scripts/client/airport/AirspaceResolver';
import DelegationManager from '../../src/assets/scripts/client/controller/DelegationManager';
import FrequencyRegistry from '../../src/assets/scripts/client/controller/FrequencyRegistry';
import RunwayOccupancyManager, {
    RUNWAY_OCCUPANCY_STATE
} from '../../src/assets/scripts/client/airport/runway/RunwayOccupancyManager';
import {
    buildDefaultFictionalAirspace,
    validateAirspaceConfiguration
} from '../../src/assets/scripts/client/airport/FictionalAirspace';
import SectorConfigurationStore from '../../src/assets/scripts/client/session/SectorConfigurationStore';
import AircraftCommander from '../../src/assets/scripts/client/aircraft/AircraftCommander';
import {
    CONTROLLER_TYPE,
    DELEGATION_MODE
} from '../../src/assets/scripts/client/constants/controllerConstants';
import { FLIGHT_PHASE } from '../../src/assets/scripts/client/constants/aircraftConstants';
import { AIRPORT_JSON_KLAS_MOCK } from './_mocks/airportJsonMock';

function makeAirport(icao, name, lat, lon, extra = {}) {
    return {
        ...AIRPORT_JSON_KLAS_MOCK,
        icao,
        name,
        position: [lat, lon, '20ft'],
        magnetic_north: 12.0,
        airways: {},
        fixes: {},
        sids: {},
        stars: {},
        runways: [
            {
                name: ['06', '24'],
                name_offset: [[0, 0], [0, 0]],
                end: [
                    [lat - 0.005, lon - 0.005, '20ft'],
                    [lat + 0.005, lon + 0.005, '20ft']
                ],
                delay: [2, 2],
                ils: [false, false]
            }
        ],
        ...extra
    };
}

ava.beforeEach(() => {
    AirportController.reset();
    DelegationManager.reset();
    RunwayOccupancyManager.reset();
    delete localStorage['openscope.fictionalAirspaceConfigs.v1'];
    delete localStorage['openscope.sectorConfigs.v1'];
});

ava('Scenario 1 & 7: Mixed multi-airport session (Independent Tower, Delegated Tower, Uncontrolled)', (t) => {
    const yssy = makeAirport('YSSY', 'Sydney', -33.9461, 151.1772);
    const ybna = makeAirport('YBNA', 'Ballina', -28.8339, 153.5625, { isDatImport: true, fictional: true });
    const ylis = makeAirport('YLIS', 'Lismore', -28.8303, 153.2600, { isDatImport: true, fictional: true });

    AirportController.initSector(
        { icao: 'yssy', data: yssy },
        [{ icao: 'ybna', data: ybna }, { icao: 'ylis', data: ylis }]
    );

    DelegationManager.setMode('ybna', DELEGATION_MODE.DELEGATED_TOWER);
    DelegationManager.setMode('ylis', DELEGATION_MODE.UNCONTROLLED);

    t.true(DelegationManager.hasIndependentTower('yssy'));
    t.true(DelegationManager.isTowerDelegatedToPlayer('ybna'));
    t.true(DelegationManager.isUncontrolled('ylis'));

    // Focusing YBNA does not remove YSSY or YLIS
    AirportController.setFocusedAirport('ybna');
    t.is(AirportController.airport_get().icao, 'ybna');
    t.is(AirportController.getSessionAirports().length, 3);

    const grouped = FrequencyRegistry.getGroupedFrequencies();
    t.is(grouped.airports.length, 3);
    t.true(grouped.airports.find((a) => a.icao === 'YSSY').entries.some((e) => e.role === CONTROLLER_TYPE.TWR));
    t.false(grouped.airports.find((a) => a.icao === 'YBNA').entries.some((e) => e.role === CONTROLLER_TYPE.TWR));
});

ava('Scenario 2 & 3: Fictional regional airport & VFR below 2000ft TMA', (t) => {
    const ybna = makeAirport('YBNA', 'Ballina', -28.8339, 153.5625, { isDatImport: true, fictional: true });
    const cfg = buildDefaultFictionalAirspace({ icao: 'YBNA', position: [-28.8339, 153.5625] });
    cfg.volumes[1].ceiling = 19000;
    cfg.delegationMode = DELEGATION_MODE.DELEGATED_TOWER;
    t.true(validateAirspaceConfiguration(cfg).valid);

    const volumes = cfg.volumes.map((v) => ({
        ...v,
        centerKm: [0, 0]
    }));

    // VFR at 1,500 ft outside 10 NM CTR beneath 2,000 ft TMA
    const belowTma = AirspaceResolver.queryPoint([30, 0], 1500, { volumes });
    t.is(belowTma.airspaceClass, 'G');
    t.is(belowTma.responsibleController, CONTROLLER_TYPE.NONE);

    // Climbing into 2,500 ft TMA -> Class C, requires clearance
    const inTma = AirspaceResolver.queryPoint([30, 0], 2500, { volumes });
    t.is(inTma.airspaceClass, 'C');
    t.true(AirspaceResolver.evaluateEntryRequirement({ rules: 'vfr' }, inTma.governingVolume).clearanceRequired);

    // Inside delegated CTR
    AirportController.init('ybna', ybna, [{ icao: 'ybna', level: 'easy', name: 'Ballina' }]);
    DelegationManager.setMode('ybna', DELEGATION_MODE.DELEGATED_TOWER);
    const ctrController = DelegationManager.resolveControllerForVolume(volumes[0], 'ybna');
    t.is(ctrController, CONTROLLER_TYPE.APP);
});

ava('Scenario 4, 5, 6: Manual departure, manual arrival, and runway conflict', (t) => {
    const ybna = makeAirport('YBNA', 'Ballina', -28.8339, 153.5625, { isDatImport: true, fictional: true });
    AirportController.init('ybna', ybna, [{ icao: 'ybna', level: 'easy', name: 'Ballina' }]);
    DelegationManager.setMode('ybna', DELEGATION_MODE.DELEGATED_TOWER);

    const airport = AirportController.airport_get('ybna');
    const rwy24 = airport.getRunway('24');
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
        takeoff: () => {
            dep.flightPhase = FLIGHT_PHASE.TAKEOFF;
            dep.groundState = 'TAKEOFF_ROLL';
            RunwayOccupancyManager.setOccupancy('ybna', rwy24, RUNWAY_OCCUPANCY_STATE.TAKING_OFF, dep);
        }
    };

    const arr = {
        id: 'arr-1',
        callsign: 'QFA540',
        flightPhase: FLIGHT_PHASE.LANDING,
        vacatedReported: false,
        relativePosition: [rwy24.relativePosition[0] - 2, rwy24.relativePosition[1] - 2],
        fms: { arrivalRunwayModel: rwy24 },
        pilot: { hasApproachClearance: true },
        controllerState: { currentController: CONTROLLER_TYPE.APP },
        isDeparture: () => false,
        isArrival: () => true,
        isAirborne: () => true,
        isOnGround: () => false,
        isPlayerControlled: () => true,
        getOperationalAirport: () => airport,
        setControllerState: (s) => { arr.controllerState = { ...arr.controllerState, ...s }; },
        setIsRemovable: () => { arr.removable = true; }
    };

    // Takeoff clearance succeeds when runway is clear
    t.true(commander.runTakeoff(dep, ['24'])[0]);
    // Arrival < 3 NM away is blocked from landing clearance while dep is taking off
    t.false(commander.runLand(arr, ['24'])[0]);

    // Release departure occupancy, then arrival lands, vacates, and transfers to Ground
    RunwayOccupancyManager.releaseAircraft('ybna', 'dep-1');
    t.true(commander.runLand(arr, ['24'])[0]);
    arr.isAirborne = () => false;
    arr.isOnGround = () => true;
    arr.vacatedReported = true;
    t.true(commander.runContact(arr, ['gnd', '121.7'])[0]);
    t.true(arr.removable);
});

ava('Scenario 8: Persistence restores fictional airspace and multi-airport sector configs', (t) => {
    const cfg = buildDefaultFictionalAirspace({ icao: 'YBNA', position: [-28.8339, 153.5625] });
    cfg.delegationMode = DELEGATION_MODE.DELEGATED_TOWER;
    SectorConfigurationStore.saveAirspaceConfig(cfg);
    SectorConfigurationStore.saveSectorConfig({
        name: 'Ballina Sector',
        primaryIcao: 'YBNA',
        airports: ['YBNA', 'YLIS'],
        fictional: true
    });

    const loadedAirspace = SectorConfigurationStore.getActiveAirspaceConfigForAirport('YBNA');
    t.is(loadedAirspace.delegationMode, DELEGATION_MODE.DELEGATED_TOWER);
    t.is(SectorConfigurationStore.listSectorConfigs().length, 1);
});
