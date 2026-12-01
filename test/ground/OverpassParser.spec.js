import 'regenerator-runtime/runtime';
import test from 'ava';
import {
    parseOverpassResponse,
    parseWidth,
    pointInPolygon,
    centroidOf
} from '../../src/assets/scripts/client/ground/providers/OverpassParser';
import {
    AEROWAY_TO_FEATURE_TYPE,
    GROUND_ERROR,
    OSM_ATTRIBUTION,
    GROUND_FEATURE_TYPE
} from '../../src/assets/scripts/client/ground/constants/groundConstants';
import {
    OVERPASS_FULL_FIXTURE,
    OVERPASS_COORDINATE_FIXTURE,
    TEST_AIRPORT_FIXTURES
} from './_fixtures/overpassFixtures';

const parseOptions = {
    icao: 'kjfk',
    providerName: 'overpass',
    attribution: OSM_ATTRIBUTION,
    radiusM: 8000
};

test('parseOverpassResponse normalizes all supported aeroway features and preserves OSM identifiers', (t) => {
    const dataset = parseOverpassResponse(OVERPASS_FULL_FIXTURE, parseOptions);

    t.is(dataset.icao, 'KJFK');
    t.is(dataset.name, 'John F Kennedy International Airport');
    t.deepEqual(dataset.center, [40.65, -73.77]);
    t.is(dataset.provider, 'overpass');
    t.is(dataset.attribution, OSM_ATTRIBUTION);

    const types = dataset.features.map((feature) => feature.type);
    Object.values(AEROWAY_TO_FEATURE_TYPE).forEach((type) => {
        t.true(types.includes(type), `missing normalized feature ${type}`);
    });

    const runway = dataset.features.find((feature) => feature.type === GROUND_FEATURE_TYPE.RUNWAY);
    t.is(runway.id, 'way/200');
    t.is(runway.osmId, 200);
    t.is(runway.osmType, 'way');
    t.is(runway.properties.widthMeters, 45);
    t.is(runway.properties.widthSource, 'osm:width');
    t.is(runway.properties.surface, 'asphalt');
    t.deepEqual(runway.geometry, [[40.645, -73.785], [40.655, -73.775]]);

    const taxiway = dataset.features.find((feature) => feature.type === GROUND_FEATURE_TYPE.TAXIWAY);
    t.is(taxiway.properties.widthMeters, 23);

    const taxilane = dataset.features.find((feature) => feature.type === GROUND_FEATURE_TYPE.TAXILANE);
    t.is(taxilane.properties.widthMeters, null);
    t.is(taxilane.properties.widthSource, null);
});

test('deterministic fixtures cover the five Stage 1 Australian test airports', (t) => {
    Object.entries(TEST_AIRPORT_FIXTURES).forEach(([icao, fixture]) => {
        const dataset = parseOverpassResponse(fixture, { ...parseOptions, icao });
        const types = dataset.features.map((feature) => feature.type);

        t.is(dataset.icao, icao);
        t.true(Boolean(dataset.name));
        t.true(types.includes(GROUND_FEATURE_TYPE.AERODROME_BOUNDARY), `${icao} missing aerodrome boundary`);
        t.true(types.includes(GROUND_FEATURE_TYPE.RUNWAY), `${icao} missing runway`);
        t.true(types.includes(GROUND_FEATURE_TYPE.TAXIWAY), `${icao} missing taxiway`);
        t.true(types.includes(GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION), `${icao} missing parking position`);
        t.true(types.includes(GROUND_FEATURE_TYPE.PASSENGER_GATE), `${icao} missing passenger gate`);
        t.true(types.includes(GROUND_FEATURE_TYPE.HOLDING_POSITION), `${icao} missing holding position`);
    });
});

