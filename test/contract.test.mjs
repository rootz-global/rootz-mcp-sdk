/**
 * Opt-in contract test against the LIVE relay (https://mcp.rootz.global).
 * Skipped unless ROOTZ_CONTRACT=1.
 *
 * Unauthenticated and read-only by design: a dummy wallet, no auth headers,
 * no tokens, no API keys, and never a call to /auth/verify. It makes 7
 * requests per run. A GET on the wallet-scoped challenge creates one pending
 * in-memory challenge on the relay that expires after 60 s
 * (challenge and token format as the relay issues them).
 *
 * What it proves: the routes the SDK now uses reach the relay process (JSON
 * replies from Express) rather than nginx's static page or Express's 404.
 * What it does NOT prove: that an authenticated call succeeds end to end.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RootzMcpClient } from '../dist/index.js';

const LIVE = process.env.ROOTZ_CONTRACT === '1';
const BASE = 'https://mcp.rootz.global';
const DUMMY = '0x0000000000000000000000000000000000000001';
const opts = { skip: LIVE ? false : 'set ROOTZ_CONTRACT=1 to probe the live relay (unauthenticated)' };

async function probe(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' } : {},
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  const ct = res.headers.get('content-type') || '';
  console.log(`# ${method} ${path} -> ${res.status} ${ct}`);
  return { status: res.status, ct, text, headers: res.headers };
}

test('POST /w/<wallet>/ without auth -> 401 JSON-RPC error from the relay', opts, async () => {
  const r = await probe('POST', `/w/${DUMMY}/`, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.equal(r.status, 401);
  assert.match(r.ct, /application\/json/);
  const j = JSON.parse(r.text);
  assert.equal(j.error?.code, -32001);
  assert.match(r.headers.get('www-authenticate') || '', /resource_metadata=/);
});

test('POST /w/<wallet>/tools/list without auth -> 401 JSON', opts, async () => {
  const r = await probe('POST', `/w/${DUMMY}/tools/list`, { jsonrpc: '2.0', id: 1 });
  assert.equal(r.status, 401);
  assert.match(r.ct, /application\/json/);
  // The path routes use the short message; the mock matches it.
  assert.deepEqual(JSON.parse(r.text), { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Authentication required.' } });
});

test('CORS preflight from a foreign origin: no X-API-Key, no Allow-Origin (nginx answers it)', opts, async () => {
  const res = await fetch(`${BASE}/w/${DUMMY}/`, {
    method: 'OPTIONS',
    headers: { Origin: 'https://example.com', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,x-api-key' },
    signal: AbortSignal.timeout(15_000),
  });
  await res.text();
  const allowHeaders = (res.headers.get('access-control-allow-headers') || '').toLowerCase();
  console.log(`# OPTIONS /w/<w>/ -> ${res.status} allow-headers="${allowHeaders}" allow-origin=${res.headers.get('access-control-allow-origin')}`);
  assert.equal(res.status, 204);
  assert.ok(!allowHeaders.includes('x-api-key'), 'X-API-Key is not an allowed request header');
  assert.equal(res.headers.get('access-control-allow-origin'), null);
});

test('GET /w/<wallet>/auth/challenge -> 200 JSON challenge', opts, async () => {
  const r = await probe('GET', `/w/${DUMMY}/auth/challenge?wallet=${DUMMY}`);
  assert.equal(r.status, 200);
  assert.match(r.ct, /application\/json/);
  const j = JSON.parse(r.text);
  assert.equal(typeof j.challenge, 'string');
  assert.match(j.challenge, /^Rootz MCP Relay Authentication\n/);
  assert.match(j.challenge, /Nonce: [a-f0-9]+/);
  assert.equal(typeof j.expiresAt, 'number');
});

test('GET /auth/challenge (root, old SDK path) is not the relay: nginx static HTML', opts, async () => {
  const r = await probe('GET', `/auth/challenge?wallet=${DUMMY}`);
  assert.match(r.ct, /text\/html/);
  assert.throws(() => JSON.parse(r.text));
});

test('SDK callTool without credentials reaches the relay and gets 401 (not 404)', opts, async () => {
  const client = new RootzMcpClient({ wallet: DUMMY, timeout: 15_000 });
  const err = await client.callTool('get_wallet_info', {}).then(() => null, (e) => e);
  console.log(`# SDK callTool -> ${err?.message?.slice(0, 80)}`);
  assert.ok(err, 'expected the unauthenticated call to be refused');
  assert.match(err.message, /^HTTP 401: /);
});

test('SDK authenticate() fetches and parses the wallet-scoped challenge (stops before verify)', opts, async () => {
  const client = new RootzMcpClient({ wallet: DUMMY, timeout: 15_000 });
  let seen;
  const STOP = new Error('stop before verify: no key, no signature');
  const err = await client.authenticate(async (msg) => { seen = msg; throw STOP; }).then(() => null, (e) => e);
  assert.equal(err, STOP); // sign() was reached, so the challenge parsed as JSON
  assert.match(seen, /^Rootz MCP Relay Authentication\n/);
  assert.match(seen, new RegExp(`Wallet: ${DUMMY}`));
});
