import GroundDataService from './GroundDataService';
import GroundAirportModel from './models/GroundAirportModel';
import OsmGroundProvider from './providers/OsmGroundProvider';
import XPlaneGatewayProvider from './providers/XPlaneGatewayProvider';
import GroundStripBoard from './GroundStripBoard';
import GroundRadarCanvas from './GroundRadarCanvas';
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
        this.selectedId = null;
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
        const fit = document.createElement('button');
        fit.type = 'button';
        fit.textContent = 'Fit airport';
        fit.addEventListener('click', () => this.radar.fitAirport());
        const exit = document.createElement('button');
        exit.type = 'button';
        exit.textContent = 'Menu (Esc)';
        exit.addEventListener('click', () => this.session.pause());
        meta.append(status, source, activeRunways, fit, exit);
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
        hint.textContent = 'Ground command · Stage 1 debug only';
        const form = document.createElement('form');
        form.className = 'ground-command-form';
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'ground-command-input';
        input.placeholder = 'DEBUG: SPAWN CALLSIGN TYPE BAY [DESTINATION]';
        input.setAttribute('aria-label', 'Ground command input');
        input.autocomplete = 'off';
        const submit = document.createElement('button');
        submit.type = 'submit';
        submit.textContent = 'Send';
        form.append(input, submit);
        const log = document.createElement('output');
        log.className = 'ground-command-log';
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

        const result = this.traffic ? this.traffic.execute(value) : {
            success: false,
            message: 'Ground traffic session is not ready yet.'
        };
        if (this.commandLog) {
            const prefix = result.success ? 'OK' : 'ERR';
            this.commandLog.textContent = `DEBUG ${prefix} ${value}\n${result.message}`;
        }
        this._syncTraffic();

        return result;
    }

    /** Refresh read-only views from the authoritative traffic session. */
    _syncTraffic() {
        if (!this.traffic) return;
        this.aircraft = this.traffic.getAircraft();
        if (this.stripBoard) this.stripBoard.render(this.aircraft);
        if (this.radar) this.radar.setAircraft(this.aircraft);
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
        this.traffic = new GroundTrafficSession({
            groundAirport: this._buildTrafficAirport(),
            departureIcao: this.geometry.icao || airportData.icao,
            assignedRunway: active[0] && active[0].direction,
            onChange: () => this._syncTraffic()
        });
        // Stage 1 does not generate traffic automatically. The configured rate is
        // retained in the session for future work; aircraft are created only by
        // the isolated SPAWN debug command.
        this.aircraft = this.traffic.getAircraft();

        this.radar = new GroundRadarCanvas(this.canvas, this.geometry, {
            command: this.commandInput,
            activeRunways: active,
            onSelect: (id) => this.select(id),
            onPause: () => this.session.pause()
        });
        this.stripBoard = new GroundStripBoard(this.stripHost, {
            onSelect: (id) => this.select(id)
        });
        this.stripBoard.render(this.aircraft);
        this.radar.setAircraft(this.aircraft);

        this.session.stage('Ground radar ready');
        this.session.ready();
    }

    select(id) {
        this.selectedId = id;
        this.stripBoard.setHighlighted(id);
        this.radar.setHighlighted(id);
    }

    pause() {
        this.paused = true;
    }

    resume() {
        this.paused = false;
        this.radar.resize();
        this.radar.draw();
    }

    snapshot() {
        return {
            score: 0,
            events: {},
            history: [],
            simulatedSeconds: 0
        };
    }

    destroy() {
        this.destroyed = true;
        if (this.radar) this.radar.destroy();
        if (this.onCommandSubmitHandler && this.commandForm) {
            this.commandForm.removeEventListener('submit', this.onCommandSubmitHandler);
        }
        this._clearRoot();
        this.root.hidden = true;
    }
}
