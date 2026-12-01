/* Retries and ZIP entry decoding are intentionally sequential so that both */
/* backoff and candidate selection are observable and deterministic. */
/* ZIP header parsing requires byte-level bitwise arithmetic. */
/* eslint-disable no-await-in-loop, no-bitwise */
/* global DecompressionStream, Response, TextDecoder */

import GroundDataProvider from './GroundDataProvider';
import { parseAptDat } from './AptDatParser';
import {
    DEFAULT_MAX_RETRIES,
    DEFAULT_REQUEST_TIMEOUT_MS,
    DEFAULT_RETRY_BASE_DELAY_MS,
    DEFAULT_XPLANE_GATEWAY_ENDPOINT,
    DEFAULT_XPLANE_GATEWAY_PROXY_ENDPOINT,
    GROUND_ERROR,
    XPLANE_GATEWAY_ATTRIBUTION,
    XPLANE_GATEWAY_ENABLED,
    XPLANE_GATEWAY_PROVIDER,
    createGroundError
} from '../constants/groundConstants';

const ICAO_PATTERN = /^[A-Z0-9]{3,4}$/;
const APT_DAT_PATH_PATTERN = /(^|\/)(?:apt|[A-Z0-9]{3,4})\.dat$/i;
const MAX_APT_DAT_CANDIDATES = 5;

const ZIP_END_OF_CENTRAL_DIRECTORY = 0x06054b50;
const ZIP_CENTRAL_FILE_HEADER = 0x02014b50;
const ZIP_LOCAL_FILE_HEADER = 0x04034b50;
const ZIP_STORED = 0;
const ZIP_DEFLATED = 8;
const ZIP64_MARKER = 0xffffffff;
const ZIP64_ENTRY_COUNT_MARKER = 0xffff;

/** Gateway pack status preference when no recommended pack is published. */
const SCENERY_STATUS_RANK = Object.freeze({
    approved: 4,
    accepted: 3,
    uploaded: 2,
    unknown: 1
});

/**
 * @function readUint16
 * @param {Uint8Array} bytes
 * @param {number} offset
 * @returns {number}
 */
function readUint16(bytes, offset) {
    return bytes[offset] | (bytes[offset + 1] << 8);
}

/**
 * @function readUint32
 * @param {Uint8Array} bytes
 * @param {number} offset
 * @returns {number} unsigned 32-bit value
 */
function readUint32(bytes, offset) {
    return (bytes[offset] |
        (bytes[offset + 1] << 8) |
        (bytes[offset + 2] << 16) |
        (bytes[offset + 3] << 24)) >>> 0;
}

/**
 * @function decodeUtf8
 * @param {Uint8Array} bytes
 * @returns {string}
 */
function decodeUtf8(bytes) {
    if (typeof TextDecoder === 'function') {
        return new TextDecoder('utf-8').decode(bytes);
    }
    if (typeof Buffer !== 'undefined') {
        return Buffer.from(bytes).toString('utf8');
    }

    return Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
}

/**
 * @function normalizeBytes
 * @param {*} value result of an injected base64/deflate implementation
 * @returns {Uint8Array}
 */
function normalizeBytes(value) {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (value && value.buffer && typeof value.byteLength === 'number') {
        return new Uint8Array(value.buffer, value.byteOffset || 0, value.byteLength);
    }
    if (Array.isArray(value)) return Uint8Array.from(value);

    throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE,
        'Injected decoder must return bytes (Uint8Array, ArrayBuffer or array)');
}

/**
 * @function decodeBase64
 * Decode the Gateway's `masterZipBlob` without assuming Node's Buffer exists.
 * @param {*} value
 * @returns {Uint8Array}
 */
function decodeBase64(value) {
    if (typeof value !== 'string' || !value.trim()) {
        throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE, 'Gateway scenery response has no masterZipBlob');
    }

    const compact = value.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/');
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(compact)) {
        throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE, 'Gateway masterZipBlob is not valid base64');
    }
    const padded = compact + '='.repeat((4 - (compact.length % 4)) % 4);
    let binary;

    if (typeof atob === 'function') {
        binary = atob(padded);
    } else if (typeof Buffer !== 'undefined') {
        return new Uint8Array(Buffer.from(padded, 'base64'));
    } else {
        throw createGroundError(GROUND_ERROR.PROVIDER_UNAVAILABLE,
            'No base64 decoder is available in this environment');
    }

    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

/**
 * @function findEndOfCentralDirectory
 * @param {Uint8Array} bytes
 * @returns {number} offset, or -1 when no valid record is present
 */
