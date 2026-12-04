import { CanvasStageModel } from '../canvas/CanvasStageModel';
import {
    SharedInputController,
    createSharedInputSettings,
    INPUT_MODE_SCALE
} from '../input/SharedInputController';
import { groundGeometryBounds } from './groundGeometry';

const GROUND_ZOOM = INPUT_MODE_SCALE.GROUND;

const COLORS = {
    background: '#141414',
    grid: 'rgba(143, 198, 211, 0.06)',
    runway: '#2A313B',
    runwayEdge: '#7E8B96',
    centreline: 'rgba(235, 244, 247, 0.85)',
    taxiway: '#5A6875',
    taxiwayEdge: '#91A3AF',
    taxiwayPavement: '#1E252D',
    taxiwayPavementEdge: '#3F4E5E',
    taxiwayCentreline: 'rgba(235, 200, 95, 0.55)',
    taxilane: '#52606C',
    apron: '#171D24',
    apronEdge: 'rgba(128, 255, 255, 0.35)',
    terminal: '#1D252E',
    terminalEdge: 'rgba(128, 255, 255, 0.42)',
    holding: '#E7B85C',
    parking: '#77FF66',
    label: '#DDDDDD',
    target: '#77FF66',
    highlight: '#80FFFF'
};

/**
 * Zoom-dependent label visibility. Kept pure so it can be unit tested without
 * a canvas implementation.
 *
 * @function labelVisibility
 * @param {number} scale pixels per kilometre
 * @returns {{runways: boolean, features: boolean, aircraft: boolean}}
 */
export function labelVisibility(scale) {
    return {
        runways: scale >= 40,
        features: scale >= 150,
        aircraft: scale >= 60
    };
}

/**
 * Ground surface renderer. Uses the same CanvasStageModel coordinate transform
 * as the approach scope, but renders an isolated ground-specific scene.
 */
export default class GroundRadarCanvas {
    constructor(canvas, geometry, options = {}) {
        this.canvas = canvas;
        this.context = canvas.getContext('2d');
        // Ground owns an isolated camera so approach zoom/pan cannot leak in.
        this.stage = options.camera ||
            new CanvasStageModel({ persistZoom: false, eventBus: { trigger: () => {} } });
        this.geometry = geometry;
        this.aircraft = [];
        this.activeRunways = options.activeRunways || [];
        this.runwayStates = [];
        this.onSelect = options.onSelect || (() => {});
        this.onSelectStand = options.onSelectStand || null;
        this.highlightedId = null;
        this._press = null;
        this.pixelRatio = 1;
        this.fitScale = GROUND_ZOOM.minZoom;
        this.destroyed = false;
        const radar = this;
        this.camera = {
            get scale() { return radar.stage.scale; },
            get _panX() { return radar.stage._panX; },
            get _panY() { return radar.stage._panY; },
            zoomWithin: (...args) => { radar.stage.zoomWithin(...args); radar.draw(); },
            zoomReset: (...args) => { radar.stage.zoomReset(...args); radar.draw(); },
            updatePan: (...args) => { radar.stage.updatePan(...args); radar.draw(); }
        };
        this.input = new SharedInputController({
            element: canvas,
            command: options.command || null,
            camera: this.camera,
            mode: 'GROUND',
            settings: createSharedInputSettings('GROUND', {
                minZoom: GROUND_ZOOM.minZoom,
                maxZoom: GROUND_ZOOM.maxZoom
            }),
            getDragButton: () => 0,
            onCentre: () => this.fitAirport(),
            onReset: () => this.fitAirport(),
            onPause: options.onPause || null,
            airport: () => ({ data: { defaultZoom: this.fitScale } }),
            selected: () => {
                const aircraft = this.aircraft.find((item) => item.id === this.highlightedId);
                const position = aircraft && (aircraft.relativePosition || aircraft.position);

                return position ? { relativePosition: position } : null;
            }
        });

        this._bindEvents();
        this._updateAccessibleLabel();
        this.resize();
        this.fitAirport();
    }

