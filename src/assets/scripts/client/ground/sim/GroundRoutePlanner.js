import {
    angleDiffDegrees,
    distanceKm,
    headingDegrees,
    knotsToKmPerSec,
    pointToSegmentDistanceKm
} from './GroundAircraftPerformance';

const RUNWAY_CROSSING_PENALTY_KM = 2.5;
const RUNWAY_EDGE_PENALTY_KM = 4.0;
const SHARP_TURN_PENALTY_KM = 0.08;

export default class GroundRoutePlanner {
    constructor(graph) {
        if (!graph) {
            throw new TypeError('GroundRoutePlanner requires a GroundRoutingGraph');
        }
        this.graph = graph;
    }

    /**
     * Find a route from `startNodeId` to one of `goalNodeIds` using A* over
     * `(nodeId, viaIndex)` so ordered `VIA` taxiway constraints are strictly enforced.
     *
     * @param {string} startNodeId
     * @param {Array<string>} goalNodeIds
     * @param {object} options
     * @returns {{ok: boolean, error?: string, nodeIds?: Array<string>, edges?: Array<object>, waypoints?: Array<object>, runwayCrossings?: Array<object>, taxiways?: Array<string>, totalDistanceKm?: number}}
     */
    planRoute(startNodeId, goalNodeIds, options = {}) {
        const startNode = this.graph.nodes.get(startNodeId);
        if (!startNode) {
            return { ok: false, error: `Unknown start node: ${startNodeId}` };
        }

        const goalSet = new Set((goalNodeIds || []).filter((id) => this.graph.nodes.has(id)));
        if (goalSet.size === 0) {
            return { ok: false, error: 'No reachable destination node on the routing graph' };
        }

        const via = Array.isArray(options.via) ?
            options.via.map((t) => String(t).trim().toUpperCase()).filter(Boolean) :
            [];
        const widthCode = options.widthCode || 'C';
        const closedTaxiways = options.closedTaxiways instanceof Set ? options.closedTaxiways : new Set();
        const blockedEdges = options.blockedEdges instanceof Set ? options.blockedEdges : new Set();
        const allowRunwayEdges = Boolean(options.allowRunwayEdges);
        const releasedRunwayIndexes = options.releasedRunwayIndexes instanceof Set
            ? options.releasedRunwayIndexes
            : new Set();

        const viaConstraints = [];
        for (let i = 0; i < via.length; i += 1) {
            const token = via[i];
            if (token.startsWith('RWY:')) {
                const rwyName = token.slice(4);
                const corridor = this.graph.findRunwayCorridor(rwyName);
                if (!corridor) {
                    return { ok: false, error: `Unknown runway in route: ${rwyName}` };
                }
                if (!releasedRunwayIndexes.has(corridor.index) && !allowRunwayEdges) {
                    return { ok: false, error: `Runway ${rwyName} is not released to Ground.` };
                }
                viaConstraints.push({ kind: 'RWY', token, runwayIndex: corridor.index });
            } else {
                viaConstraints.push({ kind: 'TWY', token });
            }
        }

        const goalNodes = [...goalSet].map((id) => this.graph.nodes.get(id));
        const heuristic = (nodeId) => {
            const node = this.graph.nodes.get(nodeId);
            let min = Infinity;
            for (let i = 0; i < goalNodes.length; i += 1) {
                const d = distanceKm(node, goalNodes[i]);
                if (d < min) min = d;
            }
            return min;
        };

        const stateKey = (nodeId, viaIdx) => `${nodeId}|${viaIdx}`;
        const open = new Map();
        const gScore = new Map();
        const cameFrom = new Map();
        const closed = new Set();

        const startKey = stateKey(startNodeId, 0);
        gScore.set(startKey, 0);
        open.set(startKey, {
            key: startKey,
            nodeId: startNodeId,
            viaIdx: 0,
            f: heuristic(startNodeId),
            prevHeading: options.initialHeading != null ? options.initialHeading : null
        });

        let foundState = null;

        while (open.size > 0) {
            let current = null;
            open.forEach((candidate) => {
                if (!current || candidate.f < current.f) {
                    current = candidate;
                }
            });

            if (goalSet.has(current.nodeId) && current.viaIdx === viaConstraints.length) {
                foundState = current;
                break;
            }

            open.delete(current.key);
            closed.add(current.key);

            const neighbors = this.graph.adjacency.get(current.nodeId) || [];
            const currentNode = this.graph.nodes.get(current.nodeId);

            for (let i = 0; i < neighbors.length; i += 1) {
                const { edgeId, toNodeId } = neighbors[i];
                const edge = this.graph.edges.get(edgeId);
                if (!this.graph.isEdgeAllowedForAircraft(edge, widthCode, closedTaxiways, blockedEdges)) {
                    continue;
                }
                if (edge.isRunwayEdge && !allowRunwayEdges && !goalSet.has(toNodeId) &&
                    !(edge.runwayIndex != null && releasedRunwayIndexes.has(edge.runwayIndex))) {
                    continue;
                }

                const nextNode = this.graph.nodes.get(toNodeId);
                if (!nextNode) continue;

                // Prevent entering a stand node unless it is the destination
                if (nextNode.usage === 'stand' && !goalSet.has(toNodeId) && toNodeId !== startNodeId) {
                    continue;
                }

                let nextViaIdx = current.viaIdx;
                if (nextViaIdx < viaConstraints.length) {
                    const constraint = viaConstraints[nextViaIdx];
                    if (constraint.kind === 'TWY' && edge.taxiwayId === constraint.token) {
                        nextViaIdx += 1;
                    } else if (constraint.kind === 'RWY' && edge.isRunwayEdge && edge.runwayIndex === constraint.runwayIndex) {
                        nextViaIdx += 1;
                    }
                }

                const nKey = stateKey(toNodeId, nextViaIdx);
                if (closed.has(nKey)) continue;

                let stepCost = edge.lengthKm;
                if (edge.crossingRunways.length > 0) {
                    stepCost += RUNWAY_CROSSING_PENALTY_KM * edge.crossingRunways.length;
                }
                if (edge.isRunwayEdge) {
                    stepCost += RUNWAY_EDGE_PENALTY_KM;
                }
                if (via.length > 0 && edge.taxiwayId && !via.includes(edge.taxiwayId) && !edge.isAccessEdge) {
                    stepCost += 0.25;
                }

                const segHeading = headingDegrees(currentNode, nextNode);
                if (current.prevHeading != null) {
                    const turn = Math.abs(angleDiffDegrees(segHeading, current.prevHeading));
                    if (turn > 110) stepCost += SHARP_TURN_PENALTY_KM;
                }

                const tentativeG = (gScore.get(current.key) || 0) + stepCost;
                if (!gScore.has(nKey) || tentativeG < gScore.get(nKey)) {
                    gScore.set(nKey, tentativeG);
                    cameFrom.set(nKey, { prevKey: current.key, edge });
                    open.set(nKey, {
                        key: nKey,
                        nodeId: toNodeId,
                        viaIdx: nextViaIdx,
                        f: tentativeG + heuristic(toNodeId),
                        prevHeading: segHeading
                    });
                }
            }
        }

        if (!foundState) {
            if (via.length > 0) {
                return {
                    ok: false,
                    error: `No valid taxi route found via ${via.join(' ')} for aircraft size ${widthCode}`
                };
            }
            return {
                ok: false,
                error: 'No valid taxi route found between origin and destination'
            };
        }

        const nodeIds = [];
        const edges = [];
        let cursor = foundState.key;
        while (cursor) {
            const [nodeId] = cursor.split('|');
            nodeIds.unshift(nodeId);
            const step = cameFrom.get(cursor);
            if (!step) break;
            edges.unshift(step.edge);
            cursor = step.prevKey;
        }

        return this._buildRouteSummary(nodeIds, edges);
    }

