import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RootzMcpClient } from '../dist/index.js';

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function sseResponse(payload, status = 200) {
  return new Response(payload, {
    status,
    headers: { 'content-type': 'text/event-stream' },
  });
}

describe('RootzMcpClient', () => {
  it('authenticates via challenge-sign-verify and URL-encodes wallet', async () => {
    const calls = [];
    const mockFetch = async (url, init) => {
      calls.push({ url: String(url), init });
      if (String(url).includes('/auth/challenge')) {
        return jsonResponse({
          challenge: 'Sign this challenge: 123',
          nonce: '123',
          timestamp: Date.now(),
          expiresAt: Date.now() + 60_000,
        });
      }
      if (String(url).includes('/auth/verify')) {
        return jsonResponse({
          token: 'tok_abc',
          wallet: '0xAbC/123',
          expiresAt: Date.now() + 3_600_000,
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const client = new RootzMcpClient({
      relayUrl: 'https://relay.example.test/',
      wallet: '0xAbC/123',
      fetch: mockFetch,
    });

    assert.equal(client.isAuthenticated, false);
    await client.authenticate(async (msg) => `sig:${msg}`);
    assert.equal(client.isAuthenticated, true);

    assert.equal(calls.length, 2);
    // Wallet-scoped auth routes: the root /auth/* paths are answered by nginx, not the relay.
    assert.equal(calls[0].url, 'https://relay.example.test/w/0xAbC%2F123/auth/challenge?wallet=0xAbC%2F123');
    assert.equal(calls[1].url, 'https://relay.example.test/w/0xAbC%2F123/auth/verify');
    const verifyBody = JSON.parse(calls[1].init.body);
    assert.equal(verifyBody.signature, 'sig:Sign this challenge: 123');
  });

  it('sends API key, custom headers, and parses JSON tool responses', async () => {
    let seenUrl = '';
    let seenHeaders = {};
    let seenBody = null;

    const mockFetch = async (url, init) => {
      seenUrl = String(url);
      seenHeaders = init.headers;
      seenBody = JSON.parse(init.body);
      return jsonResponse({
        jsonrpc: '2.0',
        id: 1,
        result: {
          content: [
            { type: 'text', text: 'first line' },
            { type: 'text', text: 'second line' },
          ],
        },
      });
    };

    const client = new RootzMcpClient({
      relayUrl: 'https://relay.example.test',
      wallet: '0x1234',
      apiKey: 'rk_test',
      headers: { 'X-Trace-Id': 'trace-99' },
      fetch: mockFetch,
    });

    const out = await client.semanticSearch({ query: 'auth flow', limit: 3 });
    assert.equal(out, 'first line\nsecond line');
    // Tool calls go to POST /w/<wallet>/ (POST /w/<wallet>/mcp is a 404 on the relay).
    assert.equal(seenUrl, 'https://relay.example.test/w/0x1234/');
    assert.equal(seenHeaders['X-API-Key'], 'rk_test');
    assert.equal(seenHeaders['X-Trace-Id'], 'trace-99');
    assert.equal(seenBody.method, 'tools/call');
    assert.equal(seenBody.params.name, 'semantic_search');
    assert.deepEqual(seenBody.params.arguments, { query: 'auth flow', limit: 3 });
  });

  it('parses SSE responses and throws on JSON-RPC errors inside SSE frames', async () => {
    const okClient = new RootzMcpClient({
      relayUrl: 'https://relay.example.test',
      wallet: '0x1234',
      apiKey: 'rk_test',
      fetch: async () =>
        sseResponse(
          'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"content":[{"type":"text","text":"sse ok"}]}}\n\n'
        ),
    });
    assert.equal(await okClient.getWalletInfo(), 'sse ok');

    const errClient = new RootzMcpClient({
      relayUrl: 'https://relay.example.test',
      wallet: '0x1234',
      apiKey: 'rk_test',
      fetch: async () =>
        sseResponse(
          'event: message\ndata: {"jsonrpc":"2.0","id":1,"error":{"code":-32001,"message":"Unauthorized"}}\n\n'
        ),
    });
    await assert.rejects(() => errClient.getWalletInfo(), /MCP error -32001: Unauthorized/);
  });

  it('rejects calls when bearer token is expired', async () => {
    let callCount = 0;
    const mockFetch = async (url) => {
      callCount++;
      if (String(url).includes('/auth/challenge')) {
        return jsonResponse({ challenge: 'c', nonce: 'n', timestamp: 1, expiresAt: 2 });
      }
      if (String(url).includes('/auth/verify')) {
        return jsonResponse({ token: 'expired_tok', wallet: '0x1234', expiresAt: Date.now() - 1_000 });
      }
      throw new Error('Should not have sent MCP request with expired token');
    };

    const client = new RootzMcpClient({
      relayUrl: 'https://relay.example.test',
      wallet: '0x1234',
      fetch: mockFetch,
    });
    await client.authenticate(async () => '0xsig');
    assert.equal(client.isAuthenticated, false);
    await assert.rejects(() => client.getWalletInfo(), /Authentication token expired/);
    assert.equal(callCount, 2);
  });

  it('throws descriptive errors on HTTP failures and timeouts', async () => {
    const httpErrClient = new RootzMcpClient({
      relayUrl: 'https://relay.example.test',
      wallet: '0x1234',
      fetch: async () => new Response('upstream down', { status: 502 }),
    });
    await assert.rejects(() => httpErrClient.getArchiveStats(), /HTTP 502: upstream down/);

    const timeoutClient = new RootzMcpClient({
      relayUrl: 'https://relay.example.test',
      wallet: '0x1234',
      timeout: 20,
      fetch: async (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }),
    });
    await assert.rejects(() => timeoutClient.getArchiveStats(), /Request timeout after 20ms/);
  });

  it('calls the default global fetch with globalThis as its receiver', async () => {
    // Browsers and Workers throw "Illegal invocation" if fetch runs with any other `this`.
    const realFetch = globalThis.fetch;
    let receiverOk;
    globalThis.fetch = function (url, init) {
      receiverOk = this === globalThis || this === undefined;
      if (!receiverOk) throw new TypeError('Illegal invocation');
      return Promise.resolve(jsonResponse({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'ok' }] } }));
    };
    try {
      const client = new RootzMcpClient({ relayUrl: 'https://relay.example.test', wallet: '0x1234', apiKey: 'rk_test' });
      await client.getArchiveStats();
      assert.equal(receiverOk, true);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  describe('chatRead since', () => {
    function recordingClient() {
      const sent = [];
      const client = new RootzMcpClient({
        relayUrl: 'https://relay.example.test',
        wallet: '0x1234',
        apiKey: 'rk_test',
        fetch: async (url, init) => {
          sent.push(JSON.parse(init.body));
          return jsonResponse({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'ok' }] } });
        },
      });
      return { client, sent };
    }

    it('refuses a seconds-sized since without sending anything', async () => {
      const { client, sent } = recordingClient();
      const seconds = 1765400000; // 2025-12-10 in Unix SECONDS; as ms it would be 1970-01-21
      await assert.rejects(client.chatRead({ sessionId: 's1', since: seconds }), (err) => {
        assert.ok(err instanceof RangeError);
        assert.match(err.message, /looks like Unix seconds/);
        assert.match(err.message, /1765400000000/);
        return true;
      });
      assert.equal(sent.length, 0, 'a seconds value must never reach the relay as the window');
    });

    it('sends milliseconds and ISO-8601 unchanged, and allows 0', async () => {
      const { client, sent } = recordingClient();
      await client.chatRead({ sessionId: 's1', since: 1765400000000 });
      await client.chatRead({ sessionId: 's1', since: '2026-12-10T21:00:00Z' });
      await client.chatRead({ sessionId: 's1', since: 0 });
      assert.deepEqual(sent.map((b) => b.params.arguments.since), [1765400000000, '2026-12-10T21:00:00Z', 0]);
    });

    it('refuses negative or non-finite numbers', async () => {
      const { client, sent } = recordingClient();
      await assert.rejects(client.chatRead({ sessionId: 's1', since: -1 }), RangeError);
      await assert.rejects(client.chatRead({ sessionId: 's1', since: Number.NaN }), RangeError);
      assert.equal(sent.length, 0);
    });
  });
});
