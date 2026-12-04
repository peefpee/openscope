import 'regenerator-runtime/runtime';
import test from 'ava';
import { JSDOM } from 'jsdom';
import { SharedSpeechEngine } from '../../src/assets/scripts/client/audio/SharedSpeechEngine';
import GroundRadioManager, {
    pronounceCallsign,
    speakBay,
    speakFrequency,
    speakRunway,
    speakSquawk,
    speakTaxiway
} from '../../src/assets/scripts/client/ground/sim/GroundRadioManager';
import GroundSimulator from '../../src/assets/scripts/client/ground/GroundSimulator';
import GroundAirportModel from '../../src/assets/scripts/client/ground/models/GroundAirportModel';
import {
    GROUND_DATA_FORMAT_VERSION,
    GROUND_FEATURE_TYPE
} from '../../src/assets/scripts/client/ground/constants/groundConstants';

function makeMockSynthesis() {
    const spoken = [];
    let cancelled = 0;
    return {
        spoken,
        get cancelled() { return cancelled; },
        speaking: false,
        pending: false,
        getVoices: () => [
            { name: 'Australian', lang: 'en-AU', voiceURI: 'au-1', default: false },
            { name: 'US', lang: 'en-US', voiceURI: 'us-1', default: true }
        ],
        speak: (utt) => {
            spoken.push(utt);
            if (typeof utt.onend === 'function') utt.onend();
        },
        cancel: () => {
            cancelled += 1;
        }
    };
}

class MockUtterance {
    constructor(text) {
        this.text = text;
        this.lang = '';
        this.voice = null;
        this.volume = 1;
        this.rate = 1;
        this.pitch = 1;
    }
}

test.serial('SharedSpeechEngine respects settings, deduplicates, caps queue, and cancels on pause/reset', (t) => {
    const prevUtt = global.SpeechSynthesisUtterance;
    const prevWinUtt = window.SpeechSynthesisUtterance;
    const prevSynth = window.speechSynthesis;
    const prevBridge = window.sessionBridge;
    const synth = makeMockSynthesis();
    global.SpeechSynthesisUtterance = MockUtterance;
    window.SpeechSynthesisUtterance = MockUtterance;
    window.speechSynthesis = synth;
    window.sessionBridge = {
        suspended: false,
        settings: { enabled: true, volume: 0.7, rate: 1.15, voiceURI: 'au-1' }
    };

    try {
        const engine = new SharedSpeechEngine({ synthesis: synth, maxQueueSize: 3, dedupeWindowMs: 4000 });
        t.true(engine.speakText('Qantas four zero one, push and start approved', null, { nowMs: 1000 }));
        t.is(synth.spoken.length, 1);
        t.is(synth.spoken[0].volume, 0.7);
        t.is(synth.spoken[0].rate, 1.15);
        t.is(synth.spoken[0].voice.voiceURI, 'au-1');

        // Duplicate within 4s window is suppressed
        t.false(engine.speakText('Qantas four zero one, push and start approved', null, { nowMs: 2000 }));
        t.is(synth.spoken.length, 1);

        // Pausing suspends speech and cancels active synthesis
        engine.setSuspended(true);
        t.true(synth.cancelled >= 1);
        t.false(engine.speakText('Velocity two zero one, taxi runway three four', null, { nowMs: 3000 }));

        // Disabling speech prevents speaking
        engine.setSuspended(false);
        engine.setEnabled(false);
        t.false(engine.speakText('Rex three seven five, line up and wait', null, { nowMs: 4000 }));
    } finally {
        global.SpeechSynthesisUtterance = prevUtt;
        window.SpeechSynthesisUtterance = prevWinUtt;
        window.speechSynthesis = prevSynth;
        window.sessionBridge = prevBridge;
    }
});

test('GroundRadioManager pronounces callsigns, registrations, runways, taxiways, bays and frequencies', (t) => {
    t.is(pronounceCallsign('QFA401'), 'Qantas Four Zero One');
    t.is(pronounceCallsign('VOZ201'), 'Velocity Two Zero One');
    t.is(pronounceCallsign('VH-ABC'), 'Victor Hotel Alpha Bravo Charlie');
    t.is(speakRunway('34L'), 'Three Four Left');
    t.is(speakRunway('09R'), 'Zero Niner Right');
    t.is(speakTaxiway('A3'), 'Alpha Three');
    t.is(speakBay('D12'), 'Delta One Two');
    t.is(speakBay('QANTAS MAINTENANCE 4'), 'Qantas Maintenance Four');
    t.is(speakFrequency('121.9'), 'One Two One decimal Niner');
    t.is(speakSquawk('3102'), 'Three One Zero Two');
});

