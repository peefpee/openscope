import {
    GROUND_OPERATIONAL_STATE as S,
    MOVEMENT_STATE,
    OPERATIONAL_PHASE
} from '../GroundAircraftModel';
import {
    AIRCRAFT_CATEGORY,
    KM_PER_NM,
    getAircraftPerformance,
    normalizeHeading,
    OPERATION_PROFILE
} from './GroundAircraftPerformance';

export const TRAFFIC_CATEGORY = Object.freeze({
    GA: 'GA',
    COMMERCIAL: 'COMMERCIAL',
    MILITARY: 'MILITARY',
    CARGO: 'CARGO',
    BIZJET: 'BIZJET',
    HEAVY: 'HEAVY'
});

const CATEGORY_CONFIG = Object.freeze({
    [TRAFFIC_CATEGORY.COMMERCIAL]: {
        operationCategory: OPERATION_PROFILE.COMMERCIAL,
        airlines: ['QFA', 'JST', 'VOZ', 'QLK', 'RXA', 'ANZ'],
        types: ['B738', 'A320', 'A321', 'B38M', 'DH8D', 'E190', 'AT76'],
        callsignStyle: 'AIRLINE'
    },
    [TRAFFIC_CATEGORY.HEAVY]: {
        operationCategory: OPERATION_PROFILE.COMMERCIAL,
        airlines: ['QFA', 'SIA', 'UAE', 'CPA', 'ANZ'],
        types: ['B789', 'A333', 'B77W', 'A359', 'B763', 'A388', 'B748'],
        callsignStyle: 'AIRLINE'
    },
    [TRAFFIC_CATEGORY.CARGO]: {
        operationCategory: OPERATION_PROFILE.CARGO,
        airlines: ['FDX', 'UPS', 'GTI', 'DHL'],
        types: ['B763', 'B748', 'MD11', 'B752'],
        callsignStyle: 'AIRLINE'
    },
    [TRAFFIC_CATEGORY.GA]: {
        operationCategory: OPERATION_PROFILE.GA,
        registrations: ['VH-ABC', 'VH-KLM', 'VH-SRX', 'VH-PPR', 'N412SP', 'N882PA', 'N208CE', 'VH-DA4'],
        types: ['C172', 'PA28', 'SR22', 'C182', 'C208', 'PC12'],
        callsignStyle: 'REGISTRATION'
    },
    [TRAFFIC_CATEGORY.BIZJET]: {
        operationCategory: OPERATION_PROFILE.GA,
        registrations: ['VH-BIZ', 'VH-JTL', 'N650GL', 'N560XL', 'VH-GEX', 'N24PC'],
        types: ['C56X', 'CL60', 'GLF5', 'GLEX', 'PC24'],
        callsignStyle: 'REGISTRATION'
    },
    [TRAFFIC_CATEGORY.MILITARY]: {
        operationCategory: OPERATION_PROFILE.MILITARY,
        airlines: ['ASY', 'RAAF', 'RCH'],
        types: ['C130', 'C17', 'KC30', 'P8', 'E737', 'F18'],
        callsignStyle: 'AIRLINE'
    }
});

const DESTINATION_POOL = ['YSSY', 'YMML', 'YBBN', 'YPAD', 'YPPH', 'NZAA', 'WSSS'];

export default class GroundTrafficGenerator {
    constructor(options = {}) {
        this.mode = options.mode === 'SANDBOX' ? 'SANDBOX' : 'OPERATIONAL';
        this.departuresEnabled = options.departuresEnabled !== false;
        this.arrivalsEnabled = options.arrivalsEnabled !== false;
        this.departuresPerHour = Math.max(0, Number(options.departuresPerHour ?? 12));
        this.arrivalsPerHour = Math.max(0, Number(options.arrivalsPerHour ?? 10));
        this.maxSimultaneous = Math.max(1, Number(options.maxSimultaneous ?? 18));
        this.initialParked = Math.max(0, Number(options.initialParked ?? 3));
        this.turnaroundTimeSec = Math.max(10, Number(options.turnaroundTimeSec ?? 120));
        this.arrivalFinalNm = Math.max(4, Math.min(12, Number(options.arrivalFinalNm ?? 6.5)));
        this.maxSpawnRetries = Math.max(1, Number(options.maxSpawnRetries ?? 12));
        this.trafficCategories = Array.isArray(options.trafficCategories) && options.trafficCategories.length > 0
            ? options.trafficCategories.filter((c) => CATEGORY_CONFIG[c])
            : Object.values(TRAFFIC_CATEGORY);
        this.random = typeof options.random === 'function' ? options.random : Math.random;

        this._departureAccumSec = 0;
        this._arrivalAccumSec = 0;
        this._callsignSeq = 1;
        this._initialized = false;
    }

