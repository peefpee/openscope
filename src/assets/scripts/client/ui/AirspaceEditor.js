import {
    buildDefaultFictionalAirspace,
    validateAirspaceConfiguration
} from '../airport/FictionalAirspace';
import DelegationManager from '../controller/DelegationManager';
import SectorConfigurationStore from '../session/SectorConfigurationStore';
import { DELEGATION_MODE } from '../constants/controllerConstants';

/**
 * Interactive Fictional Airspace Editor controller.
 * Provides an interactive radar-style canvas preview for editing circular and
 * polygon boundaries, vertical limits, classifications, and controller delegations.
 *
 * @class AirspaceEditor
 */
export default class AirspaceEditor {
    constructor(dialogElement, options = {}) {
        this.dialog = dialogElement;
        this.onSave = options.onSave || (() => {});
        this.airport = null;
        this.publishedVolumes = [];
        this.draft = null;
        this.selectedVolumeIndex = 0;
        this.undoStack = [];
        this.drawMode = 'select'; // 'select' | 'add-vertex'
        this.dragState = null;
        this.scaleKmToPx = 3; // 3 px per km (~5.5 px per NM)

        this._bindEvents();
    }

    _bindEvents() {
        if (!this.dialog) {
            return;
        }
        this.dialog.addEventListener('click', (e) => {
            const action = e.target && e.target.dataset && e.target.dataset.editorAction;
            if (!action) {
                return;
            }
            this._handleAction(action, e.target);
        });
        this.dialog.addEventListener('change', (e) => {
            if (e.target && e.target.dataset && e.target.dataset.editorField) {
                this._handleFieldChange(e.target.dataset.editorField, e.target);
            }
        });
    }

    open(airport, publishedVolumes = []) {
        this.airport = airport;
        this.publishedVolumes = publishedVolumes || [];
        this.undoStack = [];

        const isProtected = DelegationManager.isPublishedProtected(airport);
        const saved = SectorConfigurationStore.getActiveAirspaceConfigForAirport(airport.icao);
        this.draft = saved ?
            JSON.parse(JSON.stringify(saved)) :
            buildDefaultFictionalAirspace(airport);
        this.selectedVolumeIndex = 0;

        this._render(isProtected);
        if (this.dialog && typeof this.dialog.showModal === 'function' && !this.dialog.open) {
            this.dialog.showModal();
        }
    }

    close() {
        if (this.dialog && this.dialog.open) {
            this.dialog.close();
        }
    }

    _pushUndo() {
        if (this.draft) {
            this.undoStack.push(JSON.stringify(this.draft));
            if (this.undoStack.length > 25) {
                this.undoStack.shift();
            }
        }
    }

    undo() {
        if (this.undoStack.length === 0) {
            return;
        }
        this.draft = JSON.parse(this.undoStack.pop());
        this.selectedVolumeIndex = Math.min(this.selectedVolumeIndex, Math.max(0, this.draft.volumes.length - 1));
        this._render(DelegationManager.isPublishedProtected(this.airport));
    }

    resetToDefaults() {
        if (!this.airport) {
            return;
        }
        this._pushUndo();
        this.draft = buildDefaultFictionalAirspace(this.airport);
        this.selectedVolumeIndex = 0;
        this._render(DelegationManager.isPublishedProtected(this.airport));
    }

    addVolume(geometryType = 'circle') {
        if (!this.draft || !this.airport) {
            return;
        }
        this._pushUndo();
        const pos = this.airport.position || [-33.9, 151.1];
        const lat = Number(pos[0]) || 0;
        const lon = Number(pos[1]) || 0;
        const idx = this.draft.volumes.length + 1;
        const poly = geometryType === 'polygon' ?
            [
                [lat + 0.15, lon - 0.15],
                [lat + 0.15, lon + 0.15],
                [lat - 0.15, lon + 0.15],
                [lat - 0.15, lon - 0.15]
            ] :
            [];

        this.draft.volumes.push({
            volumeId: `${this.draft.airportIcao}-vol-${idx}`,
            name: `${this.draft.airportIcao} Sector ${idx} (Fictional)`,
            type: 'TMA',
            airspace_class: 'C',
            geometryType,
            centerGps: [lat, lon],
            radiusNm: 15,
            poly,
            floor: 2000,
            ceiling: 10000,
            lowerRef: 'AMSL',
            upperRef: 'AMSL',
            assignedController: 'APP',
            active: true,
            source: 'fictional'
        });
        this.selectedVolumeIndex = this.draft.volumes.length - 1;
        this._render(false);
    }

    deleteSelectedVolume() {
        if (!this.draft || this.draft.volumes.length === 0) {
            return;
        }
        this._pushUndo();
        this.draft.volumes.splice(this.selectedVolumeIndex, 1);
        this.selectedVolumeIndex = Math.max(0, this.selectedVolumeIndex - 1);
        this._render(false);
    }

    save() {
        if (!this.draft) {
            return { valid: false, errors: ['No draft loaded'] };
        }
        const validation = validateAirspaceConfiguration(this.draft, {
            publishedVolumes: this.publishedVolumes
        });
        if (!validation.valid) {
            this._showErrors(validation.errors);
            return validation;
        }
        const saved = SectorConfigurationStore.saveAirspaceConfig(this.draft);
        DelegationManager.setMode(saved.airportIcao, saved.delegationMode || DELEGATION_MODE.INDEPENDENT_TOWER);
        this.onSave(saved);
        this.close();
        return validation;
    }

