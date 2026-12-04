/**
 * Orientation-sensitive 2D geometry helpers for Ground Mode stands,
 * pushback envelopes, and taxiway conflict separation.
 *
 * Coordinates are in local airport kilometres (x = East, y = North),
 * heading is in degrees clockwise from North (0 = +Y, 90 = +X).
 */

const DEG_TO_RAD = Math.PI / 180;

/**
 * ICAO Annex 14 Table 3-1 minimum wingtip-to-object clearance on apron stands.
 * @param {string|null} widthCode
 * @returns {number} clearance in metres
 */
export function icaoWingtipClearanceM(widthCode) {
    const code = String(widthCode || '').trim().toUpperCase();
    if (code === 'A' || code === 'B') return 3.0;
    if (code === 'C') return 4.5;
    if (code === 'D' || code === 'E' || code === 'F') return 7.5;
    return 4.5;
}

/**
 * Build an oriented bounding box (OBB) for an aircraft at (x, y) km.
 *
 * @param {number} x
 * @param {number} y
 * @param {number} headingDeg
 * @param {number} wingspanM
 * @param {number} lengthM
 * @param {number} [clearanceM=0] symmetric clearance padding in metres
 * @returns {object} OBB descriptor
 */
export function computeAircraftOBB(x, y, headingDeg, wingspanM, lengthM, clearanceM = 0) {
    const rad = ((Number(headingDeg) || 0) * DEG_TO_RAD);
    const fx = Math.sin(rad);
    const fy = Math.cos(rad);
    const rx = Math.cos(rad);
    const ry = -Math.sin(rad);

    const span = Math.max(4, Number(wingspanM) || 20);
    const len = Math.max(4, Number(lengthM) || 20);
    const pad = Math.max(0, Number(clearanceM) || 0);

    const halfWidthKm = (span / 2 + pad) / 1000;
    const halfLengthKm = (len / 2 + pad) / 1000;

    return {
        cx: Number(x) || 0,
        cy: Number(y) || 0,
        fx,
        fy,
        rx,
        ry,
        halfLengthKm,
        halfWidthKm,
        boundingRadiusKm: Math.hypot(halfLengthKm, halfWidthKm)
    };
}

/**
 * Separating Axis Theorem (SAT) overlap test for two 2D OBBs.
 * @param {object} a
 * @param {object} b
 * @returns {boolean}
 */
export function obbsOverlap(a, b) {
    if (!a || !b) return false;
    const dx = b.cx - a.cx;
    const dy = b.cy - a.cy;

    // Fast broad-phase bounding circle rejection
    const maxR = a.boundingRadiusKm + b.boundingRadiusKm;
    if ((dx * dx + dy * dy) > (maxR * maxR)) {
        return false;
    }

    const axes = [
        [a.fx, a.fy],
        [a.rx, a.ry],
        [b.fx, b.fy],
        [b.rx, b.ry]
    ];

    for (let i = 0; i < axes.length; i += 1) {
        const ax = axes[i][0];
        const ay = axes[i][1];
        const dist = Math.abs(dx * ax + dy * ay);
        const projA = a.halfLengthKm * Math.abs(a.fx * ax + a.fy * ay) +
            a.halfWidthKm * Math.abs(a.rx * ax + a.ry * ay);
        const projB = b.halfLengthKm * Math.abs(b.fx * ax + b.fy * ay) +
            b.halfWidthKm * Math.abs(b.rx * ax + b.ry * ay);

        if (dist > projA + projB) {
            return false;
        }
    }

    return true;
}

/**
 * Test if a point (px, py) km lies inside an OBB.
 * @param {number} px
 * @param {number} py
 * @param {object} obb
 * @returns {boolean}
 */
export function pointInOBB(px, py, obb) {
    if (!obb) return false;
    const dx = px - obb.cx;
    const dy = py - obb.cy;
    const along = Math.abs(dx * obb.fx + dy * obb.fy);
    const across = Math.abs(dx * obb.rx + dy * obb.ry);
    return along <= obb.halfLengthKm && across <= obb.halfWidthKm;
}

/**
 * Minimum distance in km from point pt to segment [p1, p2].
 */
export function segmentDistanceToPointKm(p1, p2, pt) {
    const vx = p2.x - p1.x;
    const vy = p2.y - p1.y;
    const wx = pt.x - p1.x;
    const wy = pt.y - p1.y;
    const lenSq = vx * vx + vy * vy;
    if (lenSq <= 1e-12) {
        return Math.hypot(pt.x - p1.x, pt.y - p1.y);
    }
    const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / lenSq));
    const projX = p1.x + t * vx;
    const projY = p1.y + t * vy;
    return Math.hypot(pt.x - projX, pt.y - projY);
}