    setTrafficCategories(categories = []) {
        const valid = categories.filter((c) => CATEGORY_CONFIG[c]);
        if (valid.length > 0) {
            this.trafficCategories = valid;
        }
        return this.trafficCategories;
    }

    _pickFrom(list) {
        return list[Math.floor(this.random() * list.length)];
    }

    _generateCallsign(config, existingCallsigns) {
        if (config.callsignStyle === 'REGISTRATION') {
            for (let i = 0; i < config.registrations.length; i += 1) {
                const candidate = this._pickFrom(config.registrations);
                if (!existingCallsigns.has(candidate)) {
                    return { callsign: candidate, airlineCode: null };
                }
            }
            while (true) {
                const candidate = `VH-G${String(this._callsignSeq).padStart(2, '0')}`;
                this._callsignSeq += 1;
                if (!existingCallsigns.has(candidate)) {
                    return { callsign: candidate, airlineCode: null };
                }
            }
        }

        for (let i = 0; i < 20; i += 1) {
            const airline = this._pickFrom(config.airlines);
            const num = 100 + Math.floor(this.random() * 899);
            const candidate = `${airline}${num}`;
            if (!existingCallsigns.has(candidate)) {
                return { callsign: candidate, airlineCode: airline };
            }
        }
        const airline = config.airlines[0] || 'QFA';
        while (true) {
            const candidate = `${airline}${String(this._callsignSeq).padStart(3, '0')}`;
            this._callsignSeq += 1;
            if (!existingCallsigns.has(candidate)) {
                return { callsign: candidate, airlineCode: airline };
            }
        }
    }

    generateOperationProfile({
        category = null,
        maxRunwayMeters = 3000,
        existingCallsigns = new Set(),
        airportIcao = 'YMML'
    } = {}) {
        const eligibleCategories = (category ? [category] : this.trafficCategories).filter((cat) => {
            const cfg = CATEGORY_CONFIG[cat];
            if (!cfg) return false;
            return cfg.types.some((t) => getAircraftPerformance(t).minRunwayLengthM <= maxRunwayMeters);
        });

        if (!eligibleCategories.length) return null;
        const chosenCategory = this._pickFrom(eligibleCategories);
        const cfg = CATEGORY_CONFIG[chosenCategory];
        const eligibleTypes = cfg.types.filter((t) => getAircraftPerformance(t).minRunwayLengthM <= maxRunwayMeters);
        if (!eligibleTypes.length) return null;

        const aircraftType = this._pickFrom(eligibleTypes);
        const characteristics = getAircraftPerformance(aircraftType);
        const { callsign, airlineCode } = this._generateCallsign(cfg, existingCallsigns);
        const destPool = DESTINATION_POOL.filter((d) => d !== airportIcao);
        const otherAirport = destPool.length ? this._pickFrom(destPool) : 'YSSY';

        return {
            trafficCategory: chosenCategory,
            aircraftType,
            operationCategory: cfg.operationCategory,
            airlineCode,
            callsign,
            origin: otherAirport,
            destination: otherAirport,
            characteristics
        };
    }

    initialize(session) {
        if (this._initialized || this.mode === 'SANDBOX') return;
        this._initialized = true;
        if (!this.departuresEnabled) return;

        for (let i = 0; i < this.initialParked; i += 1) {
            if (session.getAircraft().length >= this.maxSimultaneous) break;
            this.spawnDeparture(session);
        }
    }

    step(session, dtSec) {
        if (this.mode === 'SANDBOX') return;
        if (!this._initialized) this.initialize(session);

        const activeCount = session.getAircraft().filter(
            (ac) => ac.groundOperationalState !== S.DEPARTURE_COMPLETE &&
                ac.groundOperationalState !== S.ARRIVAL_COMPLETE
        ).length;

        if (activeCount >= this.maxSimultaneous) return;

        if (this.departuresEnabled && this.departuresPerHour > 0) {
            this._departureAccumSec += dtSec;
            const interval = 3600 / this.departuresPerHour;
            if (this._departureAccumSec >= interval) {
                this._departureAccumSec -= interval;
                this.spawnDeparture(session);
            }
        }

        if (this.arrivalsEnabled && this.arrivalsPerHour > 0) {
            this._arrivalAccumSec += dtSec;
            const interval = 3600 / this.arrivalsPerHour;
            if (this._arrivalAccumSec >= interval) {
                this._arrivalAccumSec -= interval;
                this.spawnArrival(session);
            }
        }
    }

