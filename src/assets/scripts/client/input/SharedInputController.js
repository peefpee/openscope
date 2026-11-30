import $ from 'jquery';
import approachCamera from '../canvas/CanvasStageModel';
import { SCALE } from '../constants/canvasConstants';

const STORAGE_KEY = 'openscope-scope-controls-v1';

/**
 * The single binding configuration shared by Approach and Ground mode.
 * Mode-specific behaviour is expressed through scaling settings, never by
 * duplicating or overriding this binding map.
 */
export const SHARED_INPUT_BINDINGS = Object.freeze({
    north: 'ArrowUp',
    south: 'ArrowDown',
    west: 'ArrowLeft',
    east: 'ArrowRight',
    zoomIn: 'Equal',
    zoomOut: 'Minus',
    centre: 'Home',
    reset: 'Shift+Home',
    centreAircraft: 'Primary+Shift+KeyF',
    pause: 'Escape'
});

export const SHARED_INPUT_DEFAULTS = Object.freeze({
    ...SHARED_INPUT_BINDINGS,
    fast: 'Shift',
    precise: 'Alt',
    editing: 'Off',
    speed: 350,
    fastFactor: 2.5,
    preciseFactor: 0.25,
    minZoom: 1,
    maxZoom: 100,
    panSpeedScale: 1,
    zoomFactorScale: 1
});

export const SHARED_INPUT_LABELS = Object.freeze({
    north: 'Pan north',
    south: 'Pan south',
    west: 'Pan west',
    east: 'Pan east',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    centre: 'Centre airport',
    reset: 'Restore airport view',
    centreAircraft: 'Centre selected aircraft',
    pause: 'Pause / menu',
    editing: 'Pan while editing commands',
    fast: 'Fast pan modifier',
    precise: 'Precise pan modifier',
    speed: 'Pan speed (pixels/s)',
    fastFactor: 'Fast speed multiplier',
    preciseFactor: 'Precise speed multiplier',
    minZoom: 'Minimum zoom',
    maxZoom: 'Maximum zoom'
});

/** Mode-specific scaling and zoom bounds applied to the shared bindings. */
export const INPUT_MODE_SCALE = Object.freeze({
    APPROACH: Object.freeze({
        panSpeedScale: 1,
        zoomFactorScale: 1,
        minZoom: 1,
        maxZoom: 100
    }),
    GROUND: Object.freeze({
        panSpeedScale: 0.6,
        zoomFactorScale: 0.5,
        minZoom: 18,
        maxZoom: 900
    })
});

const MODE_SETTINGS_KEYS = Object.keys(INPUT_MODE_SCALE.APPROACH);
const USER_EDITABLE_KEYS = Object.keys(SHARED_INPUT_DEFAULTS)
    .filter((key) => !MODE_SETTINGS_KEYS.includes(key));
const BUTTON_MAP = Object.freeze({ left: 0, middle: 1, right: 2 });

const controllers = new Set();

/**
 * @function chord
 * @param {Event} event
 * @returns {string}
 */
export function chord(event = {}) {
    return [
        event.ctrlKey || event.metaKey ? 'Primary' : '',
        event.altKey ? 'Alt' : '',
        event.shiftKey ? 'Shift' : '',
        event.code
    ].filter(Boolean).join('+');
}

/**
 * @function modifier
 * @param {Event} event
 * @param {string} key
 * @returns {boolean}
 */
export function modifier(event = {}, key) {
    if (key === 'Shift') return Boolean(event.shiftKey);
    if (key === 'Alt') return Boolean(event.altKey);

    return key === 'Primary' && Boolean(event.ctrlKey || event.metaKey);
}

/**
 * Return true when a keyboard/mouse event originated in a text entry control.
 * Camera shortcuts must never fire while the user is typing.
 *
 * @param {EventTarget|null} target
 * @returns {boolean}
 */
export function isTypingTarget(target) {
    if (!target || !target.tagName) return false;
    const tagName = String(target.tagName).toLowerCase();
    if (['input', 'textarea', 'select'].includes(tagName)) return true;
    if (target.isContentEditable === true) return true;
    if (target.getAttribute && target.getAttribute('contenteditable') === 'true') return true;

    return false;
}

/**
 * @function normaliseButton
 * @param {*} button
 * @returns {number|null}
 */
