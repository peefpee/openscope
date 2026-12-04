import { toRelativePosition } from '../geo';
import { detectRunwayDirections } from '../runways';
import {
    angleDiffDegrees,
    distanceKm,
    headingDegrees,
    isAircraftSizeCompatible,
    pointToSegmentDistanceKm,
    segmentsIntersect
} from './GroundAircraftPerformance';

const OSM_SNAP_TOLERANCE_KM = 0.008;
const STAND_MAX_CONNECT_KM = 0.35;
const RUNWAY_ENTRY_PROXIMITY_KM = 0.055;

function edgeLengthKm(a, b) {
    return distanceKm(a, b);
}

function buildTerminalSegments(airportModel) {
    const segments = [];
    (airportModel.terminalBuildings || []).forEach((terminal) => {
        const pts = terminal.localGeometry || [];
        for (let i = 0; i < pts.length - 1; i += 1) {
            segments.push([pts[i], pts[i + 1]]);
        }
        if (pts.length > 2) {
            segments.push([pts[pts.length - 1], pts[0]]);
        }
    });

    return segments;
}

function crossesAnySegment(a, b, segments) {
    return segments.some(([s1, s2]) => segmentsIntersect(a, b, s1, s2));
}

function buildRunwayCorridors(airportModel) {
    const groups = detectRunwayDirections(airportModel);

    return groups.map((group, idx) => {
        const d0 = group.directions[0];
        const d1 = group.directions[1];
        const p0 = { x: d0.position[0], y: d0.position[1] };
        const p1 = { x: d1.position[0], y: d1.position[1] };
        const widthKm = Number.isFinite(group.widthMeters) ? group.widthMeters / 1000 : 0.045;
        const protectionHalfWidthKm = Math.max(0.055, widthKm * 0.5 + 0.03);
        const lengthKm = distanceKm(p0, p1);

        return {
            index: idx,
            id: group.id,
            name: group.name,
            names: group.names,
            directions: group.directions,
            p0,
            p1,
            widthKm,
            protectionHalfWidthKm,
            lengthKm,
            lengthMeters: Math.round(lengthKm * 1000)
        };
    });
}

function isPointInRunwayCorridor(pt, corridor, extraKm = 0) {
    const { distance, t } = pointToSegmentDistanceKm(pt, corridor.p0, corridor.p1);

    return t >= -0.02 && t <= 1.02 && distance <= corridor.protectionHalfWidthKm + extraKm;
}

export default class GroundRoutingGraph {
    constructor(airportModel) {
        if (!airportModel || !airportModel.dataset) {
            throw new TypeError('GroundRoutingGraph requires a GroundAirportModel');
        }
        this.airportModel = airportModel;
        this.nodes = new Map();
        this.edges = new Map();
        this.adjacency = new Map();
        this.standConnections = new Map();
        this.runways = buildRunwayCorridors(airportModel);
        this.terminalSegments = buildTerminalSegments(airportModel);
        this.source = 'none';
        this.warnings = [];

        this._build();
    }

    _addNode(node) {
        if (!node || node.id == null || !Number.isFinite(node.x) || !Number.isFinite(node.y)) return null;
        const id = String(node.id);
        if (!this.nodes.has(id)) {
            this.nodes.set(id, {
                id,
                x: node.x,
                y: node.y,
                usage: node.usage || null,
                name: node.name || null,
                isRunwayNode: Boolean(node.isRunwayNode),
                runwayIndexes: new Set(node.runwayIndexes || []),
                isHoldingPoint: Boolean(node.isHoldingPoint),
                holdingPointName: node.holdingPointName || null,
                holdingPointRunways: new Set(node.holdingPointRunways || []),
                holdingPointDerived: Boolean(node.holdingPointDerived),
                derived: Boolean(node.derived)
            });
            this.adjacency.set(id, []);
        }

        return this.nodes.get(id);
    }

