/**
 * Relay-protocol tests for RootzMcpClient against a local mock of the relay
 * (test/mock-relay.mjs, which cites the relay source file:line for each route).
 *
 * Each test settles the SDK promise first and then asserts on the outcome,
 * so a protocol bug shows up as this test's own AssertionError (with the
 * relay's actual reply in the diff), not as an unrelated crash.
 *
 * Zero dependencies: node:test + node:assert + the built dist/.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as sdk from '../dist/index.js';
import { startMockRelay, testSign } from './mock-relay.mjs';

const { RootzMcpClient } = sdk;
const WALLET = '0x3f07D9De7d4f803D748f254c526Fa6F351e3f8b1'; // mixed case on purpose
const WALLET_LC = WALLET.toLowerCase();
// Placeholder only: the mock relay accepts whatever key it is given, so no real key is needed.
const API_KEY = 'fake-api-key';

const settle = (p) => p.then((value) => ({ ok: true, value }), (err) => ({ ok: false, name: err?.name, message: String(err?.message ?? err), err }));

const textResult = (text, extra = {}) => ({ result: { content: [{ type: 'text', text }], ...extra } });

// ---------------------------------------------------------------------------
// Bug 1: tool calls must go to the route the relay serves (R:212 POST /:wallet/)
// ---------------------------------------------------------------------------
test('callTool POSTs JSON-RPC to /w/<wallet>/ and returns the tool text', async (t) => {
  const seen = [];
  const relay = await startMockRelay({
    apiKeys: { [API_KEY]: WALLET_LC },
    desktop: (req) => { seen.push(req); return textResult('2 sessions'); },
  });
  t.after(() => relay.close());

  const client = new RootzMcpClient({ relayUrl: relay.url, wallet: WALLET, apiKey: API_KEY });
  const out = await settle(client.callTool('list_past_sessions', { limit: 2 }));

  assert.deepEqual({ ok: out.ok, value: out.value, message: out.message }, { ok: true, value: '2 sessions', message: undefined });
  const last = relay.requests.at(-1);
  assert.equal(last.method, 'POST');
  assert.equal(last.path, `/w/${WALLET}/`);
  assert.equal(seen[0].method, 'tools/call');
  assert.deepEqual(seen[0].params, { name: 'list_past_sessions', arguments: { limit: 2 } });
});

// ---------------------------------------------------------------------------
// Bug 2: wallet-signature auth must use the wallet-scoped endpoints
// (R:520 GET /:wallet/auth/challenge, R:544 POST /:wallet/auth/verify);
// nginx turns root /auth/* into a static HTML page (NG:51-55).
// ---------------------------------------------------------------------------
test('authenticate() uses /w/<wallet>/auth/challenge and /w/<wallet>/auth/verify', async (t) => {
  const relay = await startMockRelay();
  t.after(() => relay.close());

  const signed = [];
  const client = new RootzMcpClient({ relayUrl: relay.url, wallet: WALLET });
  const out = await settle(client.authenticate(async (msg) => { signed.push(msg); return testSign(msg); }));

  assert.deepEqual({ ok: out.ok, message: out.message }, { ok: true, message: undefined });
  assert.equal(client.isAuthenticated, true);
  const paths = relay.requests.map((r) => `${r.method} ${r.path}`);
  assert.deepEqual(paths, [`GET /w/${WALLET}/auth/challenge`, `POST /w/${WALLET}/auth/verify`]);
  assert.match(signed[0], /^Rootz MCP Relay Authentication\n/);
  assert.equal(relay.requests[1].body.challenge, signed[0]);
  assert.equal(relay.requests[1].body.wallet.toLowerCase(), WALLET_LC);
});

// ---------------------------------------------------------------------------
// Bug 3: send the token exactly as issued. createToken already prefixes
// 'epistery:' (T:57); verifyToken strips it once (T:73-75).
// Independent of bugs 1-2: the token is issued by the mock and injected, and
// the assertion reads the header the relay received, whatever the route.
// ---------------------------------------------------------------------------
test('Authorization header carries the issued token unchanged, and the relay accepts it', async (t) => {
  const relay = await startMockRelay({ desktop: () => textResult('ok') });
  t.after(() => relay.close());

  const issued = relay.createToken(WALLET_LC);
  assert.match(issued.token, /^epistery:[^:]+$/); // what the relay hands out
  const client = new RootzMcpClient({ relayUrl: relay.url, wallet: WALLET });
  client.token = { token: issued.token, wallet: WALLET_LC, expiresAt: issued.expiresAt }; // as authenticate() stores it
  await settle(client.callTool('get_wallet_info', {}));

  const sent = relay.requests.at(-1).headers.authorization;
  assert.equal(sent, `Bearer ${issued.token}`);
  const verdict = (() => { try { relay.verifyToken(sent.replace(/^Bearer\s+/i, '')); return 'accepted'; } catch (e) { return `rejected: ${e.message}`; } })();
  assert.equal(verdict, 'accepted');
});

test('full wallet-auth round trip: authenticate() then a bearer tool call succeeds', async (t) => {
  const relay = await startMockRelay({ desktop: () => textResult('wallet ok') });
  t.after(() => relay.close());

  const client = new RootzMcpClient({ relayUrl: relay.url, wallet: WALLET });
  await settle(client.authenticate(async (m) => testSign(m)));
  const out = await settle(client.getWalletInfo());
  assert.deepEqual({ ok: out.ok, value: out.value, message: out.message }, { ok: true, value: 'wallet ok', message: undefined });
});

// ---------------------------------------------------------------------------
// Bug 4: MCP tool failures (result.isError: true) must throw a typed error.
// Tool failures arrive as result.isError and pass through the relay unchanged.
// ---------------------------------------------------------------------------
test('result.isError:true throws RootzToolError carrying the tool name and text', async (t) => {
  const relay = await startMockRelay({
    apiKeys: { [API_KEY]: WALLET_LC },
    desktop: () => textResult('Error: archiveId is required.', { isError: true }),
  });
  t.after(() => relay.close());

  const client = new RootzMcpClient({ relayUrl: relay.url, wallet: WALLET, apiKey: API_KEY });
  const out = await settle(client.readArchive(''));

  assert.deepEqual(
    { ok: out.ok, name: out.name, toolName: out.err?.toolName, text: out.err?.text, typed: typeof sdk.RootzToolError === 'function' && out.err instanceof sdk.RootzToolError },
    { ok: false, name: 'RootzToolError', toolName: 'read_archive', text: 'Error: archiveId is required.', typed: true },
  );
  assert.match(out.message, /read_archive/);
  assert.match(out.message, /archiveId is required/);
});

test('SSE reply with result.isError:true also throws RootzToolError', async (t) => {
  const relay = await startMockRelay({
    apiKeys: { [API_KEY]: WALLET_LC },
    sseReply: { jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'Error: Document is empty.' }], isError: true } },
  });
  t.after(() => relay.close());
  const client = new RootzMcpClient({ relayUrl: relay.url, wallet: WALLET, apiKey: API_KEY });
  const out = await settle(client.callTool('create_document_wallet', {}));
  assert.deepEqual(
    { ok: out.ok, name: out.name, toolName: out.err?.toolName, text: out.err?.text },
    { ok: false, name: 'RootzToolError', toolName: 'create_document_wallet', text: 'Error: Document is empty.' },
  );
});

test('result.isError:false (or absent) still returns the text', async (t) => {
  const relay = await startMockRelay({ apiKeys: { [API_KEY]: WALLET_LC }, desktop: () => textResult('fine', { isError: false }) });
  t.after(() => relay.close());
  const client = new RootzMcpClient({ relayUrl: relay.url, wallet: WALLET, apiKey: API_KEY });
  const out = await settle(client.callTool('get_overview', {}));
  assert.deepEqual({ ok: out.ok, value: out.value }, { ok: true, value: 'fine' });
});

test('JSON-RPC level errors still throw a plain MCP error (not RootzToolError)', async (t) => {
  const relay = await startMockRelay({ apiKeys: { [API_KEY]: WALLET_LC }, desktop: () => ({ error: { code: -32601, message: 'Unknown tool: nope' } }) });
  t.after(() => relay.close());
  const client = new RootzMcpClient({ relayUrl: relay.url, wallet: WALLET, apiKey: API_KEY });
  const out = await settle(client.callTool('nope', {}));
  assert.deepEqual({ ok: out.ok, message: out.message }, { ok: false, message: 'MCP error -32601: Unknown tool: nope' });
  assert.notEqual(out.name, 'RootzToolError');
});

test('no credentials: the relay answers 401 and the SDK surfaces it', async (t) => {
  const relay = await startMockRelay({ desktop: () => textResult('should not reach') });
  t.after(() => relay.close());
  const client = new RootzMcpClient({ relayUrl: relay.url, wallet: WALLET });
  const out = await settle(client.callTool('get_wallet_info', {}));
  assert.equal(out.ok, false);
  assert.match(out.message, /^HTTP 401: .*Authentication required/);
});

// ---------------------------------------------------------------------------
// Bug 5: the timeout must cover reading the body, not only the headers.
// Transport-level stall (headers sent, body never finishes) so this test is
// independent of the route fix.
// ---------------------------------------------------------------------------
for (const contentType of ['text/event-stream', 'application/json']) {
  test(`timeout fires while the body is still streaming (${contentType})`, async (t) => {
    const relay = await startMockRelay({ apiKeys: { [API_KEY]: WALLET_LC }, stallAll: true, stallContentType: contentType });
    t.after(() => relay.close());

    const client = new RootzMcpClient({ relayUrl: relay.url, wallet: WALLET, apiKey: API_KEY, timeout: 300 });
    let guard;
    const out = await Promise.race([
      settle(client.callTool('list_past_sessions', {})),
      new Promise((r) => { guard = setTimeout(() => r({ ok: 'still pending after 2000ms' }), 2000); }),
    ]);
    clearTimeout(guard);
    assert.deepEqual({ ok: out.ok, message: out.message }, { ok: false, message: 'Request timeout after 300ms' });
  });
}
