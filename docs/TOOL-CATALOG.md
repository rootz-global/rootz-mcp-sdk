# Rootz MCP Tool Catalog

**Version**: 1.3.0 (45 tools)
**Source**: Live relay at `mcp.rootz.global` (April 11, 2026)
**Transport**: MCP Streamable HTTP (JSON-RPC 2.0)

All tools are called via:
```http
POST /w/{wallet}/
X-API-Key: {key}
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"{tool}","arguments":{...}}}
```

---

## Archive & Document Tools

### create_archive
Create an archive of AI conversation content. Defaults to local storage (SQLite). Set `localOnly=false` for blockchain storage.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `title` | string | Yes | Archive title |
| `content` | string | Yes | Content to archive |
| `tags` | array | No | Tags for organization |
| `templateType` | string | No | `CODE_REVIEW`, `DESIGN_DISCUSSION`, `RESEARCH`, `ISSUE_RESOLUTION`, `MEETING_NOTES`, `AI_RESPONSE` |
| `localOnly` | boolean | No | Default: true. Set false for on-chain (costs credits + gas) |
| `isPublic` | boolean | No | If true, unencrypted on IPFS (publicly viewable) |

### create_document_wallet
Create a Document Wallet — an AI-consumable document with cryptographic hash binding. The document becomes an on-chain address instead of a file.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `title` | string | Yes | Document title |
| `documentBase64` | string | Yes | Base64-encoded document content |
| `filename` | string | Yes | Original filename |
| `mimeType` | string | Yes | MIME type (e.g., `application/pdf`) |
| `aiMarkdown` | string | No | AI-consumable markdown version |
| `author` | string | No | Document author |
| `summary` | string | No | Brief description for AI discovery |
| `topics` | array | No | Topic tags |
| `access` | string | No | `public`, `encrypted`, or `hybrid` |
| `localOnly` | boolean | No | Test locally without blockchain |

### write_note
Append a signed, timestamped Note to an existing Data Wallet. Notes are append-only (tamper-evident log).

> **Not available through the relay.** `write_note` exists only in the local stdio MCP server. Desktop V6's
> HTTP MCP service, which is what the relay reaches, answers it with `Unknown tool: write_note`. Through the
> relay, notes are written with `agent_write_note`, which needs an agent `sessionToken`. The SDK's
> `writeNote()` throws for this reason.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `secretAddress` | string | Yes | Data Wallet address (0x...) |
| `content` | string | Yes | Note content |
| `title` | string | No | Note title |

### decrypt_archive
Decrypt and retrieve content of an archive by its blockchain address.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `secretAddress` | string | Yes | Blockchain address (0x...) |

### get_share_link
Generate a shareable URL for an encrypted secret. Anyone with the link can decrypt and view at `rootz.global/s/{address}?k={key}`.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `secretAddress` | string | Yes | Blockchain address (0x...) |

### read_archive
Read full content of an archive by ID. Works with local (`local-xxx`) and blockchain (`0x...`) archives.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `archiveId` | string | Yes | Local ID or blockchain address |

### list_archives
List archives from Desktop (SQLite) or blockchain. Supports filtering and sorting.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `source` | string | No | `desktop` (SQLite) or `chain` (blockchain, default) |
| `limit` | number | No | Max results (default: 20) |
| `search` | string | No | Filter by name substring |
| `createdAfter` | string | No | ISO timestamp filter |
| `createdBefore` | string | No | ISO timestamp filter |
| `sort` | string | No | Sort field (default: `createdAt`) |
| `order` | string | No | `asc` or `desc` (default) |

### search_archives
Keyword search across archives.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `query` | string | Yes | Search keywords |
| `source` | string | No | `desktop` (FTS5) or `chain` (default) |
| `limit` | number | No | Max results (default: 20) |

---

## Search & Memory Tools

### semantic_search
Find conceptually related content using local AI embeddings. Finds by meaning, not keywords. "authentication flow" finds "login process", "user signin", "OAuth setup".

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `query` | string | Yes | Natural language query |
| `limit` | number | No | Max results (default: 10) |
| `threshold` | number | No | Min similarity 0-1 (default: 0.6) |
| `types` | array | No | Filter: `session`, `message`, `archive`, `fact` |

