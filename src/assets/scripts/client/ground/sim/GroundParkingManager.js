import {
    angleDiffDegrees,
    getAircraftPerformance,
    isAircraftSizeCompatible,
    OPERATION_PROFILE,
    WIDTH_CODE_ORDER
} from './GroundAircraftPerformance';

export const STAND_OPERATION_TYPE = Object.freeze({
    GA: 'GA',
    COMMERCIAL: 'COMMERCIAL',
    MILITARY: 'MILITARY',
    MIXED: 'MIXED',
    UNCLASSIFIED: 'UNCLASSIFIED'
});

export const DEPARTURE_PROCEDURE = Object.freeze({
    STARTUP_ONLY: 'STARTUP_ONLY',
    PUSH_AND_START: 'PUSH_AND_START',
    UNCLASSIFIED: 'UNCLASSIFIED'
});

export const SELECTABLE_DEPARTURE_PROCEDURES = Object.freeze([
    DEPARTURE_PROCEDURE.STARTUP_ONLY,
    DEPARTURE_PROCEDURE.PUSH_AND_START
]);

function normaliseCode(value) {
    return String(value == null ? '' : value).trim().toUpperCase();
}

function normaliseWidthCode(value) {
    const code = normaliseCode(value);
    return WIDTH_CODE_ORDER[code] ? code : null;
}

export function normalizeDepartureProcedure(value, fallback = DEPARTURE_PROCEDURE.UNCLASSIFIED) {
    const code = normaliseCode(value);
    if (code === 'STARTUP_ONLY' || code === 'START_ONLY') return DEPARTURE_PROCEDURE.STARTUP_ONLY;
    if (code === 'PUSH_AND_START' || code === 'PUSHSTART' || code === 'PUSH_ONLY') {
        return DEPARTURE_PROCEDURE.PUSH_AND_START;
    }
    return fallback;
}

export function normalizeOperationType(value) {
    const code = normaliseCode(value);
    if (code === 'GA' || code === 'GENERAL_AVIATION') return STAND_OPERATION_TYPE.GA;
    if (code === 'COMMERCIAL' || code === 'AIRLINE' || code === 'CARGO') return STAND_OPERATION_TYPE.COMMERCIAL;
    if (code === 'MILITARY') return STAND_OPERATION_TYPE.MILITARY;
    if (code === 'MIXED') return STAND_OPERATION_TYPE.MIXED;
    return STAND_OPERATION_TYPE.UNCLASSIFIED;
}

export function operationCategoriesForStand(opType, rawRampOpType = null) {
    const norm = normalizeOperationType(opType);
    const raw = String(rawRampOpType || '').trim().toLowerCase();
    if (norm === STAND_OPERATION_TYPE.GA) return [OPERATION_PROFILE.GA];
    if (norm === STAND_OPERATION_TYPE.MILITARY) return [OPERATION_PROFILE.MILITARY];
    if (norm === STAND_OPERATION_TYPE.COMMERCIAL) {
        if (raw === 'cargo') return [OPERATION_PROFILE.CARGO, OPERATION_PROFILE.COMMERCIAL];
        return [OPERATION_PROFILE.COMMERCIAL, OPERATION_PROFILE.CARGO];
    }
    if (norm === STAND_OPERATION_TYPE.MIXED) {
        return [
            OPERATION_PROFILE.GA,
            OPERATION_PROFILE.COMMERCIAL,
            OPERATION_PROFILE.CARGO,
            OPERATION_PROFILE.MILITARY
        ];
    }
    return [];
}