    _addEdge(edge) {
        const fromId = String(edge.fromNodeId);
        const toId = String(edge.toNodeId);
        const from = this.nodes.get(fromId);
        const to = this.nodes.get(toId);
        if (!from || !to || fromId === toId) return null;

        const lengthKm = edge.lengthKm != null ? edge.lengthKm : edgeLengthKm(from, to);
        if (!Number.isFinite(lengthKm) || lengthKm < 1e-6) return null;

        const id = String(edge.id);
        const record = {
            id,
            fromNodeId: fromId,
            toNodeId: toId,
            lengthKm,
            direction: edge.direction || 'twoway',
            taxiwayId: edge.taxiwayId ? String(edge.taxiwayId).toUpperCase() : null,
            widthCode: edge.widthCode ? String(edge.widthCode).toUpperCase() : null,
            restriction: edge.restriction || null,
            activeZones: Array.isArray(edge.activeZones) ? edge.activeZones : [],
            isRunwayEdge: Boolean(edge.isRunwayEdge),
            runwayIndex: edge.runwayIndex != null ? edge.runwayIndex : null,
            crossingRunways: Array.isArray(edge.crossingRunways) ? edge.crossingRunways : [],
            isAccessEdge: Boolean(edge.isAccessEdge),
            derived: Boolean(edge.derived),
            provenance: edge.provenance || (edge.derived ? 'derived' : 'source')
        };

        this.edges.set(id, record);
        this.adjacency.get(fromId).push({ edgeId: id, toNodeId: toId });
        if (record.direction !== 'oneway') {
            this.adjacency.get(toId).push({ edgeId: id, toNodeId: fromId });
        }

        return record;
    }

    _build() {
        const { dataset, magneticNorth } = this.airportModel;
        const graph = dataset.routingGraph;

        if (graph && Array.isArray(graph.nodes) && graph.nodes.length > 0 &&
            Array.isArray(graph.edges) && graph.edges.length > 0) {
            this._buildFromAptDatGraph(graph, dataset.center, magneticNorth);
            this.source = 'apt-dat';
        } else {
            this._buildFromOsmCentrelines();
            this.source = this.edges.size > 0 ? 'osm' : 'none';
        }

        this._annotateRunwayTopology();
        this._annotateHoldingPoints();
        this._connectStands();
        this.operationalReport = this._buildOperationalReport();
    }

    _buildFromAptDatGraph(graph, center, magneticNorth) {
        graph.nodes.forEach((node) => {
            const rel = toRelativePosition(node.coordinate, center, magneticNorth);
            if (!rel) return;
            this._addNode({
                id: `n:${node.id}`,
                x: rel[0],
                y: rel[1],
                usage: node.usage || null,
                name: node.name || null,
                isRunwayNode: node.usage === 'runway'
            });
        });

        graph.edges.forEach((edge, idx) => {
            if (edge.resolved === false) return;
            const isRunwayEdge = edge.restriction === 'runway' ||
                (edge.activeZones && edge.activeZones.some((z) => z.classification === 'runway'));
            this._addEdge({
                id: edge.id || `e:${idx}`,
                fromNodeId: `n:${edge.fromNodeId}`,
                toNodeId: `n:${edge.toNodeId}`,
                direction: edge.direction === 'oneway' ? 'oneway' : 'twoway',
                taxiwayId: edge.taxiwayId || null,
                widthCode: edge.widthCode || null,
                restriction: edge.restriction || null,
                activeZones: edge.activeZones || [],
                isRunwayEdge,
                derived: false,
                provenance: 'apt-dat:1202'
            });
        });
    }