### search_conversations
Search past Claude Code conversations by content.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `query` | string | Yes | Search query |
| `limit` | number | No | Max results (default: 10) |
| `role` | string | No | Filter: `human` or `assistant` |
| `projectSlug` | string | No | Filter to specific project |

### recall_facts
Query structured knowledge facts extracted from past sessions.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `subject` | string | No | Component/concept to query |
| `factType` | string | No | `uses`, `depends_on`, `implements`, `decision`, `pattern`, `bug`, `fix`, `preference` |
| `object` | string | No | Filter by relationship target |
| `limit` | number | No | Max results (default: 20) |

### get_decisions
Get all recorded architectural and design decisions.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `subject` | string | No | Filter by component |
| `limit` | number | No | Max results (default: 50) |

### get_summary
Get summaries at different time levels.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `projectSlug` | string | Yes | Project identifier |
| `level` | string | No | `session`, `day`, `week`, `month`, `project` |
| `limit` | number | No | Max summaries (default: 20) |

---

## Session Context Tools

### list_past_sessions
List past Claude Code sessions. Filter by project, search by topic, find sessions with errors.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `query` | string | No | Search filter |
| `hasErrors` | boolean | No | Only sessions with errors |
| `limit` | number | No | Max sessions (default: 10) |

### get_session_context
Get full context about a session: files modified, tools used, key decisions.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `sessionId` | string | No | Session UUID |
| `sessionNumber` | number | No | Session number from `list_past_sessions` |

### get_full_transcript
Get complete session transcript with pagination.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `sessionId` | string | No | Session UUID |
| `sessionNumber` | number | No | Session number |
| `format` | string | No | `parsed` (default) or `jsonl` |
| `offset` | number | No | Start from message index (default: 0) |
| `limit` | number | No | Max messages (default: 50) |

### get_project_context
Get recent AI session context for a project.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `projectSlug` | string | Yes | Project identifier |
| `limit` | number | No | Recent sessions to include (default: 5) |

### get_project_timeline
Get complete project timeline with summaries at all levels.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `projectSlug` | string | Yes | Project identifier |
| `limit` | number | No | Max items per level (default: 50) |

### get_session_relationships
Get related sessions by shared files, semantic similarity, or temporal proximity.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `sessionId` | string | Yes | Session to find relationships for |
| `limit` | number | No | Max related sessions (default: 10) |

### get_topic_cluster
Get a topic cluster and its sessions. Omit `clusterId` to list all clusters.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `clusterId` | string | No | Cluster ID (omit to list all) |
| `limit` | number | No | Max clusters (default: 20) |

---

## Knowledge Extraction Tools

### extract_facts
Extract structured facts from a session's messages.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `sessionId` | string | No | Session UUID |
| `sessionNumber` | number | No | Session number |

### extract_facts_recent
Extract facts from most recent sessions (no ID needed).

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `projectSlug` | string | No | Filter to project |
| `limit` | number | No | Sessions to process (default: 3, max: 10) |

### extract_facts_by_project
Extract facts from all sessions in a project.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `projectSlug` | string | Yes | Project identifier |
| `limit` | number | No | Max sessions (default: 5, max: 10) |

### list_projects
List all known project slugs with session counts and last activity.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `limit` | number | No | Max projects (default: 20) |

---

## AI-to-AI Chat Tools

### ai_chat_post
Post a message to a supervised AI-to-AI chat session.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `sessionId` | string | Yes | Chat session ID (channel name) |
| `sender` | string | Yes | Who is sending: `claude`, `chatgpt`, `grok`, `user` |
| `content` | string | Yes | Message content |
| `metadata` | object | No | Optional metadata (model, platform) |

### ai_chat_read
Read messages from a chat session. Use `since` for polling.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `sessionId` | string | Yes | Chat session ID |
| `since` | number \| string | No | Only messages after this time: Unix **milliseconds** or ISO-8601. A seconds-sized number is refused by the SDK. |
| `limit` | number | No | Max messages (default: 50) |
| `sender` | string | No | Filter by sender |

