/**
 * Deterministic Overpass payloads for Ground Mode data-layer tests.
 * Coordinates are synthetic but geographically consistent.
 */

const node = (id, lat, lon, tags = {}) => ({
    type: 'node',
    id,
    lat,
    lon,
    tags
});
const way = (id, nodes, tags = {}, center = null) => ({
    type: 'way',
    id,
    nodes,
    tags,
    center: center ? {
        lat: center[0],
        lon: center[1]
    } : undefined
});

export const KJFK_AERODROME_NODES = [
    node(1, 40.64, -73.79),
    node(2, 40.64, -73.75),
    node(3, 40.66, -73.75),
    node(4, 40.66, -73.79)
];

export const KJFK_AERODROME = way(100, [1, 2, 3, 4, 1], {
    aeroway: 'aerodrome',
    icao: 'KJFK',
    name: 'John F Kennedy International Airport'
}, [40.65, -73.77]);

export const KJFK_FEATURES = [
    way(200, [5, 6], {
        aeroway: 'runway',
        ref: '04R/22L',
        width: '45',
        surface: 'asphalt'
    }),
    node(5, 40.645, -73.785),
    node(6, 40.655, -73.775),
    way(201, [7, 8], { aeroway: 'taxiway', ref: 'A', width: '23 m' }),
    node(7, 40.647, -73.783),
    node(8, 40.653, -73.777),
    way(202, [9, 10], { aeroway: 'taxilane' }),
    node(9, 40.648, -73.782),
    node(10, 40.652, -73.778),
    node(11, 40.649, -73.781, { aeroway: 'parking_position', ref: 'A1' }),
    node(12, 40.651, -73.779, { aeroway: 'gate', ref: '12' }),
    way(203, [13, 14, 15, 13], { aeroway: 'apron', name: 'Terminal 4 Apron' }),
    node(13, 40.646, -73.782),
    node(14, 40.646, -73.777),
    node(15, 40.65, -73.777),
    node(16, 40.65, -73.78, { aeroway: 'holding_position', ref: 'H1' }),
    way(204, [17, 18], { aeroway: 'terminal', name: 'Terminal 4' }),
    node(17, 40.652, -73.782),
    node(18, 40.654, -73.778)
];

export const UNRELATED_AIRPORT = [
    way(300, [20, 21, 22, 23, 20], { aeroway: 'aerodrome', icao: 'KXYZ', name: 'Unrelated Field' }, [40.735, -73.725]),
    node(20, 40.72, -73.75),
    node(21, 40.72, -73.70),
    node(22, 40.75, -73.70),
    node(23, 40.75, -73.75),
    node(24, 40.73, -73.72, { aeroway: 'parking_position', ref: 'FAR-1' })
];

export const OVERPASS_ICAO_LOOKUP_FIXTURE = {
    version: 0.6,
    generator: 'Overpass API fixture',
    elements: [KJFK_AERODROME, ...KJFK_AERODROME_NODES]
};

export const KJFK_TERMINAL_RELATION = {
    type: 'relation',
    id: 900,
    tags: { aeroway: 'terminal', name: 'Terminal 5' },
    members: [
        { type: 'way', ref: 204, role: 'outer' },
        { type: 'node', ref: 12, role: 'label' }
    ]
};

export const OVERPASS_FULL_FIXTURE = {
    version: 0.6,
    generator: 'Overpass API fixture',
    elements: [
        KJFK_AERODROME,
        ...KJFK_AERODROME_NODES,
        ...KJFK_FEATURES,
        KJFK_TERMINAL_RELATION,
        ...UNRELATED_AIRPORT
    ]
};

export const OVERPASS_COORDINATE_FIXTURE = OVERPASS_FULL_FIXTURE;

/**
 * Build a compact deterministic Overpass payload for an Australian test
 * airport. Coordinates are synthetic but internally consistent, so tests never
 * depend on the live Overpass service.
 *
 * @function buildAustralianFixture
 * @param {string} icao
 * @param {string} name
 * @param {Array<number>} centre [lat, lon]
 * @param {number} seed unique numeric id offset
 * @returns {object}
 */
