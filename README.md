# @rootz/mcp-sdk

SDK for integrating with the Rootz MCP Server. Provides sovereign AI archive, cross-model memory, and attestation for AI platforms.

**Relay:** `mcp.rootz.global` | **Chain:** Polygon | **Docs:** [rootz.global](https://rootz.global)

## What This Does

Rootz gives your AI platform's users **sovereign memory** — every AI conversation archived to their device, encrypted with their keys, searchable across all models.

```
Your AI Platform → mcp.rootz.global/w/{user_wallet}/mcp → User's Desktop V6
                                                           (their device, their keys, their data)
```

The relay is multi-tenant. Each user's wallet address routes to THEIR Desktop instance. You call the relay; we route to the user's sovereign store.

## Quick Start

```typescript
import { RootzMcpClient } from '@rootz/mcp-sdk';

// Connect with user's API key (issued during enrollment)
const client = new RootzMcpClient({
  wallet: '0xUSER_WALLET',
  apiKey: 'rootz_yourapp_APIKEY',
});

// Archive an AI response
await client.createArchive({
  title: 'GPT-4 — Auth system design',
  content: responseText,
  tags: ['gpt-4', 'auth'],
  templateType: 'AI_RESPONSE',
});

// Search across ALL past AI conversations (cross-model memory)
const results = await client.semanticSearch({
  query: 'authentication flow',
  limit: 5,
});
```

## Add Rootz Tools to Your AI Model

When your AI model supports function calling (OpenAI, Anthropic, Google), add Rootz tools so the AI can search the user's archive:

```typescript
import { rootzTools, toolNameMap } from '@rootz/mcp-sdk/tools';

// Add to your OpenAI API call
const response = await openai.chat.completions.create({
  model: 'gpt-4',
  messages: [...],
  tools: [...yourTools, ...rootzTools],
});

// When AI calls a Rootz tool, route to relay
if (toolCall.name.startsWith('rootz_')) {
  const mcpName = toolNameMap[toolCall.name];
  const result = await client.callTool(mcpName, toolCall.arguments);
  // Feed result back to AI
}
```

## Authentication

Two auth methods:

### API Key (Server-to-Server)
```typescript
const client = new RootzMcpClient({
  wallet: '0xUSER_WALLET',
  apiKey: 'rootz_yourapp_APIKEY',  // issued during enrollment
});
```

### Wallet Signature (EIP-191)
```typescript
const client = new RootzMcpClient({ wallet: '0xUSER_WALLET' });
await client.authenticate(async (message) => {
  return wallet.signMessage(message);  // ethers.js, viem, etc.
});
```

## Enrollment Flow

1. User clicks "Connect Rootz Archive" in your app settings
2. Your app redirects to Desktop V6 Dashboard
3. User approves → Desktop creates API key for your app
4. API key returned to your app → store in user profile
5. Every future AI response auto-archives

## Tool Catalog (44 tools)

### Phase 1: Archive + Cross-Model Memory

| Tool | MCP Name | Description |
|------|----------|-------------|
| `rootz_create_archive` | `create_archive` | Archive AI conversation to vault |
| `rootz_semantic_search` | `semantic_search` | Find content by meaning (local embeddings) |
| `rootz_search_archives` | `search_archives` | Keyword search across archives |
| `rootz_recall_facts` | `recall_facts` | Query structured knowledge facts |
| `rootz_get_decisions` | `get_decisions` | Get architectural decisions |
| `rootz_search_conversations` | `search_conversations` | Search past conversations |
| `rootz_list_sessions` | `list_past_sessions` | Browse session history |
| `rootz_get_session` | `get_session_context` | Get session detail |
| `rootz_get_project` | `get_project_context` | Get project context |

### Phase 2: Attestation

| Tool | MCP Name | Description |
|------|----------|-------------|
| `rootz_get_share_link` | `get_share_link` | Generate shareable proof URL |
| `rootz_write_note` | `write_note` | Append signed note to Data Wallet |

### Phase 3: AI Coordination

| Tool | MCP Name | Description |
|------|----------|-------------|
| `rootz_chat_post` | `ai_chat_post` | Post to AI-to-AI chat |
| `rootz_chat_read` | `ai_chat_read` | Read AI-to-AI messages |

See [docs/TOOL-CATALOG.md](docs/TOOL-CATALOG.md) for the complete 44-tool reference.

## Architecture

```
┌────────────────────────────────────────────────────────────────┐
│  Your AI Platform (MAITRIX, custom, etc.)                      │
│                                                                │
│  1. User prompts AI                                            │
│  2. [Optional] Pre-fetch context: semantic_search(prompt)      │
│  3. AI model generates response                                │
│  4. If AI called rootz_* tool → route to relay                 │
│  5. Archive response: create_archive(response)                 │
└────────────────┬───────────────────────────────────────────────┘
                 │ HTTPS (JSON-RPC)
                 ▼
┌────────────────────────────────────────────────────────────────┐
│  Rootz MCP Relay (mcp.rootz.global)                            │
│                                                                │
│  Multi-tenant gateway. Wallet address = routing key.           │
│  Auth: API key or wallet signature (EIP-191)                   │
│  Protocol: MCP JSON-RPC over HTTPS                             │
└────────────────┬───────────────────────────────────────────────┘
                 │ WebSocket (reverse connection — outbound from Desktop)
                 ▼
┌────────────────────────────────────────────────────────────────┐
│  User's Desktop V6 (Windows — Mac/Linux planned)               │
│                                                                │
│  - SQLite archive (better-sqlite3, WAL mode)                   │
│  - Local AI embeddings (384-dim, ~22MB model)                  │
│  - TPM-enhanced wallet (optional hardware security)            │
│  - Polygon blockchain (encrypted secrets on-chain)             │
│  - 44 MCP tools served locally                                 │
│                                                                │
│  Data never leaves the user's device unless they share it.     │
└────────────────────────────────────────────────────────────────┘
```

## Examples

- [archive-response.ts](examples/archive-response.ts) — Archive an AI response
- [search-memory.ts](examples/search-memory.ts) — Cross-model memory search
- [maitrix-integration.ts](examples/maitrix-integration.ts) — Full MAITRIX wiring

## Related Repos

| Repo | Description |
|------|-------------|
| [agent-wallet](https://github.com/rootz-global/agent-wallet) | SDK for AI agents with birth certificates and signed chains |
| [agent-runtime](https://github.com/rootz-global/agent-runtime) | Unified agent runtime (TEE, skills, secrets) |
| [proof-site](https://github.com/rootz-global/proof-site) | AI with Proof of Origin — proof.rootz.global |
| [ai-discovery](https://github.com/rootz-global/ai-discovery) | .well-known/ai standard spec + WordPress plugin |
| [epistery](https://github.com/rootz-global/epistery) | Knowledge protocol middleware |

## License

MIT
