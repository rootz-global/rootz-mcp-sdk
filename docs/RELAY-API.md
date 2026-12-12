# Rootz MCP Relay — API Reference

**URL**: `https://mcp.rootz.global`
**Protocol**: MCP Streamable HTTP (JSON-RPC 2.0 over HTTPS)
**Server**: Oracle VPS (141.148.25.214)

## Overview

The Rootz MCP Relay is a multi-tenant gateway that routes MCP requests to users' Desktop V6 instances. Each user is identified by their Ethereum wallet address. The relay authenticates callers and forwards requests via WebSocket reverse-connections to the user's local machine.

```
Caller → HTTPS → Relay → WebSocket → User's Desktop V6 → Tool executes → Response back
```

## Base URLs

| Endpoint | URL | Purpose |
|----------|-----|---------|
| Root | `https://mcp.rootz.global/` | Discovery, health, non-wallet MCP |
| Wallet-scoped | `https://mcp.rootz.global/w/{wallet}/` | Per-user MCP endpoint |
| Health | `https://mcp.rootz.global/health` | Service health check |
| OAuth metadata | `https://mcp.rootz.global/.well-known/oauth-authorization-server` | OAuth 2.1 discovery |

## Authentication

Three auth methods, in priority order:

### 1. API Key (Recommended for Partners)

```http
POST /w/0x3f07d9de7d4f803d748f254c526fa6f351e3f8b1/
Content-Type: application/json
Accept: application/json, text/event-stream
X-API-Key: rootz_yourservice_KEYHERE

{"jsonrpc":"2.0","id":1,"method":"tools/list"}
```

API keys are:
- Created by the Desktop V6 owner (via WebSocket command or SSH)
- Scoped to a single wallet address
- Format: `rootz_{service}_{random}`
- Validated against the wallet in the URL (cross-wallet access denied)

### 2. OAuth 2.1 + PKCE (For Browser AI Platforms)

Used by ChatGPT, Claude.ai, and other browser-based AI platforms.

**Discovery**: `GET /w/{wallet}/.well-known/oauth-authorization-server`

```json
{
  "issuer": "https://mcp.rootz.global/w/{wallet}",
  "authorization_endpoint": "https://mcp.rootz.global/w/{wallet}/oauth/authorize",
  "token_endpoint": "https://mcp.rootz.global/w/{wallet}/oauth/token",
  "registration_endpoint": "https://mcp.rootz.global/w/{wallet}/oauth/register",
  "response_types_supported": ["code"],
  "grant_types_supported": ["authorization_code", "refresh_token"],
  "code_challenge_methods_supported": ["S256"],
  "scopes_supported": ["mcp:read", "mcp:write", "mcp:admin"]
}
```

**Flow**:
1. AI platform registers via `POST /w/{wallet}/oauth/register`
2. Redirects user to `/w/{wallet}/oauth/authorize?...`
3. Desktop V6 shows consent popup (Electron native dialog)
4. User approves → redirect back with authorization code
5. AI platform exchanges code for token at `/w/{wallet}/oauth/token`
6. Token used in `Authorization: Bearer {token}` header

### 3. Wallet Signature (EIP-191)

Direct wallet authentication for Desktop-to-Relay connection.

```
1. GET  /w/{wallet}/auth/challenge?wallet={wallet}
   → { challenge, nonce, timestamp, expiresAt }

2. Wallet signs the challenge message (EIP-191 personal_sign)

3. POST /w/{wallet}/auth/verify
   { wallet, challenge, signature }
   → { token, expiresAt, wallet }   (token already starts with "epistery:")

4. Use token as issued: Authorization: Bearer {token}
   (the relay strips "epistery:" once; adding a second prefix fails verification)
```

Challenge message format:
```
Rootz MCP Relay Authentication

Wallet: 0x3f07d9de7d4f803d748f254c526fa6f351e3f8b1
Nonce: {random_hex}
Timestamp: {unix_ms}
Expires: {ISO_date}

Sign this message to authenticate with the MCP relay.
This signature cannot be used for transactions.
```

## MCP Endpoints

### List Tools

```http
POST /w/{wallet}/
Content-Type: application/json
X-API-Key: {key}

{"jsonrpc":"2.0","id":1,"method":"tools/list"}
```

Response:
```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "tools": [
      {
        "name": "create_archive",
        "description": "Create an archive of AI conversation content...",
        "inputSchema": { "type": "object", "properties": {...}, "required": [...] }
      }
    ]
  }
}
```

### Call a Tool

```http
POST /w/{wallet}/
Content-Type: application/json
X-API-Key: {key}

{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "semantic_search",
    "arguments": {
      "query": "authentication flow",
      "limit": 5
    }
  }
}
```

