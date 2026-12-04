import _get from 'lodash/get';
import { radio_spokenText } from '../utilities/radioUtilities';
import { STORAGE_KEY } from '../constants/storageKeys';
import {
    VOICES,
    LOWER_PITCH,
    HIGHER_PITCH,
    NORMAL_SPEED,
    FASTER_SPEED
} from '../constants/speechConstants';

/**
 * Select a browser voice. A named pilot voice is honoured when installed;
 * otherwise an Australian English voice is preferred, with graceful fallback
 * to any English voice and then the browser default.
 */
export function selectSpeechVoice(pilotVoice, voices) {
    if (!Array.isArray(voices) || voices.length === 0) {
        return null;
    }

    const requestedName = pilotVoice && pilotVoice.voice;
    let voice = typeof requestedName === 'string'
        ? voices.find((candidate) => candidate.name === requestedName || candidate.lang === requestedName)
        : null;

    if (!voice) {
        voice = voices.find((candidate) => /^en[-_]?au$/i.test(candidate.lang || ''));
    }
    if (!voice) {
        voice = voices.find((candidate) => /^en\b/i.test(candidate.lang || ''));
    }
    if (!voice) {
        voice = voices.find((candidate) => candidate.default === true);
    }

    return voice || voices[0];
}

export function createRandomPilotVoice() {
    const voice = VOICES[Math.floor(Math.random() * VOICES.length)];
    const pitch = (Math.random() * (LOWER_PITCH - HIGHER_PITCH) + HIGHER_PITCH).toFixed(1);
    const rate = (Math.random() * (NORMAL_SPEED - FASTER_SPEED) + FASTER_SPEED).toFixed(3);
    return { voice, pitch, rate };
}

/**
 * Shared client-side Text-to-Speech engine used by both Approach Mode and Ground/Tower Mode.
 * Manages settings, single-utterance queuing, duplicate suppression, and lifecycle cleanup.
 */
export class SharedSpeechEngine {
    constructor(options = {}) {
        this.synthesis = options.synthesis || (typeof window !== 'undefined' ? window.speechSynthesis : null);
        this.enabled = false;
        this.suspended = false;
        this.queue = [];
        this.maxQueueSize = options.maxQueueSize || 6;
        this.dedupeWindowMs = options.dedupeWindowMs || 4000;
        this._speaking = false;
        this._watchdogTimer = null;
        this._recentSpoken = new Map();
    }

    init() {
        if (typeof window !== 'undefined') {
            this.synthesis = this.synthesis || window.speechSynthesis || null;
        }
        let legacyEnabled = false;
        try {
            if (typeof localStorage !== 'undefined') {
                legacyEnabled = String(_get(localStorage, STORAGE_KEY.ATC_SPEECH_ENABLED, false)) === 'true';
            }
        } catch (_) {
            legacyEnabled = false;
        }
        const bridgeSettings = typeof window !== 'undefined' && window.sessionBridge && window.sessionBridge.settings;
        this.enabled = bridgeSettings ? Boolean(bridgeSettings.enabled) : legacyEnabled;
        return this.enabled;
    }

    isEnabled() {
        const bridgeSettings = typeof window !== 'undefined' && window.sessionBridge && window.sessionBridge.settings;
        if (bridgeSettings && typeof bridgeSettings.enabled === 'boolean') {
            return bridgeSettings.enabled;
        }
        return this.enabled;
    }

    setEnabled(enabled) {
        this.enabled = Boolean(enabled);
        const bridgeSettings = typeof window !== 'undefined' && window.sessionBridge && window.sessionBridge.settings;
        if (bridgeSettings) {
            bridgeSettings.enabled = this.enabled;
        }
        try {
            if (typeof localStorage !== 'undefined') {
                localStorage[STORAGE_KEY.ATC_SPEECH_ENABLED] = this.enabled;
            }
        } catch (_) {
            // Ignore restricted storage
        }
        if (!this.enabled) {
            this.cancelAll();
        }
        return this.enabled;
    }

    setSuspended(suspended) {
        this.suspended = Boolean(suspended);
        if (this.suspended) {
            this.cancelAll();
        }
    }

    _isSuspended() {
        if (this.suspended) return true;
        return Boolean(typeof window !== 'undefined' && window.sessionBridge && window.sessionBridge.suspended);
    }

    _getSettings() {
        return (typeof window !== 'undefined' && window.sessionBridge && window.sessionBridge.settings) || null;
    }