function inferOperationFromSource(props, tags) {
    const rawRampOp = String(props.rampOperationType || '').trim().toLowerCase();
    if (rawRampOp && rawRampOp !== 'none') {
        const mapped = normalizeOperationType(rawRampOp);
        if (mapped !== STAND_OPERATION_TYPE.UNCLASSIFIED) {
            return {
                operationType: mapped,
                allowedOperationCategories: operationCategoriesForStand(mapped, rawRampOp),
                provenance: 'SOURCE'
            };
        }
    }

    const explicitOp = props.standOperationType || tags.standOperationType;
    if (explicitOp) {
        const mapped = normalizeOperationType(explicitOp);
        if (mapped !== STAND_OPERATION_TYPE.UNCLASSIFIED) {
            return {
                operationType: mapped,
                allowedOperationCategories: operationCategoriesForStand(mapped),
                provenance: 'SOURCE'
            };
        }
    }

    const rampStartKind = String(props.operationType || tags.aeroway || '').trim().toLowerCase();
    const equipment = Array.isArray(props.aircraftTypes) ? props.aircraftTypes.map((e) => String(e).toLowerCase()) : [];

    if (equipment.length > 0 && equipment.every((e) => e === 'fighters')) {
        return {
            operationType: STAND_OPERATION_TYPE.MILITARY,
            allowedOperationCategories: [OPERATION_PROFILE.MILITARY],
            provenance: 'INFERRED'
        };
    }

    if (rampStartKind === 'gate') {
        return {
            operationType: STAND_OPERATION_TYPE.COMMERCIAL,
            allowedOperationCategories: [OPERATION_PROFILE.COMMERCIAL, OPERATION_PROFILE.CARGO],
            provenance: 'INFERRED'
        };
    }

    if (rampStartKind === 'tie_down') {
        return {
            operationType: STAND_OPERATION_TYPE.GA,
            allowedOperationCategories: [OPERATION_PROFILE.GA],
            provenance: 'INFERRED'
        };
    }

    if (equipment.length > 0 && equipment.every((e) => e === 'props')) {
        return {
            operationType: STAND_OPERATION_TYPE.GA,
            allowedOperationCategories: [OPERATION_PROFILE.GA],
            provenance: 'INFERRED'
        };
    }

    return {
        operationType: STAND_OPERATION_TYPE.UNCLASSIFIED,
        allowedOperationCategories: [],
        provenance: 'UNCLASSIFIED'
    };
}

function inferDepartureProcedureFromSource(props, conn, heading) {
    const explicit = props.departureProcedure || props.standDepartureProcedure;
    if (explicit) {
        const norm = normalizeDepartureProcedure(explicit);
        if (norm !== DEPARTURE_PROCEDURE.UNCLASSIFIED) {
            return { departureProcedure: norm, provenance: 'SOURCE' };
        }
    }

    const rampStartKind = String(props.operationType || '').trim().toLowerCase();
    if (rampStartKind === 'gate') {
        return { departureProcedure: DEPARTURE_PROCEDURE.PUSH_AND_START, provenance: 'INFERRED' };
    }
    if (rampStartKind === 'tie_down') {
        return { departureProcedure: DEPARTURE_PROCEDURE.STARTUP_ONLY, provenance: 'INFERRED' };
    }

    if (conn) {
        if (conn.requiresPushback === 'REQUIRED') {
            return { departureProcedure: DEPARTURE_PROCEDURE.PUSH_AND_START, provenance: 'INFERRED' };
        }
        if (conn.requiresPushback === 'OPTIONAL') {
            return { departureProcedure: DEPARTURE_PROCEDURE.STARTUP_ONLY, provenance: 'INFERRED' };
        }
        if (conn.exitHeading != null && Number.isFinite(heading)) {
            const diff = Math.abs(angleDiffDegrees(conn.exitHeading, heading));
            if (diff > 95) {
                return { departureProcedure: DEPARTURE_PROCEDURE.PUSH_AND_START, provenance: 'INFERRED' };
            }
            if (diff <= 60) {
                return { departureProcedure: DEPARTURE_PROCEDURE.STARTUP_ONLY, provenance: 'INFERRED' };
            }
        }
    }

    return { departureProcedure: DEPARTURE_PROCEDURE.UNCLASSIFIED, provenance: 'UNCLASSIFIED' };
}

export function inferAirlineFromCallsign(callsign) {
    const cs = normaliseCode(callsign);
    const match = cs.match(/^([A-Z]{3})\d/);
    return match ? match[1] : null;
}

export function inferOperationProfileFromContext(aircraftPerf, context = {}) {
    if (context.operationCategory) return normaliseCode(context.operationCategory);
    const airline = context.airlineCode || inferAirlineFromCallsign(context.callsign);
    const profiles = Array.isArray(aircraftPerf && aircraftPerf.operationProfiles)
        ? aircraftPerf.operationProfiles
        : [];

    if (airline) {
        if (['ASY', 'RAAF', 'RCH', 'REACH', 'CFC', 'RRR'].includes(airline) ||
            (profiles.length === 1 && profiles[0] === OPERATION_PROFILE.MILITARY)) {
            return OPERATION_PROFILE.MILITARY;
        }
        if (['FDX', 'UPS', 'GTI', 'CLX', 'DHL'].includes(airline)) {
            return OPERATION_PROFILE.CARGO;
        }
        if (profiles.includes(OPERATION_PROFILE.COMMERCIAL)) return OPERATION_PROFILE.COMMERCIAL;
        if (profiles.includes(OPERATION_PROFILE.CARGO)) return OPERATION_PROFILE.CARGO;
    }

    if (profiles.length > 0) return profiles[0];
    return null;
}

