import { isAircraftSizeCompatible } from './GroundAircraftPerformance';

function normaliseCode(value) {
    return String(value == null ? '' : value).trim().toUpperCase();
}

export default class GroundParkingManager {
    constructor(airportModel, routingGraph = null) {
        this.airportModel = airportModel;
        this.routingGraph = routingGraph;
        this.stands = new Map();
        this.byIdentifier = new Map();
        this._build();
    }

    _build() {
        const features = this.airportModel.aircraftParkingPositions || [];
        features.forEach((feature) => {
            const props = feature.properties || {};
            const tags = feature.tags || {};
            const identifier = normaliseCode(props.ref || props.name || tags.ref || tags.name || feature.name);
            if (!identifier || !feature.localCenter) return;

            const standId = String(feature.id || `stand_${this.stands.size + 1}`);
            const conn = this.routingGraph ? this.routingGraph.getStandConnection(standId) : null;
            const [lat = 0, lon = 0] = (feature.geometry && feature.geometry[0]) || feature.center || [];
            const heading = Number.isFinite(Number(props.headingTrue)) ? Number(props.headingTrue) :
                (Number(props.heading || props.direction || tags.heading || tags.direction) || 0);

            const stand = {
                standId,
                identifier,
                latitude: Number(lat),
                longitude: Number(lon),
                x: Number(feature.localCenter.x),
                y: Number(feature.localCenter.y),
                heading: ((heading % 360) + 360) % 360,
                widthCode: props.widthCode ? normaliseCode(props.widthCode) : null,
                aircraftTypes: Array.isArray(props.aircraftTypes) ? props.aircraftTypes : [],
                operationType: props.operationType || null,
                airlines: Array.isArray(props.airlines) ? props.airlines : [],
                connected: conn ? Boolean(conn.connected) : true,
                requiresPushback: conn ? conn.requiresPushback : 'UNKNOWN',
                occupiedBy: null,
                reservedBy: null,
                unavailable: false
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

    isCompatible(stand, aircraftPerformance) {
        if (!stand || stand.unavailable) return false;
        if (stand.widthCode && aircraftPerformance &&
            !isAircraftSizeCompatible(aircraftPerformance.widthCode, stand.widthCode)) {
            return false;
        }

        return true;
    }

    findAvailableStand(aircraftPerformance, options = {}) {
        const requireConnected = options.requireConnected !== false;
        const candidates = this.listStands().filter((stand) => {
            if (stand.occupiedBy || stand.reservedBy || stand.unavailable) return false;
            if (requireConnected && !stand.connected) return false;
            if (!this.isCompatible(stand, aircraftPerformance)) return false;
            return true;
        });

        if (!candidates.length) return null;
        if (typeof options.random === 'function') {
            return candidates[Math.floor(options.random() * candidates.length)];
        }

        return candidates[0];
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
