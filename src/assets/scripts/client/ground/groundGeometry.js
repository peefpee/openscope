import { detectRunwayDirections } from './runways';
import { parseLatLon, toRelativePosition } from './geo';
import { GROUND_FEATURE_TYPE } from './constants/groundConstants';

/**
 * Experimental Ground Mode geometry is intentionally separate from the
 * approach scope's navigation data. Bundled airport JSON supplies runway
 * geometry; taxiway/apron/terminal detail is taken from OSM or from an
 * optional bundled `ground` object. Missing surface features are never
 * fabricated: only features present in a data source are rendered.
 */

function airportModelAttribution(airportModel) {
    return (airportModel && airportModel.attribution) ||
        (airportModel && airportModel.dataset && airportModel.dataset.attribution) ||
        '';
}

function resolveParkingHeading(properties, tags) {
    if (properties.headingTrue != null) return properties.headingTrue;
    if (properties.heading != null) return properties.heading;
    if (properties.direction != null) return properties.direction;
    if (tags.heading != null) return tags.heading;

    return tags.direction;
}

function normalisePoint(point, centre, magneticNorth) {
    if (!Array.isArray(point)) {
        return null;
    }
    if (point.length >= 2 && typeof point[0] === 'number' && typeof point[1] === 'number') {
        return [point[0], point[1]];
    }

    return toRelativePosition(point, centre, magneticNorth);
}

function normalisePoints(points, centre, magneticNorth) {
    if (!Array.isArray(points)) {
        return [];
    }

    return points.map((point) => normalisePoint(point, centre, magneticNorth)).filter(Boolean);
}

/**
 * Build a complete ground geometry model from airport JSON or GroundAirportModel.
 *
 * @function buildGroundGeometry
 * @param {object} airportData bundled airport definition or GroundAirportModel
 * @returns {object}
 */
export function buildGroundGeometry(airportData) {
    // If it's a GroundAirportModel, delegate to it
    if (airportData && typeof airportData.getSummary === 'function') {
        const provider = airportData.provider ||
            (airportData.dataset && (airportData.dataset.primarySource || airportData.dataset.source)) ||
            'unknown';
        const geometry = {
            icao: String(airportData.icao || '').toUpperCase(),
            source: provider,
            provider,
            attribution: airportModelAttribution(airportData),
            sceneryId: (airportData.dataset && airportData.dataset.gateway && airportData.dataset.gateway.sceneryId) ||
                (airportData.dataset && airportData.dataset.sourceRevision) ||
                null,
            centre: airportData.dataset.center,
            runways: detectRunwayDirections(airportData).map((runway) => ({
                id: runway.id,
                name: runway.name,
                names: runway.names,
                widthMeters: runway.widthMeters || null,
                lengthMeters: runway.lengthMeters || null,
                points: runway.directions.map((direction) => direction.position).filter(Boolean)
            })).filter((runway) => runway.points.length >= 2),
            taxiways: [],
            taxilanes: [],
            parkingBays: [],
            aprons: [],
            terminals: [],
            holdingPositions: []
        };
        // eslint-disable-next-line no-use-before-define
        return geometryFromGroundAirportModel(airportData, geometry);
    }

    const centre = (airportData && airportData.position) || [];
    const magneticNorth = (airportData && airportData.magnetic_north) || 0;
    const geometry = {
        icao: String((airportData && airportData.icao) || '').toUpperCase(),
        source: 'runways-only',
        centre: parseLatLon(centre),
        runways: [],
        taxiways: [],
        taxilanes: [],
        parkingBays: [],
        aprons: [],
        terminals: [],
        holdingPositions: []
    };

    detectRunwayDirections(airportData).forEach((runway) => {
        const points = runway.directions.map((direction) => direction.position).filter(Boolean);
        geometry.runways.push({
            id: runway.id,
            name: runway.name,
            names: runway.names,
            points
        });
    });

    const supplied = (airportData && airportData.ground) || {};

    if (Array.isArray(supplied.taxiways)) {
        geometry.taxiways = supplied.taxiways.map((item, index) => ({
            id: item.id || `taxiway-${index}`,
            name: item.name || '',
            points: normalisePoints(item.points || item.geometry, centre, magneticNorth)
        })).filter((item) => item.points.length > 1);
    }
    if (Array.isArray(supplied.taxilanes)) {
        geometry.taxilanes = supplied.taxilanes.map((item, index) => ({
            id: item.id || `taxilane-${index}`,
            name: item.name || '',
            points: normalisePoints(item.points || item.geometry, centre, magneticNorth)
        })).filter((item) => item.points.length > 1);
    }
    if (Array.isArray(supplied.aprons)) {
        geometry.aprons = supplied.aprons.map((item, index) => ({
            id: item.id || `apron-${index}`,
            name: item.name || '',
            points: normalisePoints(item.points || item.geometry, centre, magneticNorth)
        })).filter((item) => item.points.length > 2);
    }
    if (Array.isArray(supplied.terminals)) {
        geometry.terminals = supplied.terminals.map((item, index) => ({
            id: item.id || `terminal-${index}`,
            name: item.name || '',
            points: normalisePoints(item.points || item.geometry, centre, magneticNorth)
        })).filter((item) => item.points.length > 2);
    }
    if (Array.isArray(supplied.parkingBays)) {
        geometry.parkingBays = supplied.parkingBays.map((item, index) => {
            // A bay without a source identifier is not usable by commands and
            // must never be assigned a synthetic identifier.
            const name = item.name || item.ref || null;
            if (!name) return null;

            return {
                id: item.id || `bay-${index}`,
                name,
                heading: item.heading == null ? 0 : item.heading,
                position: normalisePoint(item.position || item.point, centre, magneticNorth)
            };
        }).filter((item) => item && item.position);
    }
    if (Array.isArray(supplied.holdingPositions)) {
        geometry.holdingPositions = supplied.holdingPositions.map((item, index) => {
            const name = item.name || item.ref || null;
            if (!name) return null;

            return {
                id: item.id || `hold-${index}`,
                name,
                position: normalisePoint(item.position || item.point, centre, magneticNorth),
                runway: item.runway || ''
            };
        }).filter((item) => item && item.position);
    }

    const hasSuppliedGround = geometry.taxiways.length > 0 ||
        geometry.taxilanes.length > 0 ||
        geometry.parkingBays.length > 0 ||
        geometry.aprons.length > 0 ||
        geometry.terminals.length > 0 ||
        geometry.holdingPositions.length > 0;
    if (hasSuppliedGround) {
        geometry.source = 'airport-data';
    }

    return geometry;
}