function normaliseButton(button) {
    if (button == null) return null;
    if (BUTTON_MAP[String(button).toLowerCase()] != null) return BUTTON_MAP[String(button).toLowerCase()];

    const value = Number(button);

    return Number.isInteger(value) && value >= 0 ? value : null;
}

function read() {
    try {
        return { ...SHARED_INPUT_DEFAULTS, ...JSON.parse(localStorage.getItem(STORAGE_KEY)) };
    } catch (error) {
        return { ...SHARED_INPUT_DEFAULTS };
    }
}

const sharedSettings = read();

function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(sharedSettings)); } catch (error) { /* Optional storage. */ }
}

/**
 * Apply settings globally. Live sessions receive the update without replacing
 * their mode-specific scale values.
 *
 * @param {object} values
 */
export function applySharedInputSettings(values) {
    Object.assign(sharedSettings, values || SHARED_INPUT_DEFAULTS);
    controllers.forEach((controller) => controller._syncSharedSettings());
    save();
}

/** @returns {object} snapshot of the globally configured settings. */
export function getSharedInputSettings() {
    return { ...sharedSettings };
}

/**
 * Create an isolated settings object for one session/controller.
 * Session-specific values never mutate the shared defaults.
 *
 * @param {string} mode APPROACH or GROUND
 * @param {object} overrides
 * @returns {object}
 */
export function createSharedInputSettings(mode = 'APPROACH', overrides = {}) {
    const key = String(mode).toUpperCase();
    const scale = INPUT_MODE_SCALE[key] || INPUT_MODE_SCALE.APPROACH;

    return { ...sharedSettings, ...scale, ...overrides };
}

/** Settings UI using the single shared binding configuration. */
export function sharedControlsSettings(onChange = () => {}) {
    const persist = () => { save(); onChange({ ...sharedSettings }); };
    const group = $('<details>').append($('<summary>').text('Radar keyboard controls'));
    const message = $('<p role="status">');
    const fields = {};

    function refresh() {
        Object.keys(fields).forEach((key) => fields[key].val(sharedSettings[key]));
    }

    USER_EDITABLE_KEYS.forEach((key) => {
        let field;
        if (key in SHARED_INPUT_BINDINGS) {
            field = $('<input readonly>').on('keydown', (event) => {
                if (event.key === 'Tab') return;
                event.preventDefault();
                event.stopPropagation();
                if (['Control', 'Shift', 'Alt', 'Meta'].includes(event.key)) return;
                const value = chord(event.originalEvent || event);
                if (Object.keys(SHARED_INPUT_BINDINGS).some((id) => id !== key && sharedSettings[id] === value)) {
                    message.text('This shortcut is already assigned.');
                    return;
                }
                sharedSettings[key] = value;
                persist();
                refresh();
                message.empty();
            });
        } else if (typeof SHARED_INPUT_DEFAULTS[key] === 'number') {
            field = $('<input type="number" min="0.01" step="any">').on('change', () => {
                const value = Number(field.val());
                const positive = Number.isFinite(value) && value > 0;
                const zoomRangeValid = !(key === 'maxZoom' && value < sharedSettings.minZoom) &&
                    !(key === 'minZoom' && value > sharedSettings.maxZoom);
                if (positive && zoomRangeValid) sharedSettings[key] = value;
                persist();
                refresh();
            });
        } else {
            field = $('<select>');
            const choices = key === 'editing' ? ['Off', 'Shift', 'Alt', 'Primary'] : ['Shift', 'Alt', 'Primary'];
            choices.forEach((name) => field.append($('<option>').text(name)));
            field.on('change', () => {
                const value = field.val();
                if ((key === 'fast' && value === sharedSettings.precise) ||
                    (key === 'precise' && value === sharedSettings.fast)) {
                    message.text('Choose different fast and precise modifiers.');
                } else {
                    sharedSettings[key] = value;
                    persist();
                    message.empty();
                }
                refresh();
            });
        }
        fields[key] = field;
        group.append($('<label class="form-element">').append(
            $('<span class="form-label">').text(SHARED_INPUT_LABELS[key]), field
        ));
    });

    refresh();

    return group.append(message, $('<button type="button">').text('Reset radar controls').on('click', () => {
        Object.assign(sharedSettings, SHARED_INPUT_DEFAULTS);
        persist();
        refresh();
        message.empty();
    }));
}

