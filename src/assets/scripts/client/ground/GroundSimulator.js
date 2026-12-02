import GroundDataService from './GroundDataService';
import GroundAirportModel from './models/GroundAirportModel';
import OsmGroundProvider from './providers/OsmGroundProvider';
import XPlaneGatewayProvider from './providers/XPlaneGatewayProvider';
import GroundStripBoard from './GroundStripBoard';
import GroundRadarCanvas from './GroundRadarCanvas';
import GroundParkingEditorPanel from './GroundParkingEditorPanel';
import GroundCoordinationPanel from './GroundCoordinationPanel';
import { DATASET_QUALITY_STATUS, assertValidGroundDataset } from './GroundDatasetValidator';
import { buildGroundGeometry, geometryFromGroundAirportModel } from './groundGeometry';
import { relativeToLatLon } from './geo';
import { GroundTrafficSession } from './GroundTrafficSession';

/**
 * Experimental Ground Mode simulator. Deliberately isolated from App/AppController
 * so the approach simulation, commands, and pilot state remain unchanged.
 */
export default class GroundSimulator {
    constructor(session, root) {
        this.session = session;
        this.root = root;
        const gatewayEnabled = !(typeof window !== 'undefined' && window.XPLANE_GATEWAY_ENABLED === false);
        this.dataService = new GroundDataService({
            providers: [
                new XPlaneGatewayProvider({ enabled: gatewayEnabled }),
                new OsmGroundProvider({ timeoutMs: 45000 })
            ]
        });
        this.geometry = null;
        this.groundAirportModel = null;
        this.traffic = null;
        this.aircraft = [];
        this.radar = null;
        this.stripBoard = null;
        this.parkingEditor = null;
        this.coordPanel = null;
        this.selectedId = null;
        this._logEntries = [];
        this.paused = false;
        this.destroyed = false;
    }

    _clearRoot() {
        while (this.root.firstChild) this.root.removeChild(this.root.firstChild);
    }

    _activeRunwayLabel() {
        const runways = (this.session.runways || []).map((runway) => runway.direction).filter(Boolean);

        return `ACTIVE RWY: ${runways.length ? runways.join(', ') : 'NONE'}`;
    }

