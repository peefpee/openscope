const AIRSPACE_STORAGE_KEY = 'openscope.fictionalAirspaceConfigs.v1';
const SECTOR_STORAGE_KEY = 'openscope.sectorConfigs.v1';
export const CONFIG_SCHEMA_VERSION = 1;

function safeParse(raw, fallback) {
    if (!raw) {
        return fallback;
    }
    try {
        return JSON.parse(raw);
    } catch (e) {
        return fallback;
    }
}

function generateId(prefix = 'cfg') {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Migrate stored payload to the current schema version.
 *
 * @function migrateStorePayload
 * @param {object|null} payload
 * @return {{ version: number, items: Array<object> }}
 */
export function migrateStorePayload(payload) {
    if (!payload) {
        return { version: CONFIG_SCHEMA_VERSION, items: [] };
    }
    if (Array.isArray(payload)) {
        return {
            version: CONFIG_SCHEMA_VERSION,
            items: payload.map((item) => ({ ...item, schemaVersion: CONFIG_SCHEMA_VERSION }))
        };
    }
    const version = Number(payload.version || 0);
    const items = Array.isArray(payload.items) ? payload.items : [];
    if (version < CONFIG_SCHEMA_VERSION) {
        return {
            version: CONFIG_SCHEMA_VERSION,
            items: items.map((item) => ({
                ...item,
                schemaVersion: CONFIG_SCHEMA_VERSION
            }))
        };
    }
    return { version: CONFIG_SCHEMA_VERSION, items };
}

/**
 * Versioned persistence store for fictional airport airspace configurations
 * and multi-airport sector configurations.
 *
 * @class SectorConfigurationStore
 */
class SectorConfigurationStore {
    constructor(storage = null) {
        this._storage = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    }

    _readStore(key) {
        if (!this._storage) {
            return { version: CONFIG_SCHEMA_VERSION, items: [] };
        }
        const raw = typeof this._storage.getItem === 'function' ?
            this._storage.getItem(key) :
            this._storage[key];
        return migrateStorePayload(safeParse(raw, null));
    }

    _writeStore(key, items) {
        if (!this._storage) {
            return;
        }
        const payload = JSON.stringify({
            version: CONFIG_SCHEMA_VERSION,
            items
        });
        if (typeof this._storage.setItem === 'function') {
            this._storage.setItem(key, payload);
        } else {
            this._storage[key] = payload;
        }
    }

    // ---- Fictional Airport Airspace Configurations ----

    listAirspaceConfigs(airportIcao = null) {
        const { items } = this._readStore(AIRSPACE_STORAGE_KEY);
        if (!airportIcao) {
            return items;
        }
        const upper = String(airportIcao).trim().toUpperCase();
        return items.filter((item) => String(item.airportIcao || '').toUpperCase() === upper);
    }

    getAirspaceConfig(id) {
        if (!id) {
            return null;
        }
        const { items } = this._readStore(AIRSPACE_STORAGE_KEY);
        return items.find((item) => item.id === id) || null;
    }

    getActiveAirspaceConfigForAirport(airportIcao) {
        const list = this.listAirspaceConfigs(airportIcao);
        return list.find((item) => item.active) || list[0] || null;
    }

    saveAirspaceConfig(config) {
        if (!config || !config.airportIcao) {
            throw new Error('Airspace configuration requires airportIcao');
        }
        const { items } = this._readStore(AIRSPACE_STORAGE_KEY);
        const now = new Date().toISOString();
        const id = config.id || generateId('airspace');
        const upperIcao = String(config.airportIcao).trim().toUpperCase();
        const entry = {
            ...config,
            id,
            airportIcao: upperIcao,
            name: config.name || `${upperIcao} Fictional Airspace`,
            schemaVersion: CONFIG_SCHEMA_VERSION,
            updatedAt: now,
            createdAt: config.createdAt || now
        };

        const idx = items.findIndex((item) => item.id === id);
        if (idx >= 0) {
            items[idx] = entry;
        } else {
            items.push(entry);
        }

        if (entry.active) {
            for (let i = 0; i < items.length; i += 1) {
                if (items[i].id !== id && items[i].airportIcao === upperIcao) {
                    items[i] = { ...items[i], active: false };
                }
            }
        }

        this._writeStore(AIRSPACE_STORAGE_KEY, items);
        return entry;
    }

    renameAirspaceConfig(id, newName) {
        const { items } = this._readStore(AIRSPACE_STORAGE_KEY);
        const idx = items.findIndex((item) => item.id === id);
        if (idx < 0) {
            return null;
        }
        items[idx] = {
            ...items[idx],
            name: String(newName || '').trim() || items[idx].name,
            updatedAt: new Date().toISOString()
        };
        this._writeStore(AIRSPACE_STORAGE_KEY, items);
        return items[idx];
    }

    duplicateAirspaceConfig(id, newName = null) {
        const existing = this.getAirspaceConfig(id);
        if (!existing) {
            return null;
        }
        return this.saveAirspaceConfig({
            ...JSON.parse(JSON.stringify(existing)),
            id: generateId('airspace'),
            name: newName || `${existing.name} (Copy)`,
            active: false,
            createdAt: new Date().toISOString()
        });
    }

    deleteAirspaceConfig(id) {
        const { items } = this._readStore(AIRSPACE_STORAGE_KEY);
        const filtered = items.filter((item) => item.id !== id);
        this._writeStore(AIRSPACE_STORAGE_KEY, filtered);
        return filtered.length !== items.length;
    }

    // ---- Multi-Airport Sector Configurations ----

    listSectorConfigs() {
        return this._readStore(SECTOR_STORAGE_KEY).items;
    }

    getSectorConfig(id) {
        if (!id) {
            return null;
        }
        return this.listSectorConfigs().find((item) => item.id === id) || null;
    }

    saveSectorConfig(config) {
        if (!config || !config.primaryIcao) {
            throw new Error('Sector configuration requires primaryIcao');
        }
        const { items } = this._readStore(SECTOR_STORAGE_KEY);
        const now = new Date().toISOString();
        const id = config.id || generateId('sector');
        const entry = {
            ...config,
            id,
            primaryIcao: String(config.primaryIcao).trim().toUpperCase(),
            airports: Array.isArray(config.airports) ? config.airports : [],
            perAirportConfigs: config.perAirportConfigs || {},
            name: config.name || `${String(config.primaryIcao).toUpperCase()} Sector`,
            schemaVersion: CONFIG_SCHEMA_VERSION,
            updatedAt: now,
            createdAt: config.createdAt || now
        };

        const idx = items.findIndex((item) => item.id === id);
        if (idx >= 0) {
            items[idx] = entry;
        } else {
            items.push(entry);
        }

        this._writeStore(SECTOR_STORAGE_KEY, items);
        return entry;
    }

    renameSectorConfig(id, newName) {
        const { items } = this._readStore(SECTOR_STORAGE_KEY);
        const idx = items.findIndex((item) => item.id === id);
        if (idx < 0) {
            return null;
        }
        items[idx] = {
            ...items[idx],
            name: String(newName || '').trim() || items[idx].name,
            updatedAt: new Date().toISOString()
        };
        this._writeStore(SECTOR_STORAGE_KEY, items);
        return items[idx];
    }

    duplicateSectorConfig(id, newName = null) {
        const existing = this.getSectorConfig(id);
        if (!existing) {
            return null;
        }
        return this.saveSectorConfig({
            ...JSON.parse(JSON.stringify(existing)),
            id: generateId('sector'),
            name: newName || `${existing.name} (Copy)`,
            createdAt: new Date().toISOString()
        });
    }

    deleteSectorConfig(id) {
        const { items } = this._readStore(SECTOR_STORAGE_KEY);
        const filtered = items.filter((item) => item.id !== id);
        this._writeStore(SECTOR_STORAGE_KEY, filtered);
        return filtered.length !== items.length;
    }
}

export default new SectorConfigurationStore();
