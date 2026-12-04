/* eslint-disable no-underscore-dangle, no-unused-vars, no-undef, global-require */
import $ from 'jquery';
import _get from 'lodash/get';
import _has from 'lodash/has';
import sharedSpeechEngine, { createRandomPilotVoice, selectSpeechVoice } from './audio/SharedSpeechEngine';
import EventTracker from './EventTracker';
import { radio_heading, radio_altitude, radio_spokenText } from './utilities/radioUtilities';
import { STORAGE_KEY } from './constants/storageKeys';
import { SELECTORS } from './constants/selectors';
import { TRACKABLE_EVENT } from './constants/trackableEvents';

/**
 *
 * @function speech_init
 */
function getProp() {
    if (typeof prop !== 'undefined') return prop;
    if (typeof window !== 'undefined') {
        window.prop = window.prop || {};
        return window.prop;
    }
    if (typeof global !== 'undefined') {
        global.prop = global.prop || {};
        return global.prop;
    }
    return {};
}

export const speech_init = () => {
    const p = getProp();
    const enabled = sharedSpeechEngine.init();
    p.speech = {};
    p.speech.synthesis = typeof window !== 'undefined' ? window.speechSynthesis : null;
    p.speech.enabled = enabled;

    if (enabled) {
        $(SELECTORS.DOM_SELECTORS.TOGGLE_SPEECH).addClass(SELECTORS.CLASSNAMES.ACTIVE);
    }
};

export const randomizePilotVoice = () => createRandomPilotVoice();

export const _selectVoice = (pilotVoice, voices) => selectSpeechVoice(pilotVoice, voices);

/**
 *
 * @function speech_say
 * @param sentence
 */
export const speech_say = (sentence, pilotVoice) => {
    if (window.sessionBridge && window.sessionBridge.suspended) return;
    const p = getProp();
    if (p.speech && p.speech.synthesis != null && p.speech.enabled) {
        let textToSay = '';

        for (let i = 0; i < sentence.length; i++) {
            const singleSentence = sentence[i];

            switch (singleSentence.type) {
                case 'callsign':
                    textToSay += ` ${singleSentence.content.getRadioCallsign()} `;
                    break;
                case 'altitude':
                    textToSay += ` ${radio_altitude(singleSentence.content)} `;
                    break;
                case 'speed': case 'heading':
                    textToSay += ` ${radio_heading(singleSentence.content)} `;
                    break;
                case 'text':
                    textToSay += ` ${singleSentence.content} `;
                    break;
                default:
                    break;
            }
        }

        sharedSpeechEngine.synthesis = p.speech.synthesis;
        sharedSpeechEngine.enabled = p.speech.enabled;
        sharedSpeechEngine.speakText(textToSay, pilotVoice, { allowDuplicate: true, forceEnabled: true });
    }
};

/**
 *
 * @function speech_toggle
 */
export const speech_toggle = () => {
    const p = getProp();
    p.speech = p.speech || { synthesis: typeof window !== 'undefined' ? window.speechSynthesis : null, enabled: false };
    const $speechToggleElement = $(SELECTORS.DOM_SELECTORS.TOGGLE_SPEECH);
    p.speech.enabled = !p.speech.enabled;
    sharedSpeechEngine.setEnabled(p.speech.enabled);

    $speechToggleElement.toggleClass(SELECTORS.CLASSNAMES.ACTIVE);

    localStorage[STORAGE_KEY.ATC_SPEECH_ENABLED] = p.speech.enabled;
    const hasClass = $speechToggleElement.hasClass(SELECTORS.CLASSNAMES.ACTIVE);

    EventTracker.recordEvent(TRACKABLE_EVENT.OPTIONS, 'speech', `${hasClass}`);
};
