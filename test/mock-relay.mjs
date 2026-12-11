/**
 * Local mock of the Rootz MCP relay (mcp.rootz.global), zero dependencies.
 *
 * It matches the relay's public HTTP contract (routes, status codes, token
 * format) as observed, so the SDK is tested against the relay's behaviour rather
 * than the SDK's own assumptions. It is a stand-in, not the relay.
 *
 * NOT modelled (stated so nobody reads more into a green run than it proves):
 *   - EIP-191 / ECDSA recovery (V:51 ethers.verifyMessage). Tests sign with a
 *     stand-in scheme (sha256 over a test key + message); the mock checks that
 *     scheme plus the challenge/nonce/wallet checks of V:21-46.
 *   - OAuth access tokens (O:27 'rootz_at_' prefix): always rejected here.
 *   - Wallet lock state (R:80-96 requireUnlocked): wallets are never locked.
 *   - The WebSocket hop to Desktop V6: a per-test `desktop` function stands in
 *     for the Desktop end of the socket; its result passes through unchanged,
 *     as WS:872-881 does. The relay end IS modelled: pending requests are kept
 *     per wallet, keyed by String(id) only (WS:908-931), a later request with
 *     the same id overwrites the earlier one, a reply for an id no longer
 *     pending is dropped (WS:861-864), and an unanswered request fails after
 *     REQUEST_TIMEOUT_MS (WS:119, 120 s; `relayTimeoutMs` here).
 */

import http from 'node:http';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