    _bindEvents() {
        this.onKeyDown = (event) => {
            if (this.input.down(event)) event.preventDefault();
        };
        this.onKeyUp = (event) => this.input.up(event);
        this.onWheel = (event) => {
            if (this.input.wheel(event)) {
                event.preventDefault();
                this.draw();
            }
        };
        this.onPointerDown = (event) => {
            if (event.button !== 0 || !this.input.beginDrag(event, 0)) return;
            this._press = { x: event.clientX, y: event.clientY, moved: false };
            this.canvas.focus();
            this.canvas.setPointerCapture(event.pointerId);
        };
        this.onPointerMove = (event) => {
            if (this._press && Math.hypot(event.clientX - this._press.x, event.clientY - this._press.y) > 4) {
                this._press.moved = true;
            }
            if (this.input.drag(event)) this.draw();
        };
        this.onPointerUp = (event) => {
            const press = this._press;
            this._press = null;
            this.input.endDrag();
            if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
            if (press && !press.moved) {
                const aircraft = this._findAircraftAtClientPoint(event.clientX, event.clientY);
                if (aircraft) {
                    this.onSelect(aircraft.id);
                } else if (this.onSelectStand) {
                    const stand = this._findStandAtClientPoint(event.clientX, event.clientY);
                    if (stand) this.onSelectStand(stand);
                }
            }
        };
        this.onResize = () => { this.resize(); this.draw(); };

        window.addEventListener('keydown', this.onKeyDown);
        window.addEventListener('keyup', this.onKeyUp);
        this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
        this.canvas.addEventListener('pointerdown', this.onPointerDown);
        this.canvas.addEventListener('pointermove', this.onPointerMove);
        this.canvas.addEventListener('pointerup', this.onPointerUp);
        this.canvas.addEventListener('pointercancel', this.onPointerUp);
        window.addEventListener('resize', this.onResize);
    }

    destroy() {
        this.destroyed = true;
        this.input.destroy();
        window.removeEventListener('keydown', this.onKeyDown);
        window.removeEventListener('keyup', this.onKeyUp);
        this.canvas.removeEventListener('wheel', this.onWheel);
        this.canvas.removeEventListener('pointerdown', this.onPointerDown);
        this.canvas.removeEventListener('pointermove', this.onPointerMove);
        this.canvas.removeEventListener('pointerup', this.onPointerUp);
        this.canvas.removeEventListener('pointercancel', this.onPointerUp);
        window.removeEventListener('resize', this.onResize);
    }

    resize() {
        const rect = this.canvas.parentElement.getBoundingClientRect();
        this.pixelRatio = window.devicePixelRatio || 1;
        this.canvas.width = Math.max(1, Math.round(rect.width * this.pixelRatio));
        this.canvas.height = Math.max(1, Math.round(rect.height * this.pixelRatio));
        this.canvas.style.width = `${rect.width}px`;
        this.canvas.style.height = `${rect.height}px`;
        this.stage.updateHeightAndWidth(rect.height + 58, rect.width);
    }

    fitAirport() {
        const bounds = groundGeometryBounds(this.geometry);
        const width = Math.max(1, this.canvas.clientWidth || this.canvas.width / this.pixelRatio);
        const height = Math.max(1, this.canvas.clientHeight || this.canvas.height / this.pixelRatio);
        const spanX = Math.max(0.4, bounds.maxX - bounds.minX);
        const spanY = Math.max(0.4, bounds.maxY - bounds.minY);
        const scale = Math.max(GROUND_ZOOM.minZoom,
            Math.min(GROUND_ZOOM.maxZoom, Math.min(width / (spanX * 1.25), height / (spanY * 1.25))));
        const centreX = (bounds.minX + bounds.maxX) / 2;
        const centreY = (bounds.minY + bounds.maxY) / 2;

        this.fitScale = scale;
        this.stage.zoomReset(scale);
        this.stage.updatePan(-centreX * scale, centreY * scale);
        this.draw();
    }