function findEndOfCentralDirectory(bytes) {
    const recordLength = 22;
    if (bytes.length < recordLength) return -1;

    const latestStart = bytes.length - recordLength;
    const earliestStart = Math.max(0, bytes.length - (recordLength + 0xffff));
    for (let offset = latestStart; offset >= earliestStart; offset -= 1) {
        if (readUint32(bytes, offset) === ZIP_END_OF_CENTRAL_DIRECTORY &&
            offset + recordLength + readUint16(bytes, offset + 20) === bytes.length) {
            return offset;
        }
    }

    return -1;
}

/**
 * @function listZipEntries
 * Read the central directory of a standard (non-ZIP64) archive. Gateway
 * scenery packs are small single-airport archives, so ZIP64 is rejected with
 * an explicit error rather than silently misreading offsets.
 * @param {Uint8Array} bytes
 * @returns {Array<object>}
 */
function listZipEntries(bytes) {
    const end = findEndOfCentralDirectory(bytes);
    if (end < 0) {
        throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE, 'Gateway scenery ZIP has no central directory');
    }

    const entryCount = readUint16(bytes, end + 10);
    const directorySize = readUint32(bytes, end + 12);
    const directoryOffset = readUint32(bytes, end + 16);
    if (entryCount === ZIP64_ENTRY_COUNT_MARKER ||
        directorySize === ZIP64_MARKER ||
        directoryOffset === ZIP64_MARKER) {
        throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE,
            'ZIP64 Gateway scenery archives are not supported');
    }
    if (directoryOffset + directorySize > bytes.length) {
        throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE, 'Gateway scenery ZIP directory is truncated');
    }

    const entries = [];
    let offset = directoryOffset;
    for (let index = 0; index < entryCount; index += 1) {
        if (offset + 46 > bytes.length || readUint32(bytes, offset) !== ZIP_CENTRAL_FILE_HEADER) {
            throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE, 'Gateway scenery ZIP directory is malformed');
        }

        const method = readUint16(bytes, offset + 10);
        const compressedSize = readUint32(bytes, offset + 20);
        const uncompressedSize = readUint32(bytes, offset + 24);
        const nameLength = readUint16(bytes, offset + 28);
        const extraLength = readUint16(bytes, offset + 30);
        const commentLength = readUint16(bytes, offset + 32);
        const localOffset = readUint32(bytes, offset + 42);
        const nameStart = offset + 46;
        if (nameStart + nameLength + extraLength + commentLength > bytes.length) {
            throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE, 'Gateway scenery ZIP entry is truncated');
        }
        if (compressedSize === ZIP64_MARKER || uncompressedSize === ZIP64_MARKER || localOffset === ZIP64_MARKER) {
            throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE,
                'ZIP64 Gateway scenery archives are not supported');
        }

        entries.push({
            name: decodeUtf8(bytes.subarray(nameStart, nameStart + nameLength)),
            method,
            compressedSize,
            uncompressedSize,
            localOffset
        });
        offset = nameStart + nameLength + extraLength + commentLength;
    }

    return entries;
}

/**
 * @function entryDataOffset
 * @param {Uint8Array} bytes
 * @param {object} entry
 * @returns {number}
 */
function entryDataOffset(bytes, entry) {
    const offset = entry.localOffset;
    if (offset + 30 > bytes.length || readUint32(bytes, offset) !== ZIP_LOCAL_FILE_HEADER) {
        throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE,
            `Gateway scenery ZIP entry ${entry.name} has no local header`);
    }

    const dataOffset = offset + 30 + readUint16(bytes, offset + 26) + readUint16(bytes, offset + 28);
    if (dataOffset + entry.compressedSize > bytes.length) {
        throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE,
            `Gateway scenery ZIP entry ${entry.name} is truncated`);
    }

    return dataOffset;
}

/**
 * @function compareAptDatNames
 * Prefer the canonical `Earth nav data/apt.dat` path, then the shallowest path
 * so a stray nested copy cannot win by accident.
 * @param {string} left
 * @param {string} right
 * @returns {number}
 */
function compareAptDatNames(left, right) {
    const score = (name) => {
        const normalized = name.replace(/\\/g, '/');
        if (/earth nav data\/apt\.dat$/i.test(normalized)) return 0;
        if (/(^|\/)apt\.dat$/i.test(normalized)) return 1;
        return 2;
    };
    const leftScore = score(left);
    const rightScore = score(right);
    if (leftScore !== rightScore) return leftScore - rightScore;

    const leftDepth = left.split('/').length;
    const rightDepth = right.split('/').length;
    if (leftDepth !== rightDepth) return leftDepth - rightDepth;

    return left.localeCompare(right);
}

