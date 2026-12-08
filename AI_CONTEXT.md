# @rootz/mcp-sdk — AI Context

**Package**: @rootz/mcp-sdk
**Version**: 0.1.0
**Updated**: April 11, 2026
**Status**: Public — partner integration SDK for Rootz MCP Server

## What This Package Does

This SDK lets any AI platform (MAITRIX, ChatGPT, Claude, Gemini, custom) integrate with the Rootz sovereign archive system. It provides:

1. **Relay client** (`src/client.ts`) — connects to `mcp.rootz.global` with wallet auth or API key
2. **Tool definitions** (`src/tools.ts`) — 13 key tools in OpenAI function-calling format, ready to drop into any AI model
3. **Type definitions** (`src/types.ts`) — TypeScript types for all MCP tool inputs/outputs
4. **Tool name mapping** — `rootz_semantic_search` (AI-facing) → `semantic_search` (MCP tool name)

## Architecture

```
Partner AI Platform (e.g., MAITRIX)
    │
    │  import { RootzMcpClient, rootzTools } from '@rootz/mcp-sdk'
    │
    ▼
RootzMcpClient → HTTPS POST → mcp.rootz.global/w/{wallet}/
    │                              │
    │  Auth: X-API-Key header      │  Auth: OAuth 2.1 / Bearer token
    │  (server-to-server)          │  (ChatGPT/Claude.ai browser flow)
    │                              │
    ▼                              ▼
Rootz MCP Relay (Oracle VPS)
    │
    │  Routes by wallet address (multi-tenant)
    │  Forwards via WebSocket reverse-connection
    │
    ▼
User's Desktop V6 (Windows)
    │
    ├── SQLite archive DB (better-sqlite3, WAL mode)
    ├── Local AI embeddings (384-dim, Xenova/all-MiniLM-L6-v2)
    ├── Knowledge graph (facts, decisions, patterns)
    ├── TPM-enhanced wallet (optional hardware security)
    ├── Polygon blockchain (encrypted secrets on-chain)
    └── 45 MCP tools served locally
```

**Key principle**: Data never leaves the user's device unless they choose to share it. The relay is a routing gateway, not a data store.

## File Map

| File | Purpose | Key Exports |
|------|---------|-------------|
| `src/index.ts` | Entry point | `RootzMcpClient`, `rootzTools`, `toolNameMap` |
| `src/client.ts` | Relay HTTP client with auth | `RootzMcpClient` class |
| `src/tools.ts` | AI tool definitions (OpenAI format) | `rootzTools`, `phase1Tools`, `phase2Tools`, `phase3Tools`, `toolNameMap` |
| `src/types.ts` | TypeScript types | All request/response types |
| `examples/maitrix-integration.ts` | Full MAITRIX wiring | Reference implementation |
| `examples/archive-response.ts` | Simplest integration | Archive an AI response |
| `examples/search-memory.ts` | Cross-model memory | Semantic search, recall facts |
| `docs/RELAY-API.md` | Relay HTTP API reference | Auth flow, endpoints, error codes |
| `docs/TOOL-CATALOG.md` | Complete 45-tool reference | Every tool with params and examples |

## How to Integrate

### Step 1: Get User's Wallet + API Key (Enrollment)
```
User clicks "Connect Rootz" → redirects to Desktop V6 Dashboard
→ user approves → Desktop creates API key for your app
→ API key returned → store in your user profile
```

### Step 2: Initialize Client
```typescript
import { RootzMcpClient } from '@rootz/mcp-sdk';

const client = new RootzMcpClient({
  wallet: userProfile.rootzWallet,    // from enrollment
  apiKey: userProfile.rootzApiKey,    // from enrollment
});
```

### Step 3: Archive AI Responses
```typescript
await client.createArchive({
  title: `${modelName} — ${topic}`,
  content: `## User\n${prompt}\n\n## ${modelName}\n${response}`,
  tags: [modelName, sessionId],
  templateType: 'AI_RESPONSE',
});
```

### Step 4: Add Memory Tools to AI Model
```typescript
import { rootzTools, toolNameMap } from '@rootz/mcp-sdk/tools';

// Add to OpenAI/Anthropic function-calling schema
const response = await openai.chat.completions.create({
  tools: [...yourTools, ...rootzTools],
  // ...
});

