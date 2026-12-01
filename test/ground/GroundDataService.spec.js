import 'regenerator-runtime/runtime';
import test from 'ava';
import GroundDataService from '../../src/assets/scripts/client/ground/GroundDataService';
import GroundAirportModel from '../../src/assets/scripts/client/ground/models/GroundAirportModel';
import GroundDataCache from '../../src/assets/scripts/client/ground/cache/GroundDataCache';
import OsmGroundProvider from '../../src/assets/scripts/client/ground/providers/OsmGroundProvider';
import {
    GROUND_DATA_FORMAT_VERSION,
    GROUND_ERROR,
    GROUND_FEATURE_TYPE,
    OSM_ATTRIBUTION,
    XPLANE_GATEWAY_PROVIDER,
    createGroundError
} from '../../src/assets/scripts/client/ground/constants/groundConstants';
import {
    createFetchStub,
    OVERPASS_FULL_FIXTURE
} from './_fixtures/overpassFixtures';

function createMemoryCache() {
    const map = new Map();

    return {
        calls: { get: 0, save: 0, delete: 0 },
        async get(key) {
            this.calls.get += 1;

            return map.get(key) || null;
        },
        async save(key, value) {
            this.calls.save += 1;
            map.set(key, value);
        },
        async delete(key) {
            this.calls.delete += 1;
            map.delete(key);
        }
    };
}

function createService(options = {}) {
    const { fetchStubOptions, ...serviceOptions } = options;
    const fetchImpl = createFetchStub(fetchStubOptions);

    return {
        fetchImpl,
        service: new GroundDataService({
            providers: [new OsmGroundProvider({ fetchImpl, sleepImpl: () => Promise.resolve() })],
            cache: createMemoryCache(),
            ...serviceOptions
        })
    };
}

test('loadDataset caches by ICAO and provider and honors forceRefresh', async t => {
    const { service, fetchImpl } = createService();

    const first = await service.loadDataset('kjfk');
    const second = await service.loadDataset('kjfk');
    t.is(fetchImpl.calls.length, 2);
    t.is(first, second);

    await service.loadDataset('kjfk', { forceRefresh: true });
    t.is(fetchImpl.calls.length, 4);
});

test('cache failures do not prevent a successful fetch', async t => {
    const { fetchImpl } = createService();
    const brokenCache = {
        async get() { throw new Error('cache read failed'); },
        async save() { throw new Error('cache write failed'); },
        async delete() { throw new Error('cache delete failed'); }
    };
    const service = new GroundDataService({
        providers: [new OsmGroundProvider({ fetchImpl, sleepImpl: () => Promise.resolve() })],
        cache: brokenCache
    });

    const dataset = await service.loadDataset('KJFK');
    t.is(dataset.icao, 'KJFK');
});

test('loadDataset rejects datasets for a different airport', async t => {
    const mismatchedProvider = {
        name: 'mock',
        isAvailable: () => true,
        fetchAirport: async() => ({
            formatVersion: GROUND_DATA_FORMAT_VERSION,
            provider: 'mock',
            icao: 'KXYZ',
            center: [40.7, -73.7],
            features: [],
            attribution: ''
        })
    };
    const service = new GroundDataService({ providers: [mismatchedProvider], cache: null });
    const error = await t.throwsAsync(service.loadDataset('KJFK'));

    t.is(error.code, GROUND_ERROR.NOT_FOUND);
});

test('a local apt.dat-style provider can be registered and selected', async t => {
    const localProvider = {
        name: 'apt-dat',
        isAvailable: () => true,
        fetchAirport: async(icao) => ({
            formatVersion: GROUND_DATA_FORMAT_VERSION,
            provider: 'apt-dat',
            source: 'apt-dat',
            icao,
            center: [40.65, -73.77],
            features: []
        })
    };
    const service = new GroundDataService({
        providers: [
            new OsmGroundProvider({ fetchImpl: createFetchStub() }),
            localProvider
        ],
        cache: null,
        defaultProvider: 'apt-dat'
    });

    const dataset = await service.loadDataset('kjfk');

    t.is(dataset.provider, 'apt-dat');
    t.is(dataset.icao, 'KJFK');
    t.true(service.listProviders().includes('apt-dat'));
});