/**
 * @function sortAptDatNames
 * @param {Array<string>} names
 * @returns {Array<string>}
 */
function sortAptDatNames(names) {
    return names.slice().sort(compareAptDatNames);
}

/**
 * @function positiveInteger
 * @param {*} value
 * @returns {number|null}
 */
function positiveInteger(value) {
    const number = Number(value);

    return Number.isInteger(number) && number > 0 ? number : null;
}

/**
 * X-Plane Scenery Gateway implementation of `GroundDataProvider`.
 *
 * Access is disabled by default. When enabled it resolves a scenery pack from
 * the airport record, downloads its base64 master ZIP, extracts `apt.dat` and
 * normalizes it with `parseAptDat`. The provider never reads bundles or
 * bundled airport files directly; all geometry originates from the API.
 */
export default class XPlaneGatewayProvider extends GroundDataProvider {
    /**
     * @param {object} options
     * @param {string} options.endpoint Gateway API base URL
     * @param {number} options.timeoutMs per-request timeout
     * @param {number} options.maxRetries retries after the first attempt
     * @param {number} options.retryBaseDelayMs exponential backoff base delay
     * @param {boolean} options.enabled opt-in flag (false by default)
     * @param {Function} options.fetchImpl injectable fetch (tests/older clients)
     * @param {Function} options.sleepImpl injectable retry delay
     * @param {Function} options.decompressRaw raw-deflate decoder (pako style)
     * @param {object} options.zipReader JSZip-compatible `{ loadAsync }` loader
     * @param {Function} options.decodeBase64 injectable base64 decoder
     */
    constructor(options = {}) {
        super();
        this.endpoint = String(options.endpoint || this._defaultEndpoint()).replace(/\/+$/, '');
        this.timeoutMs = options.timeoutMs == null ? DEFAULT_REQUEST_TIMEOUT_MS : Number(options.timeoutMs);
        this.maxRetries = options.maxRetries == null ? DEFAULT_MAX_RETRIES : Math.max(0, Number(options.maxRetries) || 0);
        this.retryBaseDelayMs = options.retryBaseDelayMs == null ?
            DEFAULT_RETRY_BASE_DELAY_MS :
            Math.max(0, Number(options.retryBaseDelayMs) || 0);
        this.attribution = options.attribution || XPLANE_GATEWAY_ATTRIBUTION;
        this.enabled = options.enabled == null ? this._defaultEnabled() : Boolean(options.enabled);
        this.fetchImpl = options.fetchImpl ||
            options.fetch ||
            (typeof fetch === 'function' ? (typeof window !== 'undefined' ? fetch.bind(window) : fetch) : null);
        this.sleepImpl = options.sleepImpl || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
        this.abortControllerFactory = options.abortControllerFactory ||
            (typeof AbortController === 'function' ? () => new AbortController() : null);
        this.decompressRaw = options.decompressRaw || options.inflateRaw || null;
        this.zipLoader = options.zipReader || options.zipLibrary || options.jszip || null;
        this.base64Decode = options.decodeBase64 || options.base64Decode || null;
    }

    get name() {
        return XPLANE_GATEWAY_PROVIDER;
    }

    /**
     * The provider is opt-in even when a fetch implementation is present.
     * @returns {boolean}
     */
    isAvailable() {
        return this.enabled && Boolean(this.fetchImpl);
    }