const FEATURE_GEOMETRY_KEYS = Object.freeze({
    [GROUND_FEATURE_TYPE.TAXIWAY]: 'taxiways',
    [GROUND_FEATURE_TYPE.TAXILANE]: 'taxilanes',
    [GROUND_FEATURE_TYPE.APRON]: 'aprons',
    [GROUND_FEATURE_TYPE.TERMINAL_BUILDING]: 'terminals',
    [GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION]: 'parkingBays',
    [GROUND_FEATURE_TYPE.HOLDING_POSITION]: 'holdingPositions'
});

function isFinitePoint(point) {
    return Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1]);
}

function featurePoints(feature) {
    return (feature.localGeometry || [])
        .map((point) => [point.x, point.y])
        .filter(isFinitePoint);
}

function featurePosition(feature, points) {
    const centre = feature.localCenter || (points[0] ? { x: points[0][0], y: points[0][1] } : null);

    return centre && Number.isFinite(centre.x) && Number.isFinite(centre.y) ? [centre.x, centre.y] : null;
}

/**
 * Read a human-facing name from a source feature only. OSM ids and generic
 * feature-class labels are not names and must not be displayed as identifiers.
 *
 * @function featureName
 * @param {object} feature
 * @returns {string|null}
 */
function featureName(feature) {
    const properties = feature.properties || {};

    return properties.ref || properties.name || feature.name || null;
}

/**
 * Overlay normalized OSM features from `GroundAirportModel` onto the renderer's
 * geometry shape. Bundled runway geometry is retained so runway identity stays
 * compatible with existing airport data; bundled surface features are replaced
 * only where OSM supplies a real feature of that class.
 *
 * @function geometryFromGroundAirportModel
 * @param {GroundAirportModel} airportModel
 * @param {object} fallbackGeometry
 * @returns {object}
 */