    _buildFromOsmCentrelines() {
        const lines = [
            ...(this.airportModel.taxiways || []),
            ...(this.airportModel.taxilanes || [])
        ].filter((f) => {
            const kind = f.properties && f.properties.geometryKind;
            return kind !== 'polygon' && Array.isArray(f.localGeometry) && f.localGeometry.length >= 2;
        });

        if (!lines.length) return;

        let nextNodeSeq = 1;
        let nextEdgeSeq = 1;
        const spatialNodes = [];

        const getOrCreateNode = (pt) => {
            for (let i = 0; i < spatialNodes.length; i += 1) {
                if (distanceKm(pt, spatialNodes[i]) <= OSM_SNAP_TOLERANCE_KM) {
                    return spatialNodes[i];
                }
            }
            const created = this._addNode({
                id: `osm:${nextNodeSeq}`,
                x: pt.x,
                y: pt.y,
                derived: false
            });
            nextNodeSeq += 1;
            spatialNodes.push(created);

            return created;
        };

        lines.forEach((feature) => {
            const props = feature.properties || {};
            const tags = feature.tags || {};
            const taxiwayId = props.ref || tags.ref || props.name || tags.name || null;
            const pts = feature.localGeometry;
            for (let i = 0; i < pts.length - 1; i += 1) {
                const a = getOrCreateNode(pts[i]);
                const b = getOrCreateNode(pts[i + 1]);
                if (a && b && a.id !== b.id) {
                    this._addEdge({
                        id: `osme:${nextEdgeSeq}`,
                        fromNodeId: a.id,
                        toNodeId: b.id,
                        direction: tags.oneway === 'yes' ? 'oneway' : 'twoway',
                        taxiwayId,
                        derived: false,
                        provenance: props.provenance || 'osm'
                    });
                    nextEdgeSeq += 1;
                }
            }
        });
    }

    _annotateRunwayTopology() {
        this.nodes.forEach((node) => {
            this.runways.forEach((corridor) => {
                if (isPointInRunwayCorridor(node, corridor)) {
                    node.runwayIndexes.add(corridor.index);
                    if (node.usage === 'runway') {
                        node.isRunwayNode = true;
                    }
                }
            });
        });

        this.edges.forEach((edge) => {
            const from = this.nodes.get(edge.fromNodeId);
            const to = this.nodes.get(edge.toNodeId);
            if (!from || !to) return;
            const mid = { x: (from.x + to.x) * 0.5, y: (from.y + to.y) * 0.5 };
            const crossings = [];

            this.runways.forEach((corridor) => {
                const fromIn = isPointInRunwayCorridor(from, corridor);
                const toIn = isPointInRunwayCorridor(to, corridor);
                const midIn = isPointInRunwayCorridor(mid, corridor);
                const crossesCenterline = segmentsIntersect(from, to, corridor.p0, corridor.p1);

                if (fromIn && toIn && edge.isRunwayEdge) {
                    if (edge.runwayIndex == null) edge.runwayIndex = corridor.index;
                    return;
                }
                if (crossesCenterline || midIn || (fromIn && !toIn) || (!fromIn && toIn)) {
                    if (!edge.isRunwayEdge || corridor.index !== edge.runwayIndex) {
                        crossings.push(corridor.index);
                    }
                }
            });

            edge.crossingRunways = crossings;
        });
    }