    _updateAccessibleLabel() {
        const selected = this.aircraft.find((item) => item.id === this.highlightedId);
        const parts = [`Airport movement area radar, ${this.aircraft.length} aircraft`];
        const runways = this.activeRunways.map((runway) => runway.direction).filter(Boolean);
        parts.push(`active runways ${runways.length ? runways.join(', ') : 'none'}`);
        if (selected) {
            parts.push(`selected ${selected.callsign} at bay ${selected.parkingBayIdentifier || selected.bay || 'unknown'}, ${selected.status}`);
        }
        parts.push('Use arrow keys to pan, plus and minus to zoom, Home to centre, and Shift plus Home to reset');
        this.canvas.setAttribute('aria-label', `${parts.join('. ')}.`);
    }

    setAircraft(aircraft) {
        this.aircraft = aircraft;
        this._updateAccessibleLabel();
        this.draw();
    }

    setRunwayStates(runwayStates) {
        this.runwayStates = Array.isArray(runwayStates) ? runwayStates : [];
    }

    setHighlighted(id) {
        this.highlightedId = id;
        this._updateAccessibleLabel();
        this.draw();
    }

    /**
     * Find the closest aircraft to a client-space point. Radar selection and
     * strip selection share the same GroundAircraftModel collection.
     *
     * @function _findAircraftAtClientPoint
     * @param {number} clientX
     * @param {number} clientY
     * @returns {object|null}
     */
    _findAircraftAtClientPoint(clientX, clientY) {
        if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
        const rect = this.canvas.getBoundingClientRect();
        const width = rect.width || this.canvas.clientWidth || this.canvas.width / this.pixelRatio;
        const height = rect.height || this.canvas.clientHeight || this.canvas.height / this.pixelRatio;
        const localX = clientX - rect.left;
        const localY = clientY - rect.top;
        let closest = null;
        let closestDistance = 18;

        this.aircraft.forEach((aircraft) => {
            const position = aircraft.relativePosition ||
                (Array.isArray(aircraft.position) ?
                    aircraft.position :
                    aircraft.position && [aircraft.position.x, aircraft.position.y]);
            if (!position || !position.every(Number.isFinite)) return;
            const [stageX, stageY] = this._toCanvas(position);
            const distance = Math.hypot(localX - (stageX + width / 2), localY - (stageY + height / 2));
            if (distance < closestDistance) {
                closest = aircraft;
                closestDistance = distance;
            }
        });

        return closest;
    }

    _findStandAtClientPoint(clientX, clientY) {
        if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
        const parking = this.geometry && this.geometry.parkingPositions;
        if (!Array.isArray(parking) || !parking.length) return null;
        const rect = this.canvas.getBoundingClientRect();
        const width = rect.width || this.canvas.clientWidth || this.canvas.width / this.pixelRatio;
        const height = rect.height || this.canvas.clientHeight || this.canvas.height / this.pixelRatio;
        const localX = clientX - rect.left;
        const localY = clientY - rect.top;
        let closest = null;
        let closestDistance = 16;

        parking.forEach((stand) => {
            const pos = stand.position || (stand.localCenter && [stand.localCenter.x, stand.localCenter.y]);
            if (!pos || !pos.every(Number.isFinite)) return;
            const [screenX, screenY] = this._project(pos, width, height);
            const distance = Math.hypot(screenX - localX, screenY - localY);
            if (distance < closestDistance) {
                closest = stand;
                closestDistance = distance;
            }
        });

        return closest;
    }

    _toCanvas(point) {
        return this.stage.calculatePreciseCanvasPositionFromRelativePosition(point);
    }