export default class GroundParkingManager {
    constructor(airportModel, routingGraph = null, options = {}) {
        this.airportModel = airportModel;
        this.routingGraph = routingGraph;
        this.provider = options.provider || (airportModel && airportModel.provider) || 'xplane-gateway';
        this.stands = new Map();
        this.byIdentifier = new Map();
        this._build();
    }

    _build() {
        const features = this.airportModel.aircraftParkingPositions || [];
        features.forEach((feature) => {
            const props = feature.properties || {};
            const tags = feature.tags || {};
            const originalIdentifier = String(
                props.originalName || props.name || props.ref || tags.name || tags.ref || feature.name || ''
            ).trim();
            const identifier = normaliseCode(props.ref || props.name || tags.ref || tags.name || feature.name);
            if (!identifier || !feature.localCenter) return;

            const standId = String(feature.id || `stand_${this.stands.size + 1}`);
            const conn = this.routingGraph ? this.routingGraph.getStandConnection(standId) : null;
            const [lat = 0, lon = 0] = (feature.geometry && feature.geometry[0]) || feature.center || [];
            const heading = Number.isFinite(Number(props.headingTrue))
                ? Number(props.headingTrue)
                : (Number(props.heading || props.direction || tags.heading || tags.direction) || 0);
            const normalizedHeading = ((heading % 360) + 360) % 360;

            const opInfo = inferOperationFromSource(props, tags);
            const procInfo = inferDepartureProcedureFromSource(props, conn, normalizedHeading);
            const maxWidthCode = normaliseWidthCode(props.widthCode || tags.widthCode);
            const maxWingspanM = Number.isFinite(Number(props.maxWingspanM)) ? Number(props.maxWingspanM) : null;
            const maxLengthM = Number.isFinite(Number(props.maxLengthM)) ? Number(props.maxLengthM) : null;
            const equipmentRestrictions = Array.isArray(props.aircraftTypes)
                ? props.aircraftTypes.map((e) => String(e).trim().toLowerCase()).filter(Boolean)
                : [];
            const allowedAirlines = Array.isArray(props.airlines)
                ? props.airlines.map((a) => normaliseCode(a)).filter(Boolean)
                : [];

            const sourceMetadata = Object.freeze({
                standId,
                originalIdentifier: originalIdentifier || identifier,
                identifier,
                operationType: opInfo.operationType,
                allowedOperationCategories: Object.freeze([...opInfo.allowedOperationCategories]),
                maxWidthCode,
                maxWingspanM,
                maxLengthM,
                equipmentRestrictions: Object.freeze([...equipmentRestrictions]),
                allowedAirlines: Object.freeze([...allowedAirlines]),
                departureProcedure: procInfo.departureProcedure,
                rampStartKind: props.operationType || null,
                rampOperationType: props.rampOperationType || null,
                provider: this.provider
            });

            const stand = {
                standId,
                identifier,
                originalIdentifier: sourceMetadata.originalIdentifier,
                latitude: Number(lat),
                longitude: Number(lon),
                x: Number(feature.localCenter.x),
                y: Number(feature.localCenter.y),
                heading: normalizedHeading,
                operationType: opInfo.operationType,
                allowedOperationCategories: [...opInfo.allowedOperationCategories],
                maxWidthCode,
                widthCode: maxWidthCode,
                maxWingspanM,
                maxLengthM,
                equipmentRestrictions: [...equipmentRestrictions],
                aircraftTypes: [...equipmentRestrictions],
                allowedAirlines: [...allowedAirlines],
                airlines: [...allowedAirlines],
                departureProcedure: procInfo.departureProcedure,
                connectedTaxiway: conn ? conn.taxiwayName || conn.entryNodeId || null : null,
                connected: conn ? Boolean(conn.connected) : true,
                requiresPushback: conn ? conn.requiresPushback : 'UNKNOWN',
                occupiedBy: null,
                reservedBy: null,
                unavailable: false,
                sourceMetadata,
                metadataProvenance: {
                    operationType: opInfo.provenance,
                    widthCode: maxWidthCode ? (props.widthSource || 'SOURCE') : 'UNCLASSIFIED',
                    departureProcedure: procInfo.provenance
                },
                userOverrides: {}
            };

            this.stands.set(standId, stand);
            if (!this.byIdentifier.has(identifier)) {
                this.byIdentifier.set(identifier, []);
            }
            this.byIdentifier.get(identifier).push(stand);
        });
    }

