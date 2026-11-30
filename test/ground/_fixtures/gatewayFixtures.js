import { deflateRawSync } from 'zlib';

const LOCAL_FILE_HEADER = 0x04034b50;
const CENTRAL_FILE_HEADER = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY = 0x06054b50;

/**
 * Build a minimal standard ZIP archive for provider tests. CRC values are
 * intentionally zero: the provider reads the directory and decompresses data,
 * it does not verify integrity fields.
 *
 * @param {Array<{name: string, content: string}>} files
 * @param {object} options
 * @param {boolean} options.store use method 0 instead of raw deflate
 * @returns {Buffer}
 */
export function createZipFixture(files, options = {}) {
    const useStore = Boolean(options.store);
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    files.forEach(({ name, content }) => {
        const nameBytes = Buffer.from(name, 'utf8');
        const raw = Buffer.from(content, 'utf8');
        const compressed = useStore ? raw : deflateRawSync(raw);
        const method = useStore ? 0 : 8;

        const local = Buffer.alloc(30);
        local.writeUInt32LE(LOCAL_FILE_HEADER, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(method, 8);
        local.writeUInt32LE(compressed.length, 18);
        local.writeUInt32LE(raw.length, 22);
        local.writeUInt16LE(nameBytes.length, 26);
        localParts.push(local, nameBytes, compressed);

        const central = Buffer.alloc(46);
        central.writeUInt32LE(CENTRAL_FILE_HEADER, 0);
        central.writeUInt16LE(20, 4);
        central.writeUInt16LE(20, 6);
        central.writeUInt16LE(method, 10);
        central.writeUInt32LE(compressed.length, 20);
        central.writeUInt32LE(raw.length, 24);
        central.writeUInt16LE(nameBytes.length, 28);
        central.writeUInt32LE(offset, 42);
        centralParts.push(central, nameBytes);

        offset += local.length + nameBytes.length + compressed.length;
    });

    const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(END_OF_CENTRAL_DIRECTORY, 0);
    end.writeUInt16LE(files.length, 8);
    end.writeUInt16LE(files.length, 10);
    end.writeUInt32LE(centralSize, 12);
    end.writeUInt32LE(offset, 16);

    return Buffer.concat([...localParts, ...centralParts, end]);
}

export const APT_DAT_FIXTURE = [
    'I 1100',
    '1 35 0 0 KJFK John F Kennedy Intl',
    '1302 icao_id KJFK',
    '1302 datum_lat 40.6413',
    '1302 datum_lon -73.7781',
    '100 45 2 0 0 0 0 0 04L 40.6399 -73.7789 0 0 0 0 0 0 22R 40.6409 -73.7609 0 0 0 0 0 0'
].join('\n');

export const AIRPORT_RESPONSE_FIXTURE = Object.freeze({
    icao: 'KJFK',
    airportName: 'John F Kennedy Intl',
    recommendedSceneryId: 4242,
    scenery: [{ sceneryId: 4242, Status: 'Recommended', type: '2D' }]
});

/**
 * @param {Buffer} zipBytes
 * @param {number} sceneryId
 * @returns {object}
 */
export function createSceneryResponse(zipBytes, sceneryId = 4242) {
    return {
        sceneryId,
        type: '2D',
        userName: 'gateway-artist',
        masterZipBlob: zipBytes.toString('base64')
    };
}

/**
 * @param {object} overrides
 * @returns {Function} fetch stub with a `calls` array of requested URLs
 */
export function createGatewayFetchStub(overrides = {}) {
    const airport = overrides.airport || AIRPORT_RESPONSE_FIXTURE;
    const scenery = overrides.scenery || null;
    const calls = [];
    const fetchImpl = async(url) => {
        calls.push(url);
        const payload = /\/airport\//.test(url) ? airport : (scenery || {});

        return {
            ok: true,
            status: 200,
            json: async() => payload
        };
    };
    fetchImpl.calls = calls;

    return fetchImpl;
}