/** Stand-in for EIP-191 signing (see header). Tests and mock share it. */
export function testSign(message) {
  return '0x' + createHash('sha256').update('rootz-sdk-test-key\n' + message).digest('hex');
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');

/**
 * @param {object} opts
 * @param {(req: object) => Promise<object>|object} [opts.desktop]  stands in for Desktop V6 via WS
 * @param {Record<string,string>} [opts.apiKeys]  api key -> wallet (routing/api-keys.ts validateApiKey)
 * @param {number}  [opts.relayTimeoutMs]  relay-side wait for Desktop (WS:119 REQUEST_TIMEOUT_MS = 120000)
 * @param {boolean} [opts.stallAll]  transport stall: send 200 headers + a partial body for every request, never finish
 * @param {string}  [opts.stallContentType]
 * @param {object}  [opts.sseReply]  transport mode: answer every request with this JSON-RPC message as one
 *                                   text/event-stream event. NOT the relay's behaviour (R:305 always replies
 *                                   application/json); it exercises the SDK's SSE branch, which MCP
 *                                   Streamable HTTP servers may use.
 */
export async function startMockRelay(opts = {}) {
  const jwtSecret = randomBytes(32).toString('hex'); // never a fixed value (R:13-18)
  const pendingChallenges = new Map(); // C:12 keyed by nonce
  const requests = []; // every request seen, for assertions
  const sockets = new Set();
  const pendingByWallet = new Map(); // WS: client.pendingRequests, one Map per connected wallet
  const timers = new Set();
  const dropped = []; // Desktop replies whose id was no longer pending (WS:861-864)

  // ---- T:16, T:24-63 createToken: token = 'epistery:' + HS256 JWT ----
  function createToken(wallet, expiryMs = 24 * 60 * 60 * 1000) {
    const now = Date.now();
    const expiresAt = now + expiryMs;
    const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payload = b64url(JSON.stringify({
      iss: 'rootz-mcp-relay', sub: wallet, aud: 'rootz-mcp',
      exp: Math.floor(expiresAt / 1000), iat: Math.floor(now / 1000), jti: randomUUID(),
    }));
    const sig = b64url(createHmac('sha256', jwtSecret).update(`${header}.${payload}`).digest());
    return { token: 'epistery:' + `${header}.${payload}.${sig}`, wallet, expiresAt };
  }

  // ---- T:68-99 verifyToken: strips the 'epistery:' prefix ONCE, then jwt.verify ----
  function verifyToken(tokenString) {
    const token = tokenString.startsWith('epistery:') ? tokenString.slice('epistery:'.length) : tokenString;
    const parts = token.split('.');
    if (parts.length !== 3) throw new Error('Invalid token: jwt malformed');
    const [h, p, s] = parts;
    let header, payload;
    try {
      header = JSON.parse(Buffer.from(h, 'base64url').toString());
      payload = JSON.parse(Buffer.from(p, 'base64url').toString());
    } catch {
      throw new Error('Invalid token: invalid token');
    }
    if (header.alg !== 'HS256') throw new Error('Invalid token: invalid algorithm');
    const expect = createHmac('sha256', jwtSecret).update(`${h}.${p}`).digest();
    const got = Buffer.from(s, 'base64url');
    if (got.length !== expect.length || !timingSafeEqual(got, expect)) throw new Error('Invalid token: invalid signature');
    if (payload.aud !== 'rootz-mcp') throw new Error('Invalid token: jwt audience invalid');
    if (payload.iss !== 'rootz-mcp-relay') throw new Error('Invalid token: jwt issuer invalid');
    if (Date.now() >= payload.exp * 1000) throw new Error('Token expired');
    return payload;
  }

  // ---- C:20-62 generateChallenge ----
  function generateChallenge(wallet, expiryMs = 60 * 1000) {
    const nonce = randomBytes(16).toString('hex');
    const timestamp = Date.now();
    const expiresAt = timestamp + expiryMs;
    const challenge = [
      'Rootz MCP Relay Authentication', '',
      `Wallet: ${wallet}`, `Nonce: ${nonce}`, `Timestamp: ${timestamp}`,
      `Expires: ${new Date(expiresAt).toISOString()}`, '',
      'Sign this message to authenticate with the MCP relay.',
      'This signature cannot be used for transactions.',
    ].join('\n');
    const c = { challenge, nonce, timestamp, expiresAt, wallet: wallet.toLowerCase() };
    pendingChallenges.set(nonce, c);
    return c;
  }

  // ---- V:21-70 verifySignature (ECDSA replaced by testSign, see header) ----
  function verifySignature(wallet, challenge, signature) {
    const m = challenge.match(/Nonce: ([a-f0-9]+)/i); // C:99-102
    if (!m) throw new Error('Invalid challenge format: missing nonce');
    const pending = pendingChallenges.get(m[1]);
    pendingChallenges.delete(m[1]); // consumeChallenge: one-time use (C:86-94)
    if (!pending || Date.now() > pending.expiresAt) throw new Error('Challenge expired or already used');
    if (pending.challenge !== challenge) throw new Error('Challenge mismatch');
    if (pending.wallet !== wallet.toLowerCase()) throw new Error('Wallet address mismatch');
    if (signature !== testSign(challenge)) throw new Error('Signature verification failed');
    return wallet;
  }

  const sendJson = (res, status, body, headers = {}) => {
    const s = JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(s), ...headers });
    res.end(s);
  };
  // Express default 404 (finalhandler): text/html "Cannot POST /path".
  // Production confirms: POST /w/<wallet>/mcp -> 404 text/html.
  const expressNotFound = (res, method, path) => {
    const s = `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>Error</title>\n</head>\n<body>\n<pre>Cannot ${method} ${path}</pre>\n</body>\n</html>\n`;
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(s) });
    res.end(s);
  };

  // ---- R:219-299 / R:407-441: auth check shared by POST /:wallet/ and path routes ----
  function checkAuth(req, wallet, query, res, noAuthMessage = 'Authentication required. Use OAuth 2.1 to obtain an access token.') {
    const apiKey = req.headers['x-api-key'] || query.get('api_key');
    if (apiKey) { // R:224-247 (path routes R:407 check only Authorization; mirrored below)
      const keyWallet = (opts.apiKeys || {})[apiKey];
      if (!keyWallet) { sendJson(res, 401, { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Invalid or revoked API key' } }); return false; }
      if (keyWallet.toLowerCase() !== wallet) { sendJson(res, 403, { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'API key wallet does not match URL wallet' } }); return false; }
      return true;
    }
    const authHeader = req.headers.authorization;
    if (!authHeader) { // R:252-265
      const resourceUrl = `https://mcp.rootz.global/w/${wallet}/.well-known/oauth-protected-resource`;
      sendJson(res, 401, { jsonrpc: '2.0', id: null, error: { code: -32001, message: noAuthMessage } },
        { 'WWW-Authenticate': `Bearer resource_metadata="${resourceUrl}"` });
      return false;
    }
    const token = authHeader.replace(/^Bearer\s+/i, ''); // R:268
    if (token) {
      try {
        if (token.startsWith('rootz_at_')) throw new Error('OAuth not modelled'); // O:27-29
        verifyToken(token); // R:285-287
      } catch {
        sendJson(res, 401, { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Token verification failed' } }); // R:290-296
        return false;
      }
    }
    return true;
  }

  // ---- WS:908-946 sendMcpRequestViaWebSocket + WS:836-884 handleMcpResponse ----
  function sendViaWebSocket(wallet, request) {
    return new Promise((resolve, reject) => {
      if (!pendingByWallet.has(wallet)) pendingByWallet.set(wallet, new Map());
      const pendingRequests = pendingByWallet.get(wallet);
      const originalId = request.id ?? `relay-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const idKey = String(originalId); // the ONLY key: no caller or connection in it
      const timeout = setTimeout(() => { timers.delete(timeout); pendingRequests.delete(idKey); reject(new Error('Request timeout')); },
        opts.relayTimeoutMs ?? 120_000);
      timers.add(timeout);
      pendingRequests.set(idKey, { resolve, reject, timeout, originalId }); // overwrites any entry with the same id
      // Desktop receives { type:'mcp-request', id: idKey, ... } and echoes idKey back.
      Promise.resolve()
        .then(() => opts.desktop({ ...request, id: idKey }, wallet))
        .then((msg) => {
          const pending = pendingRequests.get(idKey);
          if (!pending) { dropped.push({ id: idKey, msg }); return; } // 'Response for unknown request'
          clearTimeout(pending.timeout); timers.delete(pending.timeout);
          pendingRequests.delete(idKey);
          const response = { jsonrpc: '2.0', id: pending.originalId };
          if (msg.error) response.error = msg.error; else response.result = msg.result;
          pending.resolve(response);
        }, (err) => {
          const pending = pendingRequests.get(idKey);
          if (!pending) return;
          clearTimeout(pending.timeout); timers.delete(pending.timeout);
          pendingRequests.delete(idKey);
          pending.reject(err);
        });
    });
  }

  async function forwardMcp(res, wallet, mcpRequest) {
    // Locally served methods R:308-349
    if (mcpRequest.method === 'initialize') return sendJson(res, 200, { jsonrpc: '2.0', id: mcpRequest.id, result: { protocolVersion: '2024-11-05', serverInfo: { name: 'rootz-mcp-relay', version: '0.1.2' }, capabilities: { tools: { listChanged: true }, logging: {} } } });
    if (mcpRequest.method === 'ping') return sendJson(res, 200, { jsonrpc: '2.0', id: mcpRequest.id, result: {} });
    if (mcpRequest.method?.startsWith('notifications/')) { res.writeHead(202); return res.end(); }
    if (mcpRequest.method === 'resources/list') return sendJson(res, 200, { jsonrpc: '2.0', id: mcpRequest.id, result: { resources: [] } });
    if (mcpRequest.method === 'prompts/list') return sendJson(res, 200, { jsonrpc: '2.0', id: mcpRequest.id, result: { prompts: [] } });
    if (mcpRequest.jsonrpc !== '2.0' || !mcpRequest.method) { // R:352-359
      return sendJson(res, 400, { jsonrpc: '2.0', id: mcpRequest.id || null, error: { code: -32600, message: 'Invalid JSON-RPC request: missing jsonrpc or method field' } });
    }
    if (!opts.desktop) { // R:364-374
      return sendJson(res, 503, { jsonrpc: '2.0', id: mcpRequest.id, error: { code: -32002, message: "Desktop not connected. The wallet owner's Desktop V6 is not currently connected to the relay." } });
    }
    try { // R:376-391, WS:872-881: result/error passed through unchanged
      const response = await sendViaWebSocket(wallet, mcpRequest);
      sendJson(res, 200, response, { 'MCP-Protocol-Version': '2024-11-05' });
    } catch (error) {
      sendJson(res, 200, { jsonrpc: '2.0', id: mcpRequest.id, error: { code: -32603, message: error.message || 'MCP request failed' } });
    }
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://mock');
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString();
    let body = {};
    if (raw && (req.headers['content-type'] || '').includes('application/json')) {
      try { body = JSON.parse(raw); } catch { return sendJson(res, 400, { error: 'Invalid JSON' }); }
    }
    requests.push({ method: req.method, path: url.pathname, search: url.search, headers: { ...req.headers }, body });

    if (opts.stallAll) {
      // Transport stall (proxy or upstream that sends headers, then stops).
      res.writeHead(200, { 'Content-Type': opts.stallContentType || 'application/json' });
      res.write(opts.stallContentType === 'text/event-stream' ? ': connected\n\n' : '{"jsonrpc":"2.0",');
      return; // never end
    }

    if (opts.sseReply) {
      const ev = `event: message\ndata: ${JSON.stringify(opts.sseReply)}\n\n`;
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Content-Length': Buffer.byteLength(ev) });
      return res.end(ev);
    }

    const path = url.pathname;

    // ---- NG:47-55: nginx serves a static HTML page for everything under /auth/ ----
    // Production confirms GET /auth/challenge -> 200 text/html. The relay's own
    // root /auth/challenge and /auth/verify (server.ts:342,366) are unreachable.
    if (path === '/auth' || path.startsWith('/auth/')) {
      if (path.startsWith('/auth/api/')) return expressNotFound(res, req.method, path); // NG:57 other upstream, not modelled
      const page = '<!DOCTYPE html><html><head><title>Rootz</title></head><body>demo</body></html>';
      // nginx answers non-GET on a static location with 405 (assumed, not probed).
      res.writeHead(req.method === 'GET' || req.method === 'HEAD' ? 200 : 405, { 'Content-Type': 'text/html' });
      return res.end(page);
    }

    // ---- server.ts:238 app.use('/w', createWalletRouter()) ----
    const m = path.match(/^\/w\/([^/]+)(\/.*)?$/);
    if (!m) return expressNotFound(res, req.method, path);
    const walletParam = decodeURIComponent(m[1]);
    const rest = m[2] || '/';
    // R:108 walletMiddleware on every /w/:wallet/* (R:51-75)
    if (!/^0x[a-fA-F0-9]{40}$/.test(walletParam)) return sendJson(res, 400, { error: 'Invalid wallet address format' });
    const wallet = walletParam.toLowerCase();

    // R:520-542 GET /:wallet/auth/challenge -> full AuthChallenge as JSON
    if (req.method === 'GET' && rest === '/auth/challenge') {
      const q = url.searchParams.get('wallet') || wallet;
      if (q.toLowerCase() !== wallet) return sendJson(res, 400, { error: 'Wallet mismatch: URL wallet does not match query wallet' });
      return sendJson(res, 200, generateChallenge(q));
    }
    // R:544-582 POST /:wallet/auth/verify -> { token, expiresAt, wallet }
    if (req.method === 'POST' && rest === '/auth/verify') {
      const { wallet: bw, challenge, signature } = body;
      if (!bw || !challenge || !signature) return sendJson(res, 400, { error: 'Missing wallet, challenge, or signature' });
      if (bw.toLowerCase() !== wallet) return sendJson(res, 400, { error: 'Wallet mismatch: URL wallet does not match body wallet' });
      try {
        verifySignature(bw, challenge, signature);
      } catch {
        // R:561 awaits verifySignature, which THROWS on failure (V:35-62); the
        // catch at R:578-580 turns that into 500, not the 401 at R:562-565.
        return sendJson(res, 500, { error: 'Verification failed' });
      }
      const t = createToken(bw.toLowerCase()); // R:569-571 (24h)
      return sendJson(res, 200, { token: t.token, expiresAt: t.expiresAt, wallet: bw.toLowerCase() });
    }
    // R:212 POST /:wallet/ (Express non-strict routing: '/w/0x..' and '/w/0x../' both match)
    if (req.method === 'POST' && rest === '/') {
      if (!checkAuth(req, wallet, url.searchParams, res)) return;
      return forwardMcp(res, wallet, body);
    }
    // R:490-494 path-based routes; auth per R:407-441 (Authorization only)
    const pathMethods = ['/tools/list', '/tools/call', '/resources/list', '/prompts/list', '/initialize'];
    if (req.method === 'POST' && pathMethods.includes(rest)) {
      const noKey = { ...req, headers: { ...req.headers, 'x-api-key': undefined } };
      if (!checkAuth(noKey, wallet, new URLSearchParams(), res, 'Authentication required.')) return; // R:409-416
      return forwardMcp(res, wallet, { jsonrpc: '2.0', id: body?.id || 1, method: rest.slice(1), params: body?.params || {} });
    }
    // Anything else under /w/:wallet (including the old SDK path /mcp) -> Express 404
    return expressNotFound(res, req.method, path);
  });

  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();

  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    dropped,
    createToken,
    verifyToken,
    async close() {
      for (const t of timers) clearTimeout(t);
      for (const s of sockets) s.destroy();
      await new Promise((r) => server.close(r));
    },
  };
}
