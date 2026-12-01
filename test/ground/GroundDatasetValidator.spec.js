import 'regenerator-runtime/runtime';
import ava from 'ava';
import GroundDataCache from '../../src/assets/scripts/client/ground/cache/GroundDataCache';
import {
    DATASET_QUALITY_STATUS,
    assertValidGroundDataset,
    validateGroundDataset
} from '../../src/assets/scripts/client/ground/GroundDatasetValidator';
import {
    GROUND_DATA_FORMAT_VERSION,
    GROUND_ERROR,
    GROUND_FEATURE_TYPE
} from '../../src/assets/scripts/client/ground/constants/groundConstants';

function createValidDataset(overrides = {}) {
    return {
        formatVersion: GROUND_DATA_FORMAT_VERSION,
        provider: 'xplane-gateway',
        source: 'apt-dat',
        icao: 'YMML',
        center: [-37.6733, 144.8433],
        attribution: 'Gateway',
        features: [
            {
                id: 'rwy-1',
                type: GROUND_FEATURE_TYPE.RUNWAY,
                geometry: [[-37.6531, 144.8349], [-37.6857, 144.8410]],
                properties: { kind: 'runway', identifiers: ['16', '34'] }
            },
            {
                id: 'twy-1',
                type: GROUND_FEATURE_TYPE.TAXIWAY,
                geometry: [[-37.6600, 144.8360], [-37.6700, 144.8380]],
                properties: { geometryKind: 'centreline', ref: 'A' }
            },
            {
                id: 'bay-1',
                type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
                geometry: [[-37.6679, 144.8525]],
                properties: { name: 'B21', headingTrue: 262 }
            }
        ],
        ...overrides
    };
}

ava('validateGroundDataset classifies a complete airport dataset as READY', t => {
    const report = validateGroundDataset(createValidDataset(), { expectedIcao: 'YMML' });
    t.is(report.status, DATASET_QUALITY_STATUS.READY);
    t.true(report.valid);
    t.is(report.counts.runway, 1);
    t.is(report.counts.taxiway, 1);
    t.is(report.counts.namedParkingPosition, 1);
    t.true(report.capabilities.canSpawnAtStand);
});

ava('validateGroundDataset classifies a single-runway airport without parking as LIMITED', t => {
    const ds = createValidDataset({
        features: [
            {
                id: 'rwy-1',
                type: GROUND_FEATURE_TYPE.RUNWAY,
                geometry: [[-37.6531, 144.8349], [-37.6857, 144.8410]],
                properties: { kind: 'runway' }
            }
        ]
    });
    const report = validateGroundDataset(ds, { expectedIcao: 'YMML' });
    t.is(report.status, DATASET_QUALITY_STATUS.LIMITED);
    t.true(report.valid);
    t.false(report.capabilities.canSpawnAtStand);
    t.false(report.capabilities.hasTaxiways);
});

ava('validateGroundDataset rejects multi-runway airport with zero taxiways', t => {
    const ds = createValidDataset({
        features: [
            {
                id: 'rwy-1',
                type: GROUND_FEATURE_TYPE.RUNWAY,
                geometry: [[-37.6531, 144.8349], [-37.6857, 144.8410]],
                properties: { kind: 'runway' }
            },
            {
                id: 'rwy-2',
                type: GROUND_FEATURE_TYPE.RUNWAY,
                geometry: [[-37.6607, 144.8222], [-37.6622, 144.8480]],
                properties: { kind: 'runway' }
            }
        ]
    });
    const report = validateGroundDataset(ds, { expectedIcao: 'YMML' });
    t.is(report.status, DATASET_QUALITY_STATUS.INVALID);
    t.false(report.valid);
});

ava('validateGroundDataset rejects identical runway thresholds', t => {
    const ds = createValidDataset({
        features: [
            {
                id: 'rwy-1',
                type: GROUND_FEATURE_TYPE.RUNWAY,
                geometry: [[-37.6531, 144.8349], [-37.6531, 144.8349]],
                properties: { kind: 'runway' }
            }
        ]
    });
    const error = t.throws(() => assertValidGroundDataset(ds, { expectedIcao: 'YMML' }));
    t.is(error.code, GROUND_ERROR.MALFORMED_RESPONSE);
});

ava('validateGroundDataset rejects non-finite coordinates and ICAO mismatch', t => {
    const badCoord = createValidDataset({
        center: [NaN, 144.84]
    });
    t.is(validateGroundDataset(badCoord).status, DATASET_QUALITY_STATUS.INVALID);

    const wrongIcao = createValidDataset({ icao: 'YSSY' });
    const err = t.throws(() => assertValidGroundDataset(wrongIcao, { expectedIcao: 'YMML' }));
    t.is(err.code, GROUND_ERROR.NOT_FOUND);
});

ava('GroundDataCache rejects historical schema version and invalidates by ICAO', async t => {
    const cache = new GroundDataCache({ indexedDBFactory: null });
    cache.memory.set('YMML:OVERPASS', {
        icao: 'YMML:OVERPASS',
        savedAt: Date.now(),
        metadata: { schemaVersion: 1, validationStatus: 'ready' },
        data: { formatVersion: 1, icao: 'YMML', features: [] }
    });

    t.is(await cache.get('YMML:OVERPASS'), null);

    const valid = createValidDataset();
    valid.quality = validateGroundDataset(valid, { expectedIcao: 'YMML' });
    await cache.save('YMML:XPLANE-GATEWAY', valid);
    t.truthy(await cache.get('YMML:XPLANE-GATEWAY'));

    await cache.invalidateAirport('YMML');
    t.is(await cache.get('YMML:XPLANE-GATEWAY'), null);
});
