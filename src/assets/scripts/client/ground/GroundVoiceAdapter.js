import GroundCommandParser from './GroundCommandParser';

const PHONETIC_LETTERS = Object.freeze({
    ALPHA: 'A', ALFA: 'A', BRAVO: 'B', CHARLIE: 'C', DELTA: 'D', ECHO: 'E',
    FOXTROT: 'F', GOLF: 'G', HOTEL: 'H', INDIA: 'I', JULIET: 'J', JULIETT: 'J',
    KILO: 'K', LIMA: 'L', MIKE: 'M', NOVEMBER: 'N', OSCAR: 'O', PAPA: 'P',
    QUEBEC: 'Q', ROMEO: 'R', SIERRA: 'S', TANGO: 'T', UNIFORM: 'U', VICTOR: 'V',
    WHISKEY: 'W', XRAY: 'X', 'X-RAY': 'X', YANKEE: 'Y', ZULU: 'Z'
});

const SPOKEN_DIGITS = Object.freeze({
    ZERO: '0', OH: '0', ONE: '1', WUN: '1', TWO: '2', TOO: '2',
    THREE: '3', TREE: '3', FOUR: '4', FOWER: '4', FIVE: '5', FIFE: '5',
    SIX: '6', SEVEN: '7', EIGHT: '8', AIT: '8', NINE: '9', NINER: '9'
});

const AIRLINE_TELEPHONY = Object.freeze({
    QANTAS: 'QFA',
    JETSTAR: 'JST',
    VELOCITY: 'VOZ',
    VIRGIN: 'VOZ',
    REX: 'RXA',
    QLINK: 'QLK',
    'Q LINK': 'QLK',
    EASTERN: 'QLK',
    SUNSTATE: 'QLK',
    SINGAPORE: 'SIA',
    EMIRATES: 'UAE',
    CATHAY: 'CPA',
    'NEW ZEALAND': 'ANZ',
    KIWI: 'ANZ',
    FEDEX: 'FDX',
    UPS: 'UPS',
    AUSSIE: 'ASY',
    RAAF: 'RAAF',
    REACH: 'RCH',
    AMERICAN: 'AAL',
    DELTA: 'DAL',
    UNITED: 'UAL',
    SPEEDBIRD: 'BAW'
});

const FACING_MAP = Object.freeze({
    NORTH: 'N', SOUTH: 'S', EAST: 'E', WEST: 'W',
    NORTHEAST: 'NE', NORTHWEST: 'NW', SOUTHEAST: 'SE', SOUTHWEST: 'SW'
});

function replacePhoneticsAndDigits(tokens) {
    return tokens.map((t) => {
        if (SPOKEN_DIGITS[t] != null) return SPOKEN_DIGITS[t];
        return t;
    });
}

function collapseRunwayToken(tokens, startIdx) {
    let rwy = '';
    let idx = startIdx;
    while (idx < tokens.length && rwy.length < 3) {
        const tok = tokens[idx];
        if (SPOKEN_DIGITS[tok] != null) {
            rwy += SPOKEN_DIGITS[tok];
            idx += 1;
        } else if (/^\d{1,2}[LCR]?$/.test(tok)) {
            rwy += tok;
            idx += 1;
            break;
        } else if (['LEFT', 'RIGHT', 'CENTER', 'CENTRE'].includes(tok) && /^\d{1,2}$/.test(rwy)) {
            rwy += tok === 'LEFT' ? 'L' : (tok === 'RIGHT' ? 'R' : 'C');
            idx += 1;
            break;
        } else {
            break;
        }
    }
    return { runway: rwy || null, nextIdx: idx };
}