test('relations preserve identifiers, member roles and resolved member geometry', (t) => {
    const dataset = parseOverpassResponse(OVERPASS_FULL_FIXTURE, parseOptions);
    const terminal = dataset.features.find((feature) => feature.type === GROUND_FEATURE_TYPE.TERMINAL_BUILDING &&
        feature.osmType === 'relation');

    t.is(terminal.id, 'relation/900');
    t.deepEqual(terminal.members, [
        { type: 'way', ref: 204, role: 'outer' },
        { type: 'node', ref: 12, role: 'label' }
    ]);
    t.true(terminal.geometry.some((point) => point[0] === 40.652 && point[1] === -73.782));
    t.true(terminal.geometry.some((point) => point[0] === 40.651 && point[1] === -73.779));
});

test('aircraft parking positions and passenger gates remain distinct', (t) => {
    const dataset = parseOverpassResponse(OVERPASS_FULL_FIXTURE, parseOptions);
    const parking = dataset.features.find((feature) => feature.type === GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION);
    const gate = dataset.features.find((feature) => feature.type === GROUND_FEATURE_TYPE.PASSENGER_GATE);

    t.is(parking.id, 'node/11');
    t.is(parking.properties.ref, 'A1');
    t.is(gate.id, 'node/12');
    t.is(gate.properties.ref, '12');
    t.not(parking.type, gate.type);
});

test('features belonging to another aerodrome are excluded', (t) => {
    const dataset = parseOverpassResponse(OVERPASS_FULL_FIXTURE, parseOptions);

    t.false(dataset.features.some((feature) => feature.osmId === 300));
    t.false(dataset.features.some((feature) => feature.osmId === 24));
});

test('unknown ICAO fails explicitly instead of fabricating data', (t) => {
    const error = t.throws(() => parseOverpassResponse(OVERPASS_FULL_FIXTURE, {
        ...parseOptions,
        icao: 'ZZZZ'
    }));

    t.is(error.code, GROUND_ERROR.NOT_FOUND);
});

test('coordinate fallback selects the aerodrome containing the requested point', (t) => {
    const dataset = parseOverpassResponse(OVERPASS_COORDINATE_FIXTURE, {
        ...parseOptions,
        icao: null,
        center: [40.65, -73.77]
    });

    t.is(dataset.icao, 'KJFK');
    t.is(dataset.query.lookup, 'coordinates');

    const other = parseOverpassResponse(OVERPASS_COORDINATE_FIXTURE, {
        ...parseOptions,
        icao: null,
        center: [40.735, -73.725]
    });

    t.is(other.icao, 'KXYZ');
});

test('coordinate fallback fails when no aerodrome is within range', (t) => {
    const error = t.throws(() => parseOverpassResponse(OVERPASS_COORDINATE_FIXTURE, {
        ...parseOptions,
        icao: null,
        center: [10, 10],
        radiusM: 1000
    }));

    t.is(error.code, GROUND_ERROR.NOT_FOUND);
});

test('parseWidth accepts metres and feet and rejects malformed values', (t) => {
    t.is(parseWidth('45'), 45);
    t.is(parseWidth('45 m'), 45);
    t.is(parseWidth('150ft'), 150 * 0.3048);
    t.is(parseWidth('150 feet'), 150 * 0.3048);
    t.is(parseWidth(null), null);
    t.is(parseWidth('wide'), null);
    t.is(parseWidth('0'), null);
});

test('geometry helpers handle degenerate input', (t) => {
    t.deepEqual(centroidOf([]), null);
    t.false(pointInPolygon([40.65, -73.77], []));
    t.true(pointInPolygon([40.65, -73.77], [[40.64, -73.79], [40.64, -73.75], [40.66, -73.75], [40.66, -73.79]]));
    t.false(pointInPolygon([40.8, -73.77], [[40.64, -73.79], [40.64, -73.75], [40.66, -73.75], [40.66, -73.79]]));
});

test('malformed Overpass payload fails explicitly', (t) => {
    const error = t.throws(() => parseOverpassResponse({}, parseOptions));

    t.is(error.code, GROUND_ERROR.MALFORMED_RESPONSE);
});
