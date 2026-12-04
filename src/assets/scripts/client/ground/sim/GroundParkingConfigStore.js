import {
    DEPARTURE_PROCEDURE,
    normalizeDepartureProcedure,
    normalizeOperationType,
    SELECTABLE_DEPARTURE_PROCEDURES,
    STAND_OPERATION_TYPE
} from './GroundParkingManager';

export const PARKING_OVERRIDES_STORAGE_KEY = 'openscope.ground.parkingOverrides.v1';

const memoryStore = new Map();

function getStorage(customStorage = null) {
    if (customStorage) return customStorage;
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            return window.localStorage;
        }
    } catch (_) {
        // Ignore restricted localStorage access
    }
    return {
        getItem: (k) => (memoryStore.has(k) ? memoryStore.get(k) : null),
        setItem: (k, v) => memoryStore.set(k, String(v)),
        removeItem: (k) => memoryStore.delete(k)
    };
}

function makeAirportKey(airportIcao, provider = 'xplane-gateway') {
    const icao = String(airportIcao || 'UNKNOWN').trim().toUpperCase();
    const prov = String(provider || 'xplane-gateway').trim().toLowerCase();
    return `${icao}:${prov}`;
}

function migrateOverrideRecord(raw = {}) {
    const out = {};
    if (raw.operationType !== undefined) {
        const op = normalizeOperationType(raw.operationType);
        if (op !== STAND_OPERATION_TYPE.UNCLASSIFIED) out.operationType = op;
    }
    const width = raw.maxWidthCode !== undefined ? raw.maxWidthCode : raw.widthCode;
    if (width !== undefined) {
        const code = String(width || '').trim().toUpperCase();
        if (['A', 'B', 'C', 'D', 'E', 'F'].includes(code)) out.maxWidthCode = code;
    }
    if (raw.departureProcedure !== undefined) {
        const proc = normalizeDepartureProcedure(raw.departureProcedure, DEPARTURE_PROCEDURE.UNCLASSIFIED);
        if (SELECTABLE_DEPARTURE_PROCEDURES.includes(proc)) {
            out.departureProcedure = proc;
        }
    }
    if (Array.isArray(raw.allowedAirlines)) {
        out.allowedAirlines = raw.allowedAirlines.map((a) => String(a).trim().toUpperCase()).filter(Boolean);
    }
    if (raw.unavailable !== undefined) {
        out.unavailable = Boolean(raw.unavailable);
    }
    if (Array.isArray(raw.adjacentBlockedBy)) {
        out.adjacentBlockedBy = raw.adjacentBlockedBy.map((s) => String(s).trim()).filter(Boolean);
    }
    if (raw.marsParentId !== undefined) {
        out.marsParentId = raw.marsParentId ? String(raw.marsParentId).trim() : null;
    }
    if (raw.terminalGroup !== undefined) {
        out.terminalGroup = raw.terminalGroup ? String(raw.terminalGroup).trim().toUpperCase() : null;
    }
    if (raw.identifierSnapshot) {
        out.identifierSnapshot = String(raw.identifierSnapshot);
    }
    return out;
}

export default class GroundParkingConfigStore {
    constructor(options = {}) {
        this.storageKey = options.storageKey || PARKING_OVERRIDES_STORAGE_KEY;
        this.storage = getStorage(options.storage || null);
    }