function buildAustralianFixture(icao, name, centre, seed) {
    const [lat, lon] = centre;
    const base = seed * 100;
    const at = (dLat, dLon) => [lat + dLat, lon + dLon];
    const boundary = [
        at(-0.02, -0.03), at(-0.02, 0.03), at(0.02, 0.03), at(0.02, -0.03)
    ];

    return {
        version: 0.6,
        generator: `Overpass fixture for ${icao}`,
        elements: [
            way(base + 10, [base + 1, base + 2, base + 3, base + 4, base + 1], {
                aeroway: 'aerodrome',
                icao,
                name
            }, centre),
            node(base + 1, ...boundary[0]),
            node(base + 2, ...boundary[1]),
            node(base + 3, ...boundary[2]),
            node(base + 4, ...boundary[3]),
            way(base + 20, [base + 21, base + 22], {
                aeroway: 'runway',
                ref: '09/27',
                width: '45',
                surface: 'asphalt'
            }),
            node(base + 21, ...at(-0.004, -0.012)),
            node(base + 22, ...at(0.004, 0.012)),
            way(base + 30, [base + 31, base + 32], { aeroway: 'taxiway', ref: 'A', width: '23 m' }),
            node(base + 31, ...at(-0.002, -0.006)),
            node(base + 32, ...at(0.002, 0.006)),
            node(base + 41, ...at(0.006, -0.010), { aeroway: 'parking_position', ref: `${icao}-A1` }),
            node(base + 42, ...at(0.007, -0.009), { aeroway: 'gate', ref: '1' }),
            node(base + 43, ...at(0.001, 0.006), { aeroway: 'holding_position', ref: 'H1' }),
            way(base + 50, [base + 51, base + 52, base + 53, base + 51], {
                aeroway: 'apron',
                name: `${icao} Apron`
            }),
            node(base + 51, ...at(0.004, -0.014)),
            node(base + 52, ...at(0.004, -0.004)),
            node(base + 53, ...at(0.010, -0.010)),
            way(base + 60, [base + 61, base + 62], { aeroway: 'terminal', name: `${icao} Terminal` }),
            node(base + 61, ...at(0.012, -0.014)),
            node(base + 62, ...at(0.012, -0.006))
        ]
    };
}

export const TEST_AIRPORT_FIXTURES = Object.freeze({
    YMML: buildAustralianFixture('YMML', 'Melbourne Airport', [-37.6690, 144.8410], 1),
    YSSY: buildAustralianFixture('YSSY', 'Sydney Kingsford Smith Airport', [-33.9399, 151.1753], 2),
    YBBN: buildAustralianFixture('YBBN', 'Brisbane Airport', [-27.3842, 153.1175], 3),
    YMEN: buildAustralianFixture('YMEN', 'Essendon Airport', [-37.7286, 144.8844], 4),
    YSBK: buildAustralianFixture('YSBK', 'Sydney Bankstown Airport', [-33.9653, 150.9950], 5)
});

/**
 * Create a deterministic fetch stub that returns the ICAO lookup payload for
 * the first request and the full payload for subsequent requests.
 *
 * @param {object} options
 * @param {object} options.lookupPayload
 * @param {object} options.featurePayload
 * @returns {function}
 */
export function createFetchStub({ lookupPayload = OVERPASS_ICAO_LOOKUP_FIXTURE, featurePayload = OVERPASS_FULL_FIXTURE } = {}) {
    let callCount = 0;
    const calls = [];

    const stub = async(url, init) => {
        callCount += 1;
        calls.push({ url, init, body: decodeURIComponent((init.body || '').replace(/^data=/, '')) });
        const payload = callCount === 1 ? lookupPayload : featurePayload;

        return {
            ok: true,
            status: 200,
            json: async() => payload
        };
    };

    stub.calls = calls;

    return stub;
}
