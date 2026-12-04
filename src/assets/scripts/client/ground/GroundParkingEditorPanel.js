export default class GroundParkingEditorPanel {
    constructor({ traffic, onFeedback = () => {}, onClose = () => {} }) {
        this.traffic = traffic;
        this.onFeedback = onFeedback;
        this.onClose = onClose;
        this.selectedStandIds = new Set();
        this.searchQuery = '';
        this._undoStack = [];
        this._redoStack = [];
        this.element = this._build();
        this.refresh();
    }

    _build() {
        const panel = document.createElement('section');
        panel.className = 'ground-parking-editor';
        panel.dataset.groundParkingEditor = '';
        panel.hidden = true;
        panel.style.cssText = [
            'position:fixed',
            'top:56px',
            'right:16px',
            'width:360px',
            'max-height:calc(100vh - 120px)',
            'overflow-y:auto',
            'background:rgba(15,23,42,0.96)',
            'border:1px solid #334155',
            'border-radius:8px',
            'padding:12px',
            'color:#e2e8f0',
            'font-size:12px',
            'z-index:40',
            'box-shadow:0 10px 30px rgba(0,0,0,0.5)',
            'display:none'
        ].join(';');

        const header = document.createElement('div');
        header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;';
        const title = document.createElement('strong');
        title.textContent = 'Parking Stand Editor';
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.textContent = 'Close';
        closeBtn.addEventListener('click', () => {
            this.setVisible(false);
            this.onClose();
        });
        header.append(title, closeBtn);

        this.unmatchedBanner = document.createElement('div');
        this.unmatchedBanner.hidden = true;
        this.unmatchedBanner.style.cssText = 'background:#78350f;color:#fef3c7;padding:6px 8px;border-radius:4px;margin-bottom:8px;';

        const searchRow = document.createElement('div');
        searchRow.style.cssText = 'display:flex;gap:6px;margin-bottom:8px;';
        this.searchInput = document.createElement('input');
        this.searchInput.type = 'search';
        this.searchInput.placeholder = 'Search stand (e.g. B21, GA1)';
        this.searchInput.dataset.parkingSearch = '';
        this.searchInput.style.cssText = 'flex:1;padding:4px 6px;background:#0f172a;color:#e2e8f0;border:1px solid #475569;border-radius:4px;';
        this.searchInput.addEventListener('input', () => {
            this.searchQuery = this.searchInput.value.trim().toUpperCase();
            this._renderList();
        });
        const selectAllBtn = document.createElement('button');
        selectAllBtn.type = 'button';
        selectAllBtn.textContent = 'All';
        selectAllBtn.addEventListener('click', () => {
            this._filteredStands().forEach((s) => this.selectedStandIds.add(s.standId));
            this._renderList();
            this._syncFormFromSelection();
        });
        const clearSelBtn = document.createElement('button');
        clearSelBtn.type = 'button';
        clearSelBtn.textContent = 'Clear';
        clearSelBtn.addEventListener('click', () => {
            this.selectedStandIds.clear();
            this._renderList();
            this._syncFormFromSelection();
        });
        searchRow.append(this.searchInput, selectAllBtn, clearSelBtn);

        this.listEl = document.createElement('div');
        this.listEl.dataset.parkingList = '';
        this.listEl.style.cssText = 'max-height:170px;overflow-y:auto;border:1px solid #334155;border-radius:4px;margin-bottom:10px;padding:4px;';

        this.selectionSummary = document.createElement('div');
        this.selectionSummary.style.cssText = 'margin-bottom:8px;color:#94a3b8;';

        const form = document.createElement('div');
        form.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;';

        this.opSelect = this._makeSelect([
            ['', '-- Operation --'],
            ['GA', 'GA'],
            ['COMMERCIAL', 'COMMERCIAL'],
            ['MILITARY', 'MILITARY'],
            ['MIXED', 'MIXED']
        ], 'parkingOpType');

        this.sizeSelect = this._makeSelect([
            ['', '-- Max Size --'],
            ['A', 'Code A (<15m)'],
            ['B', 'Code B (<24m)'],
            ['C', 'Code C (<36m)'],
            ['D', 'Code D (<52m)'],
            ['E', 'Code E (<65m)'],
            ['F', 'Code F (<80m)']
        ], 'parkingMaxSize');

        this.procSelect = this._makeSelect([
            ['', '-- Procedure --'],
            ['STARTUP_ONLY', 'Startup only'],
            ['PUSH_AND_START', 'Pushback and startup']
        ], 'parkingProcedure');

        this.availSelect = this._makeSelect([
            ['', '-- Availability --'],
            ['AVAILABLE', 'Available'],
            ['UNAVAILABLE', 'Unavailable']
        ], 'parkingAvailability');

        this.airlinesInput = document.createElement('input');
        this.airlinesInput.type = 'text';
        this.airlinesInput.placeholder = 'Airlines (e.g. QFA,JST)';
        this.airlinesInput.dataset.parkingAirlines = '';
        this.airlinesInput.style.cssText = 'grid-column:1 / span 2;padding:4px 6px;background:#0f172a;color:#e2e8f0;border:1px solid #475569;border-radius:4px;';

        this.adjacentInput = document.createElement('input');
        this.adjacentInput.type = 'text';
        this.adjacentInput.placeholder = 'Adjacent blocked by (e.g. D10A,D10B)';
        this.adjacentInput.dataset.parkingAdjacent = '';
        this.adjacentInput.style.cssText = 'padding:4px 6px;background:#0f172a;color:#e2e8f0;border:1px solid #475569;border-radius:4px;';

        this.marsInput = document.createElement('input');
        this.marsInput.type = 'text';
        this.marsInput.placeholder = 'MARS parent (e.g. D10)';
        this.marsInput.dataset.parkingMars = '';
        this.marsInput.style.cssText = 'padding:4px 6px;background:#0f172a;color:#e2e8f0;border:1px solid #475569;border-radius:4px;';

        this.terminalInput = document.createElement('input');
        this.terminalInput.type = 'text';
        this.terminalInput.placeholder = 'Terminal group (e.g. DOMESTIC, CARGO)';
        this.terminalInput.dataset.parkingTerminal = '';
        this.terminalInput.style.cssText = 'grid-column:1 / span 2;padding:4px 6px;background:#0f172a;color:#e2e8f0;border:1px solid #475569;border-radius:4px;';

        form.append(
            this.opSelect,
            this.sizeSelect,
            this.procSelect,
            this.availSelect,
            this.airlinesInput,
            this.adjacentInput,
            this.marsInput,
            this.terminalInput
        );

        const actions = document.createElement('div');
        actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;';
        const applyBtn = document.createElement('button');
        applyBtn.type = 'button';
        applyBtn.textContent = 'Apply';
        applyBtn.dataset.parkingApply = '';
        applyBtn.addEventListener('click', () => this._applySelected());

        const resetBtn = document.createElement('button');
        resetBtn.type = 'button';
        resetBtn.textContent = 'Reset to Source';
        resetBtn.dataset.parkingReset = '';
        resetBtn.addEventListener('click', () => this._resetSelected());

        const exportBtn = document.createElement('button');
        exportBtn.type = 'button';
        exportBtn.textContent = 'Export JSON';
        exportBtn.dataset.parkingExport = '';
        exportBtn.addEventListener('click', () => {
            if (!this.traffic) return;
            this.jsonArea.value = this.traffic.exportParkingConfig();
            this.onFeedback('Exported airport parking configuration JSON.');
        });

        const importBtn = document.createElement('button');
        importBtn.type = 'button';
        importBtn.textContent = 'Import JSON';
        importBtn.dataset.parkingImport = '';
        importBtn.addEventListener('click', () => {
            if (!this.traffic) return;
            const res = this.traffic.importParkingConfig(this.jsonArea.value);
            if (!res.ok) {
                this.onFeedback(res.error);
            } else {
                const unmatched = (res.unmatchedOverrides || []).length;
                this.onFeedback(`Imported ${res.appliedCount} stand override(s)${unmatched ? ` (${unmatched} unmatched)` : ''}.`);
                this.refresh();
            }
        });

        const undoBtn = document.createElement('button');
        undoBtn.type = 'button';
        undoBtn.textContent = 'Undo';
        undoBtn.dataset.parkingUndo = '';
        undoBtn.addEventListener('click', () => this._undo());

        const redoBtn = document.createElement('button');
        redoBtn.type = 'button';
        redoBtn.textContent = 'Redo';
        redoBtn.dataset.parkingRedo = '';
        redoBtn.addEventListener('click', () => this._redo());

        actions.append(applyBtn, resetBtn, undoBtn, redoBtn, exportBtn, importBtn);

        this.jsonArea = document.createElement('textarea');
        this.jsonArea.rows = 3;
        this.jsonArea.placeholder = 'Parking config JSON (export/import)...';
        this.jsonArea.dataset.parkingJson = '';
        this.jsonArea.style.cssText = 'width:100%;box-sizing:border-box;background:#0f172a;color:#e2e8f0;border:1px solid #475569;border-radius:4px;padding:4px;';

        panel.append(
            header,
            this.unmatchedBanner,
            searchRow,
            this.listEl,
            this.selectionSummary,
            form,
            actions,
            this.jsonArea
        );
        return panel;
    }

    _makeSelect(options, dataAttr) {
        const sel = document.createElement('select');
        sel.dataset[dataAttr] = '';
        sel.style.cssText = 'padding:4px;background:#0f172a;color:#e2e8f0;border:1px solid #475569;border-radius:4px;';
        options.forEach(([val, label]) => {
            const opt = document.createElement('option');
            opt.value = val;
            opt.textContent = label;
            sel.append(opt);
        });
        return sel;
    }

    isVisible() {
        return !this.element.hidden;
    }

    setVisible(visible) {
        this.element.hidden = !visible;
        this.element.style.display = visible ? 'block' : 'none';
        if (visible) this.refresh();
    }

    selectStand(standIdOrObj) {
        const standId = typeof standIdOrObj === 'string'
            ? standIdOrObj
            : (standIdOrObj && (standIdOrObj.standId || standIdOrObj.id));
        if (!standId) return;
        this.selectedStandIds.clear();
        this.selectedStandIds.add(standId);
        this.refresh();
    }

    _filteredStands() {
        if (!this.traffic || !this.traffic.parkingManager) return [];
        const all = this.traffic.parkingManager.listStands();
        if (!this.searchQuery) return all;
        return all.filter((s) => s.identifier.includes(this.searchQuery));
    }

    refresh() {
        if (!this.traffic) return;
        const unmatched = this.traffic.unmatchedParkingOverrides || [];
        if (unmatched.length > 0) {
            this.unmatchedBanner.hidden = false;
            this.unmatchedBanner.textContent = `${unmatched.length} saved override(s) did not match current scenery stands.`;
        } else {
            this.unmatchedBanner.hidden = true;
        }
        this._renderList();
        this._syncFormFromSelection();
    }

    _renderList() {
        while (this.listEl.firstChild) this.listEl.removeChild(this.listEl.firstChild);
        const stands = this._filteredStands();
        if (!stands.length) {
            const empty = document.createElement('div');
            empty.textContent = 'No matching stands.';
            empty.style.color = '#94a3b8';
            this.listEl.append(empty);
            return;
        }

        stands.forEach((stand) => {
            const row = document.createElement('label');
            row.style.cssText = 'display:flex;align-items:center;gap:6px;padding:3px 4px;cursor:pointer;border-bottom:1px solid #1e293b;';
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = this.selectedStandIds.has(stand.standId);
            cb.addEventListener('change', () => {
                if (cb.checked) this.selectedStandIds.add(stand.standId);
                else this.selectedStandIds.delete(stand.standId);
                this._syncFormFromSelection();
            });
            const label = document.createElement('span');
            const dirty = Object.keys(stand.userOverrides || {}).length > 0 ? '*' : '';
            const procShort = stand.departureProcedure === 'PUSH_AND_START'
                ? 'PUSH+START'
                : (stand.departureProcedure === 'STARTUP_ONLY' ? 'START' : 'UNCLASS');
            const avail = this.traffic && this.traffic.parkingManager
                ? this.traffic.parkingManager.getStandAvailability(stand, null, { ignoreOccupancy: false })
                : { available: true, reasons: [] };
            const blockedTag = stand.unavailable
                ? ' [CLOSED]'
                : (!avail.available && !stand.occupiedBy && !stand.reservedBy ? ' [BLOCKED]' : '');
            label.textContent = `${stand.identifier}${dirty} · ${stand.operationType} · ${stand.maxWidthCode || '?'} · ${procShort}${blockedTag}`;
            if (!avail.available && avail.reasons.length > 0) {
                label.title = avail.reasons.join(' ');
            }
            row.append(cb, label);
            this.listEl.append(row);
        });
    }

    _syncFormFromSelection() {
        const count = this.selectedStandIds.size;
        if (count === 0) {
            this.selectionSummary.textContent = 'Select one or more stands (map click or list).';
            return;
        }
        if (count === 1 && this.traffic && this.traffic.parkingManager) {
            const id = [...this.selectedStandIds][0];
            const stand = this.traffic.parkingManager.stands.get(id);
            if (stand) {
                this.selectionSummary.textContent = `Editing ${stand.identifier} (${stand.standId})`;
                this.opSelect.value = stand.operationType !== 'UNCLASSIFIED' ? stand.operationType : '';
                this.sizeSelect.value = stand.maxWidthCode || '';
                this.procSelect.value = stand.departureProcedure !== 'UNCLASSIFIED' ? stand.departureProcedure : '';
                this.availSelect.value = stand.unavailable ? 'UNAVAILABLE' : 'AVAILABLE';
                this.airlinesInput.value = (stand.allowedAirlines || []).join(',');
                this.adjacentInput.value = (stand.adjacentBlockedBy || []).join(',');
                this.marsInput.value = stand.marsParentId || '';
                this.terminalInput.value = stand.terminalGroup || '';
                const avail = this.traffic.parkingManager.getStandAvailability(stand);
                if (!avail.available && avail.reasons.length > 0) {
                    this.selectionSummary.textContent = `${stand.identifier}: ${avail.reasons[0]}`;
                }
                return;
            }
        }
        this.selectionSummary.textContent = `Bulk editing ${count} stands`;
    }

    _pushUndoSnapshot() {
        if (!this.traffic) return;
        this._undoStack.push(this.traffic.exportParkingConfig());
        if (this._undoStack.length > 25) this._undoStack.shift();
        this._redoStack = [];
    }

    _undo() {
        if (!this.traffic || this._undoStack.length === 0) return;
        this._redoStack.push(this.traffic.exportParkingConfig());
        const prev = this._undoStack.pop();
        this.traffic.importParkingConfig(prev);
        this.refresh();
        this.onFeedback('Undid parking editor change.');
    }

    _redo() {
        if (!this.traffic || this._redoStack.length === 0) return;
        this._undoStack.push(this.traffic.exportParkingConfig());
        const next = this._redoStack.pop();
        this.traffic.importParkingConfig(next);
        this.refresh();
        this.onFeedback('Redid parking editor change.');
    }

    _applySelected() {
        if (!this.traffic || this.selectedStandIds.size === 0) {
            this.onFeedback('Select at least one stand first.');
            return;
        }
        this._pushUndoSnapshot();
        const updates = {};
        if (this.opSelect.value) updates.operationType = this.opSelect.value;
        if (this.sizeSelect.value) updates.maxWidthCode = this.sizeSelect.value;
        if (this.procSelect.value) updates.departureProcedure = this.procSelect.value;
        if (this.availSelect.value) updates.unavailable = this.availSelect.value === 'UNAVAILABLE';
        if (this.airlinesInput.value.trim()) {
            updates.allowedAirlines = this.airlinesInput.value.split(',').map((s) => s.trim()).filter(Boolean);
        }
        if (this.adjacentInput.value.trim()) {
            updates.adjacentBlockedBy = this.adjacentInput.value.split(',').map((s) => s.trim()).filter(Boolean);
        }
        if (this.marsInput.value.trim()) {
            updates.marsParentId = this.marsInput.value.trim();
        }
        if (this.terminalInput.value.trim()) {
            updates.terminalGroup = this.terminalInput.value.trim().toUpperCase();
        }

        let updated = 0;
        const errors = [];
        this.selectedStandIds.forEach((standId) => {
            const res = this.traffic.updateStandMetadata(standId, updates);
            if (res.ok) updated += 1;
            else errors.push(res.error);
        });

        this.refresh();
        if (errors.length) {
            this.onFeedback(`Updated ${updated} stand(s); ${errors[0]}`);
        } else {
            this.onFeedback(`Updated ${updated} stand(s).`);
        }
    }

    _resetSelected() {
        if (!this.traffic || this.selectedStandIds.size === 0) return;
        this._pushUndoSnapshot();
        let count = 0;
        this.selectedStandIds.forEach((standId) => {
            const res = this.traffic.resetStandMetadata(standId);
            if (res.ok) count += 1;
        });
        this.refresh();
        this.onFeedback(`Reset ${count} stand(s) to source defaults.`);
    }
}
