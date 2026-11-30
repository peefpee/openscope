import test from 'ava';
import {
    SharedInputController,
    SHARED_INPUT_DEFAULTS,
    INPUT_MODE_SCALE,
    applySharedInputSettings,
    createSharedInputSettings,
    isTypingTarget
} from '../../src/assets/scripts/client/input/SharedInputController';
import { SCALE } from '../../src/assets/scripts/client/constants/canvasConstants';
import { installDomAndGlobals } from '../e2e/helpers/domEnv';

const domEnv = installDomAndGlobals();

test.after(() => domEnv.restore());

function cameraMock(panX = 0, panY = 0) {
    return {
        scale: 10,
        _panX: panX,
        _panY: panY,
        zoomCalls: [],
        panCalls: [],
        zoomWithin(zoomIn, minimum, maximum, factor) {
            this.zoomCalls.push({ zoomIn, minimum, maximum, factor });
        },
        zoomReset(defaultZoom) {
            this.zoomCalls.push({ reset: true, defaultZoom });
        },
        updatePan(x, y) {
            this._panX = x;
            this._panY = y;
            this.panCalls.push({ x, y });
        }
    };
}

function withElement(t, run) {
    const element = document.createElement('button');
    const command = document.createElement('input');
    const request = window.requestAnimationFrame;
    const cancel = window.cancelAnimationFrame;
    const hidden = Object.getOwnPropertyDescriptor(document, 'hidden');
    document.body.append(element, command);
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    window.requestAnimationFrame = () => 1;
    window.cancelAnimationFrame = () => {};
    element.tabIndex = 0;
    element.focus();

    try {
        return run({ element, command });
    } finally {
        window.requestAnimationFrame = request;
        window.cancelAnimationFrame = cancel;
        if (hidden) Object.defineProperty(document, 'hidden', hidden);
        else delete document.hidden;
        element.remove();
        command.remove();
    }
}

test('isTypingTarget recognizes command prompts and editable content', (t) => {
    const input = document.createElement('input');
    const textarea = document.createElement('textarea');
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    const canvas = document.createElement('canvas');

    t.true(isTypingTarget(input));
    t.true(isTypingTarget(textarea));
    t.true(isTypingTarget(editable));
    t.false(isTypingTarget(canvas));
    t.false(isTypingTarget(null));
});

test('keyboard camera shortcuts are guarded while typing in the command prompt', (t) => {
    withElement(t, ({ element, command }) => {
        const camera = cameraMock();
        const controller = new SharedInputController({
            element,
            command,
            camera,
            mode: 'APPROACH'
        });

        command.focus();
        const blocked = controller.down({
            code: 'ArrowUp',
            key: 'ArrowUp',
            target: command
        });

        t.false(blocked);
        t.is(controller.held.size, 0);
        t.is(camera.panCalls.length, 0);

        element.focus();
        t.true(controller.down({ code: 'ArrowUp', key: 'ArrowUp', target: element }));
        t.is(controller.held.get('ArrowUp'), 'north');
        controller.destroy();
    });
});

test('keyboard zoom uses mode-specific scaling with one shared binding map', (t) => {
    withElement(t, ({ element, command }) => {
        const approachCamera = cameraMock();
        const groundCamera = cameraMock();
        const approach = new SharedInputController({
            element,
            command,
            camera: approachCamera,
            mode: 'APPROACH'
        });
        const ground = new SharedInputController({
            element,
            command,
            camera: groundCamera,
            mode: 'GROUND'
        });
        const event = { code: 'Minus', key: '-', target: element };

        t.true(approach.down(event));
        t.true(ground.down(event));
        t.is(approachCamera.zoomCalls[0].factor, Math.pow(SCALE.CHANGE_FACTOR, 1));
        t.is(groundCamera.zoomCalls[0].factor, Math.pow(SCALE.CHANGE_FACTOR, INPUT_MODE_SCALE.GROUND.zoomFactorScale));
        t.is(approachCamera.zoomCalls[0].maximum, INPUT_MODE_SCALE.APPROACH.maxZoom);
        t.is(groundCamera.zoomCalls[0].maximum, INPUT_MODE_SCALE.GROUND.maxZoom);
        approach.destroy();
        ground.destroy();
    });
});

test('mouse wheel zoom shares the keyboard settings and respects the typing guard', (t) => {
    withElement(t, ({ element, command }) => {
        const camera = cameraMock();
        const controller = new SharedInputController({
            element,
            command,
            camera,
            mode: 'GROUND'
        });

        t.true(controller.wheel({ deltaY: -100, target: element }));
        t.true(camera.zoomCalls[0].zoomIn);

        t.false(controller.wheel({ deltaY: -100, target: command }));
        t.is(camera.zoomCalls.length, 1);
        controller.destroy();
    });
});

test('drag pan uses the configured button and the controller camera', (t) => {
    withElement(t, ({ element, command }) => {
        const camera = cameraMock();
        const controller = new SharedInputController({
            element,
            command,
            camera,
            mode: 'GROUND',
            getDragButton: () => 'middle'
        });

        t.false(controller.beginDrag({ button: 0, pageX: 10, pageY: 20, target: element }));
        t.true(controller.beginDrag({ button: 1, pageX: 10, pageY: 20, target: element }));
        t.true(controller.drag({ pageX: 30, pageY: 50, target: element }));
        t.deepEqual(camera.panCalls, [{ x: 20, y: 30 }]);
        controller.endDrag();
        t.false(controller.drag({ pageX: 40, pageY: 60, target: element }));
        controller.destroy();
    });
});

test('sessions keep independent camera state and mode scaling', (t) => {
    withElement(t, ({ element, command }) => {
        const firstCamera = cameraMock(1, 2);
        const secondCamera = cameraMock(10, 20);
        const first = new SharedInputController({ element, command, camera: firstCamera, mode: 'APPROACH' });
        const second = new SharedInputController({ element, command, camera: secondCamera, mode: 'GROUND' });

        first.updatePan(3, 4);

        t.deepEqual([firstCamera._panX, firstCamera._panY], [3, 4]);
        t.deepEqual([secondCamera._panX, secondCamera._panY], [10, 20]);
        t.is(createSharedInputSettings('GROUND').panSpeedScale, INPUT_MODE_SCALE.GROUND.panSpeedScale);

        t.is(second.settings.panSpeedScale, INPUT_MODE_SCALE.GROUND.panSpeedScale);
        t.is(second.settings.speed, SHARED_INPUT_DEFAULTS.speed);
        first.destroy();
        second.destroy();
    });
});

test('live shared settings reach existing controllers without replacing mode scaling', (t) => {
    withElement(t, ({ element, command }) => {
        const controller = new SharedInputController({
            element,
            command,
            camera: cameraMock(),
            mode: 'GROUND'
        });

        try {
            applySharedInputSettings({ speed: 500 });

            t.is(controller.settings.speed, 500);
            t.is(controller.settings.panSpeedScale, INPUT_MODE_SCALE.GROUND.panSpeedScale);
            t.is(controller.settings.minZoom, INPUT_MODE_SCALE.GROUND.minZoom);
        } finally {
            controller.destroy();
            applySharedInputSettings(SHARED_INPUT_DEFAULTS);
        }
    });
});