    resolveStand(identifierOrId) {
        const raw = String(identifierOrId || '').trim();
        if (!raw) return { ok: false, error: 'Parking stand identifier is required' };

        if (this.stands.has(raw)) {
            return { ok: true, stand: this.stands.get(raw) };
        }

        const key = normaliseCode(raw);
        const matches = this.byIdentifier.get(key) || [];
        if (matches.length === 0) {
            return { ok: false, error: `Parking stand ${key} does not exist` };
        }
        if (matches.length > 1) {
            return {
                ok: false,
                ambiguous: true,
                matches,
                error: `Parking stand ${key} is ambiguous (${matches.length} stands match)`
            };
        }

        return { ok: true, stand: matches[0] };
    }

    listStands() {
        return [...this.stands.values()].sort((a, b) => a.identifier.localeCompare(b.identifier));
    }

    validateCompatibility(stand, aircraftOrPerf, context = {}) {
        const reasons = [];
        if (!stand) {
            return { compatible: false, reasons: ['Parking stand does not exist.'] };
        }

        const perf = aircraftOrPerf && aircraftOrPerf.performance
            ? aircraftOrPerf.performance
            : (typeof aircraftOrPerf === 'string'
                ? getAircraftPerformance(aircraftOrPerf)
                : aircraftOrPerf);
        const acType = (aircraftOrPerf && aircraftOrPerf.aircraftType) ||
            (perf && perf.aircraftType) ||
            context.aircraftType ||
            'AIRCRAFT';
        const callsign = normaliseCode(
            (aircraftOrPerf && aircraftOrPerf.callsign) || context.callsign || acType
        );
        const phase = context.phase || 'SPAWN';
        const allowUnclassified = Boolean(context.allowUnclassified);
        const devOverride = Boolean(context.devOverride);

        if (stand.unavailable && !devOverride) {
            reasons.push(`Stand ${stand.identifier} is marked unavailable.`);
        }

        const ignoreOccupancy = Boolean(context.ignoreOccupancy);
        const callerCs = normaliseCode(context.callsign || (aircraftOrPerf && aircraftOrPerf.callsign));
        if (!ignoreOccupancy) {
            if (stand.occupiedBy && stand.occupiedBy !== callerCs) {
                reasons.push(`Stand ${stand.identifier} is occupied by ${stand.occupiedBy}.`);
            }
            if (stand.reservedBy && stand.reservedBy !== callerCs) {
                reasons.push(`Stand ${stand.identifier} is reserved for ${stand.reservedBy}.`);
            }
        }

        if (context.requireConnected !== false && !stand.connected) {
            reasons.push(`Stand ${stand.identifier} has no connected taxiway access.`);
        }

        if (!perf || perf.isUnknown) {
            if (!devOverride) {
                reasons.push(`${acType} has unknown physical dimensions and cannot use stand ${stand.identifier}.`);
            }
        } else {
            const standWidth = stand.maxWidthCode || stand.widthCode;
            if (standWidth) {
                if (!isAircraftSizeCompatible(perf.widthCode, standWidth)) {
                    reasons.push(
                        `${acType} requires a Code ${perf.widthCode} stand. ${stand.identifier} supports aircraft up to Code ${standWidth}.`
                    );
                }
            } else if (!allowUnclassified && !devOverride) {
                reasons.push(`Stand ${stand.identifier} has no classified wingspan limit.`);
            }

            if (stand.maxWingspanM != null && perf.wingspanM != null && perf.wingspanM > stand.maxWingspanM) {
                reasons.push(
                    `${acType} wingspan (${perf.wingspanM}m) exceeds ${stand.identifier} limit (${stand.maxWingspanM}m).`
                );
            }

            if (stand.maxLengthM != null && perf.lengthM != null && perf.lengthM > stand.maxLengthM) {
                reasons.push(
                    `${acType} length (${perf.lengthM}m) exceeds ${stand.identifier} limit (${stand.maxLengthM}m).`
                );
            }

            // Operation classification validation
            const acOpProfile = inferOperationProfileFromContext(perf, {
                callsign,
                operationCategory: context.operationCategory,
                airlineCode: context.airlineCode
            });

            if (stand.operationType === STAND_OPERATION_TYPE.UNCLASSIFIED) {
                if (!allowUnclassified && !devOverride) {
                    reasons.push(`Stand ${stand.identifier} has unclassified operation type.`);
                }
            } else if (stand.operationType !== STAND_OPERATION_TYPE.MIXED) {
                const allowed = stand.allowedOperationCategories || [];
                const profileOk = acOpProfile && (
                    allowed.includes(acOpProfile) ||
                    (Array.isArray(perf.operationProfiles) && perf.operationProfiles.some((p) => allowed.includes(p)))
                );
                if (!profileOk) {
                    if (stand.operationType === STAND_OPERATION_TYPE.GA) {
                        reasons.push(`${callsign} is a ${acOpProfile ? acOpProfile.toLowerCase() : 'non-GA'} operation. ${stand.identifier} is restricted to general aviation.`);
                    } else if (stand.operationType === STAND_OPERATION_TYPE.MILITARY) {
                        reasons.push(`Stand ${stand.identifier} is restricted to military operations.`);
                    } else {
                        reasons.push(`${callsign} is not compatible with ${stand.operationType.toLowerCase()} stand ${stand.identifier}.`);
                    }
                }
            }

            // Equipment category restrictions (e.g. heavy|jets|turboprops|props|helos|fighters)
            if (Array.isArray(stand.equipmentRestrictions) && stand.equipmentRestrictions.length > 0 && perf.equipmentCategory) {
                if (!stand.equipmentRestrictions.includes(perf.equipmentCategory)) {
                    reasons.push(
                        `${acType} (${perf.equipmentCategory}) is not permitted at ${stand.identifier} (${stand.equipmentRestrictions.join(', ')}).`
                    );
                }
            }

            // Airline restrictions
            const airlineCode = context.airlineCode || inferAirlineFromCallsign(callsign);
            if (Array.isArray(stand.allowedAirlines) && stand.allowedAirlines.length > 0) {
                if (!airlineCode || !stand.allowedAirlines.includes(airlineCode)) {
                    reasons.push(
                        `Stand ${stand.identifier} is restricted to airlines: ${stand.allowedAirlines.join(', ')}.`
                    );
                }
            }

            // Departure procedure check for departures
            if (phase === 'DEPARTURE' && stand.departureProcedure === DEPARTURE_PROCEDURE.UNCLASSIFIED && !allowUnclassified && !devOverride) {
                reasons.push(`Stand ${stand.identifier} has an unclassified departure procedure.`);
            }

            // Aircraft-compatible access route check
            if (this.routingGraph && context.checkRouteAccess !== false && perf.widthCode) {
                const conn = this.routingGraph.getStandConnection(stand.standId);
                if (conn && conn.widthCode && !isAircraftSizeCompatible(perf.widthCode, conn.widthCode)) {
                    reasons.push(
                        `Access taxiway to ${stand.identifier} supports up to Code ${conn.widthCode} (${acType} requires Code ${perf.widthCode}).`
                    );
                }
            }
        }

        return {
            compatible: reasons.length === 0,
            reasons
        };
    }

