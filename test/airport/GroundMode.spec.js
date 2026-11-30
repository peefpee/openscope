const test = require('ava');
const {
    parseCoordinateValue,
    parseLatLon,
    toRelativePosition,
    bearingBetween,
    runwayHeadingFromBearing
} = require('../../src/assets/scripts/client/ground/geo');

test('parseCoordinateValue parses decimal, minutes, and seconds strings', (t) => {
    t.is(parseCoordinateValue('S33d56m37.32'), -33.9437);
    t.is(parseCoordinateValue('E151d9m50.41'), 151.1640027777778);
    t.true(Math.abs(parseCoordinateValue('N51d28m16.41') - 51.471225) < 1e-9);
    t.true(Math.abs(parseCoordinateValue('W0d27m41.19') + 0.4614416666666667) < 1e-9);
    t.is(parseCoordinateValue(-33.865), -33.865);
    t.is(parseCoordinateValue(null), null);
    t.is(parseCoordinateValue('invalid'), null);
});

test('parseLatLon extracts [lat, lon] pair from position arrays', (t) => {
    t.deepEqual(parseLatLon(['S33d56m37.32', 'E151d9m50.41', '16ft']), [-33.9437, 151.1640027777778]);
    t.is(parseLatLon(['invalid']), null);
    t.is(parseLatLon(null), null);
});

test('bearingBetween calculates correct bearing', (t) => {
    const bearing = bearingBetween(['S33d0m0', 'E151d0m0'], ['S33d1m0', 'E151d0m0']);
    t.is(Math.round(bearing), 180);
});

test('runwayHeadingFromBearing formats runway designation correctly', (t) => {
    t.is(runwayHeadingFromBearing(0), '36');
    t.is(runwayHeadingFromBearing(92), '09');
    t.is(runwayHeadingFromBearing(268), '27');
    t.is(runwayHeadingFromBearing(355), '36');
});