function panFactor(settings, event) {
    if (modifier(event, settings.precise)) return settings.preciseFactor;
    if (modifier(event, settings.fast)) return settings.fastFactor;

    return 1;
}

/**
 * @class SharedInputController
 * Owns every camera input binding (keyboard pan/zoom, wheel zoom, drag/pan,
 * camera navigation). Approach and Ground sessions each construct their own
 * instance with an independent camera adapter and settings snapshot.
 */
export class SharedInputController {
    constructor(options = {}) {
        this.element = options.element || null;
        this.command = options.command || null;
        this.selected = options.selected || (() => null);
        this.airport = options.airport || (() => null);
        this.camera = options.camera || approachCamera;
        this.mode = String(options.mode || 'APPROACH').toUpperCase();
        this.settings = options.settings || createSharedInputSettings(this.mode, options.overrides);
        this.getDragButton = options.getDragButton || (() => 0);
        this.onCentre = options.onCentre || null;
        this.onReset = options.onReset || null;
        this.onPause = options.onPause || null;

        this.held = new Map();
        this.frame = null;
        this.last = null;
        this.factor = 1;
        this.editingPan = false;
        this.isDragging = false;
        this._dragOrigin = [0, 0];
        this._destroyed = false;

        this.stop = this.stop.bind(this);
        this.tick = this.tick.bind(this);
        controllers.add(this);
    }

    /** Replace this controller's settings without affecting other sessions. */
    applySettings(values) {
        Object.assign(this.settings, values || {});

        return this;
    }

    /** Receive live changes from the shared settings without losing mode scale. */
    _syncSharedSettings() {
        Object.keys(sharedSettings).forEach((key) => {
            if (!MODE_SETTINGS_KEYS.includes(key)) this.settings[key] = sharedSettings[key];
        });

        return this;
    }

    /** Override the camera adapter (useful for isolated Ground sessions). */
    setCamera(camera) {
        if (camera) this.camera = camera;

        return this;
    }

    get panX() {
        const { camera } = this;

        const { _panX } = camera;
        return Number.isFinite(_panX) ? _panX : camera.panX;
    }

    get panY() {
        const { camera } = this;

        const { _panY } = camera;
        return Number.isFinite(_panY) ? _panY : camera.panY;
    }

    get scale() {
        return this.camera.scale;
    }

    eligible(event = null) {
        const focused = document.activeElement;
        const editingPan = event ? modifier(event, this.settings.editing) : Boolean(this.editingPan);
        const editingCommand = focused === this.command && editingPan;
        if (isTypingTarget(focused) && !editingCommand) return false;

        return !(window.sessionBridge && window.sessionBridge.suspended) &&
            !document.hidden && !document.querySelector('dialog[open], .dialog.open') &&
            (focused === this.element || focused === document.body || !focused || editingCommand);
    }

    _pointerEligible(event = {}) {
        const original = event.originalEvent || event;
        if (isTypingTarget(original.target || document.activeElement)) return false;

        return !(window.sessionBridge && window.sessionBridge.suspended) &&
            !document.hidden && !document.querySelector('dialog[open], .dialog.open');
    }

    down(event = {}) {
        this.editingPan = modifier(event, this.settings.editing);
        if (!this.eligible(event)) return false;

        const { code } = event;
        const exact = chord(event);
        const panKey = ['north', 'south', 'west', 'east'].find((key) => this.settings[key] === exact ||
            (this.settings[key] === code &&
                (!event.ctrlKey && !event.metaKey || this.editingPan ||
                    this.settings.fast === 'Primary' || this.settings.precise === 'Primary')));
        this.factor = panFactor(this.settings, event);

        if (panKey) {
            this.held.set(code, panKey);
            if (this.frame === null) this.frame = window.requestAnimationFrame(this.tick);

            return true;
        }

        if (document.activeElement === this.command) return false;
        if (['Shift', 'Alt', 'Control', 'Meta'].includes(event.key)) return event.key !== 'Control';

        const action = Object.keys(SHARED_INPUT_BINDINGS)
            .find((key) => this.settings[key] === exact || this.settings[key] === event.key);
        const zoomIn = action === 'zoomIn' ||
            this.settings.zoomIn === 'Equal' && ['+', '='].includes(event.key) && !event.metaKey && !event.ctrlKey;
        const zoomOut = action === 'zoomOut' ||
            this.settings.zoomOut === 'Minus' && ['-', '_'].includes(event.key) && !event.metaKey && !event.ctrlKey;

        if (zoomIn || zoomOut) {
            this.zoom(zoomIn);
        } else if (action === 'centre') {
            if (this.onCentre) this.onCentre();
            else this.updatePan(0, 0);
        } else if (action === 'reset') {
            this.resetZoom();
            if (this.onReset) this.onReset();
            else this.updatePan(0, 0);
        } else if (action === 'centreAircraft') {
            const aircraft = this.selected();
            if (aircraft && aircraft.relativePosition) {
                const [x, y] = aircraft.relativePosition;
                this.updatePan(-x * this.scale, y * this.scale);
            }
        } else if (action === 'pause') {
            if (!this.onPause) return false;
            this.onPause();
        } else return false;

        return true;
    }

