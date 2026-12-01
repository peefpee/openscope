export const FIXED_TICK_SEC = 0.1;
export const ALLOWED_TIME_SCALES = Object.freeze([1, 2, 4]);

/**
 * Deterministic seeded PRNG (Mulberry32).
 * @param {number} seed
 * @returns {Function}
 */
export function createSeededRandom(seed = 1337) {
    let state = (Number(seed) || 1337) >>> 0;

    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;

        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Fixed-timestep simulation clock with pause/resume, 1x/2x/4x acceleration,
 * and deterministic sub-stepping so high speed never skips holding points.
 */
export default class GroundSimulationClock {
    constructor(options = {}) {
        this.fixedDtSec = options.fixedDtSec || FIXED_TICK_SEC;
        this.timeScale = ALLOWED_TIME_SCALES.includes(Number(options.timeScale)) ?
            Number(options.timeScale) :
            1;
        this.simTimeSec = 0;
        this.tickCount = 0;
        this.paused = Boolean(options.paused);
        this.destroyed = false;
        this.onTick = typeof options.onTick === 'function' ? options.onTick : () => {};
        this.onRender = typeof options.onRender === 'function' ? options.onRender : () => {};
        this._accumulator = 0;
        this._lastWallMs = null;
        this._timerId = null;
        this._random = createSeededRandom(options.seed != null ? options.seed : 42);
    }

    random() {
        return this._random();
    }

    setTimeScale(scale) {
        if (ALLOWED_TIME_SCALES.includes(Number(scale))) {
            this.timeScale = Number(scale);
        }

        return this.timeScale;
    }

    pause() {
        this.paused = true;
    }

    resume() {
        if (this.destroyed) return;
        this.paused = false;
        this._lastWallMs = Date.now();
    }

    start() {
        if (this.destroyed || this._timerId !== null) return;
        this._lastWallMs = Date.now();
        this._timerId = setInterval(() => {
            const now = Date.now();
            const wallDtSec = Math.min(0.25, Math.max(0, (now - this._lastWallMs) / 1000));
            this._lastWallMs = now;
            this.advanceWallTime(wallDtSec);
        }, 50);
    }

    /**
     * Advance simulation by `wallDtSec` scaled by `timeScale` in fixed sub-ticks.
     * Useful both in the live loop and in deterministic tests.
     */
    advanceWallTime(wallDtSec) {
        if (this.destroyed || this.paused) return 0;
        const scaled = Math.max(0, Number(wallDtSec) || 0) * this.timeScale;
        this._accumulator += scaled;
        let steps = 0;
        const maxStepsPerFrame = 80;

        while (this._accumulator >= this.fixedDtSec - 1e-9 && steps < maxStepsPerFrame) {
            this.step(this.fixedDtSec);
            this._accumulator -= this.fixedDtSec;
            steps += 1;
        }

        this.onRender(this.simTimeSec, this._accumulator / this.fixedDtSec);

        return steps;
    }

    /**
     * Execute exactly one fixed simulation tick.
     */
    step(dtSec = this.fixedDtSec) {
        if (this.destroyed || this.paused) return;
        this.simTimeSec += dtSec;
        this.tickCount += 1;
        this.onTick(dtSec, this.simTimeSec, this.tickCount);
    }

    /**
     * Advance by `totalSimSec` in deterministic `fixedDtSec` increments.
     */
    stepSeconds(totalSimSec) {
        const count = Math.round(Math.max(0, totalSimSec) / this.fixedDtSec);
        for (let i = 0; i < count; i += 1) {
            this.step(this.fixedDtSec);
        }

        return count;
    }

    stop() {
        if (this._timerId !== null) {
            clearInterval(this._timerId);
            this._timerId = null;
        }
    }

    destroy() {
        this.destroyed = true;
        this.paused = true;
        this.stop();
    }
}
