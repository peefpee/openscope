import $ from 'jquery';
import { controlsSettings } from '../ui/ScopeControls';
import DatImportView from '../ui/DatImportView';
import VoiceSettingsView from '../voice/ui/VoiceSettingsView';
import navData from '../airport/dat/NavDataCache';
import { GAME_OPTION_VALUES } from '../constants/gameOptionConstants';
import {
    airportPreview, controllerDraft, positions, prepareAirport, runwayModes
} from './configuration';
import {
    buildAirportCatalogue,
    buildAirportFromImportedRecord,
    unsaveImportedAirport
} from './airportCatalogue';
import {
    preferences, resolveOption, savePreferences, finalizeScore
} from './storage';
import { getRegionalPresets, getRegionalPresetById } from './regionalPresets';
import SectorConfigurationStore from './SectorConfigurationStore';
import DelegationManager from '../controller/DelegationManager';
import AirspaceEditor from '../ui/AirspaceEditor';
import { detectRunwayDirections, defaultRunwaySelection, validateRunwaySelection } from '../ground/runways';
import { parseLatLon } from '../ground/geo';
import {
    buildGroundTraffic,
    loadGroundSessionPreferences,
    saveGroundSessionPreferences
} from '../ground/sessionStore';
import GroundDataService from '../ground/GroundDataService';
import OsmGroundProvider from '../ground/providers/OsmGroundProvider';
import XPlaneGatewayProvider from '../ground/providers/XPlaneGatewayProvider';

const byId = (id) => document.getElementById(id);

/**
 * @function formatGroundLocation
 * Format geographic coordinates for the Ground Mode lookup confirmation.
 *
 * @param {*} position
 * @returns {string}
 */
function formatGroundLocation(position) {
    const latLon = parseLatLon(position);
    if (!latLon) return 'Coordinates unavailable';

    const [latitude, longitude] = latLon;
    const lat = `${Math.abs(latitude).toFixed(4)}°${latitude < 0 ? 'S' : 'N'}`;
    const lon = `${Math.abs(longitude).toFixed(4)}°${longitude < 0 ? 'W' : 'E'}`;

    return `${lat} ${lon}`;
}

const actions = {
    home: ['play', 'ground', 'settings'],
    modes: ['classic', 'custom', 'ground', 'home'],
    classic: ['configure', 'play', 'resetGlobe', 'unsave', 'unsaveConfirm', 'unsaveCancel', 'addSectorAirport', 'editAirspace'],
    ground: ['groundVerify', 'groundVerifyRetry', 'home'],
    groundConfig: ['groundStart', 'groundRefresh', 'groundSelection'],
    groundLoading: ['groundCancel'],
    setup: ['start', 'selection'],
    loading: ['cancel'],
    pause: ['resume', 'settings', 'confirm'],
    settings: ['settingsBack', 'fullscreen', 'testVoice', 'reset'],
    reset: ['settings', 'resetYes'],
    confirm: ['pause', 'exit']
};
const backPages = {
    modes: ['home'],
    classic: ['modes'],
    custom: ['modes'],
    ground: ['home', 'modes'],
    groundConfig: ['ground'],
    groundLoading: ['groundConfig'],
    setup: ['classic', 'custom'],
    loading: ['setup'],
    settings: ['home', 'pause'],
    reset: ['settings'],
    confirm: ['pause', 'home']
};