    _line(points, color, width, dash = []) {
        if (!points || points.length < 2) return;
        const { context } = this;
        context.save();
        context.strokeStyle = color;
        context.lineWidth = width;
        context.setLineDash(dash);
        context.beginPath();
        points.forEach((point, index) => {
            const [x, y] = this._toCanvas(point);
            if (index === 0) context.moveTo(x, y);
            else context.lineTo(x, y);
        });
        context.stroke();
        context.restore();
    }

    _polygon(points, fill, stroke) {
        if (!points || points.length < 3) return;
        const { context } = this;
        context.save();
        context.fillStyle = fill;
        context.strokeStyle = stroke;
        context.lineWidth = 1;
        context.beginPath();
        points.forEach((point, index) => {
            const [x, y] = this._toCanvas(point);
            if (index === 0) context.moveTo(x, y);
            else context.lineTo(x, y);
        });
        context.closePath();
        context.fill();
        context.stroke();
        context.restore();
    }

    _text(value, point, offsetX = 0, offsetY = 0, color = COLORS.label, align = 'left') {
        if (!point) return;
        const [x, y] = this._toCanvas(point);
        const { context } = this;
        context.save();
        context.fillStyle = color;
        context.font = '11px monospace';
        context.textAlign = align;
        context.textBaseline = 'middle';
        context.fillText(value, x + offsetX, y + offsetY);
        context.restore();
    }

    _drawGrid() {
        const { context } = this;
        const { canvas } = this;
        const width = canvas.clientWidth || canvas.width / this.pixelRatio;
        const height = canvas.clientHeight || canvas.height / this.pixelRatio;
        const step = Math.max(36, 0.5 * this.stage.scale);
        context.save();
        context.strokeStyle = COLORS.grid;
        context.lineWidth = 1;
        context.beginPath();
        for (let x = (this.stage._panX || 0) % step; x < width; x += step) {
            context.moveTo(x, 0);
            context.lineTo(x, height);
        }
        for (let y = (this.stage._panY || 0) % step; y < height; y += step) {
            context.moveTo(0, y);
            context.lineTo(width, y);
        }
        context.stroke();
        context.restore();
    }

    _isActiveRunway(name) {
        if (!name) return false;

        return this.activeRunways.some((runway) => String(runway.direction || '').toUpperCase() === String(name).toUpperCase());
    }

