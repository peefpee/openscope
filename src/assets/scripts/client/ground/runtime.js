import GroundSimulator from './GroundSimulator';
import { applySharedInputSettings } from '../input/SharedInputController';

/**
 * Entry point for Ground Mode sessions. Lives in its own iframe and never
 * instantiates App/AppController, leaving approach sessions unchanged.
 *
 * @param {object} session bridge supplied by session/Menu.js
 * @returns {Promise<GroundSimulator>}
 */
export default async function startGround(session) {
    const bridge = { ...session, paused: false, suspended: false };
    window.sessionBridge = bridge;
    bridge.pause = () => session.pause();

    let simulator = null;
    session.runtime = {
        apply() {},
        setControls: applySharedInputSettings,
        pause() {
            bridge.paused = true;
            bridge.suspended = true;
            if (simulator) simulator.pause();
        },
        resume() {
            bridge.paused = false;
            bridge.suspended = false;
            if (simulator) simulator.resume();
        },
        stop() {
            bridge.paused = false;
            bridge.suspended = true;
            if (simulator) simulator.destroy();
            simulator = null;
        },
        snapshot: () => (
            simulator ?
                simulator.snapshot() :
                {
                    score: 0,
                    events: {},
                    history: [],
                    simulatedSeconds: 0
                }
        )
    };

    try {
        if (session.stage) session.stage('Initializing ground radar');
        const menu = document.getElementById('session-menu');
        if (menu) menu.remove();
        const importer = document.getElementById('dat-import');
        if (importer) importer.remove();
        if (session.scopeOptions) applySharedInputSettings(session.scopeOptions);
        const workspace = document.getElementById('radar-workspace');
        if (!workspace) throw new Error('Ground radar workspace is missing.');

        simulator = new GroundSimulator(session, workspace);
        window.groundSimulator = simulator;
        await simulator.start();

        return simulator;
    } catch (error) {
        session.fail(error);
        return null;
    }
}
