/**
 * Renders Ground/Tower controller frequencies and runtime runway status
 * into Approach Mode's shared `#frequency-panel` element.
 */
export default class GroundFrequencyPanel {
    constructor(container, options = {}) {
        this.container = container;
        this.onComposeContact = typeof options.onComposeContact === 'function' ? options.onComposeContact : () => {};
        this._lastSnap = '';
    }

    _extractFrequencies(traffic, sessionAirport) {
        const raw = (sessionAirport && sessionAirport.frequencies) ||
            (traffic && traffic.groundAirport && traffic.groundAirport.dataset && traffic.groundAirport.dataset.frequencies) ||
            {};

        const pick = (keys) => {
            for (let i = 0; i < keys.length; i += 1) {
                const v = raw[keys[i]];
                if (v != null && String(v).trim() !== '') return String(v).trim();
            }
            return null;
        };

        return {
            CLR: pick(['CLR', 'DEL', 'CLEARANCE', 'clearance']),
            GND: pick(['GND', 'GROUND', 'ground']),
            TWR: pick(['TWR', 'TOWER', 'tower']),
            DEP: pick(['DEP', 'DEPARTURE', 'APP', 'departure']),
            ATIS: pick(['ATIS', 'atis'])
        };
    }

    render(traffic, sessionAirport = null) {
        if (!this.container || !traffic) return;
        const icao = traffic.departureIcao || 'AIRPORT';
        const role = traffic.delegation ? traffic.delegation.role : 'COMBINED';
        const clrEnabled = Boolean(traffic.clearanceDelivery && traffic.clearanceDelivery.enabled);
        const clrAi = Boolean(traffic.clearanceDelivery && traffic.clearanceDelivery.aiControlled);
        const freqs = this._extractFrequencies(traffic, sessionAirport);
        const simTime = traffic.clock ? Math.floor(traffic.clock.simTimeSec) : 0;
        const runways = traffic.runwayManager ? traffic.runwayManager.getSummary(simTime) : [];
        const atisLetter = traffic.weatherService ? traffic.weatherService.getAtisLetter() : 'A';

        const snap = JSON.stringify({
            icao,
            role,
            clrEnabled,
            clrAi,
            atisLetter,
            freqs,
            rwys: runways.map((r) => [r.name, r.ownership, r.status, r.activeDeparture, r.activeArrival, r.lastOperation ? r.lastOperation.wakeCategory : null])
        });
        if (snap === this._lastSnap) return;
        this._lastSnap = snap;

        while (this.container.firstChild) this.container.removeChild(this.container.firstChild);

        const activeHeader = document.createElement('div');
        activeHeader.className = 'frequency-panel-active';
        const activeLabel = role === 'GROUND_ONLY'
            ? `${icao} GND${freqs.GND ? ` ${freqs.GND}` : ''} [PLAYER]`
            : (role === 'TOWER_ONLY'
                ? `${icao} TWR${freqs.TWR ? ` ${freqs.TWR}` : ''} [PLAYER]`
                : `${icao} GND/TWR [COMBINED]`);
        activeHeader.textContent = `Active: ${activeLabel}`;
        this.container.append(activeHeader);

        const group = document.createElement('div');
        group.className = 'frequency-panel-group';
        const ul = document.createElement('ul');

        const positions = [
            { role: 'GND', label: 'Ground', freq: freqs.GND, player: role !== 'TOWER_ONLY' },
            { role: 'TWR', label: 'Tower', freq: freqs.TWR, player: role !== 'GROUND_ONLY' }
        ];
        if (clrEnabled) {
            positions.unshift({ role: 'CLR', label: 'Delivery', freq: freqs.CLR, player: !clrAi });
        }
        if (freqs.DEP) {
            positions.push({ role: 'DEP', label: 'Departure', freq: freqs.DEP, player: false });
        }
        positions.push({ role: 'ATIS', label: `ATIS ${atisLetter}`, freq: freqs.ATIS, player: false, isAtis: true });

        positions.forEach((pos) => {
            const li = document.createElement('li');
            li.className = 'frequency-panel-row';
            const tag = pos.isAtis ? '' : (pos.player ? ' [PLAYER]' : ' [AI]');
            const freqStr = pos.freq ? ` ${pos.freq}` : '';
            li.textContent = `${pos.label}${freqStr}${tag}`;
            if (!pos.player && !pos.isAtis) {
                li.addEventListener('click', () => this.onComposeContact(pos.role, pos.freq));
            }
            ul.append(li);
        });

        group.append(ul);
        this.container.append(group);

        if (runways.length > 0) {
            const rwyGroup = document.createElement('div');
            rwyGroup.className = 'frequency-panel-group';
            const title = document.createElement('strong');
            title.textContent = 'Runways';
            const rUl = document.createElement('ul');
            runways.forEach((r) => {
                const li = document.createElement('li');
                li.className = 'frequency-panel-row';
                const mode = [
                    r.activeDeparture ? `DEP ${r.activeDeparture}` : null,
                    r.activeArrival ? `ARR ${r.activeArrival}` : null
                ].filter(Boolean).join('/');
                const wake = r.lastOperation && r.lastOperation.elapsedSec <= 180
                    ? ` · W:${r.lastOperation.wakeCategory}`
                    : '';
                li.textContent = `${r.name} ${mode || r.ownership}${wake}`;
                rUl.append(li);
            });
            rwyGroup.append(title, rUl);
            this.container.append(rwyGroup);
        }

        this.container.style.display = 'block';
    }
}
