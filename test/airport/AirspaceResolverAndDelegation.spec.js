import ava from 'ava';
import AirspaceResolver from '../../src/assets/scripts/client/airport/AirspaceResolver';
import DelegationManager from '../../src/assets/scripts/client/controller/DelegationManager';
import FrequencyRegistry from '../../src/assets/scripts/client/controller/FrequencyRegistry';
import AirportController from '../../src/assets/scripts/client/airport/AirportController';
import {
    CONTROLLER_TYPE,
    DELEGATION_MODE
} from '../../src/assets/scripts/client/constants/controllerConstants';
import { AIRPORT_JSON_KLAS_MOCK } from './_mocks/airportJsonMock';

const TMA_VOLUME = {
    volumeId: 'tma-c-1',
    name: 'Ballina TMA',
    type: 'TMA',
    airspace_class: 'C',
    geometryType: 'circle',
    centerKm: [0, 0],
    radiusNm: 30,
    floor: 2000,
    ceiling: 19000,
    verticalReference: 'AMSL',
    source: 'simulated',
    airportIcao: 'ybna'
};

const CTR_VOLUME = {
    volumeId: 'ctr-c-1',
    name: 'Ballina CTR',
    type: 'CTR',
    airspace_class: 'C',
    geometryType: 'circle',
    centerKm: [0, 0],
    radiusNm: 10,
    floor: 0,
    ceiling: 2000,
    verticalReference: 'AGL',
    source: 'simulated',
    airportIcao: 'ybna'
};

ava.beforeEach(() => {
    AirportController.reset();
    DelegationManager.reset();
});

ava('AirspaceResolver resolves VFR below TMA floor, inside TMA, above TMA ceiling, and inside CTR', (t) => {
    const volumes = [TMA_VOLUME, CTR_VOLUME];

    // 1. Outside 10 NM CTR, at 1,500 ft beneath 2,000 ft TMA -> Class G
    const belowTma = AirspaceResolver.queryPoint([25, 0], 1500, { volumes });
    t.is(belowTma.airspaceClass, 'G');
    t.false(belowTma.isControlled);
    t.is(belowTma.responsibleController, CONTROLLER_TYPE.NONE);
    t.is(belowTma.governingVolume, null);

    // 2. Inside 30 NM TMA at 5,000 ft -> Class C, APP
    const insideTma = AirspaceResolver.queryPoint([25, 0], 5000, { volumes });
    t.is(insideTma.airspaceClass, 'C');
    t.true(insideTma.isControlled);
    t.is(insideTma.responsibleController, CONTROLLER_TYPE.APP);
    t.is(insideTma.governingVolume.volumeId, 'tma-c-1');

    // 3. Above 19,000 ft TMA ceiling -> Class G
    const aboveTma = AirspaceResolver.queryPoint([25, 0], 22000, { volumes });
    t.is(aboveTma.airspaceClass, 'G');
    t.false(aboveTma.isControlled);

    // 4. Inside 10 NM CTR at 1,500 ft -> CTR governs over TMA
    const insideCtr = AirspaceResolver.queryPoint([5, 0], 1500, { volumes });
    t.is(insideCtr.governingVolume.volumeId, 'ctr-c-1');
    t.is(insideCtr.responsibleController, CONTROLLER_TYPE.TWR);
});

ava('AirspaceResolver handles irregular polygons, overlapping shelves, FL/AGL, and hysteresis', (t) => {
    const polyVol = {
        volumeId: 'poly-e',
        name: 'Class E Shelf',
        type: 'CTA',
        airspace_class: 'E',
        relativePoly: [[-10, -10], [10, -10], [10, 10], [-10, 10]],
        verticalLimits: {
            lower: { ref: 'AGL', feet: 1000, agl: true },
            upper: { ref: 'FL', fl: 180 }
        },
        source: 'imported'
    };
    const classAVol = {
        volumeId: 'upper-a',
        name: 'Upper Class A',
        type: 'CTA',
        airspace_class: 'A',
        relativePoly: [[-10, -10], [10, -10], [10, 10], [-10, 10]],
        floor: 18000,
        ceiling: 45000,
        source: 'imported'
    };

    // At FL180 (18,000 ft), Class A wins deterministically over Class E regardless of array order
    const order1 = AirspaceResolver.queryPoint([0, 0], 18000, { volumes: [polyVol, classAVol] });
    const order2 = AirspaceResolver.queryPoint([0, 0], 18000, { volumes: [classAVol, polyVol] });
    t.is(order1.airspaceClass, 'A');
    t.is(order2.airspaceClass, 'A');

    // Hysteresis keeps aircraft in volume within 25 ft of boundary when previousVolumeId is supplied
    const withHysteresis = AirspaceResolver.queryPoint([0, 0], 985, {
        volumes: [polyVol],
        previousVolumeId: 'poly-e'
    });
    t.is(withHysteresis.governingVolume.volumeId, 'poly-e');
});

