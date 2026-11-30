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
    const runways = airportData && Array.isArray(airportData.runways) ? airportData.runways : [];
    const centre = (airportData && airportData.position) || [];
    const magneticNorth = (airportData && airportData.magnetic_north) || 0;

    return runways.slice(0, MAX_RUNWAY_OPTIONS).map((runway, index) => {
        const names = Array.isArray(runway.name) ?
            runway.name.slice(0, 2).map((name) => String(name).toUpperCase()) :
            String(runway.name || '').split('/').slice(0, 2).map((name) => name.trim().toUpperCase());
        const nameSource = names.join('/') ? 'airport-data' : 'derived-from-geometry';
        const ends = Array.isArray(runway.end) ? runway.end.slice(0, 2) : [];
        const directions = ends.map((end, endIndex) => {
            const otherEnd = ends[endIndex === 0 ? 1 : 0];
            const bearing = bearingBetween(end, otherEnd);
            const detectedHeading = runwayHeadingFromBearing(bearing);
            const name = names[endIndex] || detectedHeading;

            return {
                id: `${index}:${endIndex}`,
                name,
                // Derived identifiers are marked so the UI never presents them as
                // authoritative runway designators from the source data.
                nameSource: names[endIndex] ? 'airport-data' : 'derived-from-geometry',
                heading: detectedHeading,
                bearing,
                position: toRelativePosition(end, centre, magneticNorth)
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