export function geometryFromGroundAirportModel(airportModel, fallbackGeometry) {
    if (!airportModel || !Array.isArray(airportModel.features)) {
        return fallbackGeometry;
    }

    const geometry = {
        ...fallbackGeometry,
        taxiways: [...(fallbackGeometry.taxiways || [])],
        taxilanes: [...(fallbackGeometry.taxilanes || [])],
        aprons: [...(fallbackGeometry.aprons || [])],
        terminals: [...(fallbackGeometry.terminals || [])],
        parkingBays: [...(fallbackGeometry.parkingBays || [])],
        holdingPositions: [...(fallbackGeometry.holdingPositions || [])]
    };
    const replacements = new Map();

    airportModel.features.forEach((feature, index) => {
        const key = FEATURE_GEOMETRY_KEYS[feature.type];
        if (!key) return;
        const properties = feature.properties || {};
        if (key === 'taxiways' && (properties.kind === 'taxiRouteNode' || properties.kind === 'vehicleRouteEdge')) {
            return;
        }
        const points = featurePoints(feature);
        const position = featurePosition(feature, points);
        if (!points.length && !position) return;
        const isParking = key === 'parkingBays';
        const isHolding = key === 'holdingPositions';
        if (!isParking && !isHolding && points.length < 2) return;

        const name = featureName(feature);
        // Parking positions require a source identifier;
        // unnamed stands are retained in the dataset but not exposed to commands.
        if (isParking && !name) return;

        const item = {
            id: feature.id || `${key}-${index}`
        };
        if (name) item.name = name;
        if (isParking) {
            if (!position) return;
            item.position = position;
            const tags = feature.tags || {};
            const heading = resolveParkingHeading(properties, tags);
            item.heading = Number.isFinite(Number(heading)) ? Number(heading) : 0;
            item.widthCode = properties.widthCode || null;
            item.aircraftTypes = Array.isArray(properties.aircraftTypes) ? properties.aircraftTypes : [];
        } else if (isHolding) {
            if (points.length >= 2) item.points = points;
            if (position) item.position = position;
            if (!item.points && !item.position) return;
            item.runway = properties.runway || '';
        } else {
            item.points = points;
            if (key === 'taxiways') {
                item.geometryKind = properties.geometryKind ||
                    (properties.kind === 'pavement' ? 'polygon' : 'centreline');
            }
        }
        if (!replacements.has(key)) replacements.set(key, []);
        replacements.get(key).push(item);
    });

    replacements.forEach((items, key) => {
        if (items.length) geometry[key] = items;
    });

    if (replacements.size) {
        const provider = airportModel.provider ||
            (airportModel.dataset && (airportModel.dataset.primarySource || airportModel.dataset.source)) ||
            'unknown';
        geometry.source = provider;
        geometry.provider = provider;
        geometry.attribution = airportModelAttribution(airportModel);
        geometry.sceneryId = (airportModel.dataset && airportModel.dataset.gateway && airportModel.dataset.gateway.sceneryId) ||
            (airportModel.dataset && airportModel.dataset.sourceRevision) ||
            null;
    }

    return geometry;
}

/**
 * Get the bounds of every point in a ground geometry model.
 *
 * @function groundGeometryBounds
 * @param {object} geometry
 * @returns {{minX: number, maxX: number, minY: number, maxY: number}}
 */
export function groundGeometryBounds(geometry) {
    const points = [];
    const addPoints = (values) => values.forEach((point) => {
        if (Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1])) {
            points.push(point);
        }
    });

    (geometry.runways || []).forEach((item) => addPoints(item.points));
    (geometry.taxiways || []).forEach((item) => addPoints(item.points));
    (geometry.taxilanes || []).forEach((item) => addPoints(item.points));
    (geometry.aprons || []).forEach((item) => addPoints(item.points));
    (geometry.terminals || []).forEach((item) => addPoints(item.points));
    (geometry.parkingBays || []).forEach((item) => addPoints([item.position]));
    (geometry.holdingPositions || []).forEach((item) => {
        if (item.points) addPoints(item.points);
        if (item.position) addPoints([item.position]);
    });

    if (!points.length) {
        return {
            minX: -1,
            maxX: 1,
            minY: -1,
            maxY: 1
        };
    }

    return points.reduce((bounds, [x, y]) => ({
        minX: Math.min(bounds.minX, x),
        maxX: Math.max(bounds.maxX, x),
        minY: Math.min(bounds.minY, y),
        maxY: Math.max(bounds.maxY, y)
    }), {
        minX: Infinity,
        maxX: -Infinity,
        minY: Infinity,
        maxY: -Infinity
    });
}
