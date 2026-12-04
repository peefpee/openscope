import {
    GROUND_OPERATIONAL_STATE as S,
    MOVEMENT_STATE,
    OPERATIONAL_PHASE
} from '../GroundAircraftModel';
import {
    KM_PER_NM,
    getAircraftPerformance,
    normalizeHeading
} from './GroundAircraftPerformance';
import {
    CATEGORY_CONFIG,
    getAirportTrafficProfile,
    SCHEDULE_MODE,
    TRAFFIC_CATEGORY
} from './GroundTrafficProfiles';

export { SCHEDULE_MODE, TRAFFIC_CATEGORY };

const DESTINATION_POOL = ['YSSY', 'YMML', 'YBBN', 'YPAD', 'YPPH', 'NZAA', 'WSSS'];

export default class GroundTrafficGenerator {
    constructor(options = {}) {
        this.mode = options.mode === 'SANDBOX' ? 'SANDBOX' : 'OPERATIONAL';
        this.airportIcao = options.airportIcao ? String(options.airportIcao).trim().toUpperCase() : null;
        this.airportProfile = getAirportTrafficProfile(this.airportIcao);
        this.customProfileOverride = options.customProfile || null;

        this.scheduleMode = SCHEDULE_MODE[options.scheduleMode] || SCHEDULE_MODE.BALANCED;
        this.departuresEnabled = options.departuresEnabled !== false;
        this.arrivalsEnabled = options.arrivalsEnabled !== false;
        this.turnaroundEnabled = options.turnaroundEnabled !== false;
        this.departuresPerHour = Math.max(0, Number(options.departuresPerHour ?? this.airportProfile.departuresPerHour ?? 12));
        this.arrivalsPerHour = Math.max(0, Number(options.arrivalsPerHour ?? this.airportProfile.arrivalsPerHour ?? 10));
        this.maxSimultaneous = Math.max(1, Number(options.maxSimultaneous ?? this.airportProfile.maxSimultaneous ?? 18));
        this.initialParked = Math.max(0, Number(options.initialParked ?? 3));
        this.turnaroundTimeSec = Math.max(10, Number(options.turnaroundTimeSec ?? 120));
        this.arrivalFinalNm = Math.max(4, Math.min(12, Number(options.arrivalFinalNm ?? 6.5)));
        this.maxSpawnRetries = Math.max(1, Number(options.maxSpawnRetries ?? 12));
        this.trafficCategories = Array.isArray(options.trafficCategories) && options.trafficCategories.length > 0
            ? options.trafficCategories.filter((c) => CATEGORY_CONFIG[c])
            : [...(this.airportProfile.categories || Object.values(TRAFFIC_CATEGORY))];
        this.random = typeof options.random === 'function' ? options.random : Math.random;

        this._departureAccumSec = 0;
        this._arrivalAccumSec = 0;
        this._callsignSeq = 1;
        this._initialized = false;
        this._simElapsedSec = 0;
    }

    configureForAirport(icao) {
        this.airportIcao = String(icao || '').trim().toUpperCase();
        this.airportProfile = this.customProfileOverride || getAirportTrafficProfile(this.airportIcao);
        this.trafficCategories = [...(this.airportProfile.categories || Object.values(TRAFFIC_CATEGORY))];
        this.departuresPerHour = this.airportProfile.departuresPerHour ?? this.departuresPerHour;
        this.arrivalsPerHour = this.airportProfile.arrivalsPerHour ?? this.arrivalsPerHour;
        this.maxSimultaneous = this.airportProfile.maxSimultaneous ?? this.maxSimultaneous;
    }

    setProfileOverride(profile) {
        this.customProfileOverride = profile ? { ...profile, provenance: 'USER_OVERRIDE' } : null;
        if (this.customProfileOverride) {
            this.airportProfile = this.customProfileOverride;
            if (Array.isArray(profile.categories) && profile.categories.length > 0) {
                this.setTrafficCategories(profile.categories);
            }
            if (profile.departuresPerHour != null) this.departuresPerHour = profile.departuresPerHour;
            if (profile.arrivalsPerHour != null) this.arrivalsPerHour = profile.arrivalsPerHour;
            if (profile.maxSimultaneous != null) this.maxSimultaneous = profile.maxSimultaneous;
        }
    }