    _readAll() {
        try {
            const raw = this.storage.getItem(this.storageKey);
            if (!raw) return {};
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (_) {
            return {};
        }
    }

    _writeAll(data) {
        try {
            this.storage.setItem(this.storageKey, JSON.stringify(data));
            return true;
        } catch (_) {
            return false;
        }
    }

    loadAirportOverrides(airportIcao, provider = 'xplane-gateway') {
        const all = this._readAll();
        const key = makeAirportKey(airportIcao, provider);
        const entry = all[key];
        if (!entry || typeof entry !== 'object') {
            return {
                airportIcao: String(airportIcao || '').toUpperCase(),
                provider,
                sourceRevision: null,
                overrides: {}
            };
        }

        const migrated = {};
        const rawOverrides = entry.overrides || {};
        Object.keys(rawOverrides).forEach((standId) => {
            const clean = migrateOverrideRecord(rawOverrides[standId]);
            if (Object.keys(clean).length > 0) {
                migrated[standId] = clean;
            }
        });

        return {
            airportIcao: entry.airportIcao || String(airportIcao || '').toUpperCase(),
            provider: entry.provider || provider,
            sourceRevision: entry.sourceRevision || null,
            overrides: migrated
        };
    }

    saveAirportOverrides(airportIcao, provider, overrides, sourceRevision = null) {
        const all = this._readAll();
        const key = makeAirportKey(airportIcao, provider);
        const cleanOverrides = {};
        Object.keys(overrides || {}).forEach((standId) => {
            const clean = migrateOverrideRecord(overrides[standId]);
            if (Object.keys(clean).length > 0) {
                cleanOverrides[standId] = clean;
            }
        });

        if (Object.keys(cleanOverrides).length === 0) {
            delete all[key];
        } else {
            all[key] = {
                schemaVersion: 1,
                airportIcao: String(airportIcao || '').toUpperCase(),
                provider,
                sourceRevision,
                updatedAt: new Date().toISOString(),
                overrides: cleanOverrides
            };
        }

        this._writeAll(all);
        return cleanOverrides;
    }

    saveFromParkingManager(parkingManager, airportIcao, provider = 'xplane-gateway', sourceRevision = null) {
        if (!parkingManager) return {};
        const existing = this.loadAirportOverrides(airportIcao, provider).overrides;
        const overrides = {};

        // Preserve any unmatched overrides from previous scenery revisions unless explicitly pruned
        Object.keys(existing).forEach((standId) => {
            if (!parkingManager.stands.has(standId)) {
                overrides[standId] = existing[standId];
            }
        });

        parkingManager.stands.forEach((stand, standId) => {
            if (stand.userOverrides && Object.keys(stand.userOverrides).length > 0) {
                overrides[standId] = {
                    ...stand.userOverrides,
                    identifierSnapshot: stand.identifier
                };
            }
        });

        return this.saveAirportOverrides(airportIcao, provider, overrides, sourceRevision);
    }

    applyToParkingManager(parkingManager, airportIcao, provider = 'xplane-gateway') {
        if (!parkingManager) return { appliedCount: 0, unmatchedOverrides: [] };
        const loaded = this.loadAirportOverrides(airportIcao, provider);
        let appliedCount = 0;
        const unmatchedOverrides = [];

        Object.entries(loaded.overrides).forEach(([standId, override]) => {
            if (!parkingManager.stands.has(standId)) {
                unmatchedOverrides.push({
                    standId,
                    identifierSnapshot: override.identifierSnapshot || null,
                    override
                });
                return;
            }
            const res = parkingManager.setStandMetadata(standId, {
                ...override,
                force: true
            });
            if (res.ok) appliedCount += 1;
        });

        return { appliedCount, unmatchedOverrides };
    }

    exportConfig(parkingManager, airportIcao, provider = 'xplane-gateway', sourceRevision = null) {
        const overrides = {};
        if (parkingManager) {
            parkingManager.stands.forEach((stand, standId) => {
                if (stand.userOverrides && Object.keys(stand.userOverrides).length > 0) {
                    overrides[standId] = {
                        ...stand.userOverrides,
                        identifierSnapshot: stand.identifier
                    };
                }
            });
        } else {
            Object.assign(overrides, this.loadAirportOverrides(airportIcao, provider).overrides);
        }

        return JSON.stringify({
            schemaVersion: 1,
            airportIcao: String(airportIcao || '').toUpperCase(),
            provider,
            sourceRevision,
            exportedAt: new Date().toISOString(),
            overrides
        }, null, 2);
    }

    importConfig(jsonInput, parkingManager, airportIcao, provider = 'xplane-gateway') {
        let parsed;
        try {
            parsed = typeof jsonInput === 'string' ? JSON.parse(jsonInput) : jsonInput;
        } catch (err) {
            return { ok: false, error: `Invalid JSON parking configuration: ${err.message}` };
        }

        if (!parsed || typeof parsed !== 'object' || !parsed.overrides || typeof parsed.overrides !== 'object') {
            return { ok: false, error: 'Parking configuration must contain an "overrides" object.' };
        }

        const targetIcao = String(airportIcao || '').toUpperCase();
        if (parsed.airportIcao && String(parsed.airportIcao).toUpperCase() !== targetIcao) {
            return {
                ok: false,
                error: `Configuration is for ${parsed.airportIcao}, not ${targetIcao}.`
            };
        }

        const cleanOverrides = {};
        Object.keys(parsed.overrides).forEach((standId) => {
            const clean = migrateOverrideRecord(parsed.overrides[standId]);
            if (Object.keys(clean).length > 0) cleanOverrides[standId] = clean;
        });

        this.saveAirportOverrides(targetIcao, provider, cleanOverrides, parsed.sourceRevision || null);
        const applied = parkingManager
            ? this.applyToParkingManager(parkingManager, targetIcao, provider)
            : { appliedCount: 0, unmatchedOverrides: [] };

        return {
            ok: true,
            appliedCount: applied.appliedCount,
            unmatchedOverrides: applied.unmatchedOverrides
        };
    }
}