test('loadDataset requires OSM attribution', async t => {
    const provider = {
        name: 'mock-no-attribution',
        isAvailable: () => true,
        fetchAirport: async() => ({
            formatVersion: GROUND_DATA_FORMAT_VERSION,
            provider: 'mock-no-attribution',
            source: 'osm',
            icao: 'KJFK',
            center: [40.65, -73.77],
            features: [],
            attribution: ''
        })
    };
    const service = new GroundDataService({ providers: [provider], cache: null });
    const error = await t.throwsAsync(service.loadDataset('KJFK'));

    t.is(error.code, GROUND_ERROR.MALFORMED_RESPONSE);
});

test('getAirport exposes feature groups and simulator-compatible local centers', async t => {
    const { service } = createService({ cache: null });
    const model = await service.getAirport('KJFK', { magneticNorth: 0 });

    t.true(model instanceof GroundAirportModel);
    t.is(model.icao, 'KJFK');
    t.is(model.attribution, OSM_ATTRIBUTION);
    t.true(model.runways.length === 1);
    t.true(model.aircraftParkingPositions.length === 1);
    t.true(model.passengerGates.length === 1);
    t.not(model.aircraftParkingPositions[0], model.passengerGates[0]);

    const runway = model.runways[0];
    t.is(typeof runway.localCenter.x, 'number');
    t.is(typeof runway.localCenter.y, 'number');
    t.deepEqual(runway.positionModel.gps, runway.center);
    t.is(runway.localGeometry.length, 2);
});

test('fetchDatasetByCoordinates works without an ICAO lookup', async t => {
    const { service, fetchImpl } = createService({
        cache: null,
        fetchStubOptions: { lookupPayload: OVERPASS_FULL_FIXTURE, featurePayload: OVERPASS_FULL_FIXTURE }
    });
    const dataset = await service.fetchDatasetByCoordinates([40.65, -73.77]);

    t.is(dataset.icao, 'KJFK');
    t.is(fetchImpl.calls.length, 1);
    t.true(dataset.features.some((feature) => feature.type === GROUND_FEATURE_TYPE.RUNWAY));
});

test('GroundDataCache expires stale records', async t => {
    const cache = new GroundDataCache({ indexedDBFactory: null, ttlMs: -1 });
    await cache.save('KJFK', { icao: 'KJFK', features: [] });

    t.is(await cache.get('KJFK'), null);
});

test('GroundDataCache uses memory when IndexedDB is unavailable', async t => {
    const cache = new GroundDataCache({ indexedDBFactory: null });
    const dataset = { formatVersion: GROUND_DATA_FORMAT_VERSION, icao: 'KJFK', features: [] };

    await cache.save('kjfk', dataset);
    t.is(await cache.get('KJFK'), dataset);
    await cache.delete('KJFK');
    t.is(await cache.get('KJFK'), null);
});

function createDataset(provider, icao = 'YSSY') {
    return {
        formatVersion: GROUND_DATA_FORMAT_VERSION,
        provider,
        icao,
        center: [-33.94, 151.18],
        features: [],
        attribution: ''
    };
}

test('default providers are registered in priority order with gateway primary', t => {
    const service = new GroundDataService({ cache: null });

    t.deepEqual(service.listProviders(), [XPLANE_GATEWAY_PROVIDER, 'overpass']);
});

test('loadDataset without a provider uses the first available provider', async t => {
    const fetchImpl = createFetchStub();
    const service = new GroundDataService({
        cache: null,
        gatewayOptions: { enabled: false },
        providerOptions: { fetchImpl, sleepImpl: () => Promise.resolve() }
    });

    const dataset = await service.loadDataset('KJFK');

    t.is(dataset.provider, 'overpass');
    t.is(fetchImpl.calls.length, 2);
});

test('fallback skips a disabled gateway and uses overpass', async t => {
    const fetchImpl = createFetchStub();
    const service = new GroundDataService({
        cache: null,
        gatewayOptions: { enabled: false, fetchImpl },
        providerOptions: { fetchImpl, sleepImpl: () => Promise.resolve() }
    });
    service.providers.get(XPLANE_GATEWAY_PROVIDER).fetchAirport = async() => {
        throw new Error('disabled gateway must not be fetched');
    };

    const dataset = await service.loadDatasetWithFallback('KJFK');

    t.is(dataset.provider, 'overpass');
    t.is(fetchImpl.calls.length, 2);
});

