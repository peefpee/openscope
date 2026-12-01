import {
    bearingBetween,
    parseLatLon,
    runwayHeadingFromBearing,
    toRelativePosition
} from './geo';

const EARTH_RADIUS_M = 6371008.8;

function distanceMetersBetween(a, b) {
    const start = parseLatLon(a);
    const end = parseLatLon(b);
    if (!start || !end) return 0;
    const dLat = (end[0] - start[0]) * (Math.PI / 180);
    const dLon = (end[1] - start[1]) * (Math.PI / 180);
    const lat1 = start[0] * (Math.PI / 180);
    const lat2 = end[0] * (Math.PI / 180);
    const sinLat = Math.sin(dLat / 2);
    const sinLon = Math.sin(dLon / 2);
    const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;

    return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

function angularDifference(a, b) {
    const diff = Math.abs((a - b + 540) % 360 - 180);

    return diff;
}

function designatorHeadingDegrees(designator) {
    const match = String(designator || '').trim().match(/^(\d{1,2})[LCRW]?$/i);
    if (!match) return null;
    const num = Number(match[1]);
    if (!Number.isFinite(num) || num < 1 || num > 36) return null;

    return (num * 10) % 360;
}

/**
 * Match a pair of slash-separated designators (e.g. ['16', '34']) to the two
 * physical ends `[end0, end1]` by comparing each designator's numeric heading
 * with the bearing from `end0 -> end1` vs `end1 -> end0`.
 */
function alignNamesToEnds(names, end0, end1) {
    if (names.length !== 2) return names;
    const h0 = designatorHeadingDegrees(names[0]);
    const h1 = designatorHeadingDegrees(names[1]);
    const bearing01 = bearingBetween(end0, end1);
    const bearing10 = bearingBetween(end1, end0);
    if (h0 == null || h1 == null || bearing01 == null || bearing10 == null) {
        return names;
    }

    const directScore = angularDifference(h0, bearing01) + angularDifference(h1, bearing10);
    const swappedScore = angularDifference(h1, bearing01) + angularDifference(h0, bearing10);

    return swappedScore < directScore ? [names[1], names[0]] : names;
}

/**
 * Group the reciprocal ends of each physical runway from a canonical
 * `GroundAirportModel` (or legacy airport JSON).
 * Ground Mode never activates both ends of the same physical runway at once.
 *
 * @function detectRunwayDirections
 * @param {object} airportData
 * @returns {Array<object>}
 */
export function detectRunwayDirections(airportData) {
    const isModel = Boolean(airportData && Array.isArray(airportData.runways) && airportData.dataset);
    const runways = (airportData && Array.isArray(airportData.runways)) ? airportData.runways : [];
    const centre = isModel ?
        (airportData.dataset && airportData.dataset.center) :
        (airportData && (airportData.center || airportData.position)) || null;
    const magneticNorth = isModel ?
        (Number(airportData.magneticNorth) || 0) :
        (Number(airportData && airportData.magnetic_north) || 0);
    const magneticNorthKnown = isModel ?
        Boolean(airportData.magneticNorthKnown) :
        Number.isFinite(airportData && airportData.magnetic_north);

    return runways.map((runway, index) => {
        const props = (runway && runway.properties) || {};
        const tags = (runway && runway.tags) || {};
        if (props.kind === 'helipad') return null;

        let ends = [];
        let names = [];
        let explicitEndRecords = null;
        const provenance = props.provenance || (isModel ? airportData.provider : 'airport-data') || 'unknown';

        if (Array.isArray(props.ends) && props.ends.length === 2) {
            explicitEndRecords = props.ends;
            ends = props.ends.map((e) => parseLatLon(e.coordinate)).filter(Boolean);
            names = props.ends.map((e) => (e.identifier ? String(e.identifier).trim().toUpperCase() : ''));
        } else {
            const geom = Array.isArray(runway.geometry) ? runway.geometry : [];
            if (geom.length >= 2) {
                const start = parseLatLon(geom[0]);
                const end = parseLatLon(geom[geom.length - 1]);
                if (start && end) ends = [start, end];
            } else if (Array.isArray(runway.end) && runway.end.length >= 2) {
                const start = parseLatLon(runway.end[0]);
                const end = parseLatLon(runway.end[1]);
                if (start && end) ends = [start, end];
            }

            if (ends.length === 2) {
                const ref = props.ref || tags.ref || props.name || tags.name || runway.name || '';
                const rawNames = Array.isArray(ref) ?
                    ref.slice(0, 2).map((n) => String(n).trim().toUpperCase()).filter(Boolean) :
                    String(ref)
                        .split('/')
                        .slice(0, 2)
                        .map((n) => n.trim().toUpperCase())
                        .filter(Boolean);
                names = alignNamesToEnds(rawNames, ends[0], ends[1]);
            }
        }

        if (ends.length !== 2) return null;
        const lengthMeters = distanceMetersBetween(ends[0], ends[1]);
        if (lengthMeters < 10) return null;

        let widthMeters = null;
        if (Number.isFinite(Number(props.widthMeters))) {
            widthMeters = Number(props.widthMeters);
        } else if (Number.isFinite(Number(props.width))) {
            widthMeters = Number(props.width);
        }

        const directions = ends.map((endCoord, endIndex) => {
            const otherCoord = ends[endIndex === 0 ? 1 : 0];
            const bearing = bearingBetween(endCoord, otherCoord);
            if (!Number.isFinite(bearing)) return null;

            const magneticBearing = magneticNorthKnown ? ((bearing - magneticNorth + 360) % 360) : null;
            const headingSource = magneticBearing != null ? magneticBearing : bearing;
            const detectedHeading = runwayHeadingFromBearing(headingSource);
            const explicitName = names[endIndex] || null;
            const name = explicitName || detectedHeading;
            const reciprocalName = names[endIndex === 0 ? 1 : 0] || runwayHeadingFromBearing((headingSource + 180) % 360);

            let position = null;
            if (isModel && Array.isArray(runway.localGeometry) && runway.localGeometry.length >= 2) {
                const localPoint = runway.localGeometry[endIndex === 0 ? 0 : runway.localGeometry.length - 1];
                if (localPoint && Number.isFinite(localPoint.x) && Number.isFinite(localPoint.y)) {
                    position = [localPoint.x, localPoint.y];
                }
            }
            if (!position && centre) {
                position = toRelativePosition(endCoord, centre, magneticNorth);
            }
            if (!position || !Number.isFinite(position[0]) || !Number.isFinite(position[1])) {
                return null;
            }

            const endRecord = explicitEndRecords ? explicitEndRecords[endIndex] : null;

            let nameSource = 'derived-from-geometry';
            if (explicitName) {
                nameSource = props.rowCode ? 'apt-dat' : 'airport-data';
            }

            return {
                id: `${index}:${endIndex}`,
                name,
                sourceDesignator: explicitName,
                reciprocalIdentifier: reciprocalName,
                nameSource,
                heading: detectedHeading,
                bearing: Math.round(bearing * 10) / 10,
                magneticHeading: magneticBearing != null ? Math.round(magneticBearing * 10) / 10 : null,
                threshold: endCoord,
                position,
                displacedThresholdMeters: endRecord ? (endRecord.displacedThresholdMeters || 0) : 0,
                lengthMeters: Math.round(lengthMeters),
                widthMeters,
                provenance
            };
        }).filter(Boolean);

        if (directions.length !== 2) return null;

        return {
            id: `runway-${index}`,
            index,
            name: directions.map((d) => d.name).join('/'),
            nameSource: directions.every((d) => d.nameSource !== 'derived-from-geometry') ?
                directions[0].nameSource :
                'derived-from-geometry',
            names: directions.map((d) => d.name),
            lengthMeters: Math.round(lengthMeters),
            widthMeters,
            provenance,
            directions
        };
    }).filter(Boolean);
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
            reciprocalIdentifier: direction.reciprocalIdentifier,
            threshold: direction.threshold,
            position: direction.position,
            bearing: direction.bearing,
            widthMeters: direction.widthMeters,
            lengthMeters: direction.lengthMeters
        });
    }

    return { valid: true, error: null, selections };
}

/**
 * Pick one direction per physical runway, preferring the configured arrival and
 * departure runway names when provided.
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