Response:
```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "content": [
      {
        "type": "text",
        "text": "Found 3 semantically similar results:\n\n1. Session: auth-redesign (score: 0.89)..."
      }
    ]
  }
}
```

### SSE Stream (GET)

```http
GET /w/{wallet}/
Accept: text/event-stream
X-API-Key: {key}
```

Returns a Server-Sent Events stream for server-initiated messages. Used by MCP Streamable HTTP clients.

### Path-Based Tool Calls (Alternative)

Some MCP clients prefer path-based routing:

```http
POST /w/{wallet}/tools/list
POST /w/{wallet}/tools/call
POST /w/{wallet}/initialize
```

They take the method from the path, but they are **not** identical to the root POST:

- They accept only `Authorization: Bearer ...`. `X-API-Key` (and `?api_key=`) is ignored, so an
  API-key caller gets `401 "Authentication required."`. API-key callers must use `POST /w/{wallet}/`.
- With no `Authorization` header the 401 message is `"Authentication required."` (the root POST says
  `"Authentication required. Use OAuth 2.1 to obtain an access token."`).

The SDK uses `POST /w/{wallet}/` only.

## Error Responses

| HTTP Code | JSON-RPC Error | Meaning |
|-----------|---------------|---------|
| 400 | `-32600` | Body is not a JSON-RPC request (missing `jsonrpc` or `method`) |
| 401 | `-32001` | Not authenticated — missing or invalid API key/token |
| 403 | `-32001` | API key wallet doesn't match URL wallet |
| 423 | — | Wallet is locked by owner |
| 503 | `-32002` | Desktop V6 not connected (offline): `"Desktop not connected. ..."` |
| **200** | `-32603` | Desktop did not answer within the relay's 120 s window: `"Request timeout"`. The HTTP status is 200; the failure is only in the JSON-RPC `error`. |

A tool that ran and failed comes back as HTTP 200 with `result.isError: true` and the reason in
`result.content`; the SDK throws `RootzToolError` for it.

The SDK's own default timeout (60 s) is shorter than the relay's 120 s, so a slow tool usually ends as
the SDK's `Request timeout after 60000ms` before the relay's `-32603` arrives.

### 401 with WWW-Authenticate (ChatGPT Discovery)

When a POST has no auth header, the relay returns:
```http
HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer resource_metadata="https://mcp.rootz.global/w/{wallet}/.well-known/oauth-protected-resource"

{"jsonrpc":"2.0","id":null,"error":{"code":-32001,"message":"Authentication required. Use OAuth 2.1 to obtain an access token."}}
```

This triggers ChatGPT's OAuth discovery flow automatically (per RFC 9728).

## Health Check

```http
GET /health
```

```json
{
  "status": "ok",
  "service": "rootz-mcp-relay",
  "version": "0.1.0",
  "uptime": 12345,
  "endpoints": { "total": 1, "healthy": 1 },
  "websockets": { "connected": 1 },
  "apiKeys": { "total": 1, "active": 1 },
  "sessions": { "active": 0 },
  "connections": { "pendingAuths": 0, "lockedWallets": 0, "activityToday": 5 }
}
```

Key fields:
- `websockets.connected` — number of Desktop V6 instances connected
- `endpoints.total` — number of registered routable endpoints
- `apiKeys.active` — number of active API keys

## Rate Limits

Currently no rate limits enforced. Future: per-API-key rate limiting via `proxy_set_policy` tool.

## CORS

In production, nginx answers the CORS preflight (`OPTIONS`) itself, before the relay sees it:

- `Access-Control-Allow-Headers: Content-Type, Authorization` only. `X-API-Key` is **not** allowed.
- `Access-Control-Allow-Origin` is sent only for origins on nginx's list (rootz.global sites and
  `http://localhost`); any other origin gets no `Allow-Origin` header.

So a browser page cannot use API-key auth against the relay, and a browser page on another origin
cannot call it at all. Server-to-server callers (the SDK's intended use) are not affected by CORS.
(Checked 2026-12-08: `OPTIONS /w/{wallet}/` from `https://example.com` asking for `x-api-key` returned
204 with `allow-headers: Content-Type, Authorization` and no `allow-origin`.)

## WebSocket (Desktop V6 Connection)

Desktop V6 connects to the relay via outbound WebSocket:

```
wss://mcp.rootz.global/w/{wallet}/ws?token={jwt}
```

The WebSocket carries:
- `mcp-request` — relay forwards inbound MCP calls to Desktop
- `mcp-response` — Desktop sends results back
- `ping`/`pong` — keep-alive
- `auth-ok` — endpoint registration confirmed
- `api-key:*` — API key management commands
- `oauth:sign-request` — OAuth consent requests
- Connection management messages (lock, unlock, revoke)

The Desktop never exposes a port — it connects outbound, solving firewall/NAT issues.
