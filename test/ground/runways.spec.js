import ava from 'ava';
import GroundAirportModel from '../../src/assets/scripts/client/ground/models/GroundAirportModel';
import { detectRunwayDirections } from '../../src/assets/scripts/client/ground/runways';
import {
    GROUND_DATA_FORMAT_VERSION,
    GROUND_FEATURE_TYPE
} from '../../src/assets/scripts/client/ground/constants/groundConstants';

function createModel(runways, center = [-37.6733, 144.8433]) {
    return new GroundAirportModel({
        formatVersion: GROUND_DATA_FORMAT_VERSION,
        provider: 'xplane-gateway',
        source: 'apt-dat',
        icao: 'TEST',
        center,
        features: runways
    });
}

ava('detectRunwayDirections preserves distinct thresholds and displaced thresholds', t => {
    const model = createModel([
        {
            id: 'rwy-1',
            type: GROUND_FEATURE_TYPE.RUNWAY,
            geometry: [[-37.65317, 144.83492], [-37.68576, 144.84103]],
            properties: {
                rowCode: 100,
                kind: 'runway',
                widthMeters: 60,
                ends: [
                    {
                        identifier: '16',
                        coordinate: [-37.65317, 144.83492],
                        displacedThresholdMeters: 150,
                        reciprocalIdentifier: '34'
                    },
                    {
                        identifier: '34',
                        coordinate: [-37.68576, 144.84103],
                        displacedThresholdMeters: 0,
                        reciprocalIdentifier: '16'
                    }
                ]
            }
        }
    ]);

    const groups = detectRunwayDirections(model);
    t.is(groups.length, 1);
    const [d16, d34] = groups[0].directions;
    t.is(d16.name, '16');
    t.is(d34.name, '34');
    t.notDeepEqual(d16.threshold, d34.threshold);
    t.notDeepEqual(d16.position, d34.position);
    t.is(d16.displacedThresholdMeters, 150);
    t.is(d16.reciprocalIdentifier, '34');
    t.is(groups[0].widthMeters, 60);
});

ava('detectRunwayDirections aligns reversed OSM coordinates to matching runway designators', t => {
    // Geometry goes south -> north (bearing ~350°), while ref is "16/34"
    const model = createModel([
        {
            id: 'osm-rwy',
            type: GROUND_FEATURE_TYPE.RUNWAY,
            geometry: [[-37.68576, 144.84103], [-37.65317, 144.83492]],
            properties: { ref: '16/34' }
        }
    ]);

    const groups = detectRunwayDirections(model);
    t.is(groups.length, 1);
    const [first, second] = groups[0].directions;
    t.is(first.name, '34');
    t.is(second.name, '16');
});

ava('detectRunwayDirections supports parallel runways (L/C/R) and >8 runways', t => {
    const features = [];
    for (let i = 0; i < 10; i += 1) {
        const suffix = ['L', 'C', 'R'][i % 3];
        const oppSuffix = { L: 'R', C: 'C', R: 'L' }[suffix];
        features.push({
            id: `rwy-${i}`,
            type: GROUND_FEATURE_TYPE.RUNWAY,
            geometry: [[-37.65 - i * 0.002, 144.83], [-37.68 - i * 0.002, 144.84]],
            properties: {
                rowCode: 100,
                kind: 'runway',
                ends: [
                    { identifier: `16${suffix}`, coordinate: [-37.65 - i * 0.002, 144.83] },
                    { identifier: `34${oppSuffix}`, coordinate: [-37.68 - i * 0.002, 144.84] }
                ]
            }
        });
    }
    // Add a helipad that must be excluded from fixed-wing runways
    features.push({
        id: 'heli-1',
        type: GROUND_FEATURE_TYPE.HELIPAD,
        geometry: [[-37.67, 144.85]],
        properties: { kind: 'helipad', name: 'H1' }
    });

    const groups = detectRunwayDirections(createModel(features));
    t.is(groups.length, 10);
    t.is(groups[0].name, '16L/34R');
    t.is(groups[1].name, '16C/34C');
    t.is(groups[2].name, '16R/34L');
});
