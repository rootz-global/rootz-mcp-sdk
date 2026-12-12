/**
 * @rootz/mcp-sdk — Relay Client
 *
 * Connects to Rootz MCP Relay (mcp.rootz.global) with wallet authentication.
 * Partners use this to call Rootz MCP tools from their backend.
 *
 * Usage:
 *   const client = new RootzMcpClient({ relayUrl: 'https://mcp.rootz.global', wallet: '0x...' });
 *   await client.authenticate(signFn);
 *   const results = await client.searchArchives({ query: 'authentication flow' });
 */

import type {
  AuthChallenge,
  AuthToken,
  McpRequest,
  McpResponse,
  CreateArchiveParams,
  SearchParams,
  SemanticSearchParams,
  RecallFactsParams,
  WriteNoteParams,
  ChatPostParams,
} from './types.js';

export interface RootzMcpClientOptions {
  /** Relay URL — default: https://mcp.rootz.global */
  relayUrl?: string;
  /** User's wallet address (0x...) */
  wallet: string;
  /** API key (alternative to wallet auth) */
  apiKey?: string;
  /** Request timeout in ms — default: 60000 */
  timeout?: number;
  /** Optional extra headers sent on every relay request (e.g. tracing or proxy headers) */
  headers?: Record<string, string>;
  /** Optional custom fetch implementation (for proxies, edge runtimes, or testing) */
  fetch?: typeof globalThis.fetch;
}

export type SignFunction = (message: string) => Promise<string>;

/**
 * Thrown when an MCP tool ran but reported failure (`result.isError: true`).
 * Desktop V6 reports tool failures this way, and the relay passes the result
 * through unchanged. JSON-RPC level errors (`error`) still throw a plain Error.
 */
export class RootzToolError extends Error {
  /** MCP tool name that failed, e.g. 'read_archive' */
  readonly toolName: string;
  /** The tool's text content, joined with newlines */
  readonly text: string;
  /** The raw MCP content array returned with the failure */
  readonly content: Array<{ type?: string; text?: string }>;

  constructor(toolName: string, content: Array<{ type?: string; text?: string }> = []) {
    const list = Array.isArray(content) ? content : [];
    const text = list
      .map((item) => (typeof item?.text === 'string' ? item.text : ''))
      .filter((t) => t !== '')
      .join('\n');
    super(`Tool ${toolName} failed: ${text || '(no text)'}`);
    this.name = 'RootzToolError';
    this.toolName = toolName;
    this.text = text;
    this.content = list;
  }
}

/**
 * 128 random bits as hex. Uses Web Crypto where it is global (Node >= 19,
 * browsers); Node 18 has no global `crypto` without a flag, so it falls back
 * to Math.random. The id only has to avoid accidental collisions, not be secret.
 */
