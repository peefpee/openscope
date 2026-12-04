import GroundDataService from './GroundDataService';
import GroundAirportModel from './models/GroundAirportModel';
import OsmGroundProvider from './providers/OsmGroundProvider';
import XPlaneGatewayProvider from './providers/XPlaneGatewayProvider';
import GroundStripBoard from './GroundStripBoard';
import GroundRadarCanvas from './GroundRadarCanvas';
import GroundParkingEditorPanel from './GroundParkingEditorPanel';
import GroundCoordinationPanel from './GroundCoordinationPanel';
import GroundFrequencyPanel from './GroundFrequencyPanel';
import { speech_init, speech_toggle } from '../speech';
import { DATASET_QUALITY_STATUS, assertValidGroundDataset } from './GroundDatasetValidator';
import { buildGroundGeometry, geometryFromGroundAirportModel } from './groundGeometry';
import { relativeToLatLon } from './geo';
import { GroundTrafficSession } from './GroundTrafficSession';

/**
 * Experimental Ground Mode simulator. Deliberately isolated from App/AppController
 * so the approach simulation, commands, and pilot state remain unchanged, while
 * sharing Approach Mode's visual design system, layout shell, and speech engine.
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
        this.frequencyPanel = null;
        this.selectedId = null;
        this._logEntries = [];
        this._listeners = [];
        this.paused = false;
        this.destroyed = false;
    }

    _clearRoot() {
        while (this.root.firstChild) this.root.removeChild(this.root.firstChild);
    }

    _listen(el, eventName, handler) {
        if (!el) return;
        el.addEventListener(eventName, handler);
        this._listeners.push({ el, eventName, handler });
    }

    _activeRunwayLabel() {
        if (this.traffic && this.traffic.runwayManager) {
            const deps = this.traffic.runwayManager.getActiveDirections();
            const arrs = this.traffic.runwayManager.getActiveArrivalDirections();
            if (deps.length === 0 && arrs.length === 0) return 'ACTIVE RWY: NONE';
            if (deps.join(',') === arrs.join(',')) return `ACTIVE RWY: ${deps.join(', ')}`;
            return `DEP: ${deps.join(', ') || 'NONE'} · ARR: ${arrs.join(', ') || 'NONE'}`;
        }
        const runways = (this.session.runways || []).map((runway) => runway.direction).filter(Boolean);
        return `ACTIVE RWY: ${runways.length ? runways.join(', ') : 'NONE'}`;
    }

    _buildShell() {
        const hasSharedShell = Boolean(
            this.root.querySelector('#canvases') &&
            this.root.querySelector('#command') &&
            this.root.querySelector('#sidebar')
        );

        if (!hasSharedShell) {
            this._clearRoot();
            this._buildMinimalSharedDom();
        }

        // Hide Approach-only overlays/toggles that do not apply in Ground Mode
        const approachOnlySelectors = [
            '.toggle-fixes', '.toggle-sids', '.toggle-stars', '.toggle-msa',
            '.toggle-airspace', '.toggle-restricted-areas', '.toggle-terrain',
            '.toggle-video-map', '.toggle-traffic', '.toggle-runways-in-use',
            '#msa-panel'
        ];
        approachOnlySelectors.forEach((sel) => {
            this.root.querySelectorAll(sel).forEach((el) => {
                el.hidden = true;
                el.style.display = 'none';
            });
        });

        // Top compact Ground status strip aligned with Approach Mode dark theme
        let topbar = this.root.querySelector('.ground-topbar');
        if (!topbar) {
            topbar = document.createElement('header');
            topbar.className = 'ground-topbar';
            this.root.prepend(topbar);
        } else {
            while (topbar.firstChild) topbar.removeChild(topbar.firstChild);
        }

        const title = document.createElement('h1');
        title.className = 'ground-topbar__title';
        title.textContent = `${this.session.airport.icao.toUpperCase()} · GROUND / TOWER`;

        const meta = document.createElement('div');
        meta.className = 'ground-topbar__meta';

        const source = document.createElement('span');
        source.textContent = 'MAP DATA: PENDING';
        source.dataset.groundSource = '';

        const activeRunways = document.createElement('span');
        activeRunways.dataset.groundActiveRunways = '';
        activeRunways.textContent = this._activeRunwayLabel();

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
        if (this.session.controllerRole) roleSelect.value = this.session.controllerRole;
        this._listen(roleSelect, 'change', () => {
            if (this.traffic && this.traffic.delegation) {
                this.traffic.delegation.setRole(roleSelect.value);
            }
            if (this.traffic && this.traffic.radioManager) {
                this.traffic.radioManager.setControllerRole(roleSelect.value);
            }
            this._syncTraffic();
            roleSelect.blur();
        });

        const makeBtn = (label, dataAttr, onClick, ariaLabel = null) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = label;
            if (dataAttr) btn.dataset[dataAttr] = '';
            if (ariaLabel) btn.setAttribute('aria-label', ariaLabel);
            this._listen(btn, 'click', () => {
                onClick(btn);
                btn.blur();
            });
            return btn;
        };

        const parkingBtn = makeBtn('Parking', 'groundParkingEditorBtn', () => {
            if (this.parkingEditor) this.parkingEditor.setVisible(!this.parkingEditor.isVisible());
        });
        const coordBtn = makeBtn('Coord', 'groundCoordBtn', () => {
            if (this.coordPanel) this.coordPanel.setVisible(!this.coordPanel.isVisible());
        });
        const atisBtn = makeBtn('ATIS', 'groundAtisBtn', () => {
            if (this.traffic) {
                const res = this.traffic.execute('ATIS');
                this._appendLog(res.message, !res.success);
            }
        });
        const statsBtn = makeBtn('Stats', 'groundStatsBtn', () => {
            if (this.traffic) {
                const res = this.traffic.execute('STATS');
                this._appendLog(res.message, !res.success);
            }
        });
        const zoomInBtn = makeBtn('+', 'groundZoomIn', () => {
            if (this.radar && this.radar.input) this.radar.input.zoom(true);
        }, 'Zoom in');
        const zoomOutBtn = makeBtn('-', 'groundZoomOut', () => {
            if (this.radar && this.radar.input) this.radar.input.zoom(false);
        }, 'Zoom out');
        const fitBtn = makeBtn('Fit', null, () => {
            if (this.radar) this.radar.fitAirport();
        });

        meta.append(
            source,
            activeRunways,
            roleSelect,
            parkingBtn,
            coordBtn,
            atisBtn,
            statsBtn,
            zoomInBtn,
            zoomOutBtn,
            fitBtn
        );
        topbar.append(title, meta);

        // Radar canvas inside shared #canvases container
        const canvasesEl = this.root.querySelector('#canvases');
        while (canvasesEl.firstChild) canvasesEl.removeChild(canvasesEl.firstChild);
        const canvas = document.createElement('canvas');
        canvas.className = 'ground-radar-canvas';
        canvas.tabIndex = 0;
        canvas.setAttribute(
            'aria-label',
            'Airport movement area radar. Use arrow keys to pan, plus and minus to zoom, Home to centre.'
        );
        canvas.setAttribute('role', 'img');
        canvasesEl.append(canvas);

        // Shared strip board inside #sidebar
        const sidebar = this.root.querySelector('#sidebar');
        sidebar.classList.remove('mix-stripView_isHidden');
        sidebar.classList.add('ground-strip-host');

        // Shared command input (#command) + form submission
        const input = this.root.querySelector('#command');
        input.classList.add('ground-command-input');
        input.placeholder = 'CMD: QFA401 PUSHSTART | TAXI RWY 34 VIA A | LUW 34 | TO 34';
        input.setAttribute('aria-label', 'Ground and Tower command input');

        let form = input.closest('form');
        if (!form) {
            form = document.createElement('form');
            form.className = 'ground-command-form';
            input.parentNode.insertBefore(form, input);
            form.append(input);
        }

        this.commandHistory = [];
        this.historyIndex = -1;
        this._listen(input, 'keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                this.runCommand(input.value);
                input.value = '';
                input.focus();
            } else if (e.key === 'ArrowUp' && this.commandHistory.length) {
                e.preventDefault();
                this.historyIndex = Math.min(this.commandHistory.length - 1, this.historyIndex + 1);
                input.value = this.commandHistory[this.commandHistory.length - 1 - this.historyIndex] || '';
            } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                this.historyIndex = Math.max(-1, this.historyIndex - 1);
                input.value = this.historyIndex >= 0
                    ? this.commandHistory[this.commandHistory.length - 1 - this.historyIndex]
                    : '';
            } else if (e.key === 'Escape') {
                input.blur();
                this.session.pause();
            }
        });

        this.onCommandSubmitHandler = (event) => {
            event.preventDefault();
            this.runCommand(input.value);
            input.value = '';
            input.focus();
        };
        this._listen(form, 'submit', this.onCommandSubmitHandler);

        // Wire Approach Mode shared footer controls (.fast-forwards, .toggle-pause, .toggle-speech)
        const speedEl = this.root.querySelector('.fast-forwards');
        if (speedEl) {
            speedEl.dataset.groundSpeed = '';
            this._listen(speedEl, 'click', (e) => {
                e.preventDefault();
                if (!this.traffic || !this.traffic.clock) return;
                const next = { 1: 2, 2: 4, 4: 1 }[this.traffic.clock.timeScale] || 1;
                this.traffic.clock.setTimeScale(next);
                if (this.traffic.radioManager && this.traffic.radioManager.speechEngine) {
                    this.traffic.radioManager.speechEngine.cancelAll();
                }
                speedEl.classList.toggle('active', next > 1);
                speedEl.title = `Simulation speed: ${next}x`;
                speedEl.blur();
            });
        }

        const pauseEl = this.root.querySelector('.toggle-pause');
        if (pauseEl) {
            pauseEl.dataset.groundPause = '';
            this._listen(pauseEl, 'click', (e) => {
                e.preventDefault();
                if (this.paused) {
                    this.resume();
                    pauseEl.classList.remove('active');
                } else {
                    this.pause();
                    pauseEl.classList.add('active');
                }
                pauseEl.blur();
            });
        }

        const speechEl = this.root.querySelector('.toggle-speech');
        if (speechEl) {
            speech_init();
            this._listen(speechEl, 'click', (e) => {
                e.preventDefault();
                speech_toggle();
                speechEl.blur();
            });
        }

        const log = this.root.querySelector('#log');
        if (log) log.classList.add('ground-command-log');

        const freqEl = this.root.querySelector('#frequency-panel');
        this.frequencyPanel = new GroundFrequencyPanel(freqEl, {
            onComposeContact: (role, freq) => {
                const selectedAc = this.selectedId
                    ? this.aircraft.find((ac) => ac.id === this.selectedId)
                    : null;
                const prefix = selectedAc ? `${selectedAc.callsign} ` : '';
                input.value = `${prefix}CONTACT ${role}${freq ? ` ${freq}` : ''}`;
                input.focus();
            }
        });

        this.canvas = canvas;
        this.stripHost = sidebar;
        this.sourceLabel = source;
        this.activeRunwaysEl = activeRunways;
        this.footer = this.root.querySelector('.footer');
        this.commandForm = form;
        this.commandInput = input;
        this.commandLog = log;
    }

    _buildMinimalSharedDom() {
        const canvases = document.createElement('div');
        canvases.id = 'canvases';
        const log = document.createElement('div');
        log.id = 'log';
        log.setAttribute('role', 'log');
        log.setAttribute('aria-live', 'polite');
        const freq = document.createElement('aside');
        freq.id = 'frequency-panel';
        freq.className = 'frequency-panel notSelectable';
        const sidebar = document.createElement('div');
        sidebar.id = 'sidebar';
        sidebar.className = 'stripView';
        const footer = document.createElement('div');
        footer.className = 'footer';
        const hint = document.createElement('span');
        hint.className = 'ground-footer__hint';
        hint.hidden = true;
        hint.textContent = 'Ground & Tower ATC';
        const input = document.createElement('input');
        input.id = 'command';
        input.type = 'text';
        input.autocomplete = 'off';
        const controls = document.createElement('ul');
        controls.className = 'controls-menu';
        controls.innerHTML =
            '<li class="control-item"><a class="control-icon fast-forwards" title="Speed">1x</a></li>' +
            '<li class="control-item"><a class="control-icon toggle-pause" title="Pause">Pause</a></li>' +
            '<li class="control-item"><a class="control-icon toggle-speech" title="Speech">TTS</a></li>';
        footer.append(hint, input, controls);
        this.root.append(canvases, log, freq, sidebar, footer);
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
            this._appendLog(`DEBUG ${prefix} ${value}\n${result.message}`, !result.success);
        }
        this._syncTraffic();

        return result;
    }

    /** Refresh read-only views from the authoritative traffic session. */
    _syncTraffic() {
        if (!this.traffic) return;
        this.aircraft = this.traffic.getAircraft();
        if (this.activeRunwaysEl) {
            this.activeRunwaysEl.textContent = this._activeRunwayLabel();
        }
        if (this.frequencyPanel) {
            this.frequencyPanel.render(this.traffic, this.session.airport);
        }
        if (this.stripBoard) this.stripBoard.render(this.aircraft);
        if (this.radar) {
            if (this.traffic && this.traffic.runwayManager) {
                const simTime = this.traffic.clock ? this.traffic.clock.simTimeSec : 0;
                this.radar.setRunwayStates(this.traffic.runwayManager.getSummary(simTime));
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
                `MAP DATA: X-PLANE GATEWAY${sceneryTag}${cacheTag}` :
                `MAP DATA: X-PLANE GATEWAY${sceneryTag}${cacheTag}`;
            if (geometry.attribution) this.sourceLabel.title = geometry.attribution;
        } else if (geometry.source === 'openstreetmap' || geometry.source === 'overpass' || geometry.source === 'osm') {
            this.sourceLabel.textContent = `MAP DATA: OSM${cacheTag}`;
            if (geometry.attribution) this.sourceLabel.title = geometry.attribution;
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
                    const fac = msg.facility ? `[${msg.facility}] ` : '';
                    this._appendLog(`${fac}${msg.callsign}: ${msg.text}`);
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
        this._syncTraffic();

        // Hide loading overlay and reveal workspace only once everything is loaded,
        // then start the simulation so traffic does not advance before load completes.
        const loadingView = this.root.querySelector('.js-loadingView');
        if (loadingView) {
            loadingView.style.display = 'none';
            loadingView.setAttribute('aria-hidden', 'true');
        }
        this.root.hidden = false;
        if (this.radar) {
            this.radar.resize();
            this.radar.fitAirport();
            this.radar.draw();
        }
        this.session.stage('Ground radar ready');
        this.session.ready();
        this.traffic.start();
    }

    _appendLog(text, warn = false) {
        if (!this.commandLog || !text) return;
        this._logEntries.push(String(text));
        if (this._logEntries.length > 25) {
            this._logEntries.shift();
        }
        const item = document.createElement('span');
        item.className = warn ? 'item warn' : 'item';
        const msgEl = document.createElement('span');
        msgEl.className = 'message';
        msgEl.textContent = String(text);
        item.append(msgEl);
        this.commandLog.append(item);
        while (this.commandLog.children.length > 25) {
            this.commandLog.removeChild(this.commandLog.firstChild);
        }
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
        this._listeners.forEach(({ el, eventName, handler }) => {
            el.removeEventListener(eventName, handler);
        });
        this._listeners = [];
        if (this.parkingEditor && this.parkingEditor.element && this.parkingEditor.element.parentNode) {
            this.parkingEditor.element.remove();
        }
        if (this.coordPanel && this.coordPanel.element && this.coordPanel.element.parentNode) {
            this.coordPanel.element.remove();
        }
        const topbar = this.root.querySelector('.ground-topbar');
        if (topbar) topbar.remove();
        this.root.hidden = true;
    }
}
