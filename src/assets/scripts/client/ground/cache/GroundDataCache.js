import { GROUND_CACHE_VERSION, DEFAULT_CACHE_TTL_MS } from '../constants/groundConstants';

/**
 * IndexedDB-backed cache for normalized ground datasets.
 *
 * Falls back to an in-memory Map when IndexedDB is unavailable (tests, private
 * browsing, `file:` URLs). Cache failures are never fatal to a data request.
 */
export default class GroundDataCache {
    constructor(options = {}) {
        this.db = null;
        this.ready = null;
        this.memory = new Map();
        this.ttlMs = options.ttlMs == null ? DEFAULT_CACHE_TTL_MS : options.ttlMs;
        this.memoryOnly = false;
        this.indexedDBFactory = options.indexedDBFactory || null;
    }

    _getFactory() {
        if (this.indexedDBFactory) return this.indexedDBFactory;
        if (typeof window === 'undefined') return null;
        return window.indexedDB || null;
    }

    /**
     * Initialize the database. Resolves even when IndexedDB cannot be opened.
     * @returns {Promise<void>}
     */
    init() {
        if (this.ready) return this.ready;

        const factory = this._getFactory();
        if (!factory) {
            this.memoryOnly = true;
            this.ready = Promise.resolve();
            return this.ready;
        }

        this.ready = new Promise((resolve) => {
            let request;
            try {
                request = factory.open('openscope-ground', GROUND_CACHE_VERSION);
            } catch (error) {
                this.memoryOnly = true;
                resolve();
                return;
            }

            request.onupgradeneeded = () => {
                const db = request.result;
                if (!db.objectStoreNames.contains('datasets')) {
                    db.createObjectStore('datasets', { keyPath: 'icao' });
                }
            };

            request.onsuccess = () => {
                this.db = request.result;
                this.db.onversionchange = () => {
                    this.db.close();
                    this.db = null;
                };
                resolve();
            };

            request.onerror = () => {
                this.memoryOnly = true;
                resolve();
            };
            request.onblocked = () => {
                this.memoryOnly = true;
                resolve();
            };
        });

        return this.ready;
    }

    static _key(icao) {
        return String(icao || '').trim().toUpperCase();
    }

    /**
     * @param {string} icao
     * @param {object} dataset normalized ground dataset
     * @returns {Promise<void>}
     */
    async save(icao, dataset) {
        const key = GroundDataCache._key(icao);
        if (!key) return;

        await this.init();
        this.memory.set(key, { data: dataset, savedAt: Date.now() });

        if (!this.db || this.memoryOnly) return;

        await new Promise((resolve) => {
            const tx = this.db.transaction('datasets', 'readwrite');
            tx.objectStore('datasets').put({ icao: key, data: dataset, savedAt: Date.now() });
            tx.oncomplete = resolve;
            tx.onerror = resolve;
            tx.onabort = resolve;
        });
    }

    /**
     * @param {string} icao
     * @returns {Promise<object|null>} cached dataset or null when missing/stale
     */
    async get(icao) {
        const key = GroundDataCache._key(icao);
        if (!key) return null;

        await this.init();

        let record = this.memory.get(key);
        if (!record && this.db && !this.memoryOnly) {
            record = await new Promise((resolve) => {
                const tx = this.db.transaction('datasets', 'readonly');
                const request = tx.objectStore('datasets').get(key);
                request.onsuccess = () => resolve(request.result || null);
                request.onerror = () => resolve(null);
            });
        }

        if (!record) return null;
        if (Date.now() - record.savedAt > this.ttlMs) {
            await this.delete(key);
            return null;
        }
        return record.data;
    }

    /**
     * @param {string} icao
     * @returns {Promise<void>}
     */
    async delete(icao) {
        const key = GroundDataCache._key(icao);
        if (!key) return;

        await this.init();
        this.memory.delete(key);

        if (!this.db || this.memoryOnly) return;
        await new Promise((resolve) => {
            const tx = this.db.transaction('datasets', 'readwrite');
            tx.objectStore('datasets').delete(key);
            tx.oncomplete = resolve;
            tx.onerror = resolve;
            tx.onabort = resolve;
        });
    }
}