    _buildRouteSummary(nodeIds, edges) {
        const waypoints = nodeIds.map((nodeId) => {
            const node = this.graph.nodes.get(nodeId);
            return {
                nodeId,
                x: node.x,
                y: node.y,
                isHoldingPoint: node.isHoldingPoint,
                holdingPointName: node.holdingPointName,
                holdingPointRunways: [...node.holdingPointRunways],
                runwayIndexes: [...node.runwayIndexes]
            };
        });

        const taxiways = [];
        const releasedRunways = new Set();
        let totalDistanceKm = 0;
        const runwayCrossings = [];
        let activeCrossing = null;

        edges.forEach((edge, idx) => {
            totalDistanceKm += edge.lengthKm;
            if (edge.isRunwayEdge && edge.runwayIndex != null) {
                releasedRunways.add(edge.runwayIndex);
                const rwy = this.graph.runways[edge.runwayIndex];
                const label = rwy ? `RWY ${rwy.name}` : `RWY${edge.runwayIndex + 1}`;
                if (taxiways[taxiways.length - 1] !== label) taxiways.push(label);
            } else if (edge.taxiwayId && taxiways[taxiways.length - 1] !== edge.taxiwayId) {
                taxiways.push(edge.taxiwayId);
            }

            if (edge.crossingRunways.length > 0) {
                const runwayIdx = edge.crossingRunways[0];
                const corridor = this.graph.runways[runwayIdx];
                if (!activeCrossing || activeCrossing.runwayIndex !== runwayIdx) {
                    if (activeCrossing) runwayCrossings.push(activeCrossing);
                    activeCrossing = {
                        id: `cross-${runwayIdx}-${idx}`,
                        runwayIndex: runwayIdx,
                        runwayName: corridor ? corridor.name : `RWY${runwayIdx + 1}`,
                        runwayNames: corridor ? corridor.names : [],
                        holdNodeId: nodeIds[idx],
                        holdWaypointIndex: idx,
                        exitNodeId: nodeIds[idx + 1],
                        exitWaypointIndex: idx + 1,
                        edgeIds: [edge.id],
                        cleared: false,
                        consumed: false
                    };
                } else {
                    activeCrossing.exitNodeId = nodeIds[idx + 1];
                    activeCrossing.exitWaypointIndex = idx + 1;
                    activeCrossing.edgeIds.push(edge.id);
                }
            } else if (activeCrossing) {
                runwayCrossings.push(activeCrossing);
                activeCrossing = null;
            }
        });
        if (activeCrossing) runwayCrossings.push(activeCrossing);

        return {
            ok: true,
            nodeIds,
            edges,
            waypoints,
            taxiways,
            releasedRunways: [...releasedRunways],
            runwayCrossings,
            totalDistanceKm
        };
    }

