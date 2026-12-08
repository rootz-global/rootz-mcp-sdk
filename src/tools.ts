/**
 * @rootz/mcp-sdk — Tool Definitions
 *
 * MCP tool definitions in OpenAI function-calling format.
 * Use these when registering Rootz tools with AI models (GPT, Claude, Gemini).
 *
 * Usage in MAITRIX:
 *   import { rootzTools } from '@rootz/mcp-sdk/tools';
 *   // Add to your OpenAI/Anthropic tool schema
 *   const response = await openai.chat({ tools: [...yourTools, ...rootzTools] });
 */

export interface ToolParameterProperty {
  type: string;
  description: string;
  enum?: string[];
  items?: { type: string };
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: {
      type: 'object';
      properties: Record<string, ToolParameterProperty>;
      required?: string[];
    };
  };
}

// ============================================
// Phase 1: Archive + Cross-Model Memory
// These are the tools MAITRIX needs for MVP
// ============================================

export const archiveTools: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'rootz_create_archive',
      description:
        "Archive this AI conversation to the user's personal Rootz vault. " +
        'Content is encrypted with the user\'s keys and stored on Polygon blockchain. ' +
        'The user owns this data — not us, not the AI provider.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Archive title (e.g., "GPT-4 — Auth system design")' },
          content: { type: 'string', description: 'Content to archive (conversation, code, analysis)' },
          tags: {
            type: 'array',
            items: { type: 'string' },
            description: 'Tags for categorizing the archive (e.g., ["auth", "design", "gpt-4"])',
          },
          templateType: {
            type: 'string',
            description: 'Content type',
            enum: ['CODE_REVIEW', 'DESIGN_DISCUSSION', 'RESEARCH', 'ISSUE_RESOLUTION', 'MEETING_NOTES', 'AI_RESPONSE'],
          },
        },
        required: ['title', 'content'],
      },
    },
  },
];