ava('AirspaceResolver enforces Australian Class A, C, D, E, G and Restricted rules', (t) => {
    const vfr = { rules: 'vfr', entryClearance: null };
    const vfrCleared = { rules: 'vfr', entryClearance: { valid: true, status: 'active' } };
    const ifr = { rules: 'ifr' };

    // Class A: VFR not permitted, IFR requires clearance
    const classA = { airspace_class: 'A' };
    t.false(AirspaceResolver.evaluateEntryRequirement(vfr, classA).permitted);
    t.true(AirspaceResolver.evaluateEntryRequirement(ifr, classA).clearanceRequired);

    // Class C & D: VFR requires clearance
    t.true(AirspaceResolver.evaluateEntryRequirement(vfr, { airspace_class: 'C' }).clearanceRequired);
    t.false(AirspaceResolver.evaluateEntryRequirement(vfr, { airspace_class: 'C' }).hasValidClearance);
    t.true(AirspaceResolver.evaluateEntryRequirement(vfrCleared, { airspace_class: 'D' }).hasValidClearance);

    // Class E: IFR requires clearance, VFR does NOT require entry clearance
    t.false(AirspaceResolver.evaluateEntryRequirement(vfr, { airspace_class: 'E' }).clearanceRequired);
    t.true(AirspaceResolver.evaluateEntryRequirement(vfr, { airspace_class: 'E' }).hasValidClearance);
    t.true(AirspaceResolver.evaluateEntryRequirement(ifr, { airspace_class: 'E' }).clearanceRequired);

    // Class G: no clearance required
    t.false(AirspaceResolver.evaluateEntryRequirement(vfr, { airspace_class: 'G' }).clearanceRequired);

    // Restricted: not permitted
    t.false(AirspaceResolver.evaluateEntryRequirement(ifr, { type: 'R', name: 'R405A' }).permitted);
});

ava('DelegationManager protects real-world airports and supports fictional delegation + FrequencyRegistry', (t) => {
    const yssyData = {
        ...AIRPORT_JSON_KLAS_MOCK,
        icao: 'YSSY',
        name: 'Sydney',
        position: ['S33d56m46.00', 'E151d10m38.00', '21ft'],
        magnetic_north: 12.5
    };
    const ybnaData = {
        ...AIRPORT_JSON_KLAS_MOCK,
        icao: 'YBNA',
        name: 'Ballina Byron',
        isDatImport: true,
        fictional: true,
        position: ['S28d50m02.00', 'E153d33m45.00', '7ft'],
        magnetic_north: 11.0
    };

    AirportController.initSector(
        { icao: 'yssy', data: yssyData },
        [{ icao: 'ybna', data: ybnaData }]
    );

    // YSSY is published protected
    t.true(DelegationManager.isPublishedProtected(AirportController.airport_get('yssy')));
    const rejectResult = DelegationManager.setMode('yssy', DELEGATION_MODE.DELEGATED_TOWER);
    t.false(rejectResult.ok);

    // YBNA is eligible for fictional delegation
    t.true(DelegationManager.isEligibleForFictionalConfig(AirportController.airport_get('ybna')));
    const toggleResult = DelegationManager.setTowerEnabled('ybna', false);
    t.true(toggleResult.ok);
    t.is(DelegationManager.getMode('ybna'), DELEGATION_MODE.DELEGATED_TOWER);
    t.is(DelegationManager.resolveControllerForVolume(CTR_VOLUME, 'ybna'), CONTROLLER_TYPE.APP);

    // FrequencyRegistry deduplicates Centre and hides YBNA's independent TWR while keeping GND
    const grouped = FrequencyRegistry.getGroupedFrequencies();
    t.is(grouped.centre.length, 1);

    const yssyGroup = grouped.airports.find((a) => a.icao === 'YSSY');
    const ybnaGroup = grouped.airports.find((a) => a.icao === 'YBNA');
    t.true(yssyGroup.entries.some((e) => e.role === CONTROLLER_TYPE.TWR));
    t.false(ybnaGroup.entries.some((e) => e.role === CONTROLLER_TYPE.TWR));
    t.true(ybnaGroup.entries.some((e) => e.role === CONTROLLER_TYPE.GND));
    t.truthy(FrequencyRegistry.getGroundForAirport('ybna'));
});