function randomId(): string {
  const c = (globalThis as { crypto?: { getRandomValues?<T extends ArrayBufferView>(a: T): T } }).crypto;
  const bytes = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Smallest `since` accepted as milliseconds: 1e11 ms is March 1973. Every real
 * Unix time in seconds is below it (1e11 s is year 5138), so a smaller positive
 * number is a seconds value. 0 still means "from the start".
 */
export const MIN_SINCE_MS = 1e11;

/** Throws if `since` is a number that looks like Unix seconds rather than milliseconds. */
export function assertMillisecondsSince(since: unknown): void {
  if (typeof since !== 'number') return;
  if (!Number.isFinite(since) || since < 0) {
    throw new RangeError(`since must be a non-negative Unix time in milliseconds or an ISO-8601 string (got ${since})`);
  }
  if (since > 0 && since < MIN_SINCE_MS) {
    throw new RangeError(
      `since=${since} looks like Unix seconds; ai_chat_read reads milliseconds or ISO-8601. ` +
        `Pass ${since * 1000} or new Date(${since * 1000}).toISOString().`
    );
  }
}

export class RootzMcpClient {
  private relayUrl: string;
  private wallet: string;
  private apiKey?: string;
  private token?: AuthToken;
  private timeout: number;
  private customHeaders: Record<string, string>;
  private fetchImpl: typeof globalThis.fetch;
  private requestId = 0;
  /** Random per-instance prefix for JSON-RPC ids (see nextRequestId). */
  private readonly idPrefix = randomId();

  constructor(options: RootzMcpClientOptions) {
    this.relayUrl = (options.relayUrl || 'https://mcp.rootz.global').replace(/\/$/, '');
    this.wallet = options.wallet;
    this.apiKey = options.apiKey;
    this.timeout = options.timeout || 60_000;
    this.customHeaders = options.headers ? { ...options.headers } : {};
    // Bind the default: Window.fetch and Workers fetch throw "Illegal invocation" when called with another receiver.
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  // ============================================
  // Authentication
  // ============================================

  /**
   * Authenticate with the relay using wallet signature (EIP-191).
   * @param sign — function that signs a message with the user's wallet private key
   */
  async authenticate(sign: SignFunction): Promise<void> {
    // Wallet-scoped auth routes. The root /auth/* paths do not reach the relay on
    // mcp.rootz.global (they return a static page), so use the wallet-scoped ones.
    const walletBase = `${this.relayUrl}/w/${encodeURIComponent(this.wallet)}`;

    // Step 1: Get challenge
    const challengeRes = await this.fetch<AuthChallenge>(
      `${walletBase}/auth/challenge?wallet=${encodeURIComponent(this.wallet)}`
    );

    // Step 2: Sign the challenge
    const signature = await sign(challengeRes.challenge);

    // Step 3: Verify and get token
    this.token = await this.fetch<AuthToken>(
      `${walletBase}/auth/verify`,
      {
        method: 'POST',
        body: JSON.stringify({
          wallet: this.wallet,
          challenge: challengeRes.challenge,
          signature,
        }),
      }
    );
  }

  /** Check if client has a valid (non-expired) token */
  get isAuthenticated(): boolean {
    if (!this.token) return false;
    return Date.now() < this.token.expiresAt;
  }

  // ============================================
  // Core MCP call
  // ============================================

  /**
   * Call any MCP tool by name.
   * Returns the text content from the tool response.
   */
  async callTool(name: string, args: Record<string, unknown> = {}): Promise<string> {
    const request: McpRequest = {
      jsonrpc: '2.0',
      id: this.nextRequestId(),
      method: 'tools/call',
      params: { name, arguments: args },
    };

    // The relay serves JSON-RPC at POST /w/:wallet/.
    const mcpUrl = `${this.relayUrl}/w/${encodeURIComponent(this.wallet)}/`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream',
    };

    if (this.apiKey) {
      headers['X-API-Key'] = this.apiKey;
    } else if (this.token) {
      if (!this.isAuthenticated) {
        throw new Error('Authentication token expired — call authenticate() again');
      }
      // The relay issues the token already prefixed 'epistery:' and accepts it as
      // issued: send it unchanged.
      headers['Authorization'] = `Bearer ${this.token.token}`;
    }

    const res = await this.fetch<McpResponse | string>(mcpUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(request),
    });

    // Handle SSE response (relay returns text/event-stream)
    if (typeof res === 'string') {
      return this.parseSSE(res, name);
    }

    // Handle JSON response
    const mcpRes = res as McpResponse;
    if (mcpRes.error) {
      throw new Error(`MCP error ${mcpRes.error.code}: ${mcpRes.error.message}`);
    }
    if (mcpRes.result?.isError === true) {
      throw new RootzToolError(name, mcpRes.result.content);
    }

    return this.extractContentText(mcpRes.result?.content);
  }

  // ============================================
  // Archive & Document Tools
  // ============================================

  async createArchive(params: CreateArchiveParams): Promise<string> {
    return this.callTool('create_archive', params as unknown as Record<string, unknown>);
  }

  /**
   * @deprecated Not available through the relay. The relay forwards tool calls
   * to Desktop V6's HTTP MCP service, which has no `write_note` tool (only the
   * session-gated `agent_write_note`); `write_note` exists only in the local
   * stdio MCP server. This method throws without contacting the relay.
   */
  async writeNote(_params: WriteNoteParams): Promise<string> {
    throw new Error(
      'write_note is not served through the relay: Desktop V6 exposes notes only as ' +
      'agent_write_note, which needs an agent sessionToken (agent_sessions). ' +
      "Use callTool('agent_write_note', { sessionToken, content, secretAddress }) if you hold one."
    );
  }

  async getShareLink(secretAddress: string): Promise<string> {
    return this.callTool('get_share_link', { secretAddress });
  }

  async readArchive(archiveId: string): Promise<string> {
    return this.callTool('read_archive', { archiveId });
  }

  async listArchives(params: { source?: 'desktop' | 'chain'; limit?: number } = {}): Promise<string> {
    return this.callTool('list_archives', params);
  }

  // ============================================
  // Search & Memory Tools
  // ============================================

  async searchArchives(params: SearchParams): Promise<string> {
    return this.callTool('search_archives', params as unknown as Record<string, unknown>);
  }

  async semanticSearch(params: SemanticSearchParams): Promise<string> {
    return this.callTool('semantic_search', params as unknown as Record<string, unknown>);
  }

  async searchConversations(params: { query: string; limit?: number; role?: 'human' | 'assistant' }): Promise<string> {
    return this.callTool('search_conversations', params);
  }

  async recallFacts(params: RecallFactsParams): Promise<string> {
    return this.callTool('recall_facts', params as unknown as Record<string, unknown>);
  }

  async getDecisions(params: { limit?: number } = {}): Promise<string> {
    return this.callTool('get_decisions', params);
  }

  // ============================================
  // Session Context Tools
  // ============================================

  /**
   * List past sessions. Desktop's list_past_sessions accepts exactly
   * `query`, `hasErrors` and `limit`; any other name is ignored.
   */
  async listPastSessions(
    params: {
      query?: string;
      hasErrors?: boolean;
      limit?: number;
      /** @deprecated Use `query`. Sent as `query`. */
      search?: string;
    } = {}
  ): Promise<string> {
    const { search, query, hasErrors, limit } = params;
    const args: Record<string, unknown> = {};
    if (query !== undefined || search !== undefined) args.query = query ?? search;
    if (hasErrors !== undefined) args.hasErrors = hasErrors;
    if (limit !== undefined) args.limit = limit;
    return this.callTool('list_past_sessions', args);
  }

  async getSessionContext(params: { sessionId?: string; sessionNumber?: number }): Promise<string> {
    return this.callTool('get_session_context', params);
  }

  async getProjectContext(params: { projectSlug: string }): Promise<string> {
    return this.callTool('get_project_context', params);
  }

  async getProjectTimeline(params: { projectSlug: string }): Promise<string> {
    return this.callTool('get_project_timeline', params);
  }

  // ============================================
  // AI-to-AI Chat Tools
  // ============================================

  async chatPost(params: ChatPostParams): Promise<string> {
    return this.callTool('ai_chat_post', params as unknown as Record<string, unknown>);
  }

  /**
   * Read an AI-to-AI chat session.
   * `since` is Unix time in **milliseconds** or an ISO-8601 string, as Desktop's
   * ai_chat_read reads it. A seconds-sized number would be read as a 1970 date
   * and silently return old history, so it is refused before anything is sent.
   */
  async chatRead(params: { sessionId: string; since?: number | string; limit?: number }): Promise<string> {
    assertMillisecondsSince(params.since);
    return this.callTool('ai_chat_read', params);
  }

  async chatList(): Promise<string> {
    return this.callTool('ai_chat_list', {});
  }

  // ============================================
  // System Tools
  // ============================================

  async getWalletInfo(): Promise<string> {
    return this.callTool('get_wallet_info', {});
  }

  async getArchiveStats(): Promise<string> {
    return this.callTool('get_archive_stats', {});
  }

  async getOverview(topic: string = 'quick_start'): Promise<string> {
    return this.callTool('get_overview', { topic });
  }

  // ============================================
  // Internal helpers
  // ============================================

  private extractContentText(content?: Array<{ type?: string; text?: string }>): string {
    if (!Array.isArray(content) || content.length === 0) return '';
    const texts = content
      .filter((item): item is { type?: string; text: string } => typeof item?.text === 'string')
      .map((item) => item.text);
    return texts.join('\n');
  }

  /**
   * JSON-RPC id unique across client instances and processes, so concurrent
   * callers never share an id. A random prefix makes collisions practically
   * impossible; the counter keeps ids readable in logs.
   */
  private nextRequestId(): string {
    return `${this.idPrefix}-${++this.requestId}`;
  }

  private async fetch<T>(url: string, init?: RequestInit): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeout);

    try {
      const res = await this.fetchImpl(url, {
        ...init,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...this.customHeaders,
          ...(init?.headers || {}),
        },
      });

      const contentType = res.headers.get('content-type') || '';

      if (!res.ok) {
        const body = await res.text();
        throw new Error(`HTTP ${res.status}: ${body}`);
      }

      if (contentType.includes('text/event-stream')) {
        return (await res.text()) as unknown as T;
      }

      return (await res.json()) as T;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(`Request timeout after ${this.timeout}ms`);
      }
      throw err;
    } finally {
      // Clear only after the body has been read, so the timeout also covers a
      // body that stalls after the headers arrive (e.g. an SSE stream left open).
      clearTimeout(timer);
    }
  }

  private parseSSE(raw: string, toolName: string): string {
    const lines = raw.split(/\r?\n/);
    for (const line of lines) {
      if (line.startsWith('data:')) {
        let data: McpResponse & { content?: Array<{ type?: string; text?: string }> };
        try {
          data = JSON.parse(line.slice(5));
        } catch {
          // skip malformed or non-JSON SSE lines (e.g. [DONE])
          continue;
        }
        if (data?.error) {
          throw new Error(`MCP error ${data.error.code}: ${data.error.message}`);
        }
        if (data?.result?.isError === true) {
          throw new RootzToolError(toolName, data.result.content);
        }
        const resultText = this.extractContentText(data?.result?.content);
        if (resultText) {
          return resultText;
        }
        const directText = this.extractContentText(data?.content);
        if (directText) {
          return directText;
        }
      }
    }
    return raw;
  }
}