    isCompatible(stand, aircraftOrPerf, context = {}) {
        return this.validateCompatibility(stand, aircraftOrPerf, context).compatible;
    }

    findAvailableStand(aircraftOrPerf, options = {}) {
        const requireConnected = options.requireConnected !== false;
        const candidates = this.listStands().filter((stand) => {
            if (stand.occupiedBy || stand.reservedBy || stand.unavailable) return false;
            if (requireConnected && !stand.connected) return false;
            return this.isCompatible(stand, aircraftOrPerf, options);
        });

        if (!candidates.length) return null;
        if (typeof options.random === 'function') {
            return candidates[Math.floor(options.random() * candidates.length)];
        }

        return candidates[0];
    }

    setStandMetadata(identifierOrId, updates = {}) {
        const resolved = this.resolveStand(identifierOrId);
        if (!resolved.ok) return { ok: false, error: resolved.error };
        const stand = resolved.stand;

        if ((stand.occupiedBy || stand.reservedBy) && !updates.force) {
            return {
                ok: false,
                error: `Stand ${stand.identifier} is currently ${stand.occupiedBy ? `occupied by ${stand.occupiedBy}` : `reserved for ${stand.reservedBy}`}.`
            };
        }

        const nextOverrides = { ...stand.userOverrides };

        if (updates.operationType !== undefined) {
            const opType = normalizeOperationType(updates.operationType);
            if (opType === STAND_OPERATION_TYPE.UNCLASSIFIED) {
                return { ok: false, error: `Invalid operation type: ${updates.operationType}. Use GA, COMMERCIAL, MILITARY, or MIXED.` };
            }
            stand.operationType = opType;
            stand.allowedOperationCategories = operationCategoriesForStand(opType);
            stand.metadataProvenance.operationType = 'OVERRIDE';
            nextOverrides.operationType = opType;
        }

        const widthInput = updates.maxWidthCode !== undefined ? updates.maxWidthCode : updates.widthCode;
        if (widthInput !== undefined) {
            const width = normaliseWidthCode(widthInput);
            if (!width) {
                return { ok: false, error: `Invalid wingspan code: ${widthInput}. Use A, B, C, D, E, or F.` };
            }
            stand.maxWidthCode = width;
            stand.widthCode = width;
            stand.metadataProvenance.widthCode = 'OVERRIDE';
            nextOverrides.maxWidthCode = width;
        }

        if (updates.departureProcedure !== undefined) {
            const proc = normalizeDepartureProcedure(updates.departureProcedure);
            if (!SELECTABLE_DEPARTURE_PROCEDURES.includes(proc)) {
                return {
                    ok: false,
                    error: `Invalid departure procedure: ${updates.departureProcedure}. Use STARTUP_ONLY or PUSH_AND_START.`
                };
            }
            stand.departureProcedure = proc;
            stand.metadataProvenance.departureProcedure = 'OVERRIDE';
            nextOverrides.departureProcedure = proc;
        }

        if (updates.allowedAirlines !== undefined) {
            const airlines = Array.isArray(updates.allowedAirlines)
                ? updates.allowedAirlines.map((a) => normaliseCode(a)).filter(Boolean)
                : [];
            stand.allowedAirlines = airlines;
            stand.airlines = airlines;
            nextOverrides.allowedAirlines = airlines;
        }

        if (updates.unavailable !== undefined) {
            stand.unavailable = Boolean(updates.unavailable);
            nextOverrides.unavailable = stand.unavailable;
        }

        stand.userOverrides = nextOverrides;
        return { ok: true, stand };
    }