async function json(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load ${url}`);
    return response.json();
}

export default class Menu {
    constructor() {
        this.menu = byId('session-menu');
        this.settings = preferences();
        this.generation = 0;
        this.scopeOptions = null;
        this.classicAirports = [];
        this.classicAirportDetails = new Map();
        this.catalogue = [];
        this.classicFilter = 'all';
        this.preferredSources = new Map();
        this.selectedSectorAirports = [];
        this.perAirportSettings = new Map();
        this.activePresetMeta = null;
        this.airspaceEditor = new AirspaceEditor(byId('airspace-editor-dialog'), {
            onSave: () => {
                if (this.page === 'classic') this.renderSectorAirports();
            }
        });
        this.importer = new DatImportView($('body'), null, (airport) => this.configure(airport, 'custom'));
        const config = typeof window !== 'undefined' ? window : {};
        const gatewayEnabled = config.XPLANE_GATEWAY_ENABLED !== false;
        this.groundLookupGeneration = 0;
        this.groundDataService = new GroundDataService({
            providers: [
                new XPlaneGatewayProvider({ enabled: gatewayEnabled }),
                new OsmGroundProvider()
            ]
        });
        const importer = byId('dat-import');
        importer.addEventListener('close', () => {
            if (importer.open) return;
            this.importer.cancel();
            if (this.page === 'custom') this.show('modes', 'custom');
        });
        importer.addEventListener('catalogue-updated', () => {
            this.refreshCatalogue();
            if (this.page === 'classic') this.renderClassicAirports();
        });
        this.menu.addEventListener('click', (event) => {
            const filterBtn = event.target.closest('button[data-filter]');
            if (filterBtn && this.page === 'classic') {
                this.classicFilter = filterBtn.dataset.filter || 'all';
                this.menu.querySelectorAll('button[data-filter]').forEach((btn) => {
                    const active = btn === filterBtn;
                    btn.classList.toggle('is-active', active);
                    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
                });
                this.renderClassicAirports();
                return;
            }
            const sourceBtn = event.target.closest('button[data-source]');
            if (sourceBtn && this.page === 'classic') {
                const icao = byId('session-airport').value.toUpperCase();
                if (icao) {
                    this.preferredSources.set(icao, sourceBtn.dataset.source);
                    this.updateClassicMeta().catch((error) => this.error(error));
                }
                return;
            }
            const button = event.target.closest('button[data-action]');
            if (button && !button.disabled && button.closest('[data-page]') === this.panel) {
                this.act(button.dataset.action).catch((error) => this.error(error));
            }
        });
        [byId('session-home-icon'), byId('session-back')].forEach((control) => {
            if (control) control.addEventListener('click', () => this.goHome());
        });
        this.menu.addEventListener('cancel', (event) => {
            event.preventDefault();
            const back = {
                settings: 'settingsBack',
                reset: 'settings',
                confirm: 'pause',
                pause: 'resume',
                setup: 'selection',
                classic: 'play',
                loading: 'cancel',
                groundLoading: 'groundCancel',
                groundConfig: 'groundSelection',
                ground: 'home',
                modes: 'home'
            };
            if (back[this.page]) this.act(back[this.page]).catch((error) => this.error(error));
        });
        this.menu.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && event.repeat) event.preventDefault();
        });
        byId('session-setup-traffic').onchange = () => this.updateMix();
        if (byId('session-airport-search')) byId('session-airport-search').oninput = () => this.renderClassicAirports();
        if (byId('session-regional-preset')) {
            byId('session-regional-preset').onchange = (e) => this.applyRegionalPreset(e.target.value);
        }
        byId('session-airport').onchange = () => this.updateClassicMeta().catch((error) => this.error(error));
        const groundIcao = byId('ground-icao');
        if (groundIcao) {
            groundIcao.oninput = () => {
                const start = groundIcao.selectionStart;
                groundIcao.value = groundIcao.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
                if (start !== null) groundIcao.setSelectionRange(start, start);
                groundIcao.removeAttribute('aria-invalid');
                byId('ground-icao-status').textContent = '';
                const retry = byId('ground-retry');
                if (retry) retry.hidden = true;
            };
            groundIcao.onkeydown = (event) => {
                if (event.key === 'Enter') {
                    event.preventDefault();
                    this.act('groundVerify').catch((error) => this.error(error));
                }
            };
        }
        if (byId('ground-traffic')) byId('ground-traffic').onchange = () => this.updateGroundSummary();
        this.menu.addEventListener('input', () => this.publishSetup());
        this.menu.addEventListener('change', () => this.publishSetup());
        this.buildSettings();
        this.show('home');
    }

    show(page, focusAction) {
        const previous = this.page;
        this.navigationId = (this.navigationId || 0) + 1;
        this.page = page;
        this.menu.dataset.currentPage = page;
        this.menu.dataset.pageDirection = 'none';
        if (previous && previous !== page) {
            this.menu.dataset.pageDirection = (backPages[previous] || []).includes(page) ? 'backward' : 'forward';
        }
        const titles = {
            home: 'openScope',
            modes: 'Play',
            classic: 'Classic airports',
            custom: 'Import airport',
            setup: this.airport && `${this.airport.icao.toUpperCase()} session`,
            ground: 'Ground Mode · ICAO',
            groundConfig: this.groundAirport && `${this.groundAirport.icao.toUpperCase()} ground session`,
            groundLoading: 'Starting Ground Mode',
            pause: 'Paused',
            confirm: 'Exit session?',
            settings: 'Client settings',
            loading: 'Loading session',
            reset: 'Reset settings?'
        };
        byId('session-title').textContent = titles[page];
        byId('session-error').textContent = '';
        const retry = byId('ground-retry');
        if (retry) retry.hidden = true;
        if (this.groundLookupController) {
            this.groundLookupController.abort();
            this.groundLookupController = null;
        }
        const backButton = byId('session-back');
        if (backButton) backButton.hidden = page === 'home';
        this.menu.querySelectorAll('[data-page]').forEach((el) => {
            el.hidden = el.dataset.page !== page;
            if (el.hidden) el.setAttribute('inert', '');
            else el.removeAttribute('inert');
            if (el.hidden) el.style.setProperty('display', 'none', 'important');
            else el.style.removeProperty('display');
        });
        if (!this.menu.open) this.menu.showModal();
        const panel = this.menu.querySelector(`[data-page="${page}"]`);
        this.panel = panel;
        if (!panel) return;
        const focus = focusAction && panel.querySelector(`[data-action="${focusAction}"]`);
        const target = focus ||
            (page === 'ground' ? byId('ground-icao') : panel.querySelector('button:not(:disabled), select:not(:disabled)'));
        if (target) target.focus();
    }

    error(error) {
        byId('session-error').textContent = error.message || String(error);
    }

    async act(action) {
        if (!(actions[this.page] || []).includes(action)) return;
        switch (action) {
            case 'home': this.airport = null; this.show('home', 'play'); break;
            case 'play': this.show('modes', this.mode); break;
            case 'classic':
            case 'custom': return this.openSelection(action);
            case 'ground': this.show('ground', 'groundVerify'); break;
            case 'groundVerify': return this.verifyGroundIcao();
            case 'groundVerifyRetry': return this.verifyGroundIcao();
            case 'groundRefresh': return this.verifyGroundIcao({ forceRefresh: true });
            case 'groundSelection': this.show('ground', 'groundVerify'); break;
            case 'groundStart': this.startGround(); break;
            case 'groundCancel': this.dispose(); this.show('groundConfig', 'groundStart'); break;
            case 'configure': {
                const icao = byId('session-airport').value;
                if (!icao && this.selectedSectorAirports.length === 0) throw new Error('Choose an airport.');
                const primary = this.selectedSectorAirports[0] || icao.toUpperCase();
                const token = this.navigationId;
                const data = await this.loadClassicAirportData(primary);
                if (token === this.navigationId) {
                    await this.configureSector(data, 'classic');
                }
                break;
            }
            case 'addSectorAirport': {
                const icao = (byId('session-airport').value || '').toUpperCase();
                if (icao) this.addAirportToSector(icao);
                break;
            }
            case 'editAirspace': {
                const icao = (byId('session-airport').value || '').toUpperCase();
                if (icao) {
                    const data = await this.loadClassicAirportData(icao);
                    this.airspaceEditor.open(data);
                }
                break;
            }
            case 'resetGlobe':
                this.menu.dispatchEvent(new CustomEvent('globe-reset'));
                break;
            case 'unsave': {
                const icao = byId('session-airport').value.toUpperCase();
                const box = byId('session-unsave-confirm');
                const label = byId('session-unsave-icao');
                if (icao && box) {
                    if (label) label.textContent = icao;
                    box.hidden = false;
                }
                break;
            }
            case 'unsaveCancel': {
                const box = byId('session-unsave-confirm');
                if (box) box.hidden = true;
                break;
            }
            case 'unsaveConfirm': {
                const select = byId('session-airport');
                const icao = select ? select.value.toUpperCase() : '';
                if (icao) {
                    unsaveImportedAirport(icao);
                    this.preferredSources.delete(icao);
                    const box = byId('session-unsave-confirm');
                    if (box) box.hidden = true;
                    this.refreshCatalogue();
                    this.renderClassicAirports();
                }
                break;
            }
            case 'selection': return this.openSelection();
            case 'start': if (this.page === 'setup') this.start(); break;
            case 'cancel': this.dispose(); this.show('setup', 'start'); break;
            case 'resume':
                if (this.page !== 'pause' || !this.frame) break;
                this.menu.dataset.currentPage = 'playing';
                this.page = 'playing';
                this.menu.close();
                this.frame.contentWindow.focus();
                this.frame.session.runtime.resume();
                break;
            case 'pause': this.show('pause', 'confirm'); break;
            case 'confirm': this.show('confirm'); break;
            case 'exit': {
                if (this.page !== 'confirm' || !this.frame) break;
                this.page = 'exiting';
                this.endSession();
                this.show('home');
                break;
            }
            case 'settings':
                if (this.page !== 'reset') this.settingsReturn = this.frame ? 'pause' : 'home';
                this.renderSettings();
                this.show('settings');
                break;
            case 'settingsBack': this.show(this.settingsReturn, 'settings'); break;
            case 'reset': this.show('reset'); break;
            case 'resetYes':
                this.settings = preferences(true);
                this.keyboardPanel.find('button').trigger('click');
                this.applySettings();
                return this.act('settings');
            case 'fullscreen':
                if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
                    await document.exitFullscreen();
                } else if (document.documentElement && typeof document.documentElement.requestFullscreen === 'function') {
                    await document.documentElement.requestFullscreen();
                }
                break;
            case 'testVoice': {
                if (!window.speechSynthesis || typeof window.SpeechSynthesisUtterance !== 'function') break;
                const sample = new SpeechSynthesisUtterance('OpenScope radio check.');
                Object.assign(sample, { lang: 'en-AU', volume: this.settings.volume, rate: this.settings.rate });
                const voice = speechSynthesis.getVoices().find((v) => v.voiceURI === this.settings.voiceURI);
                if (voice) sample.voice = voice;
                speechSynthesis.cancel();
                speechSynthesis.speak(sample);
                break;
            }
            default: break;
        }
    }

    async openSelection(mode = this.mode) {
        this.mode = mode;
        this.show(mode);
        if (mode === 'custom') {
            byId('dat-import').showModal();
            this.importer.update();
            return;
        }
        const token = this.navigationId;
        await navData.load();
        if (!this.classicAirports.length) {
            const list = await json('assets/airports/airportLoadList.json');
            this.classicAirports = list.filter((a) => /^y/i.test(a.icao) && !a.disabled);
            await Promise.all(this.classicAirports.map(async (summary) => {
                const key = summary.icao.toLowerCase();
                if (!this.classicAirportDetails.has(key)) {
                    try {
                        const details = await json(`assets/airports/${key}.json`);
                        this.classicAirportDetails.set(key, details);
                    } catch (e) { /* ignore individual fetch error */ }
                }
            }));
        }
        this.refreshCatalogue();
        if (token === this.navigationId) this.renderClassicAirports();
    }

    async verifyGroundIcao(requestOptions = {}) {
        const input = byId('ground-icao');
        const status = byId('ground-icao-status');
        const retry = byId('ground-retry');
        const icao = String(input.value || '').trim().toUpperCase() ||
            (this.groundAirport && String(this.groundAirport.icao || '').toUpperCase()) ||
            '';
        input.value = icao;
        input.removeAttribute('aria-invalid');
        status.dataset.state = '';
        if (retry) retry.hidden = true;

        if (!/^[A-Z]{4}$/.test(icao)) {
            status.dataset.state = 'error';
            status.textContent = 'Enter a four-letter ICAO code (for example, YSSY).';
            input.setAttribute('aria-invalid', 'true');
            input.focus();
            return;
        }

        const progressMessages = {
            'checking-cached-airport-data': `Checking cached airport data for ${icao}…`,
            'finding-gateway-scenery': `Finding Gateway scenery for ${icao}…`,
            'downloading-scenery': `Downloading scenery for ${icao}…`,
            'parsing-airport-geometry': `Parsing airport geometry for ${icao}…`,
            'checking-openstreetmap': `Checking OpenStreetMap for ${icao}…`,
            'validating-airport-data': `Validating airport data for ${icao}…`,
            'airport-ready': `Airport ready: ${icao}`
        };

        status.dataset.state = 'loading';
        status.textContent = requestOptions.forceRefresh ?
            `Refreshing ${icao} from airport data providers…` :
            `Checking cached airport data for ${icao}…`;
        const configStatus = byId('ground-config-status');
        if (requestOptions.forceRefresh && configStatus) {
            configStatus.dataset.state = 'loading';
            configStatus.textContent = status.textContent;
        }
        this.error('');
        if (this.groundLookupController) this.groundLookupController.abort();
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        this.groundLookupController = controller;
        this.groundLookupGeneration += 1;
        const lookupId = this.groundLookupGeneration;
        const token = this.navigationId;

        try {
            const options = {
                signal: controller && controller.signal,
                forceRefresh: Boolean(requestOptions.forceRefresh),
                onProgress: (stage) => {
                    if (lookupId !== this.groundLookupGeneration || token !== this.navigationId) return;
                    const text = progressMessages[stage] || `Loading ${icao}…`;
                    status.textContent = text;
                    if (requestOptions.forceRefresh && configStatus) {
                        configStatus.textContent = text;
                    }
                }
            };
            const airport = await this.groundDataService.getAirportWithFallback(icao, options);
            if (lookupId !== this.groundLookupGeneration || token !== this.navigationId) return;

            const groups = detectRunwayDirections(airport);
            if (!groups.length) {
                throw new Error(`${icao} has no valid runway geometry available for Ground Mode.`);
            }

            const preferences = loadGroundSessionPreferences();
            const validIds = new Set(groups.reduce((ids, group) => ids.concat(group.directions.map((d) => d.id)), []));
            const saved = preferences.selectedRunways.filter((id) => validIds.has(id));
            this.groundAirport = airport;
            const center = (airport.dataset && airport.dataset.center) || airport.position;
            this.groundAirportInfo = {
                name: airport.name || airport.airportName || icao,
                location: formatGroundLocation(center)
            };
            this.groundRunways = groups;
            this.groundSelectedRunways = saved.length ? saved : defaultRunwaySelection(groups, airport);
            byId('ground-traffic').value = String(preferences.rate);
            this.renderGroundRunways();
            this.updateGroundSummary();
            const providerLabel = this._formatGroundProvider(airport);
            const confirmation = `${icao} loaded · ${this.groundAirportInfo.name} · ${this.groundAirportInfo.location} · ` +
                `${providerLabel} · ${groups.length} physical runway${groups.length === 1 ? '' : 's'} detected.`;
            status.dataset.state = 'success';
            status.textContent = confirmation;
            this.show('groundConfig', 'groundStart');
            if (configStatus) {
                configStatus.dataset.state = 'success';
                configStatus.textContent = confirmation;
            }
        } catch (error) {
            if (lookupId !== this.groundLookupGeneration || token !== this.navigationId) return;
            const message = error.message || String(error);
            status.dataset.state = 'error';
            status.textContent = message.includes(icao) ? message : `${icao}: ${message}`;
            input.setAttribute('aria-invalid', 'true');
            if (retry) retry.hidden = false;
            this.error(error);
        } finally {
            if (this.groundLookupController === controller) this.groundLookupController = null;
        }
    }

    _formatGroundProvider(airport) {
        const ds = (airport && airport.dataset) || {};
        const provider = ds.primarySource || airport.provider || ds.source || 'unknown';
        const cacheTag = ds.fromCache ? ' (cached)' : '';
        if (provider === 'xplane-gateway' || provider === 'apt-dat') {
            const sceneryId = ds.gateway && ds.gateway.sceneryId ? ` #${ds.gateway.sceneryId}` : '';

            return `X-Plane Scenery Gateway${sceneryId}${cacheTag}`;
        }
        if (provider === 'overpass' || provider === 'osm' || provider === 'openstreetmap') {
            return `OpenStreetMap${cacheTag}`;
        }

        return `${provider}${cacheTag}`;
    }

    renderGroundRunways() {
        const container = byId('ground-runway-options');
        container.replaceChildren();

        this.groundRunways.forEach((group) => {
            const row = document.createElement('div');
            row.className = 'menu-ground-runway-row';
            const heading = document.createElement('div');
            const title = document.createElement('strong');
            title.textContent = `RWY ${group.name}`;
            const detail = document.createElement('small');
            detail.textContent = group.directions.map((direction) => {
                const derived = direction.nameSource === 'derived-from-geometry' ? ' derived' : '';

                return `${direction.name} (${direction.heading}°${derived})`;
            }).join(' · ');
            heading.append(title, detail);

            const choices = document.createElement('div');
            choices.className = 'menu-ground-runway-choices';
            choices.setAttribute('role', 'radiogroup');
            choices.setAttribute('aria-label', `Active direction for runway ${group.name}`);
            choices.setAttribute('aria-describedby', 'ground-runway-help');
            ['Closed', ...group.directions].forEach((option) => {
                const label = document.createElement('label');
                const radio = document.createElement('input');
                radio.type = 'radio';
                radio.name = `ground-runway-${group.id}`;
                radio.value = option.id || '';
                radio.checked = option.id ?
                    this.groundSelectedRunways.includes(option.id) :
                    !group.directions.some((direction) => this.groundSelectedRunways.includes(direction.id));
                radio.onchange = () => {
                    this.groundSelectedRunways = this.readGroundSelection();
                    this.updateGroundSummary();
                };
                label.append(radio, document.createTextNode(option.id ? option.name : 'Closed'));
                choices.append(label);
            });

            row.append(heading, choices);
            container.append(row);
        });
    }

    readGroundSelection() {
        return Array.from(byId('ground-runway-options').querySelectorAll('input[type=radio]:checked'))
            .map((input) => input.value)
            .filter(Boolean);
    }

    updateGroundSummary() {
        if (!this.groundAirport) return;
        const rate = Number(byId('ground-traffic').value);
        const selected = this.readGroundSelection();
        const validation = validateRunwaySelection(this.groundRunways, selected);
        const summary = byId('ground-session-summary');
        summary.querySelector('[data-ground-summary="icao"]').textContent = this.groundAirport.icao.toUpperCase();
        summary.querySelector('[data-ground-summary="name"]').textContent =
            (this.groundAirportInfo && this.groundAirportInfo.name) || this.groundAirport.icao.toUpperCase();
        const center = (this.groundAirport.dataset && this.groundAirport.dataset.center) || this.groundAirport.position;
        summary.querySelector('[data-ground-summary="location"]').textContent =
            (this.groundAirportInfo && this.groundAirportInfo.location) || formatGroundLocation(center);
        const sourceEl = summary.querySelector('[data-ground-summary="source"]');
        if (sourceEl) sourceEl.textContent = this._formatGroundProvider(this.groundAirport);
        const quality = this.groundAirport.dataset && this.groundAirport.dataset.quality;
        const qualityEl = summary.querySelector('[data-ground-summary="quality"]');
        if (qualityEl) {
            qualityEl.textContent = quality ? String(quality.status || 'unknown').toUpperCase() : 'VALIDATED';
        }
        const details = byId('ground-dataset-details');
        if (details && quality && quality.counts) {
            const setDetail = (key, val) => {
                const el = details.querySelector(`[data-ground-detail="${key}"]`);
                if (el) el.textContent = String(val);
            };
            setDetail('sceneryId', quality.sceneryId || '—');
            setDetail('runways', quality.counts.runway || 0);
            setDetail('taxiwayPavement', quality.counts.taxiwayPavement || 0);
            setDetail('taxiwayCentreline', quality.counts.taxiwayCentreline || 0);
            setDetail('parking', quality.counts.namedParkingPosition != null ?
                quality.counts.namedParkingPosition :
                (quality.counts.aircraftParkingPosition || 0));
            setDetail('aprons', quality.counts.apron || 0);
            setDetail('terminals', quality.counts.terminalBuilding || 0);
            setDetail('holding', quality.counts.holdingPosition || 0);
            const warnEl = byId('ground-dataset-warnings');
            if (warnEl) {
                const warnings = quality.warnings || [];
                warnEl.hidden = warnings.length === 0;
                warnEl.textContent = warnings.length ? `Notes: ${warnings.join(' · ')}` : '';
            }
        }
        summary.querySelector('[data-ground-summary="traffic"]').textContent = `${rate}× config only · debug SPAWN`;
        summary.querySelector('[data-ground-summary="runways"]').textContent = validation.valid && validation.selections.length ?
            validation.selections.map((item) => {
                const derived = item.directionNameSource === 'derived-from-geometry' ? '~' : '';

                return `${derived}${item.direction}`;
            }).join(', ') :
            'None';
        saveGroundSessionPreferences({ rate, selectedRunways: validation.valid ? selected : [] });
    }

    startGround() {
        const selected = this.readGroundSelection();
        const validation = validateRunwaySelection(this.groundRunways, selected);
        if (!validation.valid) {
            this.error(validation.error);
            return;
        }

        const traffic = buildGroundTraffic(Number(byId('ground-traffic').value));
        const groundAirportModel = this.groundAirport;
        const center = (groundAirportModel.dataset && groundAirportModel.dataset.center) || groundAirportModel.position;
        const airport = {
            icao: String(groundAirportModel.icao || '').toUpperCase(),
            name: groundAirportModel.name || groundAirportModel.icao,
            position: center,
            center,
            magnetic_north: groundAirportModel.magneticNorth || 0
        };
        const frame = document.createElement('iframe');
        this.generation += 1;
        const token = this.generation;
        this.frame = frame;
        const fail = (error) => {
            if (token !== this.generation || this.page !== 'groundLoading') return;
            this.dispose();
            this.show('groundConfig', 'groundStart');
            this.error(error);
        };

        const trafficModeEl = byId('ground-traffic-mode');
        const controllerRoleEl = byId('ground-controller-role');
        frame.id = 'session-radar';
        frame.title = 'Ground radar simulator';
        frame.session = {
            view: 'ground',
            airport,
            groundAirportModel,
            traffic,
            trafficMode: trafficModeEl ? trafficModeEl.value : 'OPERATIONAL',
            controllerRole: controllerRoleEl ? controllerRoleEl.value : 'COMBINED',
            runways: validation.selections,
            settings: this.settings,
            scopeOptions: this.scopeOptions,
            fail,
            stage: (label) => {
                if (token !== this.generation || this.page !== 'groundLoading') return;
                this.menu.dataset.loadingStage = label;
                const status = this.panel.querySelector('[role=status]');
                if (status) status.textContent = label;
            },
            record: {
                id: `${Date.now()}-${Array.from(crypto.getRandomValues(new Uint32Array(3))).join('-')}`,
                icao: airport.icao.toUpperCase(),
                mode: 'ground',
                traffic
            },
            ready: () => {
                if (token !== this.generation || this.page !== 'groundLoading') return;
                clearTimeout(this.timeout);
                frame.session.record.startedAt = new Date().toISOString();
                this.menu.dataset.currentPage = 'playing';
                this.page = 'playing';
                this.menu.close();
                frame.contentWindow.focus();
            },
            pause: () => {
                if (token !== this.generation || this.page !== 'playing') return;
                frame.session.runtime.pause();
                this.menu.classList.add('in-session');
                this.show('pause');
            }
        };
        this.show('groundLoading');
        frame.session.stage('Building airport movement area');
        this.timeout = setTimeout(() => fail(new Error('Ground radar startup timed out. Retry the session.')), 45000);
        const url = new URL(window.location.href);
        url.searchParams.set('view', 'ground');
        frame.src = url.href;
        document.body.append(frame);
    }

    refreshCatalogue() {
        this.catalogue = buildAirportCatalogue(
            this.classicAirports,
            this.classicAirportDetails,
            navData
        );
        return this.catalogue;
    }

    async loadClassicAirportData(icao) {
        const code = String(icao || '').trim().toUpperCase();
        const entry = this.catalogue.find((a) => a.icao === code);
        const preferred = this.preferredSources.get(code) || (entry && entry.hasBundled ? 'bundled' : 'imported');

        if (preferred === 'imported' && entry && entry.importedRecord) {
            const scope = buildAirportFromImportedRecord(entry.importedRecord, navData);
            if (!scope) throw new Error(`Could not rebuild imported airport ${code}.`);
            return scope;
        }

        const key = code.toLowerCase();
        let data = this.classicAirportDetails.get(key);
        if (!data) {
            data = await json(`assets/airports/${key}.json`);
            this.classicAirportDetails.set(key, data);
        }
        return data;
    }

    configure(airport, mode) {
        const changedImport = mode === 'custom' && (this.importRevision !== this.importer.revision ||
            (this.airport && this.airport.centreSector !== airport.centreSector));
        if (!this.airport || this.modeOfDraft !== mode || this.airport.icao !== airport.icao || changedImport) {
            const runwaysContainer = byId('session-runways-in-use');
            this.runways = runwayModes(airport);
            if (runwaysContainer) {
                runwaysContainer.replaceChildren();
                const arrActive = new Set(
                    Array.isArray(airport.activeArrivalRunways)
                        ? airport.activeArrivalRunways.map((r) => String(r).toUpperCase())
                        : (airport.arrivalRunway ? [String(airport.arrivalRunway).toUpperCase()] : [])
                );
                const depActive = new Set(
                    Array.isArray(airport.activeDepartureRunways)
                        ? airport.activeDepartureRunways.map((r) => String(r).toUpperCase())
                        : (airport.departureRunway ? [String(airport.departureRunway).toUpperCase()] : [])
                );
                (airport.runways || []).forEach((rwy) => {
                    const names = Array.isArray(rwy.name) ? rwy.name : [rwy.name];
                    names.filter(Boolean).forEach((rawName) => {
                        const name = String(rawName).toUpperCase();
                        const row = document.createElement('div');
                        row.className = 'rwy-use-row';
                        row.style.cssText = 'display:flex;align-items:center;gap:12px;padding:3px 0;';
                        const label = document.createElement('span');
                        label.style.minWidth = '72px';
                        label.textContent = `RWY ${name}`;
                        const mkCheck = (role, checked) => {
                            const lbl = document.createElement('label');
                            lbl.style.cssText = 'display:inline-flex;align-items:center;gap:4px;cursor:pointer;';
                            const cb = document.createElement('input');
                            cb.type = 'checkbox';
                            cb.dataset.runwayName = name;
                            cb.dataset.runwayRole = role;
                            cb.checked = checked;
                            cb.addEventListener('change', () => this.publishSetup());
                            lbl.append(cb, document.createTextNode(role === 'arrival' ? 'Arr' : 'Dep'));
                            return lbl;
                        };
                        row.append(label, mkCheck('arrival', arrActive.has(name)), mkCheck('departure', depActive.has(name)));
                        runwaysContainer.append(row);
                    });
                });
            }
            const container = byId('session-frequencies');
            container.replaceChildren();
            this.fields = positions(controllerDraft(airport)).map(([role, entry]) => {
                const group = document.createElement('fieldset');
                const legend = document.createElement('legend');
                legend.textContent = `${role} · ${entry.source}`;
                group.append(legend);
                const fields = {};
                for (const [key, title] of [['callsign', 'Callsign'], ['radioName', 'Spoken name'], ['frequency', 'MHz']]) {
                    const label = document.createElement('label');
                    label.textContent = title;
                    const input = document.createElement('input');
                    input.value = entry[key] || '';
                    label.append(input);
                    group.append(label);
                    fields[key] = input;
                    input.oninput = () => { legend.textContent = `${role} · session override`; };
                }
                container.append(group);
                return fields;
            });
            byId('session-arrivals').checked = true;
            byId('session-departures').checked = false;
            byId('session-vfr').checked = false;
            byId('session-rate').value = '1';
            byId('session-mix').value = '';
            this.updateMix();
        }
        this.importRevision = this.importer.revision;
        this.modeOfDraft = mode;
        this.mode = mode;
        this.airport = airport;
        this.previewSource = null;
        this.show('setup');
        this.publishSetup();
    }

    updateMix() {
        byId('session-mix').disabled = !byId('session-arrivals').checked || !byId('session-departures').checked;
    }

    readControllers() {
        return this.fields.map((row) => ({
            callsign: row.callsign.value, frequency: row.frequency.value, radioName: row.radioName.value
        }));
    }

    readTraffic() {
        return {
            arrivals: byId('session-arrivals').checked,
            departures: byId('session-departures').checked,
            vfr: byId('session-vfr').checked,
            rate: Number(byId('session-rate').value),
            arrivalShare: byId('session-mix').disabled || !byId('session-mix').value ? null : Number(byId('session-mix').value)
        };
    }

    readRunwaysInUse() {
        const container = byId('session-runways-in-use');
        if (!container) return null;
        const arrivals = [...container.querySelectorAll('input[data-runway-role="arrival"]:checked')]
            .map((cb) => cb.dataset.runwayName);
        const departures = [...container.querySelectorAll('input[data-runway-role="departure"]:checked')]
            .map((cb) => cb.dataset.runwayName);
        return {
            arrivals,
            departures,
            arrival: arrivals[0] || (this.airport && this.airport.arrivalRunway),
            departure: departures[0] || (this.airport && this.airport.departureRunway)
        };
    }

    publishSetup() {
        if (this.page !== 'setup') return;
        const flow = this.readRunwaysInUse();
        if (this.previewSource !== this.airport || JSON.stringify(this.previewFlow) !== JSON.stringify(flow) || !this.menu.airportPreview) {
            this.previewSource = this.airport;
            this.previewFlow = flow;
            const regions = navData.getCompatibleRecord('au-airspace', { icao: this.airport.icao });
            this.publishPreview(airportPreview(this.airport, flow, regions));
        }
        const preview = this.menu.airportPreview;
        const controllers = this.readControllers();
        this.menu.sessionSummary = {
            airport: preview.icao, flow: preview.activeFlow, controllers, traffic: this.readTraffic()
        };
        this.menu.dispatchEvent(new CustomEvent('session-summary', { detail: this.menu.sessionSummary }));
    }

    publishPreview(preview) {
        this.menu.airportPreview = preview;
        this.menu.dispatchEvent(new CustomEvent('airport-preview', { detail: preview }));
    }

    start() {
        const traffic = this.readTraffic();
        const fields = this.readControllers();
        const runwayMode = this.readRunwaysInUse();
        const airport = prepareAirport(this.airport, traffic, runwayMode, fields);

        if (Array.isArray(this.sectorAirportsData) && this.sectorAirportsData.length > 1) {
            const perAirportConfigs = {};
            this.sectorAirportsData.forEach(({ icao }) => {
                const key = icao.toLowerCase();
                perAirportConfigs[key] = this.perAirportSettings.get(icao.toUpperCase()) || {};
            });
            airport.sectorAirports = this.sectorAirportsData.map(({ icao, data }, idx) => {
                if (idx === 0) {
                    return { icao, data: prepareAirport(data, traffic, runwayMode, fields) };
                }
                const cfg = perAirportConfigs[icao.toLowerCase()] || {};
                const secFlows = runwayModes(data);
                const secFlow = cfg.runwayFlowIndex != null ? secFlows[cfg.runwayFlowIndex] : null;
                const secTraffic = {
                    ...traffic,
                    arrivals: cfg.arrivalsEnabled !== false,
                    departures: cfg.departuresEnabled !== false,
                    vfr: Boolean(cfg.vfrEnabled),
                    rate: traffic.rate * (cfg.rateMultiplier != null ? Number(cfg.rateMultiplier) : 1)
                };
                if (cfg.delegationMode) {
                    DelegationManager.setMode(icao, cfg.delegationMode);
                }
                return { icao, data: prepareAirport(data, secTraffic, secFlow, cfg.controllerEdits || null) };
            });
            airport.sectorOptions = {
                sectorId: (this.activePresetMeta && this.activePresetMeta.id) || `custom-${airport.icao}`,
                sectorName: (this.activePresetMeta && this.activePresetMeta.name) || `${airport.icao.toUpperCase()} Sector`,
                fictional: this.activePresetMeta ? Boolean(this.activePresetMeta.fictional) : true,
                perAirportConfigs
            };
        }
        const frame = document.createElement('iframe');
        this.generation += 1;
        const token = this.generation;
        this.frame = frame;
        const fail = (error) => {
            if (token !== this.generation || this.page !== 'loading') return;
            this.dispose();
            this.show('setup', 'start');
            this.error(error);
        };
        frame.id = 'session-radar';
        frame.title = 'Air traffic control radar';
        frame.session = {
            airport,
            settings: this.settings,
            navRecords: navData.records,
            scopeOptions: this.scopeOptions,
            fail,
            stage: (label) => {
                if (token !== this.generation || this.page !== 'loading') return;
                this.menu.dataset.loadingStage = label;
                const status = this.panel.querySelector('[role=status]');
                if (status) status.textContent = label;
            },
            record: {
                id: `${Date.now()}-${Array.from(crypto.getRandomValues(new Uint32Array(3))).join('-')}`,
                icao: airport.icao.toUpperCase(),
                mode: this.mode,
                traffic
            },
            ready: () => {
                if (token !== this.generation || this.page !== 'loading') return;
                clearTimeout(this.timeout);
                frame.session.record.startedAt = new Date().toISOString();
                this.menu.dataset.currentPage = 'playing';
                this.page = 'playing';
                this.menu.close();
                frame.contentWindow.focus();
            },
            pause: () => {
                if (token !== this.generation || this.page !== 'playing') return;
                frame.session.runtime.pause();
                this.menu.classList.add('in-session');
                this.show('pause');
            }
        };
        this.show('loading');
        frame.session.stage('Preparing airport');
        this.timeout = setTimeout(() => fail(new Error('Radar startup timed out. Retry the session.')), 45000);
        const url = new URL(window.location.href);
        url.searchParams.set('view', 'radar');
        frame.src = url.href;
        document.body.append(frame);
    }

    goHome() {
        this.endSession();
        this.show('home', 'play');
    }

    endSession() {
        if (this.frame) {
            const { session } = this.frame;
            if (session && session.record && session.runtime && typeof session.runtime.snapshot === 'function') {
                finalizeScore({ ...session.record, ...session.runtime.snapshot(), endedAt: new Date().toISOString() });
            }
        }
        this.dispose();
        this.airport = null;
    }

    dispose() {
        this.generation += 1;
        clearTimeout(this.timeout);
        if (window.speechSynthesis) window.speechSynthesis.cancel();
        if (this.frame) {
            if (this.frame.session.runtime) this.frame.session.runtime.stop();
            this.frame.remove();
            this.frame = null;
        }
        this.menu.classList.remove('in-session');
    }

    addAirportToSector(icao) {
        const upper = String(icao || '').trim().toUpperCase();
        if (!upper) return;
        if (!this.selectedSectorAirports.includes(upper)) {
            this.selectedSectorAirports.push(upper);
        }
        if (!this.perAirportSettings.has(upper)) {
            this.perAirportSettings.set(upper, {
                arrivalsEnabled: true,
                departuresEnabled: true,
                vfrEnabled: false,
                arrivalRateMultiplier: 1,
                departureRateMultiplier: 1,
                delegationMode: DelegationManager.getMode(upper)
            });
        }
        this.activePresetMeta = null;
        this.renderSectorAirports();
    }

    removeAirportFromSector(icao) {
        const upper = String(icao || '').trim().toUpperCase();
        this.selectedSectorAirports = this.selectedSectorAirports.filter((code) => code !== upper);
        this.perAirportSettings.delete(upper);
        this.activePresetMeta = null;
        this.renderSectorAirports();
    }

    makePrimarySectorAirport(icao) {
        const upper = String(icao || '').trim().toUpperCase();
        if (!this.selectedSectorAirports.includes(upper)) {
            this.selectedSectorAirports.unshift(upper);
        } else {
            this.selectedSectorAirports = [upper, ...this.selectedSectorAirports.filter((c) => c !== upper)];
        }
        this.renderSectorAirports();
    }

    applyRegionalPreset(presetId) {
        const preset = getRegionalPresetById(presetId);
        if (!preset) return;
        const known = new Set(this.catalogue.map((c) => c.icao.toUpperCase()));
        const available = preset.airports.filter((code) => known.has(code));
        if (available.length === 0) return;

        this.selectedSectorAirports = available;
        this.activePresetMeta = preset;
        available.forEach((code) => {
            if (!this.perAirportSettings.has(code)) {
                this.perAirportSettings.set(code, {
                    arrivalsEnabled: true,
                    departuresEnabled: true,
                    vfrEnabled: false,
                    arrivalRateMultiplier: 1,
                    departureRateMultiplier: 1
                });
            }
        });
        const select = byId('session-airport');
        if (select) {
            select.value = available[0].toLowerCase();
        }
        this.renderSectorAirports();
        this.updateClassicMeta().catch((error) => this.error(error));
    }

    renderSectorAirports() {
        const container = byId('session-sector-airports');
        if (container) {
            container.replaceChildren();
            this.selectedSectorAirports.forEach((icao, index) => {
                const chip = document.createElement('div');
                chip.className = 'menu-sector-chip';
                const label = document.createElement('span');
                label.textContent = index === 0 ? `${icao} (Primary)` : icao;
                chip.appendChild(label);

                if (index > 0) {
                    const primaryBtn = document.createElement('button');
                    primaryBtn.type = 'button';
                    primaryBtn.className = 'menu-btn-ghost';
                    primaryBtn.textContent = '★';
                    primaryBtn.title = `Make ${icao} primary`;
                    primaryBtn.onclick = () => this.makePrimarySectorAirport(icao);
                    chip.appendChild(primaryBtn);
                }

                const removeBtn = document.createElement('button');
                removeBtn.type = 'button';
                removeBtn.className = 'menu-btn-ghost';
                removeBtn.textContent = '×';
                removeBtn.title = `Remove ${icao}`;
                removeBtn.onclick = () => this.removeAirportFromSector(icao);
                chip.appendChild(removeBtn);

                container.appendChild(chip);
            });
        }

        const addBtn = this.menu.querySelector('[data-action="addSectorAirport"]');
        const currentIcao = (byId('session-airport') && byId('session-airport').value || '').toUpperCase();
        if (addBtn) {
            addBtn.textContent = currentIcao ? `+ Add ${currentIcao} to sector` : '+ Add to sector';
            addBtn.disabled = !currentIcao || this.selectedSectorAirports.includes(currentIcao);
        }

        const configureBtn = this.menu.querySelector('[data-action="configure"]');
        if (configureBtn) {
            configureBtn.textContent = this.selectedSectorAirports.length > 1
                ? `Configure ${this.selectedSectorAirports.length}-airport sector →`
                : 'Configure session →';
        }

        const editBtn = this.menu.querySelector('[data-action="editAirspace"]');
        if (editBtn) {
            const entry = this.catalogue.find((c) => c.icao.toUpperCase() === currentIcao);
            const eligible = Boolean(entry && (entry.hasImported || !DelegationManager.isPublishedProtected({ icao: currentIcao })));
            editBtn.hidden = !currentIcao || !eligible;
        }

        this.menu.dispatchEvent(new CustomEvent('sector-airports-changed', {
            detail: {
                airports: [...this.selectedSectorAirports],
                primaryIcao: this.selectedSectorAirports[0] || ''
            }
        }));
    }

    async configureSector(primaryData, mode) {
        const list = this.selectedSectorAirports.length > 0
            ? this.selectedSectorAirports
            : [primaryData.icao.toUpperCase()];
        const loaded = [{ icao: primaryData.icao.toUpperCase(), data: primaryData }];
        for (let i = 0; i < list.length; i += 1) {
            const code = list[i];
            if (code === primaryData.icao.toUpperCase()) continue;
            try {
                const extraData = await this.loadClassicAirportData(code);
                loaded.push({ icao: code, data: extraData });
            } catch (e) {
                // Ignore unavailable secondary airport in preset
            }
        }
        this.sectorAirportsData = loaded;
        this.configure(primaryData, mode);
        this.renderPerAirportSetup();
    }

    renderPerAirportSetup() {
        const wrap = byId('session-multi-airport-config');
        const listEl = byId('session-multi-airport-list');
        const summaryEl = byId('session-sector-summary');
        if (!wrap || !listEl) return;

        const airports = this.sectorAirportsData || [];
        wrap.hidden = airports.length <= 1;
        if (airports.length <= 1) return;

        listEl.replaceChildren();
        airports.forEach(({ icao, data }, idx) => {
            const cfg = this.perAirportSettings.get(icao) || {
                arrivalsEnabled: true,
                departuresEnabled: true,
                vfrEnabled: false,
                rateMultiplier: 1,
                runwayFlowIndex: 0,
                delegationMode: DelegationManager.getMode(icao),
                controllerEdits: null
            };
            this.perAirportSettings.set(icao, cfg);

            const card = document.createElement('div');
            card.className = 'menu-per-airport-card';

            const head = document.createElement('div');
            head.className = 'menu-per-airport-head';
            head.innerHTML = `<strong>${icao}</strong> <span>${idx === 0 ? 'Primary Airport' : 'Secondary Airport'} · ${data.name || ''}</span>`;
            card.appendChild(head);

            if (idx === 0) {
                const note = document.createElement('p');
                note.className = 'menu-per-airport-note';
                note.textContent = 'Configured using the primary Traffic, Runway operations, and Controller frequencies panels above.';
                card.appendChild(note);
                listEl.appendChild(card);
                return;
            }

            // Traffic toggles & rate
            const trafficRow = document.createElement('div');
            trafficRow.className = 'menu-per-airport-grid';

            const makeCheck = (labelText, checked, onChange) => {
                const lbl = document.createElement('label');
                lbl.className = 'menu-toggle';
                const input = document.createElement('input');
                input.type = 'checkbox';
                input.checked = checked;
                input.onchange = () => onChange(input.checked);
                const span = document.createElement('span');
                span.textContent = labelText;
                lbl.append(input, span);
                return lbl;
            };

            trafficRow.append(
                makeCheck('Arrivals', cfg.arrivalsEnabled !== false, (v) => { cfg.arrivalsEnabled = v; }),
                makeCheck('Departures', cfg.departuresEnabled !== false, (v) => { cfg.departuresEnabled = v; }),
                makeCheck('VFR', Boolean(cfg.vfrEnabled), (v) => { cfg.vfrEnabled = v; })
            );

            const rateField = document.createElement('label');
            rateField.className = 'menu-field';
            rateField.innerHTML = '<span>Traffic rate</span>';
            const rateSel = document.createElement('select');
            [0.5, 1, 1.5, 2, 3, 5].forEach((r) => rateSel.add(new Option(`${r}×`, String(r))));
            rateSel.value = String(cfg.rateMultiplier || 1);
            rateSel.onchange = () => { cfg.rateMultiplier = Number(rateSel.value); };
            rateField.appendChild(rateSel);
            trafficRow.appendChild(rateField);
            card.appendChild(trafficRow);

            // Runway flow
            const flows = runwayModes(data);
            if (flows.length > 0) {
                const rwyField = document.createElement('label');
                rwyField.className = 'menu-field';
                rwyField.innerHTML = '<span>Runway flow</span>';
                const rwySel = document.createElement('select');
                flows.forEach((f, fIdx) => rwySel.add(new Option(f.label || `Flow ${fIdx + 1}`, String(fIdx))));
                rwySel.value = String(cfg.runwayFlowIndex || 0);
                rwySel.onchange = () => { cfg.runwayFlowIndex = Number(rwySel.value); };
                rwyField.appendChild(rwySel);
                card.appendChild(rwyField);
            }

            // Tower Delegation (if eligible)
            if (!DelegationManager.isPublishedProtected(data)) {
                const delField = document.createElement('label');
                delField.className = 'menu-field';
                delField.innerHTML = '<span>Tower / Delegation</span>';
                const delSel = document.createElement('select');
                delSel.add(new Option('Independent AI Tower', 'independent-tower'));
                delSel.add(new Option('Delegated to Approach (Player)', 'delegated-tower'));
                delSel.add(new Option('Uncontrolled (CTAF)', 'uncontrolled'));
                delSel.value = cfg.delegationMode || DelegationManager.getMode(icao);
                delSel.onchange = () => { cfg.delegationMode = delSel.value; };
                delField.appendChild(delSel);
                card.appendChild(delField);
            }

            // Controller frequencies for this airport (including its Tower(s), Approach, Departure, Centre)
            const draft = controllerDraft(data);
            const posList = positions(draft);
            if (!cfg.controllerEdits) {
                cfg.controllerEdits = posList.map(([, entry]) => ({
                    callsign: entry.callsign || '',
                    radioName: entry.radioName || '',
                    frequency: entry.frequency || ''
                }));
            }
            const freqGrid = document.createElement('div');
            freqGrid.className = 'menu-per-airport-freqs';
            posList.forEach(([role], pIdx) => {
                const edit = cfg.controllerEdits[pIdx];
                const fRow = document.createElement('div');
                fRow.className = 'menu-per-airport-freq-row';

                const roleLbl = document.createElement('span');
                roleLbl.className = 'menu-per-airport-role';
                roleLbl.textContent = role;

                const csInput = document.createElement('input');
                csInput.type = 'text';
                csInput.value = edit.callsign;
                csInput.placeholder = 'Callsign';
                csInput.oninput = () => { edit.callsign = csInput.value; };

                const fqInput = document.createElement('input');
                fqInput.type = 'text';
                fqInput.value = edit.frequency;
                fqInput.placeholder = '118.100';
                fqInput.oninput = () => { edit.frequency = fqInput.value; };

                fRow.append(roleLbl, csInput, fqInput);
                freqGrid.appendChild(fRow);
            });
            card.appendChild(freqGrid);

            listEl.appendChild(card);
        });

        if (summaryEl) {
            const presetLabel = this.activePresetMeta && this.activePresetMeta.fictional
                ? `${this.activePresetMeta.name} (Fictional grouping)`
                : 'Custom Multi-Airport Sector';
            summaryEl.textContent = `${presetLabel} · ${airports.length} airports: ${airports.map((a) => a.icao).join(', ')}`;
        }
    }

    renderClassicAirports(preferredIcao = '') {
        const select = byId('session-airport');
        const searchInput = byId('session-airport-search');
        const query = searchInput ? searchInput.value.trim().toLowerCase() : '';
        const current = (preferredIcao || select.value || '').toLowerCase();
        if (!this.catalogue.length && (this.classicAirports.length || navData.records.size)) {
            this.refreshCatalogue();
        }
        const matches = this.catalogue.filter((a) => {
            if (this.classicFilter === 'bundled' && !a.hasBundled) return false;
            if (this.classicFilter === 'saved' && !a.hasImported) return false;
            if (!query) return true;
            return a.icao.toLowerCase().includes(query) || String(a.name || '').toLowerCase().includes(query);
        });
        select.replaceChildren();
        matches.forEach((a) => select.add(new Option(`${a.icao} · ${a.name}`, a.icao.toLowerCase())));
        if (current && matches.some((a) => a.icao.toLowerCase() === current)) {
            select.value = current;
        }
        const presetSelect = byId('session-regional-preset');
        if (presetSelect && presetSelect.options.length <= 1) {
            getRegionalPresets(this.catalogue).forEach((preset) => {
                if (preset.availableAirports.length > 0) {
                    presetSelect.add(new Option(`${preset.name} (${preset.availableAirports.join(', ')})`, preset.id));
                }
            });
        }
        this.renderSectorAirports();
        const emptyEl = byId('session-globe-empty');
        if (emptyEl) {
            emptyEl.hidden = matches.length > 0;
            if (!matches.length) {
                emptyEl.textContent = this.classicFilter === 'saved'
                    ? 'No saved imported airports match this filter.'
                    : 'No airports match the current filter.';
            }
        }
        this.menu.dispatchEvent(new CustomEvent('catalogue-rendered', {
            detail: {
                entries: matches,
                allEntries: this.catalogue,
                selectedIcao: select.value.toUpperCase(),
                filter: this.classicFilter,
                query
            }
        }));
        this.updateClassicMeta().catch((error) => this.error(error));
    }

    async updateClassicMeta() {
        this.renderSectorAirports();
        const meta = byId('session-airport-meta');
        if (!meta) return;
        const select = byId('session-airport');
        const rawIcao = select.value;
        const icao = rawIcao ? rawIcao.toUpperCase() : '';
        const unsaveBox = byId('session-unsave-confirm');
        if (unsaveBox) unsaveBox.hidden = true;
        const unsaveBtn = this.menu.querySelector('[data-action="unsave"]');
        const sourceWrap = byId('session-airport-source-wrap');

        if (!icao) {
            this.publishPreview(null);
            meta.textContent = this.catalogue.length ? 'No matching airports.' : '';
            if (byId('session-selected-icao')) byId('session-selected-icao').textContent = '—';
            if (byId('session-selected-name')) byId('session-selected-name').textContent = 'No airport selected';
            if (byId('session-selected-source-badge')) byId('session-selected-source-badge').hidden = true;
            if (unsaveBtn) unsaveBtn.hidden = true;
            if (sourceWrap) sourceWrap.hidden = true;
            return;
        }

        this.publishPreview(null);
        this.metaRequestId = (this.metaRequestId || 0) + 1;
        const reqId = this.metaRequestId;
        const entry = this.catalogue.find((a) => a.icao === icao);
        const activeSource = this.preferredSources.get(icao) || (entry && entry.hasBundled ? 'bundled' : 'imported');
        const label = entry ? `${entry.icao} · ${entry.name}` : icao;
        meta.textContent = label;

        if (byId('session-selected-icao')) byId('session-selected-icao').textContent = icao;
        if (byId('session-selected-name')) byId('session-selected-name').textContent = (entry && entry.name) || icao;
        const badge = byId('session-selected-source-badge');
        if (badge && entry) {
            badge.hidden = false;
            badge.textContent = activeSource === 'imported' ? 'Saved import' : 'Bundled';
            badge.dataset.sourceType = activeSource;
        }
        if (sourceWrap && entry) {
            sourceWrap.hidden = entry.sourceType !== 'both';
            sourceWrap.querySelectorAll('button[data-source]').forEach((btn) => {
                btn.classList.toggle('is-active', btn.dataset.source === activeSource);
            });
        }
        if (unsaveBtn && entry) {
            unsaveBtn.hidden = !entry.hasImported;
        }

        const details = byId('session-airport-details');
        if (details && entry) {
            const setD = (k, v) => {
                const el = details.querySelector(`[data-detail="${k}"]`);
                if (el) el.textContent = v;
            };
            setD('elevation', entry.elevation != null ? `${Math.round(entry.elevation)} ft` : '—');
            setD('saved', entry.hasImported ? 'Saved in browser' : 'Bundled');
            setD('navdata', entry.airac ? `AIRAC ${entry.airac}` : (activeSource === 'imported' ? 'CIFP' : 'Published'));
            const layers = [
                entry.hasAirspace ? 'Airspace' : null,
                entry.hasTerrain ? 'Terrain' : null
            ].filter(Boolean);
            setD('layers', layers.length ? layers.join(' + ') : 'Standard');
        }

        const data = await this.loadClassicAirportData(icao);
        if (reqId !== this.metaRequestId || this.page !== 'classic' || select.value.toUpperCase() !== icao) return;
        const importedAirspace = navData.getCompatibleRecord('au-airspace', { icao });
        this.publishPreview(airportPreview(data, null, importedAirspace));
        const runways = Array.isArray(data.runways) ? data.runways.map((r) => r.name.join('/')).join(', ') : '';
        const flow = data.arrivalRunway && data.departureRunway ?
            `${data.arrivalRunway} arr / ${data.departureRunway} dep` :
            '';
        meta.textContent = [label, runways && `Runways: ${runways}`, flow && `Default: ${flow}`].filter(Boolean).join(' · ');
    }

    buildSettings() {
        this.keyboardPanel = controlsSettings((values) => {
            this.scopeOptions = values;
            if (this.frame) this.frame.session.runtime.setControls(values);
        });
        $('#radar-preferences').after(this.keyboardPanel);
        this.radarFields = {};
        GAME_OPTION_VALUES.forEach((option) => {
            const label = document.createElement('label');
            label.textContent = option.description;
            const input = document.createElement(option.optionList ? 'select' : 'input');
            if (option.optionList) option.optionList.forEach((o) => input.add(new Option(o.displayLabel, o.value)));
            else { input.type = 'number'; input.min = '0.1'; input.step = 'any'; }
            input.onchange = () => {
                if ((typeof input.reportValidity === 'function' && !input.reportValidity()) || !input.value) return;
                this.settings.radar[option.name] = resolveOption(option, input.value);
                this.applySettings();
            };
            label.append(input);
            byId('radar-preferences').append(label);
            this.radarFields[option.name] = input;
        });
        for (const [id, field] of [['enabled', 'enabled'], ['choice', 'voiceURI'], ['volume', 'volume'], ['rate', 'rate']]) {
            const input = byId(`voice-${id}`);
            input.onchange = () => {
                this.settings[field] = id === 'enabled' ? input.checked : input.value;
                if (id === 'volume' || id === 'rate') this.settings[field] = Number(input.value);
                this.applySettings();
            };
        }
        if (window.speechSynthesis) {
            if (typeof speechSynthesis.addEventListener === 'function') {
                speechSynthesis.addEventListener('voiceschanged', () => this.populateVoices());
            } else {
                speechSynthesis.onvoiceschanged = () => this.populateVoices();
            }
        } else {
            this.menu.querySelector('[data-action=testVoice]').disabled = true;
        }
        this.voiceSettings = new VoiceSettingsView(this.menu, this.settings, () => this.applySettings());
    }

    applySettings() {
        savePreferences(this.settings);
        if (this.frame) this.frame.session.runtime.apply(this.settings);
    }

    populateVoices() {
        const select = byId('voice-choice');
        select.replaceChildren(new Option('System default', ''));
        if (window.speechSynthesis) speechSynthesis.getVoices().forEach((v) => select.add(new Option(v.name, v.voiceURI)));
        select.value = this.settings.voiceURI;
        if (select.selectedIndex === -1) select.selectedIndex = 0;
    }

    renderSettings() {
        this.populateVoices();
        byId('voice-enabled').checked = this.settings.enabled;
        byId('voice-rate').value = this.settings.rate;
        byId('voice-volume').value = this.settings.volume;
        Object.entries(this.radarFields).forEach(([key, input]) => { input.value = this.settings.radar[key]; });
        if (this.voiceSettings) this.voiceSettings.render();
    }
}