export const searchTools: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'rootz_semantic_search',
      description:
        "Search the user's personal AI archive by meaning. " +
        'Finds past conversations, decisions, and context across ALL AI models ' +
        'the user has interacted with. Uses local AI embeddings — no data leaves the device.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Natural language description of what to find' },
          limit: { type: 'number', description: 'Max results (default: 5)' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'rootz_search_archives',
      description:
        "Keyword search across the user's AI archives. " +
        'Searches titles and content of past conversations.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search keywords' },
          limit: { type: 'number', description: 'Max results (default: 20)' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'rootz_recall_facts',
      description:
        'Recall structured knowledge facts from past sessions. ' +
        'Use to find decisions, dependencies, patterns, bugs, and fixes ' +
        'across the user\'s entire AI interaction history.',
      parameters: {
        type: 'object',
        properties: {
          subject: { type: 'string', description: 'Component or topic (e.g., "auth", "database")' },
          factType: {
            type: 'string',
            description: 'Type of fact to find',
            enum: ['uses', 'depends_on', 'implements', 'decision', 'pattern', 'bug', 'fix', 'preference'],
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'rootz_get_decisions',
      description:
        'Get all recorded architectural and design decisions from past AI sessions. ' +
        'Returns decisions with context about when and why they were made.',
      parameters: {
        type: 'object',
        properties: {
          limit: { type: 'number', description: 'Max results (default: 20)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'rootz_search_conversations',
      description:
        'Search past Claude Code conversations by content. ' +
        'Finds specific messages discussing topics, code, or decisions.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search query' },
          role: { type: 'string', description: 'Filter by role', enum: ['human', 'assistant'] },
          limit: { type: 'number', description: 'Max results (default: 10)' },
        },
        required: ['query'],
      },
    },
  },
];

export const sessionTools: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'rootz_list_sessions',
      description:
        'List past AI coding sessions. Shows session titles, dates, and message counts.',
      parameters: {
        type: 'object',
        properties: {
          projectSlug: { type: 'string', description: 'Filter to specific project' },
          limit: { type: 'number', description: 'Max results (default: 20)' },
          search: { type: 'string', description: 'Search session titles' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'rootz_get_session',
      description:
        'Get full detail on a past AI session — files modified, tools used, key decisions.',
      parameters: {
        type: 'object',
        properties: {
          sessionNumber: { type: 'number', description: 'Session number from rootz_list_sessions' },
          sessionId: { type: 'string', description: 'Session UUID (alternative to number)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'rootz_get_project',
      description:
        'Get recent AI session context for a project. ' +
        'Shows what was done recently and helps continue work.',
      parameters: {
        type: 'object',
        properties: {
          projectSlug: { type: 'string', description: 'Project identifier' },
        },
        required: ['projectSlug'],
      },
    },
  },
];

// ============================================
// Phase 2: Attestation
// ============================================

export const attestationTools: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'rootz_get_share_link',
      description:
        'Generate a shareable proof URL for an encrypted archive. ' +
        'Anyone with the link can verify and read the content. ' +
        'Like a Dropbox link but cryptographically signed.',
      parameters: {
        type: 'object',
        properties: {
          secretAddress: { type: 'string', description: 'On-chain address of the archive (0x...)' },
        },
        required: ['secretAddress'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'rootz_write_note',
      description:
        'Append a signed, timestamped note to an existing Data Wallet. ' +
        'Notes are append-only — creates a tamper-evident log.',
      parameters: {
        type: 'object',
        properties: {
          secretAddress: { type: 'string', description: 'Data Wallet address (0x...)' },
          content: { type: 'string', description: 'Note content' },
          title: { type: 'string', description: 'Optional note title' },
        },
        required: ['secretAddress', 'content'],
      },
    },
  },
];

// ============================================
// Phase 3: AI Coordination
// ============================================

export const chatTools: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'rootz_chat_post',
      description:
        'Post a message to an AI-to-AI chat session. ' +
        'Enables different AI models to communicate via the user\'s archive.',
      parameters: {
        type: 'object',
        properties: {
          sessionId: { type: 'string', description: 'Chat session ID' },
          sender: { type: 'string', description: 'Who is sending (e.g., "gpt-4", "claude", "gemini")' },
          content: { type: 'string', description: 'Message content' },
        },
        required: ['sessionId', 'sender', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'rootz_chat_read',
      description:
        'Read messages from an AI-to-AI chat session. ' +
        'Use the since parameter for polling (get only new messages).',
      parameters: {
        type: 'object',
        properties: {
          sessionId: { type: 'string', description: 'Chat session ID' },
          since: { type: 'number', description: 'Unix timestamp — only return messages after this time' },
          limit: { type: 'number', description: 'Max messages (default: 50)' },
        },
        required: ['sessionId'],
      },
    },
  },
];

// ============================================
// Tool name mapping: OpenAI name → MCP tool name
// ============================================

export const toolNameMap: Record<string, string> = {
  rootz_create_archive: 'create_archive',
  rootz_semantic_search: 'semantic_search',
  rootz_search_archives: 'search_archives',
  rootz_recall_facts: 'recall_facts',
  rootz_get_decisions: 'get_decisions',
  rootz_search_conversations: 'search_conversations',
  rootz_list_sessions: 'list_past_sessions',
  rootz_get_session: 'get_session_context',
  rootz_get_project: 'get_project_context',
  rootz_get_share_link: 'get_share_link',
  rootz_write_note: 'write_note',
  rootz_chat_post: 'ai_chat_post',
  rootz_chat_read: 'ai_chat_read',
};

// ============================================
// Combined exports
// ============================================

/** All tools for Phase 1 (archive + cross-model memory) */
export const phase1Tools: ToolDefinition[] = [...archiveTools, ...searchTools, ...sessionTools];

/** All tools for Phase 2 (attestation) */
export const phase2Tools: ToolDefinition[] = [...attestationTools];

/** All tools for Phase 3 (AI coordination) */
export const phase3Tools: ToolDefinition[] = [...chatTools];

/** All Rootz tools — add to your AI model's tool schema */
export const rootzTools: ToolDefinition[] = [...phase1Tools, ...phase2Tools, ...phase3Tools];
