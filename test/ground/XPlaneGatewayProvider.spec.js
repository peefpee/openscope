/* global DecompressionStream */
import 'regenerator-runtime/runtime';
import test from 'ava';
import { inflateRawSync } from 'zlib';
import XPlaneGatewayProvider from '../../src/assets/scripts/client/ground/providers/XPlaneGatewayProvider';
import {
    GROUND_ERROR,
    GROUND_FEATURE_TYPE,
    XPLANE_GATEWAY_ATTRIBUTION,
    XPLANE_GATEWAY_PROVIDER
} from '../../src/assets/scripts/client/ground/constants/groundConstants';
import {
    AIRPORT_RESPONSE_FIXTURE,
    APT_DAT_FIXTURE,
    createGatewayFetchStub,
    createSceneryResponse,
    createZipFixture
} from './_fixtures/gatewayFixtures';

const noSleep = () => Promise.resolve();

/**
 * @param {Function} fetchImpl
 * @param {object} overrides
 * @returns {XPlaneGatewayProvider}
 */
function createProvider(fetchImpl, overrides = {}) {
    return new XPlaneGatewayProvider({
        fetchImpl,
        sleepImpl: noSleep,
        enabled: true,
        decompressRaw: inflateRawSync,
        ...overrides
    });
}

/**
 * @returns {Buffer}
 */
function createAptDatZip() {
    return createZipFixture([{ name: 'Earth nav data/apt.dat', content: APT_DAT_FIXTURE }]);
}

test('fetchAirport resolves airport, scenery ZIP and normalized apt.dat dataset', async t => {
    const zipBytes = createAptDatZip();
    const fetchImpl = createGatewayFetchStub({ scenery: createSceneryResponse(zipBytes) });
    const provider = createProvider(fetchImpl);

    const dataset = await provider.fetchAirport('kjfk');

    t.deepEqual(fetchImpl.calls, [
        'https://gateway.x-plane.com/apiv1/airport/KJFK',
        'https://gateway.x-plane.com/apiv1/scenery/4242'
    ]);
    t.is(dataset.provider, XPLANE_GATEWAY_PROVIDER);
    t.is(dataset.source, 'apt-dat');
    t.is(dataset.icao, 'KJFK');
    t.is(dataset.attribution, XPLANE_GATEWAY_ATTRIBUTION);
    t.deepEqual(dataset.center, [40.6413, -73.7781]);
    t.true(dataset.features.some((feature) => feature.type === GROUND_FEATURE_TYPE.RUNWAY));
    t.is(dataset.gateway.sceneryId, 4242);
});

test('Gateway access is enabled by default and can be opted out', async t => {
    const fetchImpl = createGatewayFetchStub();
    const provider = new XPlaneGatewayProvider({ fetchImpl, sleepImpl: noSleep, enabled: false });

    t.false(provider.isAvailable());
    const error = await t.throwsAsync(provider.fetchAirport('KJFK'));
    t.is(error.code, GROUND_ERROR.PROVIDER_UNAVAILABLE);
    t.is(fetchImpl.calls.length, 0);

    const defaultProvider = new XPlaneGatewayProvider({ fetchImpl, sleepImpl: noSleep });
    t.true(defaultProvider.isAvailable());
});

test('fetchAirport rejects an invalid ICAO before issuing requests', async t => {
    const fetchImpl = createGatewayFetchStub();
    const error = await t.throwsAsync(createProvider(fetchImpl).fetchAirport('not-an-icao'));

    t.is(error.code, GROUND_ERROR.INVALID_REQUEST);
    t.is(fetchImpl.calls.length, 0);
});

test('scenery pack selection uses the recommended ID when published', async t => {
    const fetchImpl = createGatewayFetchStub({ scenery: createSceneryResponse(createAptDatZip()) });
    await createProvider(fetchImpl).fetchAirport('KJFK');

    t.true(fetchImpl.calls[1].endsWith('/scenery/4242'));
});

test('scenery pack selection falls back to the highest-status pack', async t => {
    const airport = {
        icao: 'KJFK',
        scenery: [
            { sceneryId: 10, Status: 'Uploaded', type: '2D' },
            {
                sceneryId: 11, Status: 'Approved', type: '3D', dateUploaded: '2024-01-01'
            },
            { sceneryId: 12, Status: 'Declined', type: '2D' },
            {
                sceneryId: 13, Status: 'Accepted', type: '2D', dateUploaded: '2025-01-01'
            }
        ]
    };
    const fetchImpl = createGatewayFetchStub({
        airport,
        scenery: createSceneryResponse(createAptDatZip(), 11)
    });

    await createProvider(fetchImpl).fetchAirport('KJFK');

    t.true(fetchImpl.calls[1].endsWith('/scenery/11'));
});