function extractCallsign(rawUpper, selectedCallsign = null) {
    let text = rawUpper;
    // Check airline telephony + digits (e.g. "QANTAS FOUR ZERO ONE" or "QANTAS 401")
    for (const [telephony, icao] of Object.entries(AIRLINE_TELEPHONY)) {
        const re = new RegExp(`^${telephony}\\s+([A-Z0-9\\s]+?)(?=\\s+(?:START|STARTUP|PUSH|PUSHBACK|TAXI|HOLD|CONTINUE|RESUME|CROSS|GIVE|FOLLOW|LINE|CLEARED|TO|TAKEOFF|LAND|GO|VACATE|CONTACT|BACKTRACK|EXPECT|EXPEDITE)|$)`);
        const m = text.match(re);
        if (m) {
            const numTokens = replacePhoneticsAndDigits(m[1].trim().split(/\s+/));
            const num = numTokens.join('').replace(/[^A-Z0-9]/g, '');
            if (num) {
                return {
                    callsign: `${icao}${num}`,
                    rest: text.slice(m[0].length).trim(),
                    confidence: 0.92
                };
            }
        }
    }

    // Check Australian / ICAO phonetic registration (e.g. "VICTOR HOTEL ALPHA BRAVO CHARLIE")
    const words = text.split(/\s+/);
    if (words.length >= 4 && words[0] === 'VICTOR' && words[1] === 'HOTEL') {
        const tail = [];
        let idx = 2;
        while (idx < words.length && tail.length < 3 && PHONETIC_LETTERS[words[idx]]) {
            tail.push(PHONETIC_LETTERS[words[idx]]);
            idx += 1;
        }
        if (tail.length === 3) {
            return {
                callsign: `VH-${tail.join('')}`,
                rest: words.slice(idx).join(' '),
                confidence: 0.90
            };
        }
    }

    // Direct callsign token at start (e.g. "QFA401 ..." or "VH-ABC ...")
    if (words.length >= 2 && /^[A-Z0-9-]{3,10}$/.test(words[0]) &&
        !['REQUEST', 'APPROVE', 'DENY', 'STANDBY', 'HOLD', 'LINE', 'CLEARED', 'TAXI', 'PUSH', 'START', 'CROSS', 'VACATE', 'CONTACT', 'GO', 'BACKTRACK'].includes(words[0])) {
        return {
            callsign: words[0],
            rest: words.slice(1).join(' '),
            confidence: 0.92
        };
    }

    if (selectedCallsign) {
        return {
            callsign: selectedCallsign,
            rest: text,
            confidence: 0.78
        };
    }

    return { callsign: null, rest: text, confidence: 0.4 };
}

function mapTaxiwayToken(tok) {
    if (PHONETIC_LETTERS[tok]) return PHONETIC_LETTERS[tok];
    if (SPOKEN_DIGITS[tok]) return SPOKEN_DIGITS[tok];
    return tok;
}