    planToRunway(startNodeId, runwayDesignator, options = {}) {
        if (options.intersection) {
            const entry = this.graph.findRunwayEntryNode(runwayDesignator, options.intersection);
            if (!entry) {
                return {
                    ok: false,
                    error: `Intersection/holding point ${options.intersection} is not connected to runway ${runwayDesignator}`
                };
            }
            return this.planRoute(startNodeId, [entry.nodeId], options);
        }

        const holdingNodes = this.graph.findRunwayHoldingNodes(runwayDesignator);
        if (!holdingNodes.length) {
            return { ok: false, error: `No holding point found for runway ${runwayDesignator}` };
        }
        const goalIds = holdingNodes.slice(0, 4).map((n) => n.id);

        return this.planRoute(startNodeId, goalIds, options);
    }

    /**
     * Evaluate and select the best safe runway exit for a landing aircraft.
     */
    selectRunwayExit(runwayDesignator, aircraftPos, aircraftSpeedKts, aircraftPerf, options = {}) {
        const corridor = this.graph.findRunwayCorridor(runwayDesignator);
        if (!corridor) return { ok: false, unable: true, reason: `Unknown runway ${runwayDesignator}`, exit: null };

        const targetName = String(runwayDesignator || '').trim().toUpperCase();
        const dir = corridor.directions.find((d) => d.name === targetName) || corridor.directions[0];
        const oppDir = corridor.directions.find((d) => d.name !== dir.name) || corridor.directions[1];
        const pStart = { x: dir.position[0], y: dir.position[1] };
        const pEnd = oppDir ? { x: oppDir.position[0], y: oppDir.position[1] } : corridor.p1;
        const rwyLenKm = Math.max(0.1, distanceKm(pStart, pEnd));
        const rwyHdg = headingDegrees(pStart, pEnd);
        const acProj = pointToSegmentDistanceKm(aircraftPos, pStart, pEnd);

        const closedTaxiways = options.closedTaxiways instanceof Set ? options.closedTaxiways : new Set();
        const widthCode = (aircraftPerf && aircraftPerf.widthCode) || 'C';
        const decelKtsPerSec = (aircraftPerf && aircraftPerf.landingDecelKtsPerSec) || 7.0;
        const standPos = options.standPos || null;
        const requested = options.requestedExit ? String(options.requestedExit).trim().toUpperCase() : null;

        const entries = this.graph.getRunwayEntries(runwayDesignator);
        const candidates = entries.map((entry) => {
            const node = this.graph.nodes.get(entry.nodeId);
            const proj = pointToSegmentDistanceKm(entry.coordinates, pStart, pEnd);
            const aheadKm = (proj.t - acProj.t) * rwyLenKm;
            const exitBrg = headingDegrees(pStart, entry.coordinates);
            const relBrg = angleDiffDegrees(exitBrg, rwyHdg);
            const side = relBrg < -1 ? 'LEFT' : (relBrg > 1 ? 'RIGHT' : 'CENTER');

            // Estimate turn speed & stopping distance required before exit
            const adj = node ? (this.graph.adjacency.get(node.id) || []) : [];
            const hasOpenTwy = adj.some((a) => {
                const edge = this.graph.edges.get(a.edgeId);
                return edge && !edge.isRunwayEdge &&
                    this.graph.isEdgeAllowedForAircraft(edge, widthCode, closedTaxiways);
            });
            const turnSpeedKts = 18;
            const speedDiff = Math.max(0, (aircraftSpeedKts || 0) - turnSpeedKts);
            const timeToSlowSec = speedDiff / decelKtsPerSec;
            const avgSpeedKmS = knotsToKmPerSec(Math.max(turnSpeedKts, ((aircraftSpeedKts || 0) + turnSpeedKts) / 2));
            const stoppingDistKm = avgSpeedKmS * timeToSlowSec;

            const standDistKm = standPos ? distanceKm(entry.coordinates, standPos) : 0;
            return {
                ...entry,
                node,
                aheadKm,
                side,
                hasOpenTwy,
                canDecelerateSafely: aheadKm >= -0.02 && stoppingDistKm <= Math.max(0.05, aheadKm + 0.03),
                standDistKm
            };
        });

        const safeExits = candidates
            .filter((c) => c.connected && c.hasOpenTwy && c.aheadKm >= -0.02 && c.canDecelerateSafely)
            .sort((a, b) => (a.aheadKm + a.standDistKm * 0.25) - (b.aheadKm + b.standDistKm * 0.25));

        const fallbackBest = safeExits[0] ||
            candidates.find((c) => c.connected && c.hasOpenTwy && c.aheadKm >= -0.05) ||
            candidates
                .filter((c) => c.connected && c.hasOpenTwy)
                .sort((a, b) => Math.abs(a.aheadKm) - Math.abs(b.aheadKm))[0] ||
            null;

        if (requested && requested !== 'WHENABLE') {
            if (requested === 'LEFT' || requested === 'RIGHT') {
                const sideExit = safeExits.find((c) => c.side === requested);
                if (sideExit) return { ok: true, unable: false, exit: sideExit };
                return {
                    ok: false,
                    unable: true,
                    reason: `Unable to vacate ${requested.toLowerCase()} safely`,
                    alternative: fallbackBest
                };
            }
            const reqKey = requested.replace(/\s+/g, '');
            const matched = candidates.find((c) =>
                c.holdingPointId.replace(/\s+/g, '') === reqKey ||
                (c.taxiwayName && c.taxiwayName.toUpperCase().replace(/\s+/g, '') === reqKey) ||
                c.taxiways.some((t) => t.toUpperCase().replace(/\s+/g, '') === reqKey)
            );
            if (!matched) {
                return {
                    ok: false,
                    unable: true,
                    reason: `Exit ${requested} does not exist on runway ${runwayDesignator}`,
                    alternative: fallbackBest
                };
            }
            if (!matched.connected || !matched.hasOpenTwy) {
                return {
                    ok: false,
                    unable: true,
                    reason: `Exit ${requested} is closed or disconnected`,
                    alternative: fallbackBest
                };
            }
            if (matched.aheadKm < -0.02) {
                return {
                    ok: false,
                    unable: true,
                    reason: `Already past exit ${requested}`,
                    alternative: fallbackBest
                };
            }
            if (!matched.canDecelerateSafely) {
                return {
                    ok: false,
                    unable: true,
                    reason: `Speed too high to vacate safely at ${requested}`,
                    alternative: fallbackBest
                };
            }
            return { ok: true, unable: false, exit: matched };
        }

        if (!fallbackBest) {
            return { ok: false, unable: true, reason: `No open connected exit ahead on ${runwayDesignator}`, exit: null };
        }
        return { ok: true, unable: false, exit: fallbackBest };
    }

