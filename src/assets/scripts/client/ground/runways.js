import { bearingBetween, runwayHeadingFromBearing, toRelativePosition } from './geo';

const MAX_RUNWAY_OPTIONS = 8;

/**
 * Group the reciprocal ends of each physical runway from bundled airport JSON.
 * Ground Mode never activates both ends of the same physical runway at once.
 *
 * @function detectRunwayDirections
 * @param {object} airportData
 * @returns {Array<object>}
 */
export function detectRunwayDirections(airportData) {
    // Check if it's a GroundAirportModel
    const isModel = airportData && typeof airportData.getSummary === 'function';
    const runways = isModel ?
        (airportData.runways || []) :
        (airportData && Array.isArray(airportData.runways) ? airportData.runways : []);
    
    const centre = isModel ? (airportData.dataset && airportData.dataset.center) : (airportData && airportData.position) || [];
    const magneticNorth = isModel ? airportData.magneticNorth : (airportData && airportData.magnetic_north) || 0;

    return runways.slice(0, MAX_RUNWAY_OPTIONS).map((runway, index) => {
        let rawNames = [];
        let ends = [];

        if (isModel) {
            const props = runway.properties || {};
            const tags = runway.tags || {};
            const ref = props.ref || tags.ref || props.name || tags.name || '';
            rawNames = String(ref).split('/').map((n) => n.trim().toUpperCase()).filter(Boolean);
            
            const geom = runway.geometry || [];
            if (geom.length >= 2) {
                ends = [geom[0], geom[geom.length - 1]];
            }
        } else {
            rawNames = runway.name ? (Array.isArray(runway.name) ?
                runway.name.slice(0, 2).map((name) => String(name).toUpperCase()) :
                String(runway.name).split('/').slice(0, 2).map((name) => name.trim().toUpperCase())) : [];
            ends = Array.isArray(runway.end) ? runway.end.slice(0, 2) : [];
        }

        const names = rawNames;
        const nameSource = names.length ? 'airport-data' : 'derived-from-geometry';
        
        // If we don't have explicit ends but have geometry, derive them
        if (ends.length === 0 && runway.geometry && runway.geometry.length >= 2) {
            ends = [runway.geometry[0], runway.geometry[runway.geometry.length - 1]];
        }

        const directions = ends.map((end, endIndex) => {
            const otherEnd = ends[endIndex === 0 ? 1 : 0];
            const bearing = bearingBetween(end, otherEnd);
            const detectedHeading = runwayHeadingFromBearing(bearing);
            const name = names[endIndex] || detectedHeading;

            let position;
            if (isModel) {
                // If it's a model, 'end' is a lat/lon coordinate from the geometry
                // Use the corresponding point from localGeometry
                const localPoint = runway.localGeometry[endIndex === 0 ? 0 : runway.localGeometry.length - 1];
                position = [localPoint.x, localPoint.y];
            } else {
                position = toRelativePosition(end, centre, magneticNorth);
            }

            return {
                id: `${index}:${endIndex}`,
                name,
                nameSource: names[endIndex] ? 'airport-data' : 'derived-from-geometry',
                heading: detectedHeading,
                bearing,
                position
            };
        });

        return {
            id: `runway-${index}`,
            index,
            name: names.join('/') || `RWY${index + 1}`,
            nameSource,
            names,
            directions
        };
    }).filter((runway) => runway.directions.length > 0);
}

/**
 * Validate a set of selected direction IDs (`physicalRunwayIndex:endIndex`).
 *
 * @function validateRunwaySelection
 * @param {Array<object>} runwayGroups
 * @param {Array<string>} selectedIds
 * @returns {{valid: boolean, error: string|null, selections: Array<object>}}
 */
export function validateRunwaySelection(runwayGroups, selectedIds) {
    const groups = Array.isArray(runwayGroups) ? runwayGroups : [];
    const selected = Array.isArray(selectedIds) ? selectedIds : [];
    const seen = new Map();
    const selections = [];

    for (let i = 0; i < selected.length; i += 1) {
        const id = selected[i];
        const [groupIndex, directionIndex] = String(id).split(':').map(Number);
        const group = groups[groupIndex];
        if (!group || !group.directions[directionIndex]) {
            return { valid: false, error: `Unknown runway direction: ${id}`, selections: [] };
        }
        if (seen.has(groupIndex)) {
            return {
                valid: false,
                error: `${group.name} cannot use both opposing directions at once.`,
                selections: []
            };
        }
        seen.set(groupIndex, true);
        const direction = group.directions[directionIndex];
        selections.push({
            id,
            runway: group.name,
            direction: direction.name,
            directionNameSource: direction.nameSource,
            position: direction.position
        });
    }

    return { valid: true, error: null, selections };
}

/**
 * Pick one direction per physical runway, preferring the configured arrival and
 * departure runway names from airport JSON.
 *
 * @function defaultRunwaySelection
 * @param {Array<object>} runwayGroups
 * @param {object} airportData
 * @returns {Array<string>}
 */
export function defaultRunwaySelection(runwayGroups, airportData) {
    const preferred = [];
    if (airportData) {
        [airportData.departureRunway, airportData.arrivalRunway].forEach((name) => {
            if (name) preferred.push(String(name).toUpperCase());
        });
    }

    return runwayGroups.map((group) => {
        const preferredIndex = group.directions.findIndex((direction) => preferred.includes(direction.name));
        const directionIndex = preferredIndex >= 0 ? preferredIndex : 0;

        return group.directions[directionIndex].id;
    });
}
