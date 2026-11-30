const STORAGE_KEY = 'openscope.ground.session.v1';

export const TRAFFIC_OPTIONS = [0.5, 1, 1.5, 2, 3, 5];

function storage() {
    if (typeof localStorage === 'undefined') {
        return null;
    }
    try {
        localStorage.setItem('openscope.ground.storageProbe', '1');
        localStorage.removeItem('openscope.ground.storageProbe');

        return localStorage;
    } catch (error) {
        return null;
    }
}

/**
 * Compatibility shape with classic sessions: traffic is passed to the ground
 * frame using the same `{ arrivals, departures, vfr, rate, arrivalShare }` object.
 *
 * @function buildGroundTraffic
 * @param {number} rate
 * @returns {object}
 */
export function buildGroundTraffic(rate) {
    const value = TRAFFIC_OPTIONS.includes(Number(rate)) ? Number(rate) : 1;

    return {
        arrivals: true,
        departures: true,
        vfr: false,
        rate: value,
        arrivalShare: null
    };
}

/**
 * @function loadGroundSessionPreferences
 * @returns {{rate: number, selectedRunways: Array<string>}}
 */
export function loadGroundSessionPreferences() {
    const store = storage();
    if (!store) {
        return { rate: 1, selectedRunways: [] };
    }
    try {
        const parsed = JSON.parse(store.getItem(STORAGE_KEY) || '{}');
        const rate = TRAFFIC_OPTIONS.includes(Number(parsed.rate)) ? Number(parsed.rate) : 1;
        const selectedRunways = Array.isArray(parsed.selectedRunways) ?
            parsed.selectedRunways.filter((id) => typeof id === 'string') :
            [];

        return { rate, selectedRunways };
    } catch (error) {
        return { rate: 1, selectedRunways: [] };
    }
}

/**
 * @function saveGroundSessionPreferences
 * @param {{rate: number, selectedRunways: Array<string>}} preferences
 * @returns {void}
 */
export function saveGroundSessionPreferences(preferences) {
    const store = storage();
    if (!store) {
        return;
    }
    const rate = TRAFFIC_OPTIONS.includes(Number(preferences && preferences.rate)) ?
        Number(preferences.rate) :
        1;
    const selectedRunways = preferences && Array.isArray(preferences.selectedRunways) ?
        preferences.selectedRunways :
        [];
    try {
        store.setItem(STORAGE_KEY, JSON.stringify({ rate, selectedRunways }));
    } catch (error) {
        // Preference persistence is best-effort; the session remains usable.
    }
}