// When AI calls a rootz_ tool, route to relay
if (toolCall.name.startsWith('rootz_')) {
  const mcpName = toolNameMap[toolCall.name];
  const result = await client.callTool(mcpName, toolCall.arguments);
  // Feed result back to AI as tool response
}
```

## Authentication Methods

| Method | When to Use | Header |
|--------|------------|--------|
| **API Key** | Server-to-server (partners) | `X-API-Key: rootz_yourapp_KEY` |
| **OAuth 2.1** | Browser-based AI (ChatGPT, Claude.ai) | `Authorization: Bearer <access_token>` |
| **Wallet signature** | Direct wallet auth (EIP-191) | `Authorization: Bearer <token>` (the token from `/w/{wallet}/auth/verify` already starts with `epistery:`; do not add it again) |

## The 45 MCP Tools (Grouped)

### Archive & Documents (8 tools)
`create_archive`, `create_document_wallet`, `write_note`, `decrypt_archive`, `get_share_link`, `read_archive`, `list_archives`, `search_archives`

### Search & Memory (7 tools)
`semantic_search`, `search_conversations`, `search_local_sessions`, `recall_facts`, `get_decisions`, `get_digest`, `get_summary`

### Session Context (8 tools)
`list_past_sessions`, `get_session_context`, `get_full_transcript`, `get_project_context`, `get_project_timeline`, `get_session_observations`, `get_session_relationships`, `get_topic_cluster`

### Knowledge Extraction (4 tools)
`extract_facts`, `extract_facts_recent`, `extract_facts_by_project`, `list_projects`

### AI-to-AI Chat (4 tools)
`ai_chat_post`, `ai_chat_read`, `ai_chat_list`, `ai_chat_archive`

### Agent TEE (4 tools)
`agent_sessions`, `agent_bootstrap`, `agent_sign`, `agent_write_note`

### MCP Proxy Router (4 tools)
`proxy_status`, `proxy_add_connection`, `proxy_remove_connection`, `proxy_discover_tools`, `proxy_set_policy`

### System (6 tools)
`check_desktop_status`, `get_wallet_info`, `get_archive_stats`, `get_archive_status`, `get_overview`, `describe_environment`, `list_tags`

## For MAITRIX Integration Specifically

Phase 1 (Archive + Cross-Model Memory) needs 8 tools:
- `create_archive` — archive AI responses after each turn
- `semantic_search` — cross-model memory (GPT finds Claude history)
- `search_archives` — keyword search
- `recall_facts` — structured knowledge queries
- `get_decisions` — architectural decisions
- `list_past_sessions` — browse session history
- `get_session_context` — session detail
- `get_overview` — bootstrap any AI with full context

The `examples/maitrix-integration.ts` file shows exactly how to wire these into a multi-model routing hub.

## Relay Endpoint (Verified Working)

```
POST https://mcp.rootz.global/w/{wallet_address}/
Content-Type: application/json
Accept: application/json, text/event-stream
X-API-Key: {api_key}

{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_past_sessions","arguments":{"limit":3}}}
```

Requires:
- Desktop V6 running on the user's machine
- Desktop connected to relay via WebSocket (automatic on startup)
- Valid API key for the wallet

## Related Repositories

| Repo | Description | Public |
|------|-------------|--------|
| [rootz-mcp-sdk](https://github.com/rootz-global/rootz-mcp-sdk) | This SDK | Yes |
| [agent-wallet](https://github.com/rootz-global/agent-wallet) | AI agent birth certs + signed chains | Yes |
| [agent-runtime](https://github.com/rootz-global/agent-runtime) | Unified agent runtime (TEE, skills) | Yes |
| [proof-site](https://github.com/rootz-global/proof-site) | proof.rootz.global | Yes |
| [ai-discovery](https://github.com/rootz-global/ai-discovery) | .well-known/ai standard | Yes |
| [epistery](https://github.com/rootz-global/epistery) | Knowledge protocol middleware | Yes |
| rootz-v6 | Main monorepo (Desktop, relay, packages) | Private |

## Testing Against Live Relay

```bash
# Verify relay is up
curl https://mcp.rootz.global/health

# List tools (requires API key + Desktop running)
curl -s "https://mcp.rootz.global/w/{WALLET}/" \
  -H "Content-Type: application/json" \
  -H "X-API-Key: {API_KEY}" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'

# Call a tool
curl -s "https://mcp.rootz.global/w/{WALLET}/" \
  -H "Content-Type: application/json" \
  -H "X-API-Key: {API_KEY}" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_past_sessions","arguments":{"limit":3}}}'
```
