import ava from 'ava';
import AirportController from '../../src/assets/scripts/client/airport/AirportController';
import SectorManager from '../../src/assets/scripts/client/airport/SectorManager';
import NavigationLibrary from '../../src/assets/scripts/client/navigationLibrary/NavigationLibrary';
import FixCollection from '../../src/assets/scripts/client/navigationLibrary/FixCollection';
import SpawnPatternCollection from '../../src/assets/scripts/client/trafficGenerator/SpawnPatternCollection';
import { PROCEDURE_TYPE } from '../../src/assets/scripts/client/constants/routeConstants';
import { AIRPORT_JSON_KLAS_MOCK } from './_mocks/airportJsonMock';

function makeAirportData(overrides = {}) {
    return {
        ...AIRPORT_JSON_KLAS_MOCK,
        icao: 'YSSY',
        name: 'Sydney Kingsford Smith',
        position: ['S33d56m46.00', 'E151d10m38.00', '21ft'],
        magnetic_north: 12.5,
        airways: {},
        fixes: {
            SY: ['S33d56m46.00', 'E151d10m38.00'],
            RIC: ['S33d36m00.00', 'E150d46m50.00']
        },
        sids: {
            SY1: {
                icao: 'SY1',
                name: 'Sydney One',
                rwy: {
                    '16R': [['SY', '']]
                },
                body: [],
                exitPoints: {
                    RIC: [['RIC', '']]
                },
                draw: [['SY', 'RIC*']]
            }
        },
        stars: {},
        runways: [
            {
                name: ['16R', '34L'],
                name_offset: [[0, 0], [0, 0]],
                end: [
                    ['S33d55m50.00', 'E151d10m10.00', '21ft'],
                    ['S33d57m50.00', 'E151d10m30.00', '14ft']
                ],
                delay: [2, 2],
                ils: [true, true]
            }
        ],
        spawnPatterns: [
            {
                origin: 'YSSY',
                destination: '',
                category: 'departure',
                route: '16R.SY1.RIC',
                altitude: '',
                speed: '',
                method: 'random',
                rate: 10,
                airlines: [['qfa', 10]]
            }
        ],
        ...overrides
    };
}

ava.beforeEach(() => {
    AirportController.reset();
    NavigationLibrary.reset();
    SpawnPatternCollection.reset();
});

ava('initSector registers multiple airports in a shared coordinate system', (t) => {
    const yssy = makeAirportData();
    const ysbk = makeAirportData({
        icao: 'YSBK',
        name: 'Bankstown Airport',
        position: ['S33d55m28.00', 'E150d59m18.00', '29ft'],
        fixes: {
            BK: ['S33d55m28.00', 'E150d59m18.00'],
            RIC: ['S33d36m00.00', 'E150d46m50.00']
        },
        sids: {
            BK1: {
                icao: 'BK1',
                name: 'Bankstown One',
                rwy: {
                    '11C': [['BK', '']]
                },
                body: [],
                exitPoints: {
                    RIC: [['RIC', '']]
                },
                draw: [['BK', 'RIC*']]
            }
        },
        runways: [
            {
                name: ['11C', '29C'],
                name_offset: [[0, 0], [0, 0]],
                end: [
                    ['S33d55m20.00', 'E150d58m50.00', '29ft'],
                    ['S33d55m35.00', 'E150d59m45.00', '25ft']
                ],
                delay: [2, 2],
                ils: [false, false]
            }
        ],
        spawnPatterns: [
            {
                origin: 'YSBK',
                destination: '',
                category: 'departure',
                route: '11C.BK1.RIC',
                altitude: '',
                speed: '',
                method: 'random',
                rate: 6,
                airlines: [['rex', 10]]
            }
        ]
    });

    const airports = AirportController.initSector(
        { icao: 'yssy', data: yssy },
        [{ icao: 'ysbk', data: ysbk }],
        {
            sectorId: 'sydney-basin',
            sectorName: 'Sydney Basin',
            perAirportConfigs: {
                ysbk: { departureRateMultiplier: 0.5 }
            }
        }
    );

    t.is(airports.length, 2);
    t.is(AirportController.getSessionAirports().length, 2);

    const primary = AirportController.airport_get('yssy');
    const secondary = AirportController.airport_get('ysbk');

    t.deepEqual(primary.relativePosition, [0, 0]);
    // Bankstown is ~17.5 km west of Sydney
    t.true(secondary.relativePosition[0] < -14);
    t.true(Math.hypot(secondary.relativePosition[0], secondary.relativePosition[1]) > 15);

    // Secondary airport's runway is positioned near secondary airport, not near [0, 0]
    const ysbkRwy = secondary.getRunway('11C');
    t.truthy(ysbkRwy);
    t.true(ysbkRwy.relativePosition[0] < -14);

    // Register navigation & spawn patterns for both airports
    NavigationLibrary.addAirport(yssy, SectorManager.sectorReferencePosition);
    NavigationLibrary.addAirport(ysbk, SectorManager.sectorReferencePosition);
    SpawnPatternCollection.addAirport(yssy, SectorManager.getPerAirportConfig('yssy'));
    SpawnPatternCollection.addAirport(ysbk, SectorManager.getPerAirportConfig('ysbk'));

    // Both fixes exist without duplicating RIC
    t.truthy(FixCollection.findFixByName('SY'));
    t.truthy(FixCollection.findFixByName('BK'));
    t.is(FixCollection.findAll ? undefined : FixCollection._items.filter((f) => f.name === 'RIC').length, 1);

    // Both airport procedures are preserved independently
    t.is(NavigationLibrary.getProcedureLinesForAirport(PROCEDURE_TYPE.SID, 'YSSY').length, 1);
    t.is(NavigationLibrary.getProcedureLinesForAirport(PROCEDURE_TYPE.SID, 'YSBK').length, 1);

    // Spawn patterns carry their airportIcao and per-airport rate multipliers
    t.is(SpawnPatternCollection.spawnPatternModels.length, 2);
    const ysbkPattern = SpawnPatternCollection.spawnPatternModels.find((p) => p.airportIcao === 'YSBK');
    t.truthy(ysbkPattern);
    t.is(ysbkPattern.rate, 3);

    // Switching focus does not remove or reset airports
    AirportController.setFocusedAirport('ysbk');
    t.is(AirportController.airport_get().icao, 'ysbk');
    t.is(AirportController.getSessionAirports().length, 2);
    t.is(AirportController.airport_get('yssy').icao, 'yssy');
});

ava('single-airport init remains backwards compatible', (t) => {
    const yssy = makeAirportData();
    AirportController.init('yssy', yssy, [{ icao: 'yssy', level: 'medium', name: 'Sydney' }]);

    t.is(AirportController.getSessionAirports().length, 1);
    t.is(AirportController.airport_get().icao, 'yssy');
    t.deepEqual(AirportController.airport_get().relativePosition, [0, 0]);
});
