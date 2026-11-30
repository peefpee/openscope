import test from 'ava';
import { detectRunwayDirections, validateRunwaySelection, defaultRunwaySelection } from '../../src/assets/scripts/client/ground/runways';
import {
    buildGroundGeometry,
    geometryFromGroundAirportModel,
    groundGeometryBounds
} from '../../src/assets/scripts/client/ground/groundGeometry';
import GroundRadarCanvas, { labelVisibility } from '../../src/assets/scripts/client/ground/GroundRadarCanvas';
import GroundStripBoard, { queueIdFor } from '../../src/assets/scripts/client/ground/GroundStripBoard';

const airport = {
    icao: 'YSSY',
    position: ['S33d56m45.95', 'E151d10m37.21', '21ft'],
    magnetic_north: 13,
    runways: [
        {
            name: ['07', '25'],
            end: [
                ['S33d56m37.32', 'E151d9m50.41', '16ft'],
                ['S33d56m15.00', 'E151d11m24.01', '20ft']
            ]
        },
        {
            name: ['16L', '34R'],
            end: [
                ['S33d56m0.00', 'E151d10m0.00', '10ft'],
                ['S33d57m30.00', 'E151d11m0.00', '12ft']
            ]
        }
    ]
};

test('detectRunwayDirections groups reciprocal ends and derives headings', (t) => {
    const groups = detectRunwayDirections(airport);
    t.is(groups.length, 2);
    t.deepEqual(groups[0].names, ['07', '25']);
    t.is(groups[0].directions.length, 2);
    t.true(groups[0].directions.every((direction) => Number.isFinite(direction.bearing)));
});

test('derived runway identifiers are marked instead of being presented as source data', (t) => {
    const groups = detectRunwayDirections({
        ...airport,
        runways: [{ end: airport.runways[0].end }]
    });

    t.is(groups[0].nameSource, 'derived-from-geometry');
    t.true(groups[0].directions.every((direction) => direction.nameSource === 'derived-from-geometry'));
    t.true(groups[0].directions.every((direction) => /^\d{2}$/.test(direction.name)));
});

test('validateRunwaySelection allows one end from each physical runway', (t) => {
    const groups = detectRunwayDirections(airport);
    const result = validateRunwaySelection(groups, ['0:0', '1:1']);
    t.true(result.valid);
    t.is(result.selections.length, 2);
});

test('validateRunwaySelection rejects opposing directions of one runway', (t) => {
    const groups = detectRunwayDirections(airport);
    const result = validateRunwaySelection(groups, ['0:0', '0:1']);
    t.false(result.valid);
    t.regex(result.error, /opposing directions/);
});

test('defaultRunwaySelection picks one end per runway', (t) => {
    const groups = detectRunwayDirections(airport);
    const selected = defaultRunwaySelection(groups, airport);
    t.is(selected.length, groups.length);
    t.is(new Set(selected).size, selected.length);
});

test('buildGroundGeometry does not fabricate missing movement-area features', (t) => {
    const geometry = buildGroundGeometry(airport);
    t.is(geometry.source, 'runways-only');
    t.true(geometry.runways.length >= 2);
    t.is(geometry.taxiways.length, 0);
    t.is(geometry.taxilanes.length, 0);
    t.is(geometry.parkingBays.length, 0);
    t.is(geometry.aprons.length, 0);
    t.is(geometry.terminals.length, 0);
    t.is(geometry.holdingPositions.length, 0);
    const bounds = groundGeometryBounds(geometry);
    Object.values(bounds).forEach((value) => t.true(Number.isFinite(value)));
    t.true(bounds.maxX > bounds.minX);
    t.true(bounds.maxY > bounds.minY);
});

test('buildGroundGeometry renders supplied features without inventing identifiers', (t) => {
    const supplied = {
        ...airport,
        ground: {
            taxiways: [{ points: [[0.1, 0.1], [0.2, 0.2]] }],
            parkingBays: [
                { position: [0.1, 0.1], name: 'A1' },
                { position: [0.2, 0.2] }
            ],
            holdingPositions: [{ position: [0.3, 0.3] }]
        }
    };
    const geometry = buildGroundGeometry(supplied);

    t.is(geometry.source, 'airport-data');
    t.is(geometry.taxiways.length, 1);
    t.is(geometry.taxiways[0].name, '');
    t.deepEqual(geometry.parkingBays.map((bay) => bay.name), ['A1']);
    t.is(geometry.holdingPositions.length, 0);
});

test('queueIdFor maps strip queue values to the six Stage 1 columns', (t) => {
    t.is(queueIdFor({ stripQueue: 'PREACTIVE', status: 'parked' }), 'preactive');
    t.is(queueIdFor({ stripQueue: 'HOLDING_POINT' }), 'holdingPoint');
    t.is(queueIdFor({ status: 'pushback' }), 'pushback');
    t.is(queueIdFor({}), 'preactive');
});

test('labelVisibility gates feature labels by zoom', (t) => {
    t.deepEqual(labelVisibility(20), { runways: false, features: false, aircraft: false });
    t.deepEqual(labelVisibility(70), { runways: true, features: false, aircraft: true });
    t.deepEqual(labelVisibility(180), { runways: true, features: true, aircraft: true });
});