    spawnDeparture(session) {
        const runways = session.runwayManager ? session.runwayManager.getActiveDirections() : [];
        if (!runways.length || !session.parkingManager) return null;

        const existing = new Set(session.getAircraft().map((a) => a.callsign));

        for (let attempt = 0; attempt < this.maxSpawnRetries; attempt += 1) {
            const rwyName = this._pickFrom(runways);
            const corridor = session.graph.findRunwayCorridor(rwyName);
            const maxRunwayMeters = corridor ? corridor.lengthMeters : 2000;
            const profile = this.generateOperationProfile({
                maxRunwayMeters,
                existingCallsigns: existing,
                airportIcao: session.departureIcao
            });
            if (!profile) continue;

            const stand = session.parkingManager.findAvailableStand(profile.characteristics, {
                callsign: profile.callsign,
                operationCategory: profile.operationCategory,
                airlineCode: profile.airlineCode,
                phase: 'DEPARTURE',
                requireConnected: true,
                random: this.random
            });
            if (!stand) continue;

            if (session.planner && session.graph) {
                const conn = session.graph.getStandConnection(stand.standId);
                const startNodeId = conn && conn.standNodeId;
                if (startNodeId) {
                    const routeCheck = session.planner.planToRunway(startNodeId, rwyName, {
                        widthCode: profile.characteristics.widthCode,
                        closedTaxiways: session.closedTaxiways
                    });
                    if (!routeCheck || !routeCheck.ok) continue;
                }
            }

            return session.spawnOperationalDeparture({
                callsign: profile.callsign,
                aircraftType: profile.aircraftType,
                operationCategory: profile.operationCategory,
                airlineCode: profile.airlineCode,
                stand,
                assignedRunway: rwyName,
                destinationIcao: profile.destination
            });
        }

        return null;
    }

    spawnArrival(session, forcedRunway = null) {
        const runways = session.runwayManager ? session.runwayManager.getActiveDirections() : [];
        const rwyName = forcedRunway || (runways.length ? this._pickFrom(runways) : null);
        if (!rwyName) return null;
        const corridor = session.graph.findRunwayCorridor(rwyName);
        if (!corridor) return null;
        const dir = corridor.directions.find((d) => d.name === rwyName) || corridor.directions[0];

        const threshold = { x: dir.position[0], y: dir.position[1] };
        const inboundHeading = dir.bearing;
        const backBearingRad = (normalizeHeading(inboundHeading + 180) * Math.PI) / 180;
        const distKm = this.arrivalFinalNm * KM_PER_NM;
        const spawnPos = {
            x: threshold.x + Math.sin(backBearingRad) * distKm,
            y: threshold.y + Math.cos(backBearingRad) * distKm
        };

        const tooClose = session.getAircraft().some((ac) => {
            if (ac.operationalPhase !== OPERATIONAL_PHASE.ARRIVAL) return false;
            const d = Math.hypot(ac.localRadarCoordinates.x - spawnPos.x, ac.localRadarCoordinates.y - spawnPos.y);
            return d < 2.2 * KM_PER_NM;
        });
        if (tooClose) return null;

        const existing = new Set(session.getAircraft().map((a) => a.callsign));
        const hasStands = session.parkingManager && session.parkingManager.listStands().length > 0;

        for (let attempt = 0; attempt < this.maxSpawnRetries; attempt += 1) {
            const profile = this.generateOperationProfile({
                maxRunwayMeters: corridor.lengthMeters,
                existingCallsigns: existing,
                airportIcao: session.departureIcao
            });
            if (!profile) continue;

            const stand = hasStands
                ? session.parkingManager.findAvailableStand(profile.characteristics, {
                    callsign: profile.callsign,
                    operationCategory: profile.operationCategory,
                    airlineCode: profile.airlineCode,
                    phase: 'ARRIVAL',
                    requireConnected: true,
                    random: this.random
                })
                : null;
            if (hasStands && !stand) continue;

            return session.spawnOperationalArrival({
                callsign: profile.callsign,
                aircraftType: profile.aircraftType,
                operationCategory: profile.operationCategory,
                airlineCode: profile.airlineCode,
                assignedRunway: rwyName,
                stand,
                localRadarCoordinates: spawnPos,
                heading: inboundHeading,
                groundSpeed: profile.characteristics.approachKnots,
                altitudeFt: Math.round(this.arrivalFinalNm * 318),
                movementState: MOVEMENT_STATE.APPROACH
            });
        }

        return null;
    }
}
