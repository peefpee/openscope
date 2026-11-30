import {
    SharedInputController,
    SHARED_INPUT_BINDINGS,
    SHARED_INPUT_DEFAULTS,
    SHARED_INPUT_LABELS,
    INPUT_MODE_SCALE,
    applySharedInputSettings,
    createSharedInputSettings,
    getSharedInputSettings,
    isTypingTarget,
    sharedControlsSettings
} from '../input/SharedInputController';

/**
 * Backwards-compatible facade over the shared camera input controller.
 * New code should import SharedInputController directly; existing callers keep
 * the ScopeControls name and method signatures.
 */
export {
    SHARED_INPUT_BINDINGS,
    SHARED_INPUT_DEFAULTS,
    SHARED_INPUT_LABELS,
    INPUT_MODE_SCALE,
    applySharedInputSettings,
    createSharedInputSettings,
    getSharedInputSettings,
    isTypingTarget,
    sharedControlsSettings
};

export function applyScopeControls(values) {
    applySharedInputSettings(values);
}

export function controlsSettings(onChange = () => {}) {
    return sharedControlsSettings(onChange);
}

export class ScopeControls {
    constructor(element, command, selected, airport, options = {}) {
        this._controller = new SharedInputController({
            element,
            command,
            selected,
            airport,
            mode: options.mode || 'APPROACH',
            ...options
        });

        this.stop = this._controller.stop.bind(this._controller);
        this.tick = this._controller.tick.bind(this._controller);
    }

    get element() {
        return this._controller.element;
    }

    get command() {
        return this._controller.command;
    }

    get held() {
        return this._controller.held;
    }

    get frame() {
        return this._controller.frame;
    }

    get last() {
        return this._controller.last;
    }

    set last(value) {
        this._controller.last = value;
    }

    get settings() {
        return this._controller.settings;
    }

    get selected() {
        return this._controller.selected;
    }

    set selected(value) {
        this._controller.selected = value;
    }

    get airport() {
        return this._controller.airport;
    }

    set airport(value) {
        this._controller.airport = value;
    }

    get editingPan() {
        return this._controller.editingPan;
    }

    set editingPan(value) {
        this._controller.editingPan = value;
    }

    get factor() {
        return this._controller.factor;
    }

    set factor(value) {
        this._controller.factor = value;
    }

    eligible() {
        return this._controller.eligible();
    }

    down(event) {
        return this._controller.down(event);
    }

    up(event) {
        return this._controller.up(event);
    }

    wheel(event) {
        return this._controller.wheel(event);
    }

    beginDrag(event, button) {
        return this._controller.beginDrag(event, button);
    }

    drag(event) {
        return this._controller.drag(event);
    }

    endDrag() {
        return this._controller.endDrag();
    }

    resetZoom() {
        return this._controller.resetZoom();
    }

    applySettings(values) {
        this._controller.applySettings(values);

        return this;
    }

    destroy() {
        this._controller.destroy();
    }
}