    _buildShell() {
        this.root.hidden = false;
        this._clearRoot();

        const workspace = document.createElement('main');
        workspace.className = 'ground-workspace';

        const topbar = document.createElement('header');
        topbar.className = 'ground-topbar';
        const title = document.createElement('h1');
        title.className = 'ground-topbar__title';
        title.textContent = `GROUND · ${this.session.airport.icao.toUpperCase()}`;
        const meta = document.createElement('div');
        meta.className = 'ground-topbar__meta';
        const status = document.createElement('span');
        const dot = document.createElement('i');
        dot.className = 'ground-status-dot';
        dot.setAttribute('aria-hidden', 'true');
        status.append(dot, document.createTextNode('SURFACE ACTIVE'));
        const source = document.createElement('span');
        source.textContent = 'MAP DATA: PENDING';
        source.dataset.groundSource = '';
        const activeRunways = document.createElement('span');
        activeRunways.dataset.groundActiveRunways = '';
        activeRunways.textContent = this._activeRunwayLabel();
        const speedBtn = document.createElement('button');
        speedBtn.type = 'button';
        speedBtn.dataset.groundSpeed = '';
        speedBtn.textContent = '1x';
        speedBtn.addEventListener('click', () => {
            if (!this.traffic || !this.traffic.clock) return;
            const next = { 1: 2, 2: 4, 4: 1 }[this.traffic.clock.timeScale] || 1;
            this.traffic.clock.setTimeScale(next);
            speedBtn.textContent = `${next}x`;
        });
        const pauseBtn = document.createElement('button');
        pauseBtn.type = 'button';
        pauseBtn.dataset.groundPause = '';
        pauseBtn.textContent = 'Pause';
        pauseBtn.addEventListener('click', () => {
            if (this.paused) {
                this.resume();
                pauseBtn.textContent = 'Pause';
            } else {
                this.pause();
                pauseBtn.textContent = 'Resume';
            }
        });
        const roleSelect = document.createElement('select');
        roleSelect.setAttribute('aria-label', 'Controller role');
        roleSelect.dataset.groundRole = '';
        [
            ['COMBINED', 'GND + TWR'],
            ['GROUND_ONLY', 'GND only'],
            ['TOWER_ONLY', 'TWR only']
        ].forEach(([val, label]) => {
            const opt = document.createElement('option');
            opt.value = val;
            opt.textContent = label;
            roleSelect.append(opt);
        });
        roleSelect.addEventListener('change', () => {
            if (this.traffic && this.traffic.delegation) {
                this.traffic.delegation.setRole(roleSelect.value);
            }
        });
        const parkingBtn = document.createElement('button');
        parkingBtn.type = 'button';
        parkingBtn.dataset.groundParkingEditorBtn = '';
        parkingBtn.textContent = 'Parking';
        parkingBtn.addEventListener('click', () => {
            if (!this.parkingEditor) return;
            this.parkingEditor.setVisible(!this.parkingEditor.isVisible());
        });
        const coordBtn = document.createElement('button');
        coordBtn.type = 'button';
        coordBtn.dataset.groundCoordBtn = '';
        coordBtn.textContent = 'Coord';
        coordBtn.addEventListener('click', () => {
            if (!this.coordPanel) return;
            this.coordPanel.setVisible(!this.coordPanel.isVisible());
        });
        const zoomInBtn = document.createElement('button');
        zoomInBtn.type = 'button';
        zoomInBtn.dataset.groundZoomIn = '';
        zoomInBtn.setAttribute('aria-label', 'Zoom in');
        zoomInBtn.textContent = '+';
        zoomInBtn.addEventListener('click', () => {
            if (this.radar && this.radar.input) this.radar.input.zoom(true);
        });
        const zoomOutBtn = document.createElement('button');
        zoomOutBtn.type = 'button';
        zoomOutBtn.dataset.groundZoomOut = '';
        zoomOutBtn.setAttribute('aria-label', 'Zoom out');
        zoomOutBtn.textContent = '-';
        zoomOutBtn.addEventListener('click', () => {
            if (this.radar && this.radar.input) this.radar.input.zoom(false);
        });
        const fit = document.createElement('button');
        fit.type = 'button';
        fit.textContent = 'Fit airport';
        fit.addEventListener('click', () => this.radar.fitAirport());
        const exit = document.createElement('button');
        exit.type = 'button';
        exit.textContent = 'Menu (Esc)';
        exit.addEventListener('click', () => this.session.pause());
        meta.append(status, source, activeRunways, speedBtn, pauseBtn, roleSelect, parkingBtn, coordBtn, zoomInBtn, zoomOutBtn, fit, exit);
        topbar.append(title, meta);

        const radarPane = document.createElement('section');
        radarPane.className = 'ground-radar-pane';
        radarPane.setAttribute('aria-label', 'Ground radar display');
        const canvas = document.createElement('canvas');
        canvas.className = 'ground-radar-canvas';
        canvas.tabIndex = 0;
        canvas.setAttribute(
            'aria-label',
            'Airport movement area radar. Use arrow keys to pan, plus and minus to zoom, ' +
            'Home to centre, and Shift plus Home to reset.'
        );
        canvas.setAttribute('role', 'img');
        radarPane.append(canvas);

        const strips = document.createElement('aside');
        strips.className = 'ground-strip-host';
        strips.setAttribute('aria-label', 'Ground electronic flight strip board');

        const footer = document.createElement('footer');
        footer.className = 'ground-footer';
        const hint = document.createElement('span');
        hint.className = 'ground-footer__hint';
        hint.textContent = 'Ground & Tower ATC · Callsign-first';
        const form = document.createElement('form');
        form.className = 'ground-command-form';
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'ground-command-input';
        input.placeholder = 'CMD: QFA401 PUSHSTART | TAXI RWY 34 VIA A B | LUW 34 | TO 34';
        input.setAttribute('aria-label', 'Ground command input');
        input.autocomplete = 'off';
        this.commandHistory = [];
        this.historyIndex = -1;
        input.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowUp' && this.commandHistory.length) {
                e.preventDefault();
                this.historyIndex = Math.min(this.commandHistory.length - 1, this.historyIndex + 1);
                input.value = this.commandHistory[this.commandHistory.length - 1 - this.historyIndex] || '';
            } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                this.historyIndex = Math.max(-1, this.historyIndex - 1);
                input.value = this.historyIndex >= 0 ?
                    this.commandHistory[this.commandHistory.length - 1 - this.historyIndex] :
                    '';
            }
        });
        const submit = document.createElement('button');
        submit.type = 'submit';
        submit.textContent = 'Send';
        form.append(input, submit);
        const log = document.createElement('output');
        log.className = 'ground-command-log';
        log.style.cssText = 'max-height:110px;overflow-y:auto;display:block;white-space:pre-wrap;';
        log.setAttribute('role', 'log');
        log.setAttribute('aria-live', 'polite');
        footer.append(hint, form, log);

        workspace.append(topbar, radarPane, strips, footer);
        this.root.append(workspace);

        this.canvas = canvas;
        this.stripHost = strips;
        this.sourceLabel = source;
        this.footer = footer;
        this.commandForm = form;
        this.commandInput = input;
        this.commandLog = log;
        this.onCommandSubmitHandler = (event) => {
            event.preventDefault();
            this.runCommand(this.commandInput.value);
            this.commandInput.value = '';
            this.commandInput.focus();
        };
        form.addEventListener('submit', this.onCommandSubmitHandler);
    }

    /** Build a session-facing bay catalogue from the renderer's geometry. */
    _buildTrafficAirport() {
        const airportData = this.session.airport || {};
        const magneticNorth = Number(airportData.magnetic_north) ||
            (this.groundAirportModel && Number(this.groundAirportModel.magneticNorth)) ||
            0;
        const center = this.geometry.centre ||
            airportData.position ||
            airportData.center ||
            (this.groundAirportModel && this.groundAirportModel.dataset && this.groundAirportModel.dataset.center);
        const icao = String(this.geometry.icao || airportData.icao || '').toUpperCase();
        const parkingBays = (this.geometry.parkingBays || []).map((bay, index) => {
            const sourceName = bay.name ||
                (bay.properties && bay.properties.ref) ||
                (bay.properties && bay.properties.name) ||
                '';
            const identifier = String(sourceName)
                .toUpperCase()
                .replace(/[^A-Z0-9-]/g, '-');
            if (!identifier) return null;
            const latLon = relativeToLatLon(bay.position, center, magneticNorth) || this.geometry.centre;

            return {
                id: bay.id || `bay-${index + 1}`,
                properties: {
                    ref: identifier,
                    name: identifier,
                    heading: bay.heading || 0
                },
                tags: {},
                center: latLon,
                geometry: [latLon],
                localCenter: {
                    x: bay.position[0],
                    y: bay.position[1]
                }
            };
        }).filter(Boolean);

        return { icao, aircraftParkingPositions: parkingBays };
    }

    /** Execute one ground command through the single source of truth. */
    runCommand(command) {
        const value = String(command || '').trim();
        if (!value) return null;

        if (this.commandHistory) {
            this.commandHistory.push(value);
            this.historyIndex = -1;
        }
        const selectedAc = this.selectedId ?
            this.aircraft.find((ac) => ac.id === this.selectedId) :
            null;
        const result = this.traffic ?
            this.traffic.execute(value, { selectedCallsign: selectedAc && selectedAc.callsign }) :
            {
                success: false,
                message: 'Ground traffic session is not ready yet.'
            };
        if (this.commandLog) {
            const prefix = result.success ? 'OK' : 'ERR';
            this._appendLog(`DEBUG ${prefix} ${value}\n${result.message}`);
        }
        this._syncTraffic();

        return result;
    }

    /** Refresh read-only views from the authoritative traffic session. */
    _syncTraffic() {
        if (!this.traffic) return;
        this.aircraft = this.traffic.getAircraft();
        if (this.stripBoard) this.stripBoard.render(this.aircraft);
        if (this.radar) {
            if (this.traffic && this.traffic.runwayManager) {
                this.radar.setRunwayStates(this.traffic.runwayManager.getSummary());
            }
            this.radar.setAircraft(this.aircraft);
        }
        if (this.coordPanel) this.coordPanel.refresh();
    }

    async start() {
        this.session.stage('Loading airport movement area');
        this._buildShell();
        const airportData = this.session.airport;
        const { groundAirportModel: sessionModel } = this.session;
        let groundAirportModel = sessionModel;
        if (groundAirportModel && typeof groundAirportModel.getSummary !== 'function') {
            groundAirportModel = new GroundAirportModel(groundAirportModel.dataset || groundAirportModel, {});
        }
        let geometry = buildGroundGeometry(groundAirportModel || airportData);

        if (groundAirportModel) {
            geometry = geometryFromGroundAirportModel(groundAirportModel, geometry);
            this.groundAirportModel = groundAirportModel;

            const quality = (groundAirportModel.dataset && groundAirportModel.dataset.quality) ||
                assertValidGroundDataset(groundAirportModel.dataset, { expectedIcao: groundAirportModel.icao });
            if (quality && quality.status === DATASET_QUALITY_STATUS.INVALID) {
                assertValidGroundDataset(groundAirportModel.dataset, { expectedIcao: groundAirportModel.icao });
            }
        }

        if (this.destroyed) return;
        this.geometry = geometry;
        const fromCache = Boolean(groundAirportModel && groundAirportModel.dataset && groundAirportModel.dataset.fromCache);
        const cacheTag = fromCache ? ' (CACHED)' : '';
        if (geometry.source === 'xplane-gateway' || geometry.source === 'apt-dat') {
            const sceneryTag = geometry.sceneryId ? ` #${geometry.sceneryId}` : '';
            this.sourceLabel.textContent = geometry.attribution ?
                `MAP DATA: X-PLANE GATEWAY${sceneryTag}${cacheTag} · ${geometry.attribution}` :
                `MAP DATA: X-PLANE GATEWAY${sceneryTag}${cacheTag}`;
        } else if (geometry.source === 'openstreetmap' || geometry.source === 'overpass' || geometry.source === 'osm') {
            this.sourceLabel.textContent = geometry.attribution ?
                `MAP DATA: OSM${cacheTag} · ${geometry.attribution}` :
                `MAP DATA: OSM${cacheTag}`;
        } else {
            this.sourceLabel.textContent = `MAP DATA: ${String(geometry.source || 'UNKNOWN').toUpperCase()}`;
        }

        this.session.stage('Preparing ground radar');
        const active = this.session.runways || [];
        this.activeRunways = active;
        const trafficCfg = this.session.traffic || {};
        this.traffic = new GroundTrafficSession({
            groundAirport: this.groundAirportModel || this._buildTrafficAirport(),
            departureIcao: this.geometry.icao || airportData.icao,
            assignedRunway: active[0] && active[0].direction,
            activeRunways: active,
            trafficMode: this.session.trafficMode || 'SANDBOX',
            controllerRole: this.session.controllerRole || 'COMBINED',
            departuresPerHour: Math.round(12 * (Number(trafficCfg.rate) || 1)),
            arrivalsPerHour: Math.round(10 * (Number(trafficCfg.rate) || 1)),
            initialParked: this.session.trafficMode === 'OPERATIONAL' ? 3 : 0,
            onRadio: (msg) => {
                if (msg) {
                    this._appendLog(`[RADIO] ${msg.text}`);
                }
            },
            onChange: () => this._syncTraffic(),
            onRender: () => {
                if (this.radar && !this.destroyed) this.radar.draw();
            }
        });
        this.aircraft = this.traffic.getAircraft();

        this.radar = new GroundRadarCanvas(this.canvas, this.geometry, {
            command: this.commandInput,
            activeRunways: active,
            onSelect: (id) => this.select(id),
            onSelectStand: (stand) => {
                if (this.parkingEditor && this.parkingEditor.isVisible()) {
                    this.parkingEditor.selectStand(stand.id || stand.standId);
                }
            },
            onPause: () => this.session.pause()
        });
        this.parkingEditor = new GroundParkingEditorPanel({
            traffic: this.traffic,
            onFeedback: (msg) => this._appendLog(msg)
        });
        this.coordPanel = new GroundCoordinationPanel({
            traffic: this.traffic,
            onFeedback: (msg) => this._appendLog(msg)
        });
        this.root.append(this.parkingEditor.element, this.coordPanel.element);
        this.stripBoard = new GroundStripBoard(this.stripHost, {
            onSelect: (id) => this.select(id)
        });
        this.stripBoard.render(this.aircraft);
        this.radar.setAircraft(this.aircraft);

        this.traffic.start();
        this.session.stage('Ground radar ready');
        this.session.ready();
    }

    _appendLog(text) {
        if (!this.commandLog || !text) return;
        this._logEntries.push(String(text));
        if (this._logEntries.length > 25) {
            this._logEntries.shift();
        }
        this.commandLog.textContent = this._logEntries.join('\n');
        this.commandLog.scrollTop = this.commandLog.scrollHeight;
    }

    select(id) {
        this.selectedId = id;
        this.stripBoard.setHighlighted(id);
        this.radar.setHighlighted(id);
        const ac = this.aircraft.find((item) => item.id === id);
        if (ac && this.commandInput) {
            this.commandInput.value = `${ac.callsign} `;
            this.commandInput.focus();
        }
    }

    pause() {
        this.paused = true;
        if (this.traffic) this.traffic.pause();
    }

    resume() {
        this.paused = false;
        if (this.traffic) this.traffic.resume();
        if (this.radar) {
            this.radar.resize();
            this.radar.draw();
        }
    }

    snapshot() {
        const metrics = this.traffic ? this.traffic.metrics : {};
        return {
            score: (metrics.departuresCompleted || 0) * 100 + (metrics.arrivalsCompleted || 0) * 100,
            events: metrics,
            history: this.traffic && this.traffic.radioManager ? this.traffic.radioManager.history : [],
            simulatedSeconds: this.traffic && this.traffic.clock ? Math.round(this.traffic.clock.simTimeSec) : 0
        };
    }

    destroy() {
        this.destroyed = true;
        if (this.traffic) this.traffic.destroy();
        if (this.radar) this.radar.destroy();
        if (this.onCommandSubmitHandler && this.commandForm) {
            this.commandForm.removeEventListener('submit', this.onCommandSubmitHandler);
        }
        this._clearRoot();
        this.root.hidden = true;
    }
}