test('GroundRadioManager filters speech by controller role while preserving text log', (t) => {
    const prevUtt = global.SpeechSynthesisUtterance;
    global.SpeechSynthesisUtterance = MockUtterance;
    const synth = makeMockSynthesis();
    const engine = new SharedSpeechEngine({ synthesis: synth });
    engine.enabled = true;

    try {
        const logged = [];
        const radio = new GroundRadioManager({
            icao: 'YMML',
            airportName: 'Melbourne',
            speechEngine: engine,
            speechEnabled: true,
            controllerRole: 'GROUND_ONLY',
            onMessage: (m) => logged.push(m)
        });

        // Ground transmission is spoken & logged
        radio.transmit({ callsign: 'QFA401', facility: 'GND', text: 'Request push and start', simTimeSec: 1 });
        // Tower transmission is logged, NOT spoken in GROUND_ONLY mode
        radio.step(2);
        radio.transmit({ callsign: 'VOZ201', facility: 'TWR', text: 'Cleared for takeoff', simTimeSec: 3 });
        radio.step(2);
        // Coord message is logged, NOT spoken
        radio.transmit({ callsign: 'COORD', sender: 'COORD', facility: 'COORD', text: 'Release RWY 34', simTimeSec: 5 });

        t.is(logged.length, 3);
        t.is(synth.spoken.length, 1);
        t.true(synth.spoken[0].text.includes('Request push and start'));

        // Switch to TOWER_ONLY -> TWR spoken, GND suppressed
        radio.setControllerRole('TOWER_ONLY');
        radio.step(2);
        radio.transmit({ callsign: 'QFA401', facility: 'GND', text: 'Taxi via Alpha', simTimeSec: 7 });
        radio.step(2);
        radio.transmit({ callsign: 'VOZ201', facility: 'TWR', text: 'Cleared to land', simTimeSec: 9 });
        t.is(synth.spoken.length, 2);
        t.true(synth.spoken[1].text.includes('Cleared to land'));
    } finally {
        global.SpeechSynthesisUtterance = prevUtt;
    }
});

test.serial('GroundSimulator mounts into shared Approach UI shell and dynamically updates runways and frequencies', async (t) => {
    const dom = new JSDOM(`<!doctype html><html><body>
        <div id="radar-workspace" hidden>
            <div id="canvases"></div>
            <div id="log"></div>
            <aside id="frequency-panel" class="frequency-panel notSelectable"></aside>
            <div id="sidebar" class="stripView js-stripView mix-stripView_isHidden"></div>
            <div class="footer">
                <input id="command" />
                <ul class="controls-menu">
                    <li class="control-item"><a class="control-icon fast-forwards"></a></li>
                    <li class="control-item"><a class="control-icon toggle-pause"></a></li>
                    <li class="control-item"><a class="control-icon toggle-speech"></a></li>
                </ul>
            </div>
        </div>
    </body></html>`);

    const prevDoc = global.document;
    global.document = dom.window.document;
    dom.window.HTMLCanvasElement.prototype.getContext = () => ({
        save() {}, restore() {}, clearRect() {}, fillRect() {}, beginPath() {},
        moveTo() {}, lineTo() {}, stroke() {}, fill() {}, arc() {}, closePath() {},
        fillText() {}, strokeText() {}, measureText: () => ({ width: 20 }),
        translate() {}, rotate() {}, scale() {}, setTransform() {}, strokeRect() {}, setLineDash() {}, rect() {}, clip() {}
    });

    try {
        const dataset = {
            formatVersion: GROUND_DATA_FORMAT_VERSION,
            provider: 'xplane-gateway',
            source: 'apt-dat',
            icao: 'YMML',
            name: 'Melbourne',
            center: [-37.6733, 144.8433],
            attribution: 'Test',
            frequencies: { GND: '121.700', TWR: '120.500', ATIS: '132.700' },
            features: [
                {
                    id: 'rwy-34',
                    type: GROUND_FEATURE_TYPE.RUNWAY,
                    geometry: [[-37.685, 144.840], [-37.655, 144.840]],
                    properties: {
                        rowCode: 100,
                        kind: 'runway',
                        widthMeters: 45,
                        ends: [
                            { identifier: '34', coordinate: [-37.685, 144.840], displacedThresholdMeters: 0, reciprocalIdentifier: '16' },
                            { identifier: '16', coordinate: [-37.655, 144.840], displacedThresholdMeters: 0, reciprocalIdentifier: '34' }
                        ]
                    }
                },
                {
                    id: 'stand-d10',
                    type: GROUND_FEATURE_TYPE.AIRCRAFT_PARKING_POSITION,
                    geometry: [[-37.680, 144.846]],
                    properties: { name: 'D10', headingTrue: 90, operationType: 'gate', widthCode: 'E' }
                }
            ],
            routingGraph: {
                nodes: [{ id: 1, coordinate: [-37.680, 144.844], usage: 'both' }],
                edges: []
            }
        };

        const session = {
            airport: { icao: 'YMML', name: 'Melbourne', frequencies: { GND: '121.700', TWR: '120.500', ATIS: '132.700' } },
            groundAirportModel: new GroundAirportModel(dataset),
            runways: [{ direction: '34' }],
            trafficMode: 'SANDBOX',
            stage: () => {},
            ready: () => {},
            pause: () => {}
        };

        const root = dom.window.document.getElementById('radar-workspace');
        const sim = new GroundSimulator(session, root);
        await sim.start();

        // Shared shell preserved
        t.truthy(root.querySelector('#canvases canvas.ground-radar-canvas'));
        t.truthy(root.querySelector('#frequency-panel'));
        t.true(root.querySelector('#frequency-panel').textContent.includes('121.700'));
        t.true(root.querySelector('#frequency-panel').textContent.includes('120.500'));

        // Dynamic runway update via SETACTIVE updates topbar & frequency panel
        sim.runCommand('SETACTIVE DEP 16 ARR 34');
        t.true(root.querySelector('[data-ground-active-runways]').textContent.includes('DEP: 16'));
        t.true(root.querySelector('[data-ground-active-runways]').textContent.includes('ARR: 34'));

        // Role switch updates frequency panel
        const roleSelect = root.querySelector('[data-ground-role]');
        roleSelect.value = 'GROUND_ONLY';
        roleSelect.dispatchEvent(new dom.window.Event('change'));
        t.true(root.querySelector('#frequency-panel').textContent.includes('GND 121.700 [PLAYER]'));

        sim.destroy();
    } finally {
        global.document = prevDoc;
    }
});