    _isDuplicate(key, nowMs) {
        for (const [k, ts] of this._recentSpoken.entries()) {
            if (nowMs - ts > this.dedupeWindowMs) {
                this._recentSpoken.delete(k);
            }
        }
        const prev = this._recentSpoken.get(key);
        if (prev != null && (nowMs - prev) <= this.dedupeWindowMs) {
            return true;
        }
        this._recentSpoken.set(key, nowMs);
        return false;
    }

    /**
     * Speak plain or radio-formatted text through the shared synthesis queue.
     * Returns true if queued/spoken, false if suppressed or disabled.
     */
    speakText(text, pilotVoice = null, options = {}) {
        if (!text || !String(text).trim()) return false;
        if (this._isSuspended()) return false;
        if (!options.forceEnabled && !this.isEnabled()) return false;
        if (!this.synthesis || typeof this.synthesis.speak !== 'function') return false;

        const spokenText = options.skipRadioTransform ? String(text).trim() : radio_spokenText(String(text));
        const nowMs = Number.isFinite(options.nowMs) ? options.nowMs : Date.now();
        const dedupeKey = spokenText.toUpperCase();
        if (!options.allowDuplicate && this._isDuplicate(dedupeKey, nowMs)) {
            return false;
        }

        // Cap queue under accelerated simulation speeds (2x / 4x)
        while (this.queue.length >= this.maxQueueSize) {
            this.queue.shift();
        }

        this.queue.push({ spokenText, pilotVoice, forceEnabled: Boolean(options.forceEnabled) });
        this._pump();
        return true;
    }

    _pump() {
        if (this._speaking || this.queue.length === 0) return;
        const item = this.queue.shift();
        if (this._isSuspended() || (!item.forceEnabled && !this.isEnabled()) || !this.synthesis) {
            this.queue = [];
            return;
        }
        const UtteranceCtor = typeof window !== 'undefined' && window.SpeechSynthesisUtterance
            ? window.SpeechSynthesisUtterance
            : (typeof global !== 'undefined' && global.SpeechSynthesisUtterance);

        if (typeof UtteranceCtor !== 'function') {
            this._speaking = false;
            return;
        }

        const utterance = new UtteranceCtor(item.spokenText);
        const settings = this._getSettings();
        const voices = typeof this.synthesis.getVoices === 'function' ? this.synthesis.getVoices() : [];
        const preferred = settings && settings.voiceURI && Array.isArray(voices)
            ? voices.find((v) => v.voiceURI === settings.voiceURI)
            : null;
        const selectedVoice = preferred || selectSpeechVoice(item.pilotVoice, voices);

        utterance.lang = (selectedVoice && selectedVoice.lang) || 'en-AU';
        utterance.voice = selectedVoice || null;
        utterance.volume = settings && Number.isFinite(Number(settings.volume)) ? Number(settings.volume) : 1;
        utterance.rate = settings && Number.isFinite(Number(settings.rate))
            ? Number(settings.rate)
            : ((item.pilotVoice && Number(item.pilotVoice.rate)) || 1.0);
        utterance.pitch = (item.pilotVoice && Number(item.pilotVoice.pitch)) || 1.0;

        this._speaking = true;
        if (this._watchdogTimer) clearTimeout(this._watchdogTimer);
        const finish = () => {
            if (this._watchdogTimer) {
                clearTimeout(this._watchdogTimer);
                this._watchdogTimer = null;
            }
            this._speaking = false;
            this._pump();
        };
        this._watchdogTimer = setTimeout(finish, 15000);
        utterance.onend = finish;
        utterance.onerror = finish;

        try {
            this.synthesis.speak(utterance);
            // If synthesis is a synchronous mock (not actively speaking/pending), reset speaking flag
            if (!this.synthesis.speaking && !this.synthesis.pending) {
                if (this._watchdogTimer) {
                    clearTimeout(this._watchdogTimer);
                    this._watchdogTimer = null;
                }
                this._speaking = false;
            }
        } catch (_) {
            if (this._watchdogTimer) {
                clearTimeout(this._watchdogTimer);
                this._watchdogTimer = null;
            }
            this._speaking = false;
        }
    }

    cancelAll() {
        this.queue = [];
        this._speaking = false;
        if (this._watchdogTimer) {
            clearTimeout(this._watchdogTimer);
            this._watchdogTimer = null;
        }
        if (this.synthesis && typeof this.synthesis.cancel === 'function') {
            try {
                this.synthesis.cancel();
            } catch (_) {
                // Ignore synthesis cancel errors
            }
        }
    }

    reset() {
        this.cancelAll();
        this._recentSpoken.clear();
    }
}

const sharedSpeechEngine = new SharedSpeechEngine();
export default sharedSpeechEngine;