test('fallback moves to the next provider when the first one fails', async t => {
    const controller = new AbortController();
    const calls = [];
    const failing = {
        name: 'failing',
        isAvailable: () => true,
        fetchAirport: async() => {
            calls.push('failing');
            throw createGroundError(GROUND_ERROR.NETWORK, 'upstream down');
        }
    };
    const working = {
        name: 'working',
        isAvailable: () => true,
        fetchAirport: async(icao, options) => {
            calls.push('working');
            t.is(options.signal, controller.signal);
            t.true(options.forceRefresh);

            return createDataset('working', icao);
        }
    };
    const service = new GroundDataService({ providers: [failing, working], cache: null });

    const dataset = await service.loadDatasetWithFallback('yssy', {
        signal: controller.signal,
        forceRefresh: true
    });

    t.is(dataset.provider, 'working');
    t.deepEqual(calls, ['failing', 'working']);
});

test('fallback aggregates every provider failure into one error', async t => {
    const first = {
        name: 'first',
        isAvailable: () => true,
        fetchAirport: async() => {
            throw createGroundError(GROUND_ERROR.NOT_FOUND, 'No scenery pack for YSSY');
        }
    };
    const second = {
        name: 'second',
        isAvailable: () => true,
        fetchAirport: async() => {
            throw createGroundError(GROUND_ERROR.NETWORK, 'Gateway timed out');
        }
    };
    const service = new GroundDataService({ providers: [first, second], cache: null });

    const error = await t.throwsAsync(service.loadDatasetWithFallback('yssy'));

    t.is(error.code, GROUND_ERROR.PROVIDER_UNAVAILABLE);
    t.deepEqual(error.errors, [
        {
            provider: 'first',
            code: GROUND_ERROR.NOT_FOUND,
            message: 'No scenery pack for YSSY'
        },
        {
            provider: 'second',
            code: GROUND_ERROR.NETWORK,
            message: 'Gateway timed out'
        }
    ]);
    t.regex(error.message, /YSSY/);
    t.true(error.message.includes('tried: first: No scenery pack for YSSY; second: Gateway timed out'));
});

test('fallback reports NOT_FOUND when every attempt is NOT_FOUND', async t => {
    const first = {
        name: 'first',
        isAvailable: () => true,
        fetchAirport: async() => {
            throw createGroundError(GROUND_ERROR.NOT_FOUND, 'No local data');
        }
    };
    const second = {
        name: 'second',
        isAvailable: () => true,
        fetchAirport: async() => {
            throw createGroundError(GROUND_ERROR.NOT_FOUND, 'No remote data');
        }
    };
    const service = new GroundDataService({ providers: [first, second], cache: null });

    const error = await t.throwsAsync(service.loadDatasetWithFallback('YSSY'));

    t.is(error.code, GROUND_ERROR.NOT_FOUND);
    t.is(error.errors.length, 2);
});

test('fallback prefers a cached dataset from an earlier provider', async t => {
    const dataset = createDataset('first');
    let firstFetches = 0;
    const first = {
        name: 'first',
        isAvailable: () => true,
        fetchAirport: async() => {
            firstFetches += 1;

            return dataset;
        }
    };
    const second = {
        name: 'second',
        isAvailable: () => true,
        fetchAirport: async() => {
            throw new Error('later provider must not be fetched while an earlier cache entry is valid');
        }
    };
    const service = new GroundDataService({
        providers: [first, second],
        cache: createMemoryCache()
    });

    const initial = await service.loadDatasetWithFallback('YSSY');
    const cached = await service.loadDatasetWithFallback('YSSY');

    t.is(initial, dataset);
    t.is(cached, dataset);
    t.is(firstFetches, 1);
});

test('getAirportWithFallback builds a model from the first valid dataset', async t => {
    const failing = {
        name: 'failing',
        isAvailable: () => true,
        fetchAirport: async() => {
            throw createGroundError(GROUND_ERROR.PROVIDER_UNAVAILABLE, 'offline');
        }
    };
    const working = {
        name: 'working',
        isAvailable: () => true,
        fetchAirport: async(icao) => createDataset('working', icao)
    };
    const service = new GroundDataService({ providers: [failing, working], cache: null });

    const model = await service.getAirportWithFallback('YSSY');

    t.true(model instanceof GroundAirportModel);
    t.is(model.icao, 'YSSY');
    t.is(model.provider, 'working');
});