    resetStandMetadata(identifierOrId) {
        const resolved = this.resolveStand(identifierOrId);
        if (!resolved.ok) return { ok: false, error: resolved.error };
        const stand = resolved.stand;
        const src = stand.sourceMetadata;

        stand.operationType = src.operationType;
        stand.allowedOperationCategories = [...src.allowedOperationCategories];
        stand.maxWidthCode = src.maxWidthCode;
        stand.widthCode = src.maxWidthCode;
        stand.maxWingspanM = src.maxWingspanM;
        stand.maxLengthM = src.maxLengthM;
        stand.equipmentRestrictions = [...src.equipmentRestrictions];
        stand.aircraftTypes = [...src.equipmentRestrictions];
        stand.allowedAirlines = [...src.allowedAirlines];
        stand.airlines = [...src.allowedAirlines];
        stand.departureProcedure = src.departureProcedure;
        stand.unavailable = false;
        stand.userOverrides = {};
        stand.metadataProvenance = {
            operationType: src.operationType === STAND_OPERATION_TYPE.UNCLASSIFIED ? 'UNCLASSIFIED' : 'SOURCE',
            widthCode: src.maxWidthCode ? 'SOURCE' : 'UNCLASSIFIED',
            departureProcedure: src.departureProcedure === DEPARTURE_PROCEDURE.UNCLASSIFIED ? 'UNCLASSIFIED' : 'SOURCE'
        };

        return { ok: true, stand };
    }

    occupy(standId, callsign) {
        const stand = this.stands.get(standId);
        if (!stand) return false;
        stand.occupiedBy = normaliseCode(callsign);
        if (stand.reservedBy === stand.occupiedBy) stand.reservedBy = null;

        return true;
    }

    reserve(standId, callsign) {
        const stand = this.stands.get(standId);
        if (!stand || stand.occupiedBy || (stand.reservedBy && stand.reservedBy !== normaliseCode(callsign))) {
            return false;
        }
        stand.reservedBy = normaliseCode(callsign);

        return true;
    }

    release(standId, callsign = null) {
        const stand = this.stands.get(standId);
        if (!stand) return;
        const code = callsign ? normaliseCode(callsign) : null;
        if (!code || stand.occupiedBy === code) stand.occupiedBy = null;
        if (!code || stand.reservedBy === code) stand.reservedBy = null;
    }

    setUnavailable(identifierOrId, unavailable) {
        const resolved = this.resolveStand(identifierOrId);
        if (!resolved.ok) return false;
        resolved.stand.unavailable = Boolean(unavailable);

        return true;
    }
}