    _annotateHoldingPoints() {
        const realHolds = this.airportModel.holdingPositions || [];
        this.nodes.forEach((node) => {
            if (node.isRunwayNode || node.runwayIndexes.size > 0) return;

            const neighbors = this.adjacency.get(node.id) || [];
            const touchesRunwayCorridor = neighbors.some((adj) => {
                const target = this.nodes.get(adj.toNodeId);
                return target && (target.isRunwayNode || target.runwayIndexes.size > 0);
            });

            if (!touchesRunwayCorridor) return;

            let nearRunway = null;
            let bestDist = Infinity;
            this.runways.forEach((corridor) => {
                const { distance, t } = pointToSegmentDistanceKm(node, corridor.p0, corridor.p1);
                if (t >= -0.05 && t <= 1.05 && distance <= corridor.protectionHalfWidthKm + RUNWAY_ENTRY_PROXIMITY_KM) {
                    if (distance < bestDist) {
                        bestDist = distance;
                        nearRunway = corridor;
                    }
                }
            });

            if (!nearRunway) return;

            const matchedReal = realHolds.find((hold) => {
                const pt = hold.localCenter || (hold.localGeometry && hold.localGeometry[0]);
                return pt && distanceKm(node, pt) <= 0.045;
            });

            node.isHoldingPoint = true;
            node.holdingPointRunways.add(nearRunway.index);
            if (matchedReal && matchedReal.properties && matchedReal.properties.name &&
                !/^(linear feature|hold lights)/i.test(matchedReal.properties.name)) {
                node.holdingPointName = matchedReal.properties.name;
                node.holdingPointDerived = false;
            } else {
                const adjEdge = neighbors.map((n) => this.edges.get(n.edgeId)).find((e) => e && e.taxiwayId);
                node.holdingPointName = adjEdge && adjEdge.taxiwayId ?
                    `${adjEdge.taxiwayId} HP` :
                    `HP ${nearRunway.names[0] || nearRunway.name}`;
                node.holdingPointDerived = !matchedReal;
            }
        });
    }

    _connectStands() {
        const stands = this.airportModel.aircraftParkingPositions || [];
        const taxiNodes = [...this.nodes.values()].filter((n) => !n.isRunwayNode && n.runwayIndexes.size === 0);

        stands.forEach((stand) => {
            const props = stand.properties || {};
            const identifier = String(props.ref || props.name || stand.name || '').trim().toUpperCase();
            if (!identifier || !stand.localCenter) return;

            const standPos = { x: stand.localCenter.x, y: stand.localCenter.y };
            const standNode = this._addNode({
                id: `stand:${stand.id}`,
                x: standPos.x,
                y: standPos.y,
                usage: 'stand',
                name: identifier,
                derived: true
            });

            const candidates = taxiNodes
                .map((node) => ({ node, dist: distanceKm(standPos, node) }))
                .filter((entry) => entry.dist <= STAND_MAX_CONNECT_KM)
                .filter((entry) => !crossesAnySegment(standPos, entry.node, this.terminalSegments))
                .sort((a, b) => a.dist - b.dist);

            if (!candidates.length) {
                this.standConnections.set(stand.id, {
                    standId: stand.id,
                    identifier,
                    standNodeId: standNode.id,
                    connected: false,
                    requiresPushback: 'UNKNOWN',
                    reason: 'No unobstructed taxiway node within 350m'
                });
                return;
            }

            const primary = candidates[0];
            this._addEdge({
                id: `access:${stand.id}:${primary.node.id}`,
                fromNodeId: standNode.id,
                toNodeId: primary.node.id,
                direction: 'twoway',
                taxiwayId: null,
                widthCode: props.widthCode || null,
                isAccessEdge: true,
                derived: true,
                provenance: 'derived:stand-access'
            });

            // Connect a second distinct direction node if nearby (helps forward vs pushback exits)
            const secondary = candidates.find((c) => c.node.id !== primary.node.id && c.dist <= primary.dist * 1.6);
            if (secondary) {
                this._addEdge({
                    id: `access:${stand.id}:${secondary.node.id}`,
                    fromNodeId: standNode.id,
                    toNodeId: secondary.node.id,
                    direction: 'twoway',
                    taxiwayId: null,
                    widthCode: props.widthCode || null,
                    isAccessEdge: true,
                    derived: true,
                    provenance: 'derived:stand-access'
                });
            }

            const heading = Number.isFinite(Number(props.headingTrue)) ? Number(props.headingTrue) :
                (Number.isFinite(Number(props.heading)) ? Number(props.heading) : null);
            const exitHeading = headingDegrees(standPos, primary.node);
            let requiresPushback = 'UNKNOWN';
            if (props.operationType === 'gate') {
                requiresPushback = 'REQUIRED';
            } else if (heading != null) {
                const diff = Math.abs(angleDiffDegrees(exitHeading, heading));
                requiresPushback = diff > 95 ? 'REQUIRED' : 'OPTIONAL';
            } else if (props.operationType === 'tie_down') {
                requiresPushback = 'OPTIONAL';
            }

            this.standConnections.set(stand.id, {
                standId: stand.id,
                identifier,
                standNodeId: standNode.id,
                entryNodeId: primary.node.id,
                connected: true,
                distanceKm: primary.dist,
                exitHeading,
                requiresPushback,
                widthCode: props.widthCode || null
            });
        });
    }