test('an explicit sceneryId overrides the recommendation', async t => {
    const fetchImpl = createGatewayFetchStub({ scenery: createSceneryResponse(createAptDatZip(), 99) });

    await createProvider(fetchImpl).fetchAirport('KJFK', { sceneryId: 99 });

    t.true(fetchImpl.calls[1].endsWith('/scenery/99'));
});

test('transient HTTP failures are retried with bounded attempts', async t => {
    let count = 0;
    const fetchImpl = async(url) => {
        count += 1;
        if (count === 1) return { ok: false, status: 503 };
        const payload = /\/airport\//.test(url) ?
            AIRPORT_RESPONSE_FIXTURE :
            createSceneryResponse(createAptDatZip());

        return { ok: true, status: 200, json: async() => payload };
    };

    await createProvider(fetchImpl, { maxRetries: 1 }).fetchAirport('KJFK');
    t.is(count, 3);

    const failingFetch = async() => ({ ok: false, status: 503 });
    const error = await t.throwsAsync(createProvider(failingFetch, { maxRetries: 2 }).fetchAirport('KJFK'));
    t.is(error.code, GROUND_ERROR.PROVIDER_UNAVAILABLE);
    t.is(error.retryable, true);
});

test('timeout errors carry a stable code when retries are exhausted', async t => {
    const fetchImpl = (_url, init) => new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
        });
    });
    const provider = createProvider(fetchImpl, { timeoutMs: 5, maxRetries: 0 });

    const error = await t.throwsAsync(provider.fetchAirport('KJFK'));
    t.is(error.code, GROUND_ERROR.TIMEOUT);
});

test('an already-aborted signal prevents any network request', async t => {
    const fetchImpl = createGatewayFetchStub();
    const controller = new AbortController();
    controller.abort();

    const error = await t.throwsAsync(createProvider(fetchImpl).fetchAirport('KJFK', {
        signal: controller.signal
    }));
    t.is(error.code, GROUND_ERROR.NETWORK);
    t.is(fetchImpl.calls.length, 0);
});

test('stored ZIP entries are read without a deflate decoder', async t => {
    const zipBytes = createZipFixture([{ name: 'apt.dat', content: APT_DAT_FIXTURE }], { store: true });
    const fetchImpl = createGatewayFetchStub({ scenery: createSceneryResponse(zipBytes) });
    const provider = new XPlaneGatewayProvider({ fetchImpl, sleepImpl: noSleep, enabled: true });

    const dataset = await provider.fetchAirport('KJFK');
    t.is(dataset.icao, 'KJFK');
});

test('native DecompressionStream decodes deflated ZIP entries when available', async t => {
    let supportsDeflateRaw = false;
    try {
        supportsDeflateRaw = typeof DecompressionStream === 'function' && typeof Response === 'function' &&
            Boolean(new DecompressionStream('deflate-raw'));
    } catch (error) {
        supportsDeflateRaw = false;
    }
    if (!supportsDeflateRaw) {
        t.pass();
        return;
    }

    const fetchImpl = createGatewayFetchStub({ scenery: createSceneryResponse(createAptDatZip()) });
    const provider = new XPlaneGatewayProvider({ fetchImpl, sleepImpl: noSleep, enabled: true });

    const dataset = await provider.fetchAirport('KJFK');
    t.is(dataset.icao, 'KJFK');
});

test('an injected JSZip-style loader can supply the apt.dat entry', async t => {
    let loadedBytes = null;
    const zipReader = {
        loadAsync: async(bytes) => {
            loadedBytes = bytes;
            return {
                files: { 'apt.dat': {} },
                file: () => ({ async: async() => Buffer.from(APT_DAT_FIXTURE, 'utf8') })
            };
        }
    };
    const fetchImpl = createGatewayFetchStub({ scenery: createSceneryResponse(createAptDatZip()) });
    const provider = createProvider(fetchImpl, { zipReader, decompressRaw: null });

    const dataset = await provider.fetchAirport('KJFK');
    t.is(dataset.icao, 'KJFK');
    t.true(loadedBytes.length > 0);
});

test('a scenery ZIP without apt.dat fails with MALFORMED_RESPONSE', async t => {
    const zipBytes = createZipFixture([{ name: 'Earth nav data/earth.wed.xml', content: '<empty />' }]);
    const fetchImpl = createGatewayFetchStub({ scenery: createSceneryResponse(zipBytes) });

    const error = await t.throwsAsync(createProvider(fetchImpl).fetchAirport('KJFK'));
    t.is(error.code, GROUND_ERROR.MALFORMED_RESPONSE);
});

test('fetchByCoordinates is not supported by the Gateway provider', async t => {
    const error = await t.throwsAsync(createProvider(createGatewayFetchStub()).fetchByCoordinates([40.6, -73.7]));
    t.is(error.code, GROUND_ERROR.PROVIDER_UNAVAILABLE);
});