    /**
     * @param {string} icao
     * @param {object} options
     * @param {number} options.sceneryId explicit scenery pack override
     * @param {AbortSignal} options.signal cancellation signal
     * @returns {Promise<object>} normalized ground dataset
     */
    async fetchAirport(icao, options = {}) {
        if (!this.isAvailable()) {
            throw createGroundError(GROUND_ERROR.PROVIDER_UNAVAILABLE,
                `Ground provider ${this.name} is disabled; pass { enabled: true } to opt in`);
        }

        const code = String(icao || '').trim().toUpperCase();
        if (!ICAO_PATTERN.test(code)) {
            throw createGroundError(GROUND_ERROR.INVALID_REQUEST, `Invalid ICAO identifier: ${icao}`);
        }

        const notify = typeof options.onProgress === 'function' ? options.onProgress : () => {};

        notify('finding-gateway-scenery', { icao: code, provider: this.name });
        const airportPayload = await this._getJson(`/airport/${encodeURIComponent(code)}`, options);
        const airport = (airportPayload && airportPayload.airport && typeof airportPayload.airport === 'object') ?
            airportPayload.airport :
            airportPayload;
        const sceneryId = this._resolveSceneryId(airport, options);

        notify('downloading-scenery', { icao: code, provider: this.name, sceneryId });
        const sceneryPayload = await this._getJson(`/scenery/${encodeURIComponent(String(sceneryId))}`, options);
        const scenery = (sceneryPayload && sceneryPayload.scenery && typeof sceneryPayload.scenery === 'object') ?
            sceneryPayload.scenery :
            sceneryPayload;

        notify('parsing-airport-geometry', { icao: code, provider: this.name, sceneryId });
        const zipBytes = this._decodeZip(scenery);
        const aptDatFiles = await this._readAptDatFiles(zipBytes);
        let lastError = null;

        for (let index = 0; index < aptDatFiles.length; index += 1) {
            try {
                return this._buildDataset(aptDatFiles[index], code, {
                    airport,
                    scenery,
                    sceneryId,
                    options
                });
            } catch (error) {
                if (error.code === GROUND_ERROR.MALFORMED_RESPONSE) throw error;
                lastError = error;
            }
        }

        throw lastError || createGroundError(GROUND_ERROR.MALFORMED_RESPONSE,
            `Gateway scenery pack ${sceneryId} contains no usable apt.dat for ${code}`);
    }

    /**
     * The Gateway API is keyed by airport identifier, not by coordinates.
     * @returns {Promise<object>}
     */
    async fetchByCoordinates() {
        throw createGroundError(GROUND_ERROR.PROVIDER_UNAVAILABLE,
            `${this.name} requires an ICAO identifier; use the OSM provider for coordinate lookup`);
    }

    _defaultEndpoint() {
        if (typeof window !== 'undefined') {
            if (typeof window.XPLANE_GATEWAY_ENDPOINT === 'string' && window.XPLANE_GATEWAY_ENDPOINT.trim()) {
                return window.XPLANE_GATEWAY_ENDPOINT.trim();
            }
            if (window.location && /^https?:$/i.test(window.location.protocol)) {
                return DEFAULT_XPLANE_GATEWAY_PROXY_ENDPOINT;
            }
        }

        return DEFAULT_XPLANE_GATEWAY_ENDPOINT;
    }

    /**
     * @private
     * @returns {boolean}
     */
    _defaultEnabled() {
        if (typeof window !== 'undefined' && typeof window.XPLANE_GATEWAY_ENABLED === 'boolean') {
            return window.XPLANE_GATEWAY_ENABLED;
        }

        return XPLANE_GATEWAY_ENABLED;
    }

    /**
     * @private
     * Choose a scenery pack deterministically: explicit override, then the
     * Gateway recommendation, then the highest-status non-declined pack.
     * @param {object} airport
     * @param {object} options
     * @returns {number}
     */
    _resolveSceneryId(airport, options) {
        if (options.sceneryId != null) {
            const requested = positiveInteger(options.sceneryId);
            if (!requested) {
                throw createGroundError(GROUND_ERROR.INVALID_REQUEST, 'sceneryId must be a positive integer');
            }

            return requested;
        }

        const recommended = positiveInteger(airport.recommendedSceneryId || airport.RecommendedSceneryId);
        if (recommended) return recommended;

        const packs = Array.isArray(airport.scenery) ? airport.scenery : [];
        const candidates = packs
            .map((pack) => {
                const id = positiveInteger(pack && (pack.sceneryId || pack.SceneryId));
                if (!id) return null;
                const status = String((pack.Status || pack.status || 'Unknown')).toLowerCase();
                const uploaded = Date.parse(pack.dateUploaded || '') || 0;

                return {
                    id,
                    statusRank: SCENERY_STATUS_RANK[status] || 0,
                    typeRank: String(pack.type || '').toUpperCase() === '2D' ? 1 : 0,
                    uploaded
                };
            })
            .filter(Boolean)
            .sort((left, right) => right.statusRank - left.statusRank ||
                right.typeRank - left.typeRank ||
                right.uploaded - left.uploaded ||
                left.id - right.id);

        if (!candidates.length) {
            throw createGroundError(GROUND_ERROR.NOT_FOUND,
                `Gateway airport ${String(airport.icao || '')} has no usable scenery pack`);
        }

        return candidates[0].id;
    }

