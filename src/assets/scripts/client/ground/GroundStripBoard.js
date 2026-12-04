export const GROUND_STATUSES = [
    { id: 'preactive', label: 'Preactive' },
    { id: 'cleared', label: 'Cleared' },
    { id: 'pushback', label: 'Pushback' },
    { id: 'taxi', label: 'Taxi' },
    { id: 'holdingPoint', label: 'Holding Point' },
    { id: 'runway', label: 'Runway' }
];

const PLACEHOLDER = '—';

/**
 * @function queueIdFor
 * Maps a strip queue value to one of the six Stage 1 board queue identifiers.
 *
 * @param {object} item
 * @returns {string}
 */
export function queueIdFor(item) {
    const value = String((item && (item.stripQueue || item.status)) || 'PREACTIVE')
        .toLowerCase()
        .replace(/[\s_-]/g, '');

    if (value === 'holdingpoint') return 'holdingPoint';

    return GROUND_STATUSES.some((status) => status.id === value) ? value : 'preactive';
}

/**
 * @function fieldValue
 * @param {*} value
 * @returns {string}
 */
function fieldValue(value) {
    if (value == null || String(value).trim() === '') return PLACEHOLDER;

    return String(value).trim().toUpperCase();
}

const STRIP_FIELDS = [
    { label: 'DEP', get: (item) => item.departureIcao },
    { label: 'DEST', get: (item) => item.destinationIcao },
    { label: 'BAY', get: (item) => item.parkingBayIdentifier || item.bay || item.gate },
    { label: 'RWY', get: (item) => item.assignedRunway },
    { label: 'RULES', get: (item) => item.flightRules },
    { label: 'CLR', get: (item) => item.clearanceStatus },
    { label: 'SID', get: (item) => item.assignedSid },
    { label: 'FL', get: (item) => item.clearedFlightLevel },
    { label: 'TAXI', get: (item) => item.taxiInstruction },
    { label: 'HOLD', get: (item) => item.holdingPoint },
    { label: 'PROC', get: (item) => item.departureProcedure === 'PUSH_AND_START' ? 'PUSH+ST' : (item.departureProcedure === 'STARTUP_ONLY' ? 'START' : null) },
    { label: 'XING', get: (item) => item.crossingStatus },
    { label: 'CTL', get: (item) => item.currentController },
    { label: 'PHASE', get: (item) => item.groundOperationalState }
];

/**
 * Six-column electronic strip board inspired by compact OzStrips/INTAS layouts.
 * Ground-specific state is kept here and in GroundSimulator; approach strip views
 * are untouched.
 */
export default class GroundStripBoard {
    constructor(container, options = {}) {
        this.container = container;
        this.onSelect = options.onSelect || (() => {});
        this.highlightedId = null;
        this.columns = new Map();
        this._renderShell();
    }

    _renderShell() {
        this.container.innerHTML = '';
        this.container.classList.add('ground-strip-board');
        this.container.setAttribute('role', 'group');
        this.container.setAttribute('aria-label', 'Ground electronic flight strip board');

        GROUND_STATUSES.forEach(({ id, label }) => {
            const column = document.createElement('section');
            column.className = `ground-strip-column ground-strip-column--${id}`;
            column.dataset.status = id;

            const header = document.createElement('header');
            header.className = 'ground-strip-column__header stripTitle';
            const title = document.createElement('h2');
            title.className = 'ground-strip-column__title';
            title.id = `ground-strip-title-${id}`;
            title.textContent = label;
            column.setAttribute('aria-labelledby', title.id);
            const count = document.createElement('span');
            count.className = 'ground-strip-count';
            count.setAttribute('aria-label', `${label} strip count`);
            count.textContent = '0';
            header.append(title, count);

            const list = document.createElement('div');
            list.className = 'ground-strip-column__list';
            list.setAttribute('role', 'list');
            list.setAttribute('aria-label', `${label} strips`);

            column.append(header, list);
            this.container.append(column);
            this.columns.set(id, { count, list });
        });
    }

    setHighlighted(id) {
        this.highlightedId = id;
        this.container.querySelectorAll('.ground-strip-item').forEach((strip) => {
            const isActive = strip.dataset.id === id;
            strip.classList.toggle('is-highlighted', isActive);
            strip.setAttribute('aria-pressed', isActive ? 'true' : 'false');
        });
    }

    render(aircraft) {
        const snapshot = aircraft.map((item) => [
            item.id,
            item.stripQueue,
            item.groundOperationalState,
            item.assignedRunway,
            item.parkingBayIdentifier,
            item.taxiInstruction,
            item.holdingPoint,
            item.clearanceStatus,
            item.departureProcedure,
            item.crossingStatus,
            item.conditionalClearance,
            item.currentController,
            (item.warningFlags || []).join(',')
        ].join('|')).join(';');
        if (this._lastSnapshot === snapshot) return;
        this._lastSnapshot = snapshot;

        const grouped = GROUND_STATUSES.reduce((result, status) => {
            result[status.id] = aircraft.filter((item) => queueIdFor(item) === status.id);

            return result;
        }, {});

        this.columns.forEach(({ count, list }, id) => {
            const items = grouped[id] || [];
            const { label } = GROUND_STATUSES.find((status) => status.id === id);
            count.textContent = String(items.length);
            list.innerHTML = '';

            items.forEach((item) => {
                const wrapper = document.createElement('div');
                wrapper.setAttribute('role', 'listitem');
                const strip = document.createElement('button');
                strip.type = 'button';
                const phaseClass = item.operationalPhase === 'ARRIVAL' ? 'is-arrival' : 'is-departure';
                const conflictClass = Array.isArray(item.warningFlags) && item.warningFlags.length > 0 ? 'is-conflict' : '';
                strip.className = `ground-strip-item stripViewItem ${phaseClass} ${conflictClass}`.trim();
                strip.dataset.id = item.id;
                strip.setAttribute(
                    'aria-label',
                    `${item.callsign}, ${item.aircraftType || item.type}, bay ` +
                    `${fieldValue(item.parkingBayIdentifier || item.bay || item.gate)}, ${label}`
                );
                strip.setAttribute('aria-pressed', item.id === this.highlightedId ? 'true' : 'false');
                strip.classList.toggle('is-highlighted', item.id === this.highlightedId);

                const heading = document.createElement('span');
                heading.className = 'ground-strip-item__heading';
                const callsign = document.createElement('span');
                callsign.className = 'ground-strip-item__callsign ground-strip-item__segment';
                callsign.textContent = item.callsign;
                const type = document.createElement('span');
                type.className = 'ground-strip-item__type ground-strip-item__segment';
                const condTag = item.conditionalClearance ? ` · ${item.conditionalClearance}` : '';
                type.textContent = `${item.aircraftType || item.type || PLACEHOLDER}${condTag}`;
                heading.append(callsign, type);

                const fields = document.createElement('span');
                fields.className = 'ground-strip-item__fields';
                STRIP_FIELDS.forEach((field) => {
                    const cell = document.createElement('span');
                    cell.className = 'ground-strip-item__field';
                    cell.dataset.field = field.label.toLowerCase();
                    const name = document.createElement('small');
                    name.textContent = field.label;
                    const value = document.createElement('span');
                    value.textContent = fieldValue(field.get(item));
                    cell.append(name, value);
                    fields.append(cell);
                });

                strip.append(heading, fields);
                strip.addEventListener('click', () => this.onSelect(item.id));
                wrapper.append(strip);
                list.append(wrapper);
            });
        });
    }
}
