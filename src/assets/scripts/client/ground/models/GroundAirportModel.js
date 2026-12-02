import StaticPositionModel from '../../base/StaticPositionModel';
import { toRelativePosition } from '../geo';
import { GROUND_FEATURE_TYPE } from '../constants/groundConstants';

const FEATURE_GROUPS = Object.freeze({
    [GROUND_FEATURE_TYPE.AERODROME_BOUNDARY]: 'aerodromeBoundaries',
    [GROUND_FEATURE_TYPE.RUNWAY]: 'runways',
    [GROUND_FEATURE_TYPE.TAXIWAY]: 'taxiways',
    [GROUND_FEATURE_TYPE.TAXILANE]: 'taxilanes',
    [GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION]: 'aircraftParkingPositions',
    [GROUND_FEATURE_TYPE.APRON]: 'aprons',
    [GROUND_FEATURE_TYPE.PASSENGER_GATE]: 'passengerGates',
    [GROUND_FEATURE_TYPE.HOLDING_POSITION]: 'holdingPositions',
    [GROUND_FEATURE_TYPE.TERMINAL_BUILDING]: 'terminalBuildings'
});

/**
 * A ground dataset enriched with simulator-compatible local positions.
 *
 * Local coordinates follow the existing `StaticPositionModel` convention:
 * `x` is kilometres east and `y` is kilometres north, both rotated to magnetic
 * north when a declination is supplied. No new coordinate convention is
 * introduced, so this model can be consumed by Ground Mode without touching
 * approach simulation.
 */
export default class GroundAirportModel {
    constructor(dataset, options = {}) {
        if (!dataset || !Array.isArray(dataset.features)) {
            throw new TypeError('GroundAirportModel requires a normalized ground dataset');
        }

        this.dataset = dataset;
        this.icao = dataset.icao || null;
        this.name = dataset.name || null;
        this.attribution = dataset.attribution || '';
        this.provider = dataset.provider || null;

        let magneticNorth = 0;
        if (Number.isFinite(options.magneticNorth)) {
            ({ magneticNorth } = options);
        } else if (Number.isFinite(dataset.magneticNorth)) {
            ({ magneticNorth } = dataset);
        }
        this.magneticNorth = magneticNorth;
        this.magneticNorthKnown = Number.isFinite(options.magneticNorth) || Number.isFinite(dataset.magneticNorth);

        this.referencePosition = options.referencePosition || new StaticPositionModel(dataset.center, null, magneticNorth);
        this.features = dataset.features.map((feature) => this._buildFeature(feature));

        Object.keys(FEATURE_GROUPS).forEach((type) => {
            this[FEATURE_GROUPS[type]] = this.features.filter((feature) => feature.type === type);
        });

        this._disambiguateParkingNames();
    }

    _disambiguateParkingNames() {
        const groups = new Map();
        this.aircraftParkingPositions.forEach((feature) => {
            const props = feature.properties || {};
            const key = String(props.ref || props.name || feature.name || '').trim().toUpperCase();
            if (!key) return;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(feature);
        });

        groups.forEach((list) => {
            if (list.length <= 1) return;
            list.forEach((feature, idx) => {
                const props = feature.properties || {};
                const base = String(props.ref || props.name || feature.name || '').trim();
                const uniqueName = `${base} ${idx + 1}`;
                if (!props.originalName) props.originalName = props.name || base;
                props.ref = uniqueName;
                props.name = uniqueName;
                if (feature.name) feature.name = uniqueName;
            });
        });
    }

    _formatParkingName(feature, rawCenter) {
        const props = feature.properties || {};
        const raw = props.ref || props.name || feature.name || null;
        if (!raw) return null;

        let name = String(raw).trim();
        const isHelo = feature.type === GROUND_FEATURE_TYPE.HELIPAD ||
            (Array.isArray(props.aircraftTypes) && props.aircraftTypes.length === 1 && props.aircraftTypes[0] === 'helos') ||
            /^(?:helipad|heli|pad)\b/i.test(name);

        if (isHelo) {
            name = name.replace(/^(?:helipad|heli|pad)\s*/i, '').trim() || name;
            if (!/^H/i.test(name)) {
                name = `H${name}`;
            }

            return name;
        }

        const stripped = name
            .replace(/^(?:terminal|regional|gate|stand|bay|ramp|parking|general\s+aviation|general\s+av|general)\s+/i, '')
            .trim();
        if (stripped) {
            name = stripped;
        }

        if (this.icao === 'YSSY' && /^\d+[A-Z]?$/i.test(name) &&
            Array.isArray(rawCenter) && Number.isFinite(Number(rawCenter[1]))) {
            const prefix = Number(rawCenter[1]) < 151.1740 ? 'I' : 'D';

            return `${prefix}${name.toUpperCase()}`;
        }

        return name;
    }

    /**
     * @private
     * Build a single feature with position model and local coordinates.
     * @param {object} feature
     * @returns {object}
     */
    _buildFeature(feature) {
        const rawCenter = feature.center || (Array.isArray(feature.geometry) && feature.geometry[0]) || [feature.lat, feature.lon];
        const positionModel = new StaticPositionModel(rawCenter, this.referencePosition, this.magneticNorth);
        const relCenter = toRelativePosition(rawCenter, this.dataset.center, this.magneticNorth) || [positionModel.x, positionModel.y];
        const localGeometry = (feature.geometry || [[feature.lat, feature.lon]]).map((coordinates) => {
            const rel = toRelativePosition(coordinates, this.dataset.center, this.magneticNorth);
            if (rel) return { x: rel[0], y: rel[1] };
            const point = new StaticPositionModel(coordinates, this.referencePosition, this.magneticNorth);

            return { x: point.x, y: point.y };
        });

        let updatedFeature = feature;
        if (feature.type === GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION) {
            const formattedName = this._formatParkingName(feature, rawCenter);
            const props = feature.properties || {};
            if (formattedName && formattedName !== (props.ref || props.name || feature.name)) {
                updatedFeature = {
                    ...feature,
                    properties: {
                        ...props,
                        sourceName: props.name || props.ref || feature.name || null,
                        ref: formattedName,
                        name: formattedName
                    }
                };
            }
        }

        return {
            ...updatedFeature,
            positionModel,
            localCenter: { x: relCenter[0], y: relCenter[1] },
            localGeometry
        };
    }

    /**
     * Features of a single normalized type.
     * @param {string} type one of GROUND_FEATURE_TYPE
     * @returns {Array<object>}
     */
    getFeaturesByType(type) {
        return this.features.filter((feature) => feature.type === type);
    }

    /**
     * Summary useful for debugging and UI notices.
     * @returns {object}
     */
    getSummary() {
        return {
            icao: this.icao,
            name: this.name,
            provider: this.provider,
            attribution: this.attribution,
            fetchedAt: this.dataset.fetchedAt || null,
            counts: this.features.reduce((acc, feature) => {
                acc[feature.type] = (acc[feature.type] || 0) + 1;

                return acc;
            }, {})
        };
    }
}
