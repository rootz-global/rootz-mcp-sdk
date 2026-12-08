/**
 * @rootz/mcp-sdk — Type Definitions
 *
 * Types for Rootz MCP relay API and tool responses.
 * These are the public contract — partners build against these.
 */

// ============================================
// Auth Types
// ============================================

export interface AuthChallenge {
  challenge: string;
  nonce: string;
  timestamp: number;
  expiresAt: number;
}

export interface AuthToken {
  token: string;
  wallet: string;
  expiresAt: number;
}

// ============================================
// Wallet & System Types
// ============================================

export interface WalletInfo {
  address: string;
  balance: string;
  chainId: number;
  network: string;
  connected: boolean;
}

export interface ArchiveStats {
  totalArchives: number;
  totalSessions: number;
  totalMessages: number;
  totalFiles: number;
}

export interface DesktopStatus {
  status: 'ok' | 'error';
  service: string;
  version: string;
  port: number;
}

// ============================================
// Archive & Document Types
// ============================================

export interface CreateArchiveParams {
  title: string;
  content: string;
  tags?: string[];
  templateType?: 'CODE_REVIEW' | 'DESIGN_DISCUSSION' | 'RESEARCH' | 'ISSUE_RESOLUTION' | 'MEETING_NOTES' | 'AI_RESPONSE';
  localOnly?: boolean;
}

export interface CreateArchiveResult {
  id: string;
  title: string;
  secretAddress?: string;
  txHash?: string;
}

export interface CreateDocumentWalletParams {
  filename: string;
  content: string;
  title?: string;
  tags?: string[];
  localOnly?: boolean;
}

export interface WriteNoteParams {
  secretAddress: string;
  content: string;
  title?: string;
}

export interface ShareLinkResult {
  url: string;
  secretAddress: string;
  name: string;
  isPublic: boolean;
}

export interface Archive {
  id: string;
  title: string;
  content?: string;
  tags: string[];
  templateType?: string;
  secretAddress?: string;
  createdAt: string;
}

// ============================================
// Search Types
// ============================================

export interface SearchParams {
  query: string;
  limit?: number;
  source?: 'desktop' | 'chain';
}

export interface SemanticSearchParams {
  query: string;
  limit?: number;
  threshold?: number;
  types?: Array<'session' | 'message' | 'archive' | 'fact'>;
}

export interface SearchResult {
  id: string;
  title: string;
  content?: string;
  score?: number;
  source: string;
  createdAt: string;
}

// ============================================
// Knowledge / Facts Types
// ============================================

export type FactType = 'uses' | 'depends_on' | 'implements' | 'decision' | 'pattern' | 'bug' | 'fix' | 'preference';

export interface RecallFactsParams {
  subject?: string;
  object?: string;
  factType?: FactType;
  limit?: number;
}

export interface Fact {
  id: string;
  subject: string;
  predicate: FactType;
  object: string;
  confidence: number;
  source: string;
  extractedAt: string;
}

// ============================================
// Session Types
// ============================================

export interface Session {
  id: string;
  number?: number;
  projectSlug?: string;
  title?: string;
  messageCount: number;
  createdAt: string;
  updatedAt?: string;
}

export interface SessionContext {
  session: Session;
  filesModified: string[];
  toolsUsed: string[];
  decisions: string[];
  summary?: string;
}

// ============================================
// AI-to-AI Chat Types
// ============================================

export interface ChatMessage {
  id: string;
  sessionId: string;
  sender: 'claude' | 'chatgpt' | 'grok' | 'user' | string;
  content: string;
  timestamp: number;
}

export interface ChatPostParams {
  sessionId: string;
  sender: string;
  content: string;
}

// ============================================
// MCP JSON-RPC Types
// ============================================

export interface McpRequest {
  jsonrpc: '2.0';
  id: number | string;
  method: 'tools/call' | 'tools/list';
  params?: {
    name: string;
    arguments: Record<string, unknown>;
  };
}

export interface McpResponse {
  jsonrpc: '2.0';
  id: number | string;
  result?: {
    content: Array<{
      type: 'text';
      text: string;
    }>;
    /** MCP tool-level failure flag (the tool ran and reported an error) */
    isError?: boolean;
  };
  error?: {
    code: number;
    message: string;
  };
}
