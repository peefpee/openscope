import { angleDiffDegrees } from './GroundAircraftPerformance';

const ATIS_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export default class GroundWeatherService {
    constructor(options = {}) {
        this.icao = String(options.icao || 'YMML').trim().toUpperCase();
        this.atisIndex = 0;
        this.source = 'STATIC';
        this.transitionAltitudeFt = Number(options.transitionAltitudeFt || (this.icao.startsWith('K') ? 18000 : 10000));
        this.weather = {
            windDirDeg: Number.isFinite(Number(options.windDirDeg)) ? Number(options.windDirDeg) : 160,
            windSpeedKts: Number.isFinite(Number(options.windSpeedKts)) ? Number(options.windSpeedKts) : 12,
            windGustKts: Number.isFinite(Number(options.windGustKts)) ? Number(options.windGustKts) : 0,
            visibilityKm: Number.isFinite(Number(options.visibilityKm)) ? Number(options.visibilityKm) : 10,
            temperatureC: Number.isFinite(Number(options.temperatureC)) ? Number(options.temperatureC) : 20,
            qnhHpa: Number.isFinite(Number(options.qnhHpa)) ? Number(options.qnhHpa) : 1013,
            phenomena: options.phenomena || 'CAVOK'
        };
        this.lastMetarError = null;
    }

    getAtisLetter() {
        return ATIS_LETTERS[this.atisIndex % ATIS_LETTERS.length];
    }

    advanceAtisLetter() {
        this.atisIndex = (this.atisIndex + 1) % ATIS_LETTERS.length;
        return this.getAtisLetter();
    }

    setWeather(updates = {}) {
        let significantChange = false;
        if (updates.windDirDeg != null && Number.isFinite(Number(updates.windDirDeg))) {
            const next = ((Number(updates.windDirDeg) % 360) + 360) % 360;
            if (Math.abs(angleDiffDegrees(next, this.weather.windDirDeg)) >= 15) significantChange = true;
            this.weather.windDirDeg = next;
        }
        if (updates.windSpeedKts != null && Number.isFinite(Number(updates.windSpeedKts))) {
            const next = Math.max(0, Number(updates.windSpeedKts));
            if (Math.abs(next - this.weather.windSpeedKts) >= 5) significantChange = true;
            this.weather.windSpeedKts = next;
        }
        if (updates.windGustKts != null && Number.isFinite(Number(updates.windGustKts))) {
            this.weather.windGustKts = Math.max(0, Number(updates.windGustKts));
        }
        if (updates.visibilityKm != null && Number.isFinite(Number(updates.visibilityKm))) {
            const next = Math.max(0.1, Number(updates.visibilityKm));
            if (Math.abs(next - this.weather.visibilityKm) >= 2) significantChange = true;
            this.weather.visibilityKm = next;
        }
        if (updates.temperatureC != null && Number.isFinite(Number(updates.temperatureC))) {
            this.weather.temperatureC = Number(updates.temperatureC);
        }
        if (updates.qnhHpa != null && Number.isFinite(Number(updates.qnhHpa))) {
            const next = Math.round(Number(updates.qnhHpa));
            if (Math.abs(next - this.weather.qnhHpa) >= 2) significantChange = true;
            this.weather.qnhHpa = next;
        }
        if (updates.phenomena != null) {
            const next = String(updates.phenomena).trim().toUpperCase() || 'CAVOK';
            if (next !== this.weather.phenomena) significantChange = true;
            this.weather.phenomena = next;
        }
        if (updates.atisLetter) {
            const idx = ATIS_LETTERS.indexOf(String(updates.atisLetter).trim().toUpperCase());
            if (idx >= 0) this.atisIndex = idx;
        } else if (significantChange) {
            this.advanceAtisLetter();
        }
        this.source = updates.source || 'CUSTOM';
        return this.weather;
    }

    fetchLiveMetar(fetchFn = null) {
        const doFetch = fetchFn || (typeof fetch === 'function' ? fetch : null);
        if (!doFetch) {
            this.lastMetarError = 'Fetch API unavailable; using static weather.';
            return Promise.resolve({ ok: false, fallback: true, error: this.lastMetarError, weather: this.weather });
        }

        return Promise.resolve()
            .then(() => doFetch(`/api/weather/metar/${this.icao}`))
            .then((resp) => {
                if (!resp || !resp.ok) {
                    throw new Error(`METAR HTTP ${resp ? resp.status : 'ERROR'}`);
                }
                return resp.json();
            })
            .then((data) => {
                if (!data || typeof data !== 'object') {
                    throw new Error('Malformed METAR payload');
                }
                this.setWeather({ ...data, source: 'METAR' });
                this.lastMetarError = null;
                return { ok: true, fallback: false, weather: this.weather };
            })
            .catch((err) => {
                this.lastMetarError = (err && err.message) || 'Live METAR unavailable';
                return { ok: false, fallback: true, error: this.lastMetarError, weather: this.weather };
            });
    }

    recommendRunway(runwayDirections = []) {
        if (!Array.isArray(runwayDirections) || runwayDirections.length === 0) return null;
        let best = null;
        let bestHeadwind = -Infinity;
        runwayDirections.forEach((dir) => {
            const diffRad = (angleDiffDegrees(this.weather.windDirDeg, dir.bearing) * Math.PI) / 180;
            const headwind = this.weather.windSpeedKts * Math.cos(diffRad);
            if (headwind > bestHeadwind) {
                bestHeadwind = headwind;
                best = dir.name;
            }
        });
        return best;
    }

    generateAtis({
        activeDepartures = [],
        activeArrivals = [],
        closedRunways = [],
        closedTaxiways = []
    } = {}) {
        const letter = this.getAtisLetter();
        const windDir = String(Math.round(this.weather.windDirDeg)).padStart(3, '0');
        const windSpd = String(Math.round(this.weather.windSpeedKts)).padStart(2, '0');
        const gustText = this.weather.windGustKts > this.weather.windSpeedKts
            ? `G${String(Math.round(this.weather.windGustKts)).padStart(2, '0')}`
            : '';
        const visText = this.weather.visibilityKm >= 10 ? '10KM OR MORE' : `${this.weather.visibilityKm}KM`;
        const depText = activeDepartures.length ? activeDepartures.join(', ') : 'NONE';
        const arrText = activeArrivals.length ? activeArrivals.join(', ') : 'NONE';
        const closures = [];
        if (closedRunways.length) closures.push(`CLOSED RWY: ${closedRunways.join(', ')}`);
        if (closedTaxiways.length) closures.push(`CLOSED TWY: ${closedTaxiways.join(', ')}`);

        const parts = [
            `${this.icao} ATIS INFO ${letter}`,
            `EXP DEP RWY ${depText} ARR RWY ${arrText}`,
            `WIND ${windDir}/${windSpd}${gustText}KT`,
            `VIS ${visText} ${this.weather.phenomena}`,
            `TEMP ${this.weather.temperatureC}C QNH ${this.weather.qnhHpa}`,
            `TRANSITION ALT ${this.transitionAltitudeFt}FT`
        ];
        if (closures.length) parts.push(closures.join(' '));
        parts.push(`ADVISE ON INITIAL CONTACT YOU HAVE INFO ${letter}`);

        return {
            letter,
            icao: this.icao,
            weather: { ...this.weather },
            text: parts.join('. ') + '.'
        };
    }
}