    _handleAction(action, target) {
        switch (action) {
            case 'close':
            case 'cancel':
                this.close();
                break;
            case 'undo':
                this.undo();
                break;
            case 'reset':
                this.resetToDefaults();
                break;
            case 'add-circle':
                this.addVolume('circle');
                break;
            case 'add-polygon':
                this.addVolume('polygon');
                break;
            case 'delete-volume':
                this.deleteSelectedVolume();
                break;
            case 'select-volume':
                this.selectedVolumeIndex = Number(target.dataset.index || 0);
                this._render(DelegationManager.isPublishedProtected(this.airport));
                break;
            case 'save':
                this.save();
                break;
            default:
                break;
        }
    }

    _handleFieldChange(field, input) {
        if (!this.draft) {
            return;
        }
        this._pushUndo();
        if (field === 'delegationMode') {
            this.draft.delegationMode = input.value;
            this._render(false);
            return;
        }
        if (field === 'groundFrequency') {
            this.draft.groundFrequency = input.value;
            return;
        }
        const vol = this.draft.volumes[this.selectedVolumeIndex];
        if (!vol) {
            return;
        }
        if (field === 'active') {
            vol.active = Boolean(input.checked);
        } else if (field === 'radiusNm' || field === 'floor' || field === 'ceiling') {
            vol[field] = Number(input.value);
        } else {
            vol[field] = input.value;
        }
        this._renderPreview();
    }

    _showErrors(errors) {
        const box = this.dialog && this.dialog.querySelector('[data-editor-errors]');
        if (box) {
            box.innerHTML = errors.map((err) => `<div>${err}</div>`).join('');
        }
    }

    _render(isProtected) {
        if (!this.dialog || !this.draft) {
            return;
        }
        const statusEl = this.dialog.querySelector('[data-editor-status]');
        if (statusEl) {
            statusEl.textContent = isProtected ?
                `${this.draft.airportIcao} has a protected real-world configuration (read-only)` :
                `${this.draft.airportIcao} — Fictional Airspace Editor`;
        }
        const listEl = this.dialog.querySelector('[data-editor-volumes]');
        if (listEl) {
            listEl.replaceChildren();
            this.draft.volumes.forEach((vol, index) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = `airspace-editor-vol-item${index === this.selectedVolumeIndex ? ' is-selected' : ''}`;
                btn.dataset.editorAction = 'select-volume';
                btn.dataset.index = String(index);
                btn.textContent = `${vol.name || vol.volumeId} (Class ${vol.airspace_class}, ${vol.floor}-${vol.ceiling})`;
                listEl.appendChild(btn);
            });
        }
        const selected = this.draft.volumes[this.selectedVolumeIndex];
        if (selected) {
            const setField = (name, val) => {
                const el = this.dialog.querySelector(`[data-editor-field="${name}"]`);
                if (el && val != null) el.value = String(val);
            };
            setField('name', selected.name || '');
            setField('airspace_class', selected.airspace_class || 'C');
            setField('radiusNm', selected.radiusNm || 10);
            setField('floor', selected.floor != null ? selected.floor : 0);
            setField('ceiling', selected.ceiling != null ? selected.ceiling : 2000);
        }
        const modeEl = this.dialog.querySelector('[data-editor-field="delegationMode"]');
        if (modeEl) modeEl.value = this.draft.delegationMode || 'independent-tower';
        const gndEl = this.dialog.querySelector('[data-editor-field="groundFrequency"]');
        if (gndEl) gndEl.value = this.draft.groundFrequency || '121.700';

        this._renderPreview();
    }

    _renderPreview() {
        const canvas = this.dialog && this.dialog.querySelector('canvas[data-editor-canvas]');
        if (!canvas || !canvas.getContext || !this.draft) {
            return;
        }
        const ctx = canvas.getContext('2d');
        const w = canvas.width;
        const h = canvas.height;
        const cx = w / 2;
        const cy = h / 2;

        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = '#09141b';
        ctx.fillRect(0, 0, w, h);

        // Draw range rings
        ctx.strokeStyle = 'rgba(130, 180, 210, 0.16)';
        ctx.lineWidth = 1;
        for (const nmRadius of [10, 20, 30, 40]) {
            ctx.beginPath();
            ctx.arc(cx, cy, nmRadius * 1.852 * this.scaleKmToPx, 0, Math.PI * 2);
            ctx.stroke();
        }

        // Draw airport center
        ctx.fillStyle = '#67e8f9';
        ctx.beginPath();
        ctx.arc(cx, cy, 4, 0, Math.PI * 2);
        ctx.fill();

        // Draw fictional volumes
        for (let i = 0; i < this.draft.volumes.length; i += 1) {
            const vol = this.draft.volumes[i];
            const selected = i === this.selectedVolumeIndex;
            let stroke = 'rgba(103, 232, 249, 0.65)';
            if (vol.active === false) {
                stroke = 'rgba(148, 163, 184, 0.35)';
            } else if (selected) {
                stroke = '#38bdf8';
            }
            ctx.strokeStyle = stroke;
            ctx.lineWidth = selected ? 2 : 1.25;
            ctx.setLineDash(vol.active === false ? [4, 4] : []);

            if (vol.geometryType === 'circle') {
                const rPx = (Number(vol.radiusNm) || 10) * 1.852 * this.scaleKmToPx;
                ctx.beginPath();
                ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
                ctx.stroke();
            }
        }
        ctx.setLineDash([]);
    }
}