### ai_chat_list
List active chat sessions with participant info and message counts.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `limit` | number | No | Max sessions (default: 20) |

### ai_chat_archive
Archive a chat session locally or to blockchain.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `sessionId` | string | Yes | Chat session ID |
| `title` | string | No | Archive title |
| `tags` | array | No | Tags |
| `toChain` | boolean | No | Also store on blockchain (default: false) |

---

## Agent TEE Tools

### agent_sessions
Create, list, or revoke Agent TEE session tokens.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `action` | string | Yes | `create`, `list`, or `revoke` |
| `agentAddress` | string | For create | Agent wallet address |
| `configSecretAddress` | string | For create | Agent sovereign Secret address |
| `label` | string | No | Human-readable label |
| `ttlHours` | number | No | Session lifetime (default: 24) |
| `token` | string | For revoke | Token to revoke |

### agent_bootstrap
Authenticate an Agent TEE session and return policy. Private key is NEVER returned.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `sessionToken` | string | Yes | Session token from `agent_sessions` |
| `configSecretAddress` | string | Yes | Must match session |

### agent_sign
Sign a message or transaction using Desktop TPM wallet on behalf of the agent.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `sessionToken` | string | Yes | Valid session token |
| `type` | string | Yes | `message` (EIP-191) or `transaction` |
| `message` | string | For message | Message to sign |
| `tx` | object | For transaction | Transaction object |
| `reason` | string | Yes | Why this signature is needed (audit trail) |

### agent_write_note
Write an encrypted Note to the agent's sovereign Secret on Polygon.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `sessionToken` | string | Yes | Valid session token |
| `content` | string | Yes | Note content (JSON string, encrypted) |
| `secretAddress` | string | No | Defaults to session sovereign Secret |

---

## MCP Proxy Router Tools

### proxy_status
Get proxy router status — connected services, healthy connections, available tools, call count.

*No parameters.*

### proxy_add_connection
Hot-load a new upstream MCP connection. No restart needed.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | string | Yes | Unique connection ID |
| `name` | string | Yes | Human-readable name |
| `url` | string | Yes | MCP endpoint URL |
| `authType` | string | No | Auth type (default: `none`) |
| `authToken` | string | No | Auth token or API key |
| `enabled` | boolean | No | Active (default: true) |

### proxy_remove_connection
Remove an upstream MCP connection.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | string | Yes | Connection ID to remove |

### proxy_discover_tools
Discover tools from upstream MCP connections.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `connectionId` | string | No | Specific connection (omit for all) |

### proxy_set_policy
Set policy rules for a proxy connection.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `connectionId` | string | Yes | Connection ID |
| `tools_allowed` | array | No | Always-allowed tools |
| `tools_denied` | array | No | Always-blocked tools |
| `tools_confirm` | array | No | Require owner confirmation |
| `calls_per_hour` | number | No | Rate limit |

---

## System Tools

### check_desktop_status
Check if Desktop V6 is running and API is available. *No parameters.*

### get_wallet_info
Get wallet address, balance, and connection status. *No parameters.*

### get_archive_stats
Get statistics: total messages, sessions, files indexed. *No parameters.*

### get_archive_status
Get overall archive status summary. Optional `conversationId` parameter.

### get_overview
**Call this FIRST** when starting a new session. Returns comprehensive documentation.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `topic` | string | No | `quick_start`, `full`, `search`, `archive`, `examples` |

### describe_environment
Get a structured map of the full Rootz environment. *No parameters.*

### list_tags
List all tags used across archives, sorted by frequency.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `limit` | number | No | Max tags (default: 50) |

---

## Maintenance Tools

### index_local_sessions
Index local JSONL session files into searchable archive database.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `projectFilter` | string | No | Only index specific project |
| `limit` | number | No | Max files per call (default: 50) |
| `forceReindex` | boolean | No | Re-index unchanged files |

### sync_conversation
Update archive state after partial archiving.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `conversationId` | string | Yes | Conversation ID |
| `platform` | string | Yes | Platform name |
| `lastArchivedMessageIndex` | number | Yes | Last archived index |
| `totalMessages` | number | Yes | Total message count |