    planToStand(startNodeId, standId, options = {}) {
        const conn = this.graph.getStandConnection(standId);
        if (!conn || !conn.connected) {
            return { ok: false, error: `Stand ${standId} has no connected taxi route` };
        }

        return this.planRoute(startNodeId, [conn.standNodeId], options);
    }

    planToTaxiway(startNodeId, taxiwayId, options = {}) {
        const target = String(taxiwayId || '').trim().toUpperCase();
        const goalIds = [];
        this.graph.edges.forEach((edge) => {
            if (edge.taxiwayId === target) {
                goalIds.push(edge.fromNodeId, edge.toNodeId);
            }
        });
        if (!goalIds.length) {
            return { ok: false, error: `Taxiway ${target} not found in routing graph` };
        }

        return this.planRoute(startNodeId, [...new Set(goalIds)], options);
    }

    planToHoldingPoint(startNodeId, holdingName, options = {}) {
        const target = String(holdingName || '').trim().toUpperCase();
        const goalIds = [...this.graph.nodes.values()]
            .filter((n) => n.isHoldingPoint && n.holdingPointName &&
                n.holdingPointName.toUpperCase().replace(/\s+/g, '') === target.replace(/\s+/g, ''))
            .map((n) => n.id);
        if (!goalIds.length) {
            return { ok: false, error: `Holding point ${holdingName} not found` };
        }

        return this.planRoute(startNodeId, goalIds, options);
    }
}