export function parseSpokenGroundCommand(transcript, context = {}) {
    const raw = String(transcript || '').trim();
    if (!raw) {
        return { ok: false, error: 'Empty voice transcript.', confidence: 0 };
    }

    const upper = raw.toUpperCase().replace(/[.,!?]+/g, ' ').replace(/\s+/g, ' ').trim();

    // Session / Coordination commands
    if (/^REQUEST\s+RELEASE\s+(?:RUNWAY\s+)?(.+)$/.test(upper)) {
        const toks = upper.replace(/^REQUEST\s+RELEASE\s+(?:RUNWAY\s+)?/, '').split(/\s+/);
        const { runway } = collapseRunwayToken(toks, 0);
        if (runway) return _validate(`REQRELEASE ${runway}`, 0.9);
    }
    if (/^RETURN\s+(?:RUNWAY\s+)?(.+)$/.test(upper)) {
        const toks = upper.replace(/^RETURN\s+(?:RUNWAY\s+)?/, '').split(/\s+/);
        const { runway } = collapseRunwayToken(toks, 0);
        if (runway) return _validate(`RETURNRWY ${runway}`, 0.9);
    }

    const { callsign, rest, confidence: csConf } = extractCallsign(upper, context.selectedCallsign || null);
    if (!callsign) {
        return {
            ok: false,
            error: 'Could not identify aircraft callsign in voice transmission.',
            confidence: 0.3,
            requiresConfirmation: true
        };
    }

    const tokens = rest.split(/\s+/).filter(Boolean);
    let cmd = null;
    let conf = csConf;

    if (/^(?:APPROVED?\s+)?PUSH\s+AND\s+START|^PUSHSTART/.test(rest)) {
        const faceMatch = rest.match(/FAC(?:ING|E)\s+([A-Z0-9]+)/);
        const facing = faceMatch ? (FACING_MAP[faceMatch[1]] || faceMatch[1]) : null;
        cmd = facing ? `${callsign} PUSHSTART FACE ${facing}` : `${callsign} PUSHSTART`;
    } else if (/^(?:APPROVED?\s+)?START(?:\s*UP)?(?:\s+APPROVED)?$/.test(rest)) {
        cmd = `${callsign} START`;
    } else if (/^HOLD\s+SHORT\s+(?:OF\s+)?(?:RUNWAY\s+)?/.test(rest)) {
        const sub = rest.replace(/^HOLD\s+SHORT\s+(?:OF\s+)?/, '').split(/\s+/);
        if (sub[0] === 'RUNWAY' || sub[0] === 'RWY') {
            const { runway } = collapseRunwayToken(sub, 1);
            if (runway) cmd = `${callsign} HOLD SHORT RWY ${runway}`;
        } else {
            cmd = `${callsign} HOLD SHORT ${mapTaxiwayToken(sub[0])}`;
        }
    } else if (/^HOLD(?:\s+POSITION)?$|^STOP$/.test(rest)) {
        cmd = `${callsign} HOLD`;
    } else if (/^(?:CONTINUE|RESUME)(?:\s+TAXI)?$/.test(rest)) {
        cmd = `${callsign} CONTINUE`;
    } else if (/^CROSS\s+(?:RUNWAY\s+)?/.test(rest)) {
        const sub = rest.replace(/^CROSS\s+(?:RUNWAY\s+)?/, '').split(/\s+/);
        const { runway } = collapseRunwayToken(sub, 0);
        if (runway) cmd = `${callsign} CROSS ${runway}`;
    } else if (/^GIVE\s*WAY\s+(?:TO\s+)?/.test(rest)) {
        const sub = rest.replace(/^GIVE\s*WAY\s+(?:TO\s+)?/, '');
        const target = extractCallsign(sub, null).callsign;
        if (target) cmd = `${callsign} GIVEWAY ${target}`;
    } else if (/^FOLLOW\s+/.test(rest)) {
        const sub = rest.replace(/^FOLLOW\s+/, '');
        const target = extractCallsign(sub, null).callsign;
        if (target) cmd = `${callsign} FOLLOW ${target}`;
    } else if (/^(?:BEHIND\s+.+?,?\s+)?LINE\s+UP(?:\s+AND\s+WAIT)?\s+(?:RUNWAY\s+)?/.test(rest)) {
        let behind = null;
        let working = rest;
        const behindPrefix = working.match(/^BEHIND\s+(.+?)\s+LINE\s+UP/);
        if (behindPrefix) {
            behind = extractCallsign(behindPrefix[1], null).callsign;
            working = working.slice(behindPrefix[0].length - 'LINE UP'.length);
        }
        const sub = working.replace(/^LINE\s+UP(?:\s+AND\s+WAIT)?\s+(?:RUNWAY\s+)?/, '').split(/\s+/);
        const { runway, nextIdx } = collapseRunwayToken(sub, 0);
        if (runway) {
            if (!behind && sub[nextIdx] === 'BEHIND') {
                behind = extractCallsign(sub.slice(nextIdx + 1).join(' '), null).callsign;
            }
            cmd = behind ? `${callsign} LUW ${runway} BEHIND ${behind}` : `${callsign} LUW ${runway}`;
        }
    } else if (/^(?:CLEARED\s+(?:FOR\s+)?)?TAKE\s*OFF\s+(?:RUNWAY\s+)?/.test(rest)) {
        const sub = rest.replace(/^(?:CLEARED\s+(?:FOR\s+)?)?TAKE\s*OFF\s+(?:RUNWAY\s+)?/, '').split(/\s+/);
        const { runway } = collapseRunwayToken(sub, 0);
        if (runway) cmd = `${callsign} TO ${runway}`;
    } else if (/^(?:CLEARED\s+(?:TO\s+)?)?LAND\s+(?:RUNWAY\s+)?/.test(rest)) {
        const sub = rest.replace(/^(?:CLEARED\s+(?:TO\s+)?)?LAND\s+(?:RUNWAY\s+)?/, '').split(/\s+/);
        const { runway } = collapseRunwayToken(sub, 0);
        if (runway) cmd = `${callsign} LAND ${runway}`;
    } else if (/^GO\s+AROUND$/.test(rest)) {
        cmd = `${callsign} GA`;
    } else if (/^BACKTRACK\s+(?:RUNWAY\s+)?/.test(rest)) {
        const sub = rest.replace(/^BACKTRACK\s+(?:RUNWAY\s+)?/, '').split(/\s+/);
        const { runway } = collapseRunwayToken(sub, 0);
        if (runway) cmd = `${callsign} BACKTRACK ${runway}`;
    } else if (/^VACATE\s+/.test(rest)) {
        const sub = rest.replace(/^VACATE\s+/, '').split(/\s+/);
        const tgt = ['LEFT', 'RIGHT', 'WHENABLE'].includes(sub[0]) ? sub[0] : mapTaxiwayToken(sub[0]);
        if (tgt) cmd = `${callsign} VACATE ${tgt}`;
    } else if (/^CONTACT\s+/.test(rest)) {
        const sub = rest.replace(/^CONTACT\s+/, '').split(/\s+/);
        const facMap = { GROUND: 'GND', GND: 'GND', TOWER: 'TWR', TWR: 'TWR', DEPARTURE: 'DEP', DEP: 'DEP' };
        const fac = facMap[sub[0]];
        if (fac) cmd = `${callsign} CONTACT ${fac}`;
    } else if (tokens[0] === 'TAXI') {
        const sub = tokens.slice(1);
        let idx = 0;
        let destPart = '';
        if ((sub[idx] === 'TO' || sub[idx] === 'FOR') && sub[idx + 1]) idx += 1;
        if (sub[idx] === 'RUNWAY' || sub[idx] === 'RWY') {
            const { runway, nextIdx } = collapseRunwayToken(sub, idx + 1);
            if (runway) {
                destPart = `RWY ${runway}`;
                idx = nextIdx;
            }
        } else if ((sub[idx] === 'BAY' || sub[idx] === 'STAND' || sub[idx] === 'GATE') && sub[idx + 1]) {
            destPart = `BAY ${mapTaxiwayToken(sub[idx + 1])}`;
            idx += 2;
        }
        const viaTokens = [];
        if (sub[idx] === 'VIA') {
            idx += 1;
            while (idx < sub.length) {
                if (sub[idx] === 'AND' || sub[idx] === 'THEN') {
                    idx += 1;
                    continue;
                }
                viaTokens.push(mapTaxiwayToken(sub[idx]));
                idx += 1;
            }
        }
        if (destPart || viaTokens.length > 0) {
            cmd = `${callsign} TAXI${destPart ? ` ${destPart}` : ''}${viaTokens.length ? ` VIA ${viaTokens.join(' ')}` : ''}`;
            conf = Math.min(conf, 0.88);
        }
    }

    if (!cmd) {
        return {
            ok: false,
            error: `Unable to parse spoken Ground/Tower instruction: "${raw}"`,
            confidence: 0.35,
            requiresConfirmation: true
        };
    }

    return _validate(cmd, conf, context.selectedCallsign);
}