test('GroundStripBoard renders six columns with counts and sync highlighting', (t) => {
    const previousDocument = global.document;
    global.document = window.document;
    const container = document.createElement('aside');
    document.body.append(container);
    const selected = [];
    const board = new GroundStripBoard(container, { onSelect: (id) => selected.push(id) });
    const aircraft = [
        {
            id: 'a',
            callsign: 'QFA100',
            aircraftType: 'A320',
            parkingBayIdentifier: 'A1',
            stripQueue: 'PREACTIVE',
            departureIcao: 'YSSY',
            destinationIcao: 'YMML',
            assignedRunway: '07'
        },
        {
            id: 'b',
            callsign: 'VOZ200',
            type: 'B738',
            gate: 'A2',
            status: 'preactive',
            stripQueue: 'HOLDING_POINT'
        }
    ];
    board.render(aircraft);
    t.is(container.querySelectorAll('.ground-strip-column').length, 6);
    t.is(container.querySelector('[data-status="preactive"] .ground-strip-count').textContent, '1');
    t.is(container.querySelector('[data-status="holdingPoint"] .ground-strip-count').textContent, '1');
    t.is(container.querySelector('[data-status="taxi"] .ground-strip-count').textContent, '0');

    const firstStrip = container.querySelector('[data-id="a"]');
    t.is(firstStrip.querySelectorAll('.ground-strip-item__field').length, 10);
    t.is(firstStrip.querySelector('[data-field="dep"] span').textContent, 'YSSY');
    t.is(firstStrip.querySelector('[data-field="dest"] span').textContent, 'YMML');
    t.is(firstStrip.querySelector('[data-field="bay"] span').textContent, 'A1');
    t.is(firstStrip.querySelector('[data-field="rwy"] span').textContent, '07');
    t.is(firstStrip.querySelector('[data-field="sid"] span').textContent, '—');

    container.querySelector('[data-id="b"]').click();
    t.deepEqual(selected, ['b']);
    board.setHighlighted('b');
    t.true(container.querySelector('[data-id="b"]').classList.contains('is-highlighted'));
    container.remove();
    if (previousDocument === undefined) delete global.document;
    else global.document = previousDocument;
});

test('geometryFromGroundAirportModel overlays OSM features without replacing bundled runways', (t) => {
    const fallback = buildGroundGeometry(airport);
    const airportModel = {
        provider: 'overpass',
        attribution: '© OpenStreetMap contributors',
        features: [
            {
                id: 'way/1',
                type: 'taxiway',
                properties: { ref: 'A' },
                localGeometry: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
                localCenter: { x: 0.5, y: 0.5 }
            },
            {
                id: 'node/1',
                type: 'aircraftParkingPosition',
                properties: { ref: 'A1' },
                localGeometry: [],
                localCenter: { x: 0.2, y: 0.3 }
            },
            {
                id: 'node/2',
                type: 'aircraftParkingPosition',
                properties: {},
                localGeometry: [],
                localCenter: { x: 0.4, y: 0.5 }
            }
        ]
    };

    const geometry = geometryFromGroundAirportModel(airportModel, fallback);
    t.is(geometry.source, 'openstreetmap');
    t.is(geometry.attribution, '© OpenStreetMap contributors');
    t.is(geometry.runways.length, fallback.runways.length);
    t.is(geometry.taxiways.length, 1);
    t.deepEqual(geometry.taxiways[0].points, [[0, 0], [1, 1]]);
    t.is(geometry.parkingBays.length, 1);
    t.is(geometry.parkingBays[0].name, 'A1');
    t.deepEqual(geometry.parkingBays[0].position, [0.2, 0.3]);
});

test('GroundRadarCanvas maps radar clicks back to aircraft for strip selection', (t) => {
    const previousDocument = global.document;
    global.document = window.document;
    const parent = document.createElement('div');
    const canvas = document.createElement('canvas');
    parent.append(canvas);
    document.body.append(parent);
    const context = new Proxy({}, {
        get(target, property) {
            if (property === 'canvas') return canvas;
            if (property in target) return target[property];

            return () => {};
        }
    });
    canvas.getContext = () => context;
    canvas.getBoundingClientRect = () => ({ left: 10, top: 20, width: 200, height: 100, right: 210, bottom: 120 });
    parent.getBoundingClientRect = () => ({ left: 10, top: 20, width: 200, height: 100, right: 210, bottom: 120 });

    let selected = null;
    const radar = new GroundRadarCanvas(canvas, buildGroundGeometry(airport), {
        onSelect: (id) => { selected = id; }
    });
    const aircraft = { id: 'ac-1', callsign: 'QFA1', relativePosition: [0, 0] };
    radar.setAircraft([aircraft]);
    const [stageX, stageY] = radar._toCanvas(aircraft.relativePosition);
    const hit = radar._findAircraftAtClientPoint(10 + stageX + 100, 20 + stageY + 50);

    t.is(hit, aircraft);
    if (hit) radar.onSelect(hit.id);
    t.is(selected, 'ac-1');

    radar.destroy();
    parent.remove();
    if (previousDocument === undefined) delete global.document;
    else global.document = previousDocument;
});