    _drawRunways(labels) {
        this.geometry.runways.forEach((runway, idx) => {
            const names = runway.names || [];
            const activeName = names.find((name) => this._isActiveRunway(name));
            const rwyState = this.runwayStates.find(
                (s) => s.index === idx || (s.names && names.some((n) => s.names.includes(n)))
            );
            const widthKm = Number.isFinite(runway.widthMeters) ? runway.widthMeters / 1000 : 0.05;
            const pixelWidth = Math.max(6, widthKm * this.stage.scale);
            let outlineColor = activeName ? COLORS.target : COLORS.runwayEdge;
            if (rwyState) {
                if (rwyState.status === 'CLOSED') outlineColor = '#ef4444';
                else if (rwyState.ownership === 'GROUND_RELEASED') outlineColor = '#22c55e';
                else if (rwyState.ownership === 'RETURN_PENDING' || rwyState.ownership === 'RELEASE_PENDING') {
                    outlineColor = '#f59e0b';
                }
            }
            this._line(runway.points, outlineColor, pixelWidth + 2);
            this._line(runway.points, COLORS.runway, pixelWidth);
            this._line(runway.points, COLORS.centreline, 1, [12, 10]);

            if (!labels.runways || runway.points.length < 2) return;
            const [start, end] = runway.points;
            const end0Name = names[0] || runway.name;
            const end1Name = names[1] || '';
            const end0Active = this._isActiveRunway(end0Name);
            const end1Active = this._isActiveRunway(end1Name);
            this._text(
                `${end0Name}${end0Active ? '*' : ''}`,
                start,
                -12,
                -12,
                end0Active ? COLORS.target : COLORS.label,
                'right'
            );
            if (end1Name) {
                this._text(
                    `${end1Name}${end1Active ? '*' : ''}`,
                    end,
                    12,
                    12,
                    end1Active ? COLORS.target : COLORS.label,
                    'left'
                );
            }
            if (rwyState && (rwyState.ownership === 'GROUND_RELEASED' || rwyState.ownership === 'RETURN_PENDING' || rwyState.status === 'CLOSED')) {
                const mid = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2];
                const tag = rwyState.status === 'CLOSED'
                    ? `RWY ${rwyState.name} — CLOSED`
                    : (rwyState.ownership === 'GROUND_RELEASED'
                        ? `RWY ${rwyState.name} — RELEASED TO GND`
                        : `RWY ${rwyState.name} — RETURN PENDING`);
                const tagColor = rwyState.status === 'CLOSED' ? '#ef4444' : (rwyState.ownership === 'GROUND_RELEASED' ? '#22c55e' : '#f59e0b');
                this._text(tag, mid, 0, -14, tagColor, 'center');
            }
        });
    }

    _drawSurfaceFeatures(labels) {
        this.geometry.aprons.forEach((apron) => this._polygon(apron.points, COLORS.apron, COLORS.apronEdge));
        this.geometry.terminals.forEach((terminal) => {
            this._polygon(terminal.points, COLORS.terminal, COLORS.terminalEdge);
            if (labels.features && terminal.name) this._text(terminal.name, terminal.points[0], 4, -10, COLORS.label);
        });

        const taxiwayPolygons = [];
        const taxiwayLines = [];
        this.geometry.taxiways.forEach((taxiway) => {
            if (taxiway.geometryKind === 'polygon') {
                taxiwayPolygons.push(taxiway);
            } else {
                taxiwayLines.push(taxiway);
            }
        });

        taxiwayPolygons.forEach((pavement) => {
            this._polygon(pavement.points, COLORS.taxiwayPavement, COLORS.taxiwayPavementEdge);
        });

        const seenTaxiwayLabels = new Set();
        taxiwayLines.forEach((taxiway) => {
            if (taxiway.geometryKind === 'centreline') {
                this._line(taxiway.points, COLORS.taxiway, 2.5);
                this._line(taxiway.points, COLORS.taxiwayCentreline, 1);
            } else {
                this._line(taxiway.points, COLORS.taxiwayEdge, 4);
                this._line(taxiway.points, COLORS.taxiway, 2.5);
            }
            if (labels.features && taxiway.name && !seenTaxiwayLabels.has(taxiway.name)) {
                seenTaxiwayLabels.add(taxiway.name);
                const mid = taxiway.points[Math.floor(taxiway.points.length / 2)] || taxiway.points[0];
                this._text(taxiway.name, mid, 4, -8, COLORS.label);
            }
        });
        this.geometry.taxilanes.forEach((taxilane) => this._line(taxilane.points, COLORS.taxilane, 2, [5, 4]));

        this.geometry.holdingPositions.forEach((holding) => {
            const isGenericHoldLabel = !holding.name || /^(linear feature|hold lights)/i.test(holding.name);
            if (holding.points && holding.points.length >= 2) {
                this._line(holding.points, COLORS.holding, 2, [4, 3]);
                if (labels.features && !isGenericHoldLabel) {
                    this._text(holding.name, holding.points[0], 6, -6, COLORS.holding);
                }
                return;
            }
            if (!holding.position) return;
            const [x, y] = this._toCanvas(holding.position);
            const { context } = this;
            context.save();
            context.strokeStyle = COLORS.holding;
            context.lineWidth = 2;
            context.beginPath();
            context.moveTo(x - 8, y - 8);
            context.lineTo(x + 8, y + 8);
            context.stroke();
            context.restore();
            if (labels.features && !isGenericHoldLabel) {
                this._text(holding.name, holding.position, 8, -8, COLORS.holding);
            }
        });

        this.geometry.parkingBays.forEach((bay) => {
            const [x, y] = this._toCanvas(bay.position);
            const { context } = this;
            context.save();
            context.strokeStyle = COLORS.parking;
            context.lineWidth = 1;
            context.strokeRect(x - 5, y - 5, 10, 10);
            context.restore();
            if (labels.features) this._text(bay.name, bay.position, 8, 0, COLORS.parking);
        });
    }

    _drawAircraft(labels) {
        this.aircraft.forEach((aircraft) => {
            if (this.showAirborne === false &&
                ['INBOUND', 'FINAL_APPROACH', 'LANDING_CLEARED', 'GOING_AROUND', 'AIRBORNE'].includes(aircraft.groundOperationalState)) {
                return;
            }
            const position = aircraft.relativePosition ||
                (Array.isArray(aircraft.position) ?
                    aircraft.position :
                    aircraft.position && [aircraft.position.x, aircraft.position.y]);
            if (!position || !position.every(Number.isFinite)) return;
            const [x, y] = this._toCanvas(position);
            const highlighted = aircraft.id === this.highlightedId;
            const hasConflict = Array.isArray(aircraft.warningFlags) && aircraft.warningFlags.includes('CONFLICT');

            // Draw cleared/assigned route for highlighted aircraft
            if (highlighted && aircraft.assignedRoute && Array.isArray(aircraft.assignedRoute.waypoints)) {
                const wps = aircraft.assignedRoute.waypoints;
                const idx = Math.max(0, aircraft.routeWaypointIndex || 0);
                if (idx > 0) {
                    const completedPts = wps.slice(0, idx + 1).map((w) => [w.x, w.y]);
                    this._line(completedPts, 'rgba(145, 232, 188, 0.3)', 2, [4, 4]);
                }
                const remainingPts = [position, ...wps.slice(idx).map((w) => [w.x, w.y])];
                this._line(remainingPts, '#91E8BC', 2.5);
            }

            const { context } = this;
            context.save();
            context.translate(x, y);
            context.rotate(((aircraft.heading || 0) * Math.PI) / 180);
            context.fillStyle = hasConflict ? '#FF6B6B' : (highlighted ? COLORS.highlight : COLORS.target);
            context.beginPath();
            context.moveTo(0, -6);
            context.lineTo(5, 5);
            context.lineTo(0, 2);
            context.lineTo(-5, 5);
            context.closePath();
            context.fill();
            context.restore();

            if (highlighted || hasConflict) {
                context.save();
                context.strokeStyle = hasConflict ? '#FF6B6B' : COLORS.highlight;
                context.lineWidth = hasConflict ? 2 : 1;
                context.beginPath();
                context.arc(x, y, 12, 0, Math.PI * 2);
                context.stroke();
                context.restore();
            }

            if (labels.aircraft || highlighted || hasConflict) {
                const spd = Math.round(aircraft.groundSpeed || 0);
                const spdText = spd > 0 ? ` ${spd}KT` : '';
                const altText = aircraft.altitudeFt > 50 ? ` ${Math.round(aircraft.altitudeFt / 100) * 100}FT` : '';
                this._text(
                    `${aircraft.callsign}/${aircraft.aircraftType || aircraft.type}${spdText}${altText}`,
                    position,
                    12,
                    -10,
                    hasConflict ? '#FF6B6B' : (highlighted ? COLORS.highlight : COLORS.label)
                );
            }
        });
    }

    draw() {
        if (this.destroyed) return;
        const { context } = this;
        context.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
        context.fillStyle = COLORS.background;
        const width = this.canvas.clientWidth || this.canvas.width / this.pixelRatio;
        const height = this.canvas.clientHeight || this.canvas.height / this.pixelRatio;
        context.fillRect(0, 0, width, height);
        this._drawGrid();

        context.save();
        context.translate(width / 2, height / 2);
        const labels = labelVisibility(this.stage.scale);
        this._drawSurfaceFeatures(labels);
        this._drawRunways(labels);
        this._drawAircraft(labels);
        context.restore();
    }
}