function _validate(commandString, confidence, usedSelectedCallsign = false) {
    try {
        const parsed = new GroundCommandParser(commandString, {
            defaultCallsign: usedSelectedCallsign || null
        }).parse();
        return {
            ok: true,
            commandString,
            parsed,
            confidence,
            requiresConfirmation: confidence < 0.85
        };
    } catch (err) {
        return {
            ok: false,
            commandString,
            error: err.message,
            confidence: 0.4,
            requiresConfirmation: true
        };
    }
}

export default class GroundVoiceAdapter {
    constructor(options = {}) {
        this.llmClient = options.llmClient || null;
        this.confidenceThreshold = options.confidenceThreshold || 0.85;
    }

    interpret(transcript, context = {}) {
        const det = parseSpokenGroundCommand(transcript, context);
        if (det.ok) return Promise.resolve(det);

        // Optional LLM fallback (never a mandatory runtime dependency)
        if (this.llmClient && typeof this.llmClient.interpretGroundCommand === 'function') {
            return Promise.resolve()
                .then(() => this.llmClient.interpretGroundCommand(transcript, context))
                .then((candidate) => {
                    if (candidate && typeof candidate === 'string') {
                        const validated = _validate(candidate.trim().toUpperCase(), 0.72, context.selectedCallsign);
                        if (validated.ok) {
                            return { ...validated, source: 'LLM_FALLBACK', requiresConfirmation: true };
                        }
                    }
                    return det;
                })
                .catch(() => det);
        }

        return Promise.resolve(det);
    }
}
