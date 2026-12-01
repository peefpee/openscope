const https = require('https');

const GATEWAY_BASE_URL = 'https://gateway.x-plane.com/apiv1';
const ICAO_PATTERN = /^[A-Z0-9]{3,4}$/;
const SCENERY_ID_PATTERN = /^[1-9]\d{0,9}$/;

const AIRPORT_TIMEOUT_MS = 15000;
const SCENERY_TIMEOUT_MS = 30000;
const MAX_AIRPORT_BYTES = 5 * 1024 * 1024;
const MAX_SCENERY_BYTES = 25 * 1024 * 1024;

function fetchUpstreamJson(url, { timeoutMs, maxBytes }) {
    return new Promise((resolve, reject) => {
        const req = https.get(url, {
            timeout: timeoutMs,
            headers: {
                Accept: 'application/json',
                'User-Agent': 'OpenScope-GroundMode/1.0'
            }
        }, (res) => {
            const status = res.statusCode || 502;
            const chunks = [];
            let totalBytes = 0;

            res.on('data', (chunk) => {
                totalBytes += chunk.length;
                if (totalBytes > maxBytes) {
                    res.destroy();
                    const err = new Error(`Upstream response exceeded ${maxBytes} bytes`);
                    err.statusCode = 502;
                    err.code = 'GATEWAY_RESPONSE_TOO_LARGE';
                    reject(err);
                    return;
                }
                chunks.push(chunk);
            });

            res.on('end', () => {
                const body = Buffer.concat(chunks).toString('utf8');
                if (status < 200 || status >= 300) {
                    const err = new Error(`X-Plane Gateway returned HTTP ${status}`);
                    err.statusCode = status === 404 ? 404 : 502;
                    err.upstreamStatus = status;
                    err.code = status === 404 ? 'GATEWAY_NOT_FOUND' : 'GATEWAY_UPSTREAM_ERROR';
                    reject(err);
                    return;
                }
                try {
                    const json = JSON.parse(body);
                    resolve(json);
                } catch (parseErr) {
                    const err = new Error('Malformed JSON from X-Plane Gateway');
                    err.statusCode = 502;
                    err.code = 'GATEWAY_MALFORMED_RESPONSE';
                    reject(err);
                }
            });
        });

        req.on('timeout', () => {
            const err = new Error(`X-Plane Gateway request timed out after ${timeoutMs}ms`);
            err.statusCode = 504;
            err.code = 'GATEWAY_TIMEOUT';
            req.destroy(err);
        });

        req.on('error', (err) => {
            if (!err.statusCode) {
                err.statusCode = 502;
                err.code = err.code || 'GATEWAY_NETWORK_ERROR';
            }
            reject(err);
        });
    });
}

function sendProxyError(res, err) {
    const status = err.statusCode || 502;
    return res.status(status).json({
        error: {
            code: err.code || 'GATEWAY_PROXY_ERROR',
            message: err.message || 'Gateway proxy request failed',
            status
        }
    });
}

function registerGroundGatewayRoutes(app) {
    app.get('/api/ground/gateway/airport/:icao', async (req, res) => {
        const icao = String(req.params.icao || '').trim().toUpperCase();
        if (!ICAO_PATTERN.test(icao)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_ICAO',
                    message: `Invalid ICAO identifier: ${req.params.icao}`,
                    status: 400
                }
            });
        }

        try {
            const data = await fetchUpstreamJson(
                `${GATEWAY_BASE_URL}/airport/${encodeURIComponent(icao)}`,
                { timeoutMs: AIRPORT_TIMEOUT_MS, maxBytes: MAX_AIRPORT_BYTES }
            );
            res.setHeader('Cache-Control', 'public, max-age=3600');
            return res.json(data);
        } catch (err) {
            return sendProxyError(res, err);
        }
    });

    app.get('/api/ground/gateway/scenery/:sceneryId', async (req, res) => {
        const sceneryId = String(req.params.sceneryId || '').trim();
        if (!SCENERY_ID_PATTERN.test(sceneryId)) {
            return res.status(400).json({
                error: {
                    code: 'INVALID_SCENERY_ID',
                    message: `Invalid scenery ID: ${req.params.sceneryId}`,
                    status: 400
                }
            });
        }

        try {
            const data = await fetchUpstreamJson(
                `${GATEWAY_BASE_URL}/scenery/${encodeURIComponent(sceneryId)}`,
                { timeoutMs: SCENERY_TIMEOUT_MS, maxBytes: MAX_SCENERY_BYTES }
            );
            res.setHeader('Cache-Control', 'public, max-age=86400');
            return res.json(data);
        } catch (err) {
            return sendProxyError(res, err);
        }
    });
}

module.exports = { registerGroundGatewayRoutes };
