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

export class RootzMcpClient {
  private relayUrl: string;
  private wallet: string;
  private apiKey?: string;
  private token?: AuthToken;
  private timeout: number;
  private customHeaders: Record<string, string>;
  private fetchImpl: typeof globalThis.fetch;
  private requestId = 0;

  constructor(options: RootzMcpClientOptions) {
    this.relayUrl = (options.relayUrl || 'https://mcp.rootz.global').replace(/\/$/, '');
    this.wallet = options.wallet;
    this.apiKey = options.apiKey;
    this.timeout = options.timeout || 60_000;
    this.customHeaders = options.headers ? { ...options.headers } : {};
    this.fetchImpl = options.fetch || globalThis.fetch;
  }

  // ============================================
  // Authentication
  // ============================================

  /**
   * Authenticate with the relay using wallet signature (EIP-191).
   * @param sign — function that signs a message with the user's wallet private key
   */
  async authenticate(sign: SignFunction): Promise<void> {
    // Step 1: Get challenge
    const challengeRes = await this.fetch<AuthChallenge>(
      `${this.relayUrl}/auth/challenge?wallet=${encodeURIComponent(this.wallet)}`
    );

    // Step 2: Sign the challenge
    const signature = await sign(challengeRes.challenge);

    // Step 3: Verify and get token
    this.token = await this.fetch<AuthToken>(
      `${this.relayUrl}/auth/verify`,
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
      id: ++this.requestId,
      method: 'tools/call',
      params: { name, arguments: args },
    };

    const mcpUrl = `${this.relayUrl}/w/${encodeURIComponent(this.wallet)}/mcp`;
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
      headers['Authorization'] = `Bearer epistery:${this.token.token}`;
    }

    const res = await this.fetch<McpResponse | string>(mcpUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(request),
    });

    // Handle SSE response (relay returns text/event-stream)
    if (typeof res === 'string') {
      return this.parseSSE(res);
    }

    // Handle JSON response
    const mcpRes = res as McpResponse;
    if (mcpRes.error) {
      throw new Error(`MCP error ${mcpRes.error.code}: ${mcpRes.error.message}`);
    }

    return this.extractContentText(mcpRes.result?.content);
  }

  // ============================================
  // Archive & Document Tools
  // ============================================

  async createArchive(params: CreateArchiveParams): Promise<string> {
    return this.callTool('create_archive', params as unknown as Record<string, unknown>);
  }

  async writeNote(params: WriteNoteParams): Promise<string> {
    return this.callTool('write_note', params as unknown as Record<string, unknown>);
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

  async listPastSessions(params: { projectSlug?: string; limit?: number; search?: string } = {}): Promise<string> {
    return this.callTool('list_past_sessions', params);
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

  async chatRead(params: { sessionId: string; since?: number; limit?: number }): Promise<string> {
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

      clearTimeout(timer);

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
      clearTimeout(timer);
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(`Request timeout after ${this.timeout}ms`);
      }
      throw err;
    }
  }

  private parseSSE(raw: string): string {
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