    getStandConnection(standId) {
        return this.standConnections.get(standId) || null;
    }

    findRunwayCorridor(runwayDesignator) {
        const target = String(runwayDesignator || '').trim().toUpperCase();
        if (!target) return null;

        return this.runways.find((r) => r.names.includes(target) || r.name === target) || null;
    }

    findNearestNode(pos, options = {}) {
        let best = null;
        let bestDist = Infinity;
        this.nodes.forEach((node) => {
            if (options.excludeRunway && (node.isRunwayNode || node.runwayIndexes.size > 0)) return;
            if (options.excludeDerived && node.derived) return;
            if (options.taxiwayId) {
                const edges = this.adjacency.get(node.id) || [];
                const hasTwy = edges.some((adj) => {
                    const edge = this.edges.get(adj.edgeId);
                    return edge && edge.taxiwayId === options.taxiwayId;
                });
                if (!hasTwy) return;
            }
            const d = distanceKm(pos, node);
            if (d < bestDist) {
                bestDist = d;
                best = node;
            }
        });

        return best;
    }

    findRunwayHoldingNodes(runwayDesignator) {
        const corridor = this.findRunwayCorridor(runwayDesignator);
        if (!corridor) return [];

        const dir = corridor.directions.find((d) => d.name === String(runwayDesignator).trim().toUpperCase()) ||
            corridor.directions[0];
        const thresholdPt = { x: dir.position[0], y: dir.position[1] };

        return [...this.nodes.values()]
            .filter((node) => node.isHoldingPoint && node.holdingPointRunways.has(corridor.index))
            .sort((a, b) => distanceKm(a, thresholdPt) - distanceKm(b, thresholdPt));
    }

    getRunwayEntries(runwayDesignator) {
        const corridor = this.findRunwayCorridor(runwayDesignator);
        if (!corridor) return [];

        const targetName = String(runwayDesignator || '').trim().toUpperCase();
        const dir = corridor.directions.find((d) => d.name === targetName) || corridor.directions[0];
        const oppDir = corridor.directions.find((d) => d.name !== dir.name) || corridor.directions[1];
        const pThreshold = { x: dir.position[0], y: dir.position[1] };
        const pEnd = oppDir ? { x: oppDir.position[0], y: oppDir.position[1] } : corridor.p1;
        const totalLengthM = corridor.lengthMeters || Math.round(distanceKm(pThreshold, pEnd) * 1000);

        return [...this.nodes.values()]
            .filter((node) => node.isHoldingPoint && node.holdingPointRunways.has(corridor.index))
            .map((node) => {
                const { t } = pointToSegmentDistanceKm(node, pThreshold, pEnd);
                const clampedT = Math.max(0, Math.min(1, t));
                const distanceFromThresholdM = Math.round(clampedT * totalLengthM);
                const toraAvailableM = Math.max(0, Math.round((1 - clampedT) * totalLengthM));
                const adj = this.adjacency.get(node.id) || [];
                const taxiways = [];
                let minWidthCode = null;
                adj.forEach((a) => {
                    const edge = this.edges.get(a.edgeId);
                    if (edge && !edge.isRunwayEdge && edge.taxiwayId && !taxiways.includes(edge.taxiwayId)) {
                        taxiways.push(edge.taxiwayId);
                    }
                    if (edge && edge.widthCode) minWidthCode = edge.widthCode;
                });
                const taxiwayName = taxiways[0] || null;
                const holdingPointId = (node.holdingPointName || taxiwayName || node.id).toUpperCase();

                return {
                    nodeId: node.id,
                    runwayDirection: dir.name,
                    physicalRunwayIndex: corridor.index,
                    holdingPointId,
                    holdingPointName: node.holdingPointName || holdingPointId,
                    taxiwayName,
                    taxiways,
                    coordinates: { x: node.x, y: node.y },
                    distanceFromThresholdM,
                    toraAvailableM,
                    totalRunwayLengthM: totalLengthM,
                    isFullLength: clampedT <= 0.12,
                    connected: adj.length > 0,
                    widthCode: minWidthCode
                };
            })
            .sort((a, b) => a.distanceFromThresholdM - b.distanceFromThresholdM);
    }