    setScheduleMode(mode) {
        if (SCHEDULE_MODE[mode]) {
            this.scheduleMode = mode;
        }
        return this.scheduleMode;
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

    _pickWeightedCategory(eligibleCategories) {
        const weights = this.airportProfile && this.airportProfile.categoryWeights;
        if (!weights) return this._pickFrom(eligibleCategories);
        let total = 0;
        eligibleCategories.forEach((c) => {
            total += Number(weights[c] || 0);
        });
        if (total <= 0) return this._pickFrom(eligibleCategories);
        let roll = this.random() * total;
        for (let i = 0; i < eligibleCategories.length; i += 1) {
            const cat = eligibleCategories[i];
            roll -= Number(weights[cat] || 0);
            if (roll <= 0) return cat;
        }
        return eligibleCategories[eligibleCategories.length - 1];
    }

    _generateCallsign(config, existingCallsigns) {
        if (config.callsignStyle === 'REGISTRATION') {
            const prefixes = (this.airportProfile && this.airportProfile.registrationPrefixes) || null;
            const pool = prefixes
                ? config.registrations.filter((r) => prefixes.some((p) => r.startsWith(p)))
                : config.registrations;
            const regPool = pool.length > 0 ? pool : config.registrations;
            for (let i = 0; i < regPool.length; i += 1) {
                const candidate = this._pickFrom(regPool);
                if (!existingCallsigns.has(candidate)) {
                    return { callsign: candidate, airlineCode: null };
                }
            }
            const prefix = (prefixes && prefixes[0]) || 'VH-';
            while (true) {
                const candidate = prefix.endsWith('-')
                    ? `${prefix}G${String(this._callsignSeq).padStart(2, '0')}`
                    : `${prefix}${String(this._callsignSeq).padStart(3, '0')}G`;
                this._callsignSeq += 1;
                if (!existingCallsigns.has(candidate)) {
                    return { callsign: candidate, airlineCode: null };
                }
            }
        }

        const profileAirlines = (this.airportProfile && this.airportProfile.airlines) || null;
        const matchedAirlines = profileAirlines
            ? config.airlines.filter((a) => profileAirlines.includes(a))
            : config.airlines;
        const airlinePool = matchedAirlines.length > 0 ? matchedAirlines : config.airlines;

        for (let i = 0; i < 20; i += 1) {
            const airline = this._pickFrom(airlinePool);
            const num = 100 + Math.floor(this.random() * 899);
            const candidate = `${airline}${num}`;
            if (!existingCallsigns.has(candidate)) {
                return { callsign: candidate, airlineCode: airline };
            }
        }
        const airline = airlinePool[0] || 'QFA';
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
        const icao = String(airportIcao || this.airportIcao || 'YMML').trim().toUpperCase();
        if (icao !== this.airportIcao && !this.customProfileOverride) {
            this.airportIcao = icao;
            this.airportProfile = getAirportTrafficProfile(icao);
        }

        const eligibleCategories = (category ? [category] : this.trafficCategories).filter((cat) => {
            const cfg = CATEGORY_CONFIG[cat];
            if (!cfg) return false;
            const overrideTypes = this.airportProfile && this.airportProfile.typesOverride && this.airportProfile.typesOverride[cat];
            const types = overrideTypes || cfg.types;
            return types.some((t) => getAircraftPerformance(t).minRunwayLengthM <= maxRunwayMeters);
        });

        if (!eligibleCategories.length) return null;
        const chosenCategory = this._pickWeightedCategory(eligibleCategories);
        const cfg = CATEGORY_CONFIG[chosenCategory];
        const overrideTypes = this.airportProfile && this.airportProfile.typesOverride && this.airportProfile.typesOverride[chosenCategory];
        const typePool = overrideTypes || cfg.types;
        const eligibleTypes = typePool.filter((t) => getAircraftPerformance(t).minRunwayLengthM <= maxRunwayMeters);
        if (!eligibleTypes.length) return null;

        const aircraftType = this._pickFrom(eligibleTypes);
        const characteristics = getAircraftPerformance(aircraftType);
        const { callsign, airlineCode } = this._generateCallsign(cfg, existingCallsigns);
        const destPool = DESTINATION_POOL.filter((d) => d !== icao);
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
        if (session && session.departureIcao && session.departureIcao !== this.airportIcao && !this.customProfileOverride) {
            this.configureForAirport(session.departureIcao);
        }
        if (!this.departuresEnabled) return;

        for (let i = 0; i < this.initialParked; i += 1) {
            if (session.getAircraft().length >= this.maxSimultaneous) break;
            this.spawnDeparture(session);
        }
    }

    _effectiveRates() {
        let depRate = this.departuresPerHour;
        let arrRate = this.arrivalsPerHour;

        if (this.scheduleMode === SCHEDULE_MODE.ARRIVAL_HEAVY) {
            arrRate *= 1.5;
            depRate *= 0.5;
        } else if (this.scheduleMode === SCHEDULE_MODE.DEPARTURE_HEAVY) {
            depRate *= 1.5;
            arrRate *= 0.5;
        } else if (this.scheduleMode === SCHEDULE_MODE.PEAK_HOUR) {
            depRate *= 1.6;
            arrRate *= 1.6;
        } else if (this.scheduleMode === SCHEDULE_MODE.SCHEDULED) {
            // Wave modulation over 15-minute (900s) blocks
            const wave = Math.sin((this._simElapsedSec / 900) * Math.PI * 2);
            depRate *= wave >= 0 ? 1.3 : 0.7;
            arrRate *= wave < 0 ? 1.3 : 0.7;
        }

        return { depRate, arrRate };
    }

    _stepTurnarounds(session, dtSec) {
        if (!this.turnaroundEnabled || !session.parkingManager) return;
        const runways = session.runwayManager ? session.runwayManager.getActiveDirections() : [];
        if (!runways.length) return;

        const existingCallsigns = new Set(session.getAircraft().map((a) => a.callsign));

        session.getAircraft().forEach((ac) => {
            if (ac.operationalPhase !== OPERATIONAL_PHASE.ARRIVAL ||
                ac.groundOperationalState !== S.ARRIVAL_COMPLETE ||
                !ac.occupiedStandId ||
                ac.turnaroundDone) {
                return;
            }
            if (ac.turnaroundRemainingSec == null) {
                ac.turnaroundRemainingSec = this.turnaroundTimeSec;
                return;
            }
            ac.turnaroundRemainingSec = Math.max(0, ac.turnaroundRemainingSec - dtSec);
            if (ac.turnaroundRemainingSec > 0) return;

            const stand = session.parkingManager.stands.get(ac.occupiedStandId);
            if (!stand) return;

            // Convert parked arrival into a departure while preserving stand occupancy
            ac.turnaroundDone = true;
            ac.operationalPhase = OPERATIONAL_PHASE.DEPARTURE;
            ac.assignedRunway = this._pickFrom(runways);
            ac.assignedRoute = null;
            ac.routeWaypointIndex = 0;
            ac.landingCleared = false;
            ac.takeoffCleared = false;
            ac.lineupCleared = false;
            ac.requestedExitTaxiway = null;
            ac.reportedUnableVacate = false;
            ac.departureProcedure = stand.departureProcedure || 'STARTUP_ONLY';
            ac.groundOperationalState = ac.departureProcedure === 'PUSH_AND_START'
                ? S.REQUESTING_PUSHSTART
                : S.REQUESTING_STARTUP;

            if (ac.airlineCode) {
                const nextNum = 100 + Math.floor(this.random() * 899);
                const nextCs = `${ac.airlineCode}${nextNum}`;
                if (!existingCallsigns.has(nextCs)) {
                    existingCallsigns.delete(ac.callsign);
                    ac.callsign = nextCs;
                    existingCallsigns.add(nextCs);
                    stand.occupiedBy = nextCs;
                    if (stand.occupantDimensions) stand.occupantDimensions.callsign = nextCs;
                }
            }

            if (typeof session._onAircraftEvent === 'function') {
                session._onAircraftEvent(
                    ac.departureProcedure === 'PUSH_AND_START' ? 'REQUEST_PUSHSTART' : 'REQUEST_STARTUP',
                    ac
                );
            }
        });
    }

    step(session, dtSec) {
        if (this.mode === 'SANDBOX') return;
        if (!this._initialized) this.initialize(session);
        this._simElapsedSec += dtSec;

        this._stepTurnarounds(session, dtSec);

        const activeCount = session.getAircraft().filter(
            (ac) => ac.groundOperationalState !== S.DEPARTURE_COMPLETE &&
                ac.groundOperationalState !== S.ARRIVAL_COMPLETE
        ).length;

        if (activeCount >= this.maxSimultaneous) return;

        const { depRate, arrRate } = this._effectiveRates();

        if (this.departuresEnabled && depRate > 0) {
            this._departureAccumSec += dtSec;
            const interval = 3600 / depRate;
            if (this._departureAccumSec >= interval) {
                this._departureAccumSec -= interval;
                this.spawnDeparture(session);
            }
        }

        if (this.arrivalsEnabled && arrRate > 0) {
            this._arrivalAccumSec += dtSec;
            const interval = 3600 / arrRate;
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
                preferredTerminalGroup: profile.trafficCategory === TRAFFIC_CATEGORY.HEAVY ? 'INTERNATIONAL' : profile.operationCategory,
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
        const runways = session.runwayManager
            ? (session.runwayManager.getActiveArrivalDirections().length > 0
                ? session.runwayManager.getActiveArrivalDirections()
                : session.runwayManager.getActiveDirections())
            : [];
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
                    preferredTerminalGroup: profile.trafficCategory === TRAFFIC_CATEGORY.HEAVY ? 'INTERNATIONAL' : profile.operationCategory,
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