    up(event = {}) {
        this.held.delete(event.code);
        this.editingPan = modifier(event, this.settings.editing);
        this.factor = panFactor(this.settings, event);
        if (!this.held.size) this.stop();
    }

    tick(now) {
        if (!this.eligible() || !this.held.size) {
            this.stop();

            return;
        }

        const keys = [...this.held.values()];
        const x = Number(keys.includes('west')) - Number(keys.includes('east'));
        const y = Number(keys.includes('north')) - Number(keys.includes('south'));
        const dt = this.last == null ? 0 : Math.min(now - this.last, 100) / 1000;
        const speed = this.settings.speed * this.settings.panSpeedScale * this.factor;
        const distance = dt * speed / (Math.hypot(x, y) || 1);
        this.last = now;
        if (distance && (x || y)) {
            this.updatePan(this.panX + x * distance, this.panY + y * distance);
        }
        this.frame = window.requestAnimationFrame(this.tick);
    }

    stop() {
        this.held.clear();
        if (this.frame !== null) window.cancelAnimationFrame(this.frame);
        this.frame = null;
        this.last = null;
    }

    destroy() {
        this.stop();
        controllers.delete(this);
        this._destroyed = true;
    }

    zoom(zoomIn) {
        const factor = SCALE.CHANGE_FACTOR ** this.settings.zoomFactorScale;
        this.camera.zoomWithin(
            zoomIn,
            this.settings.minZoom,
            this.settings.maxZoom,
            factor
        );

        return true;
    }

    resetZoom() {
        const airport = this.airport();
        const defaultZoom = airport && airport.data ? airport.data.defaultZoom : undefined;
        this.camera.zoomReset(defaultZoom);

        return true;
    }

    updatePan(x, y) {
        this.camera.updatePan(x, y);

        return true;
    }

    /** Mouse wheel zoom using the same settings and mode scaling as keyboard zoom. */
    wheel(event = {}) {
        const original = event.originalEvent || event;
        if (isTypingTarget(original.target || document.activeElement) || !this.eligible()) return false;

        const hasLegacyDelta = typeof original.wheelDelta === 'number' && original.wheelDelta !== 0;
        const hasLegacyDetail = typeof original.detail === 'number' && original.detail !== 0;
        let zoomIn = Number(original.deltaY) < 0;
        if (hasLegacyDelta) zoomIn = original.wheelDelta > 0;
        else if (hasLegacyDetail) zoomIn = original.detail < 0;

        return this.zoom(zoomIn);
    }

    /** Begin a mouse drag when the configured pan button is pressed. */
    beginDrag(event = {}, button = null) {
        const original = event.originalEvent || event;
        if (!this._pointerEligible(original)) return false;

        const desiredButton = normaliseButton(button == null ? this.getDragButton() : button);
        const eventButton = normaliseButton(original.button != null ? original.button : original.which);
        if (desiredButton != null && eventButton != null && desiredButton !== eventButton) return false;

        this._dragOrigin = [
            (event.pageX != null ? event.pageX : original.clientX) - this.panX,
            (event.pageY != null ? event.pageY : original.clientY) - this.panY
        ];
        this.isDragging = true;

        return true;
    }

    drag(event = {}) {
        if (!this.isDragging || !this._pointerEligible(event)) return false;
        const original = event.originalEvent || event;
        const x = event.pageX != null ? event.pageX : original.clientX;
        const y = event.pageY != null ? event.pageY : original.clientY;

        return this.updatePan(x - this._dragOrigin[0], y - this._dragOrigin[1]);
    }

    endDrag() {
        this.isDragging = false;

        return true;
    }
}