    findRunwayEntryNode(runwayDesignator, entryIdentifier) {
        const entries = this.getRunwayEntries(runwayDesignator);
        const key = String(entryIdentifier || '').trim().toUpperCase().replace(/\s+/g, '');
        if (!key) return null;

        return entries.find((e) =>
            e.holdingPointId.replace(/\s+/g, '') === key ||
            (e.holdingPointName && e.holdingPointName.toUpperCase().replace(/\s+/g, '') === key) ||
            (e.taxiwayName && e.taxiwayName.toUpperCase().replace(/\s+/g, '') === key) ||
            e.taxiways.some((t) => t.toUpperCase().replace(/\s+/g, '') === key)
        ) || null;
    }

    findRunwayExitNodes(runwayDesignator, maxDistFromThresholdKm = Infinity) {
        const corridor = this.findRunwayCorridor(runwayDesignator);
        if (!corridor) return [];

        return [...this.nodes.values()]
            .filter((node) => node.isHoldingPoint && node.holdingPointRunways.has(corridor.index))
            .filter((node) => {
                const d = pointToSegmentDistanceKm(node, corridor.p0, corridor.p1).distance;
                return d <= maxDistFromThresholdKm;
            });
    }

    _buildOperationalReport() {
        const connectedStands = [...this.standConnections.values()].filter((s) => s.connected);
        const holdingNodes = [...this.nodes.values()].filter((n) => n.isHoldingPoint);
        const hasTaxiRouting = this.edges.size > 0 && this.nodes.size > 0;
        const runwayEntries = holdingNodes.length;
        const limitations = [];

        if (!hasTaxiRouting) {
            limitations.push('No taxiway routing graph available');
        }
        if (connectedStands.length === 0) {
            limitations.push('No parking stands connected to taxiway graph');
        }
        if (runwayEntries === 0) {
            limitations.push('No runway holding points detected near runways');
        }

        return {
            source: this.source,
            visualReady: this.runways.length > 0,
            hasTaxiRouting,
            nodeCount: this.nodes.size,
            edgeCount: this.edges.size,
            connectedStandCount: connectedStands.length,
            totalStandCount: this.standConnections.size,
            runwayEntryCount: runwayEntries,
            runwayExitCount: runwayEntries,
            departureCapable: this.runways.length > 0 && hasTaxiRouting && connectedStands.length > 0 && runwayEntries > 0,
            arrivalCapable: this.runways.length > 0 && hasTaxiRouting && connectedStands.length > 0 && runwayEntries > 0,
            limitations
        };
    }

    isEdgeAllowedForAircraft(edge, aircraftWidthCode, closedTaxiways = new Set(), blockedEdges = new Set()) {
        if (!edge) return false;
        if (blockedEdges.has(edge.id)) return false;
        if (edge.taxiwayId && closedTaxiways.has(edge.taxiwayId)) return false;
        if (edge.widthCode && !isAircraftSizeCompatible(aircraftWidthCode, edge.widthCode)) return false;

        return true;
    }
}
