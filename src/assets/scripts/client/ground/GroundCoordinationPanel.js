export default class GroundCoordinationPanel {
    constructor({ traffic, onFeedback = () => {}, onClose = () => {} }) {
        this.traffic = traffic;
        this.onFeedback = onFeedback;
        this.onClose = onClose;
        this._lastSnapshot = '';
        this.element = this._build();
        this.refresh();
    }

    _build() {
        const panel = document.createElement('section');
        panel.className = 'ground-coord-panel';
        panel.dataset.groundCoordPanel = '';
        panel.hidden = true;
        panel.style.cssText = [
            'position:fixed',
            'top:56px',
            'left:16px',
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
        title.textContent = 'Ground–Tower Coordination';
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.textContent = 'Close';
        closeBtn.addEventListener('click', () => {
            this.setVisible(false);
            this.onClose();
        });
        header.append(title, closeBtn);

        this.runwaysEl = document.createElement('div');
        this.runwaysEl.dataset.coordRunways = '';
        this.runwaysEl.style.cssText = 'margin-bottom:10px;';

        this.crossingsEl = document.createElement('div');
        this.crossingsEl.dataset.coordCrossings = '';
        this.crossingsEl.style.cssText = 'margin-bottom:10px;';

        this.messagesEl = document.createElement('div');
        this.messagesEl.dataset.coordMessages = '';
        this.messagesEl.style.cssText = 'max-height:140px;overflow-y:auto;border-top:1px solid #334155;padding-top:6px;';

        panel.append(header, this.runwaysEl, this.crossingsEl, this.messagesEl);
        return panel;
    }

    isVisible() {
        return !this.element.hidden;
    }

    setVisible(visible) {
        this.element.hidden = !visible;
        this.element.style.display = visible ? 'block' : 'none';
        if (visible) {
            this._lastSnapshot = '';
            this.refresh();
        }
    }

    _exec(cmd) {
        if (!this.traffic) return;
        const res = this.traffic.execute(cmd);
        if (res && res.message) this.onFeedback(res.message);
        this._lastSnapshot = '';
        this.refresh();
    }

    _btn(label, cmd, dataAttr = null) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        if (dataAttr) b.dataset[dataAttr] = '';
        b.style.cssText = 'padding:2px 6px;font-size:11px;margin-left:4px;';
        b.addEventListener('click', () => this._exec(cmd));
        return b;
    }

    refresh() {
        if (!this.traffic || this.element.hidden) return;
        const runways = this.traffic.runwayManager ? this.traffic.runwayManager.getSummary(simTime) : [];
        const coord = this.traffic.coordinationManager;
        const crossings = coord ? coord.getPendingCrossings() : [];
        const releases = coord ? coord.getPendingReleases() : [];
        const msgs = coord ? coord.messages.slice(-8) : [];
        const role = this.traffic.delegation ? this.traffic.delegation.role : 'COMBINED';
        const simTime = this.traffic.clock ? Math.floor(this.traffic.clock.simTimeSec) : 0;

        const conditionals = this.traffic.clearanceManager
            ? this.traffic.clearanceManager.getPendingConditionals()
            : [];

        const snap = JSON.stringify({
            role,
            r: runways.map((r) => [r.name, r.ownership, r.status, r.occupants, r.lastOperation ? r.lastOperation.elapsedSec : null]),
            c: crossings.map((c) => [c.id, c.status, c.expiresAt ? Math.max(0, Math.ceil(c.expiresAt - simTime)) : null]),
            cond: conditionals.map((c) => [c.id, c.status]),
            rel: releases.map((r) => [r.id, r.status]),
            m: msgs.map((m) => m.id)
        });
        if (snap === this._lastSnapshot) return;
        this._lastSnapshot = snap;

        this._renderRunways(runways, releases, role, conditionals);
        this._renderCrossings(crossings, role, simTime);
        this._renderMessages(msgs);
    }

    _renderRunways(runways, releases, role, conditionals = []) {
        while (this.runwaysEl.firstChild) this.runwaysEl.removeChild(this.runwaysEl.firstChild);
        const h = document.createElement('div');
        h.style.cssText = 'font-weight:bold;margin-bottom:4px;color:#94a3b8;';
        h.textContent = 'Runway Ownership & Wake';
        this.runwaysEl.append(h);

        runways.forEach((r) => {
            const row = document.createElement('div');
            row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:3px 0;border-bottom:1px solid #1e293b;';
            const info = document.createElement('span');
            const wakeText = r.lastOperation && r.lastOperation.elapsedSec <= 180
                ? ` · Wake ${r.lastOperation.wakeCategory} (${r.lastOperation.elapsedSec}s)`
                : '';
            info.textContent = `RWY ${r.name} · ${r.ownership}${wakeText}`;
            const btns = document.createElement('span');
            const primaryDir = (r.names && r.names[0]) || r.name;

            if (r.ownership === 'TOWER' && role !== 'TOWER_ONLY') {
                btns.append(this._btn('Req Release', `REQRELEASE ${primaryDir}`, 'coordReqRelease'));
            } else if (r.ownership === 'RELEASE_PENDING' && (role === 'TOWER_ONLY' || role === 'COMBINED')) {
                btns.append(this._btn('Approve', `APPROVERELEASE ${primaryDir}`, 'coordApproveRelease'));
                btns.append(this._btn('Deny', `DENYRELEASE ${primaryDir}`, 'coordDenyRelease'));
            } else if (r.ownership === 'GROUND_RELEASED') {
                if (role !== 'TOWER_ONLY') {
                    btns.append(this._btn('Return Rwy', `RETURNRWY ${primaryDir}`, 'coordReturnRwy'));
                }
                if (role === 'TOWER_ONLY' || role === 'COMBINED') {
                    btns.append(this._btn('Req Return', `REQRWYRETURN ${primaryDir}`, 'coordReqReturn'));
                }
            }
            row.append(info, btns);
            this.runwaysEl.append(row);
        });

        if (conditionals.length > 0) {
            const ch = document.createElement('div');
            ch.style.cssText = 'font-weight:bold;margin-top:6px;margin-bottom:2px;color:#fbbf24;';
            ch.textContent = `Conditional Clearances (${conditionals.length})`;
            this.runwaysEl.append(ch);
            conditionals.forEach((c) => {
                const crow = document.createElement('div');
                crow.style.cssText = 'color:#fde68a;padding:2px 0;';
                crow.textContent = `${c.callsign}: LUW ${c.runwayName} BEHIND ${c.referencedCallsign}`;
                this.runwaysEl.append(crow);
            });
        }
    }

    _renderCrossings(crossings, role, simTime) {
        while (this.crossingsEl.firstChild) this.crossingsEl.removeChild(this.crossingsEl.firstChild);
        const h = document.createElement('div');
        h.style.cssText = 'font-weight:bold;margin-bottom:4px;color:#94a3b8;';
        h.textContent = `Crossing Requests (${crossings.length})`;
        this.crossingsEl.append(h);

        // Also offer quick "Req Cross" for aircraft currently HOLDING_SHORT without an active request
        if (role !== 'TOWER_ONLY') {
            this.traffic.getAircraft().forEach((ac) => {
                if (ac.groundOperationalState === 'HOLDING_SHORT' && ac.assignedRoute) {
                    const pending = (ac.assignedRoute.runwayCrossings || []).find((c) => !c.consumed);
                    if (pending && this.traffic.coordinationManager &&
                        !this.traffic.coordinationManager.getCrossingForAircraft(ac.id, pending.runwayIndex)) {
                        const rwyName = (pending.runwayNames && pending.runwayNames[0]) || pending.runwayName;
                        const row = document.createElement('div');
                        row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:3px 0;';
                        const lbl = document.createElement('span');
                        lbl.textContent = `${ac.callsign} holding short ${rwyName}`;
                        row.append(lbl, this._btn('Req Cross', `REQCROSS ${ac.callsign} ${rwyName}`, 'coordReqCross'));
                        this.crossingsEl.append(row);
                    }
                }
            });
        }

        crossings.forEach((c) => {
            const row = document.createElement('div');
            row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:3px 0;border-bottom:1px solid #1e293b;';
            const ttl = c.expiresAt != null && c.status === 'APPROVED'
                ? ` (${Math.max(0, Math.ceil(c.expiresAt - simTime))}s)`
                : '';
            const info = document.createElement('span');
            info.textContent = `${c.callsign} · RWY ${c.runwayName} · ${c.status}${ttl}`;
            const btns = document.createElement('span');
            const rwyToken = c.runwayName.split('/')[0];

            if ((c.status === 'PENDING' || c.status === 'STANDBY') && (role === 'TOWER_ONLY' || role === 'COMBINED')) {
                btns.append(this._btn('Approve', `APPROVECROSS ${c.callsign} ${rwyToken}`, 'coordApproveCross'));
                btns.append(this._btn('Standby', `STANDBYCROSS ${c.callsign} ${rwyToken}`, 'coordStandbyCross'));
                btns.append(this._btn('Deny', `DENYCROSS ${c.callsign} ${rwyToken}`, 'coordDenyCross'));
            }
            if (c.status === 'APPROVED' && role !== 'TOWER_ONLY') {
                btns.append(this._btn('Cross', `${c.callsign} CROSS ${rwyToken}`, 'coordIssueCross'));
            }
            if (['PENDING', 'STANDBY', 'APPROVED'].includes(c.status) && role !== 'TOWER_ONLY') {
                btns.append(this._btn('Cancel', `CANCELREQ ${c.callsign} ${rwyToken}`, 'coordCancelCross'));
            }

            row.append(info, btns);
            this.crossingsEl.append(row);
        });
    }

    _renderMessages(msgs) {
        while (this.messagesEl.firstChild) this.messagesEl.removeChild(this.messagesEl.firstChild);
        const h = document.createElement('div');
        h.style.cssText = 'font-weight:bold;margin-bottom:4px;color:#94a3b8;';
        h.textContent = 'Coordination Log';
        this.messagesEl.append(h);
        msgs.slice().reverse().forEach((m) => {
            const line = document.createElement('div');
            line.style.cssText = 'color:#cbd5e1;padding:1px 0;';
            line.textContent = `[${m.from}->${m.to}] ${m.text}`;
            this.messagesEl.append(line);
        });
    }
}
