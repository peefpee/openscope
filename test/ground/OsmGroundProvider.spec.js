import 'regenerator-runtime/runtime';
import test from 'ava';
import OsmGroundProvider from '../../src/assets/scripts/client/ground/providers/OsmGroundProvider';
import {
    GROUND_ERROR,
    OSM_ATTRIBUTION,
    GROUND_FEATURE_TYPE
} from '../../src/assets/scripts/client/ground/constants/groundConstants';
import {
    createFetchStub,
    OVERPASS_FULL_FIXTURE,
    OVERPASS_ICAO_LOOKUP_FIXTURE
} from './_fixtures/overpassFixtures';

const noSleep = () => Promise.resolve();

test('fetchAirport performs ICAO lookup then feature query and returns attributed data', async t => {
    const fetchImpl = createFetchStub();
    const provider = new OsmGroundProvider({ fetchImpl, sleepImpl: noSleep });

    const dataset = await provider.fetchAirport('kjfk');

    t.is(fetchImpl.calls.length, 2);
    t.true(fetchImpl.calls[0].body.includes('nwr["aeroway"="aerodrome"]["icao"~"^KJFK$",i]'));
    t.true(fetchImpl.calls[1].body.includes('aeroway'));
    t.true(fetchImpl.calls[1].body.includes('40.64,-73.79,40.66,-73.75') ||
        fetchImpl.calls[1].body.includes('around:8000'));
    t.is(dataset.icao, 'KJFK');
    t.is(dataset.attribution, OSM_ATTRIBUTION);
    t.true(dataset.features.some((feature) => feature.type === GROUND_FEATURE_TYPE.RUNWAY));
});

test('fetchAirport retries transient HTTP failures', async t => {
    let count = 0;
    const fetchImpl = async() => {
        count += 1;
        if (count === 1) return { ok: false, status: 503 };

        return { ok: true, status: 200, json: async() => OVERPASS_ICAO_LOOKUP_FIXTURE };
    };
    const provider = new OsmGroundProvider({ fetchImpl, sleepImpl: noSleep, maxRetries: 1 });

    const payload = await provider._request('[out:json];');
    t.is(payload.elements.length, 5);
    t.is(count, 2);
});

test('fetchAirport fails with INVALID_REQUEST for a bad ICAO', async t => {
    const provider = new OsmGroundProvider({ fetchImpl: createFetchStub(), sleepImpl: noSleep });
    const error = await t.throwsAsync(provider.fetchAirport('not-an-icao'));

    t.is(error.code, GROUND_ERROR.INVALID_REQUEST);
});

test('an already-aborted signal prevents any network request', async t => {
    const fetchImpl = createFetchStub();
    const provider = new OsmGroundProvider({ fetchImpl, sleepImpl: noSleep });
    const controller = new AbortController();
    controller.abort();

    const error = await t.throwsAsync(provider.fetchAirport('KJFK', { signal: controller.signal }));

    t.is(error.code, GROUND_ERROR.NETWORK);
    t.is(fetchImpl.calls.length, 0);
});

test('timeout errors carry a stable code when retries are exhausted', async t => {
    const fetchImpl = (_url, init) => new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
        });
    });
    const provider = new OsmGroundProvider({
        fetchImpl,
        sleepImpl: noSleep,
        timeoutMs: 5,
        maxRetries: 0
    });

    const error = await t.throwsAsync(provider.fetchAirport('KJFK'));
    t.is(error.code, GROUND_ERROR.TIMEOUT);
});

test('fetchByCoordinates does not require an ICAO lookup request', async t => {
    const fetchImpl = createFetchStub({ lookupPayload: OVERPASS_FULL_FIXTURE, featurePayload: OVERPASS_FULL_FIXTURE });
    const provider = new OsmGroundProvider({ fetchImpl, sleepImpl: noSleep });

    const dataset = await provider.fetchByCoordinates([40.65, -73.77]);

    t.is(fetchImpl.calls.length, 1);
    t.is(dataset.icao, 'KJFK');
});