    /**
     * @private
     * @param {object} scenery
     * @returns {Uint8Array}
     */
    _decodeZip(scenery) {
        const blob = scenery && (scenery.masterZipBlob || scenery.MasterZipBlob);
        if (typeof blob !== 'string' || !blob.trim()) {
            throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE, 'Gateway scenery response has no masterZipBlob');
        }
        if (typeof this.base64Decode === 'function') {
            return normalizeBytes(this.base64Decode(blob));
        }

        return decodeBase64(blob);
    }

    /**
     * @private
     * Extract apt.dat candidates. JSZip may be injected through `zipReader`
     * (`npm install jszip` then pass `JSZip`); otherwise a small central
     * directory reader plus a raw-deflate decoder is used.
     * @param {Uint8Array} bytes
     * @returns {Promise<Array<string>>} apt.dat file contents
     */
    async _readAptDatFiles(bytes) {
        if (this.zipLoader && typeof this.zipLoader.loadAsync === 'function') {
            return this._readAptDatWithLoader(bytes);
        }

        const entries = listZipEntries(bytes)
            .filter((entry) => APT_DAT_PATH_PATTERN.test(entry.name.replace(/\\/g, '/')))
            .sort((left, right) => compareAptDatNames(left.name, right.name))
            .slice(0, MAX_APT_DAT_CANDIDATES);
        if (!entries.length) {
            throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE, 'Gateway scenery ZIP contains no apt.dat file');
        }

        const contents = [];
        for (let index = 0; index < entries.length; index += 1) {
            const entry = entries[index];
            if (entry.method === ZIP_STORED && entry.compressedSize !== entry.uncompressedSize) {
                throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE,
                    `Gateway scenery ZIP entry ${entry.name} has inconsistent sizes`);
            }
            const offset = entryDataOffset(bytes, entry);
            const compressed = bytes.subarray(offset, offset + entry.compressedSize);
            let uncompressed = compressed;
            if (entry.method === ZIP_DEFLATED) {
                uncompressed = await this._inflateRaw(compressed);
            } else if (entry.method !== ZIP_STORED) {
                throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE,
                    `Unsupported ZIP compression method ${entry.method} in Gateway scenery pack`);
            }
            contents.push(decodeUtf8(uncompressed));
        }

        return contents;
    }

    /**
     * @private
     * @param {Uint8Array} bytes
     * @returns {Promise<Array<string>>}
     */
    async _readAptDatWithLoader(bytes) {
        try {
            const archive = await this.zipLoader.loadAsync(bytes);
            const names = sortAptDatNames(Object.keys(archive.files || {})
                .filter((name) => APT_DAT_PATH_PATTERN.test(name.replace(/\\/g, '/'))))
                .slice(0, MAX_APT_DAT_CANDIDATES);
            if (!names.length) {
                throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE,
                    'Gateway scenery ZIP contains no apt.dat file');
            }

            const contents = [];
            for (let index = 0; index < names.length; index += 1) {
                const file = archive.file(names[index]);
                if (!file) continue;
                const content = typeof file.async === 'function' ?
                    await file.async('uint8array') :
                    await file.asUint8Array();
                contents.push(decodeUtf8(normalizeBytes(content)));
            }

            return contents;
        } catch (error) {
            if (error.code === GROUND_ERROR.MALFORMED_RESPONSE) throw error;
            throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE,
                'Unable to read the Gateway scenery ZIP', { cause: error });
        }
    }

    /**
     * @private
     * Raw DEFLATE (ZIP method 8). Native `DecompressionStream('deflate-raw')`
     * avoids a runtime dependency; pako-style `decompressRaw` and JSZip can be
     * injected for older browsers.
     * @param {Uint8Array} compressed
     * @returns {Promise<Uint8Array>}
     */
    async _inflateRaw(compressed) {
        if (typeof this.decompressRaw === 'function') {
            try {
                return normalizeBytes(await this.decompressRaw(compressed));
            } catch (error) {
                throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE,
                    'Unable to decompress Gateway scenery ZIP entry', { cause: error });
            }
        }

        if (typeof DecompressionStream === 'function' && typeof Response === 'function') {
            try {
                const { body } = new Response(compressed);
                if (!body || typeof body.pipeThrough !== 'function') {
                    throw new Error('Response body streams are unavailable');
                }
                const decompressed = body.pipeThrough(new DecompressionStream('deflate-raw'));

                return normalizeBytes(await new Response(decompressed).arrayBuffer());
            } catch (error) {
                throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE,
                    'Unable to decompress Gateway scenery ZIP entry', { cause: error });
            }
        }

        throw createGroundError(GROUND_ERROR.PROVIDER_UNAVAILABLE,
            'No raw-deflate decoder available; inject { decompressRaw } (pako) or { zipReader: JSZip }');
    }

    /**
     * @private
     * @param {string} aptDatText
     * @param {string} code requested ICAO
     * @param {object} context { airport, scenery, sceneryId, options }
     * @returns {object}
     */
    _buildDataset(aptDatText, code, context) {
        const {
            airport, scenery, sceneryId, options
        } = context;
        const dataset = parseAptDat(aptDatText, {
            icao: code,
            center: options.center,
            radiusM: options.radiusM,
            curveSegments: options.curveSegments,
            attribution: this.attribution,
            fetchedAt: options.fetchedAt || new Date().toISOString()
        });

        return {
            ...dataset,
            provider: this.name,
            source: 'apt-dat',
            primarySource: this.name,
            sourceRevision: sceneryId,
            gateway: {
                sceneryId,
                airportCode: airport.icao || airport.AirportCode || null,
                airportName: airport.airportName || airport.AirportName || null,
                sceneryType: scenery.type || null,
                userName: scenery.userName || null,
                endpoint: this.endpoint
            }
        };
    }

    /**
     * GET a JSON endpoint with an AbortSignal timeout and bounded retries.
     * @private
     * @param {string} path
     * @param {object} options { signal }
     * @returns {Promise<object>}
     */
    async _getJson(path, options = {}) {
        if (!this.isAvailable()) {
            throw createGroundError(GROUND_ERROR.PROVIDER_UNAVAILABLE, 'No fetch implementation available');
        }

        const url = `${this.endpoint}${path}`;
        const externalSignal = options.signal || null;
        const attempts = this.maxRetries + 1;
        let lastError = null;

        for (let attempt = 0; attempt < attempts; attempt += 1) {
            if (externalSignal && externalSignal.aborted) {
                throw createGroundError(GROUND_ERROR.NETWORK, 'Ground data request was aborted');
            }

            const controller = this.abortControllerFactory ? this.abortControllerFactory() : null;
            const onExternalAbort = () => controller.abort();
            if (externalSignal && controller) externalSignal.addEventListener('abort', onExternalAbort);
            const timeoutId = controller ? setTimeout(() => controller.abort(), this.timeoutMs) : null;

            try {
                const response = await this.fetchImpl(url, {
                    method: 'GET',
                    headers: { Accept: 'application/json' },
                    signal: controller ? controller.signal : undefined
                });

                if (!response || !response.ok) {
                    const status = response ? response.status : 0;
                    const retryable = status === 429 || status >= 500 || status === 0;
                    let code = GROUND_ERROR.MALFORMED_RESPONSE;
                    if (status === 404) {
                        code = GROUND_ERROR.NOT_FOUND;
                    } else if (retryable) {
                        code = GROUND_ERROR.PROVIDER_UNAVAILABLE;
                    }
                    throw createGroundError(code, `X-Plane Gateway returned HTTP ${status}`, {
                        status,
                        retryable
                    });
                }

                const payload = await response.json();
                if (!payload || typeof payload !== 'object') {
                    throw createGroundError(GROUND_ERROR.MALFORMED_RESPONSE,
                        'X-Plane Gateway response is not a JSON object', { retryable: false });
                }

                return payload;
            } catch (error) {
                if (externalSignal && externalSignal.aborted) {
                    throw createGroundError(GROUND_ERROR.NETWORK, 'Ground data request was aborted', { cause: error });
                }

                const timedOut = Boolean(controller && controller.signal.aborted);
                const retryable = error.retryable !== false && (
                    timedOut || error.code === GROUND_ERROR.PROVIDER_UNAVAILABLE || !error.code
                );
                lastError = timedOut && !error.code ?
                    createGroundError(GROUND_ERROR.TIMEOUT,
                        `X-Plane Gateway request timed out after ${this.timeoutMs}ms`, {
                            retryable: true,
                            cause: error
                        }) :
                    error;

                if (!retryable || attempt === attempts - 1) throw lastError;
                await this.sleepImpl(this.retryBaseDelayMs * (2 ** attempt));
            } finally {
                if (timeoutId) clearTimeout(timeoutId);
                if (externalSignal && controller) externalSignal.removeEventListener('abort', onExternalAbort);
            }
        }

        throw lastError || createGroundError(GROUND_ERROR.NETWORK, 'X-Plane Gateway request failed');
    }
}
