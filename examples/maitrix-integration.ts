/**
 * MAITRIX Integration Example
 *
 * Shows how MAITRIX routes AI model tool calls to Rootz MCP relay.
 * This is the ~500 lines the MAITRIX team needs to build.
 *
 * Flow:
 *   1. User's AI session generates a response
 *   2. MAITRIX archives it to user's Rootz vault
 *   3. When AI needs context, it calls rootz_semantic_search
 *   4. MAITRIX intercepts the tool call and routes to Rootz relay
 *   5. Results come back to the AI model
 */

import { RootzMcpClient, rootzTools, toolNameMap } from '../src/index.js';

// ============================================
// Step 1: Setup — when user connects Rootz
// ============================================

// User's Rootz wallet and API key (stored in Firebase user profile)
const USER_WALLET = '0xAAAA...'; // from enrollment flow
const API_KEY = 'rootz_maitrix_xxx'; // from Desktop V6 approval

const client = new RootzMcpClient({
  wallet: USER_WALLET,
  apiKey: API_KEY,
});

// ============================================
// Step 2: After each AI response — archive it
// ============================================

async function archiveAiResponse(params: {
  modelName: string;
  sessionId: string;
  userPrompt: string;
  aiResponse: string;
}) {
  const { modelName, sessionId, userPrompt, aiResponse } = params;

  await client.createArchive({
    title: `MAITRIX — ${modelName} — ${new Date().toISOString().split('T')[0]}`,
    content: `## User\n${userPrompt}\n\n## ${modelName}\n${aiResponse}`,
    tags: ['maitrix', modelName.toLowerCase(), `session-${sessionId}`],
    templateType: 'AI_RESPONSE',
    localOnly: false, // on-chain for permanence
  });
}

// ============================================
// Step 3: Add Rootz tools to AI model's schema
// ============================================

// When building the OpenAI/Anthropic API call, include Rootz tools:
function buildToolSchema(userHasRootz: boolean) {
  const tools = [
    // ... MAITRIX's built-in tools ...
  ];

  if (userHasRootz) {
    tools.push(...rootzTools);
  }

  return tools;
}

// ============================================
// Step 4: Intercept tool calls from AI model
// ============================================

async function handleToolCall(toolName: string, args: Record<string, unknown>): Promise<string> {
  // Check if this is a Rootz tool call
  if (toolName.startsWith('rootz_')) {
    const mcpToolName = toolNameMap[toolName];
    if (!mcpToolName) {
      return `Unknown Rootz tool: ${toolName}`;
    }

    // Route to Rootz relay
    return client.callTool(mcpToolName, args);
  }

  // Handle MAITRIX's own tools
  // ...
  return '';
}

// ============================================
// Step 5: Pre-fetch context (optional optimization)
// ============================================

async function prefetchContext(userPrompt: string): Promise<string | null> {
  try {
    const results = await client.semanticSearch({
      query: userPrompt,
      limit: 3,
    });
    return results || null;
  } catch {
    return null; // Rootz unavailable — continue without context
  }
}

// ============================================
// Full flow example
// ============================================

async function handleUserRequest(params: {
  userId: string;
  prompt: string;
  model: string;
  userWallet?: string;
  userApiKey?: string;
}) {
  const { userId, prompt, model, userWallet, userApiKey } = params;
  const hasRootz = Boolean(userWallet && userApiKey);

  // 1. Pre-fetch context from user's archive (optional)
  let systemContext = '';
  if (hasRootz) {
    const context = await prefetchContext(prompt);
    if (context) {
      systemContext = `\n\n## Relevant Context from User's Archive:\n${context}`;
    }
  }

  // 2. Call AI model with Rootz tools attached
  const tools = buildToolSchema(hasRootz);
  const systemPrompt = `You are a helpful AI assistant.${systemContext}`;

  // const response = await callAiModel(model, systemPrompt, prompt, tools);
  // (MAITRIX's existing routing logic)

  // 3. If AI called a Rootz tool, handle it
  // const toolResult = await handleToolCall(response.toolCall.name, response.toolCall.args);
  // Feed result back to AI model

  // 4. Archive the response
  // if (hasRootz) {
  //   await archiveAiResponse({ modelName: model, sessionId: '...', userPrompt: prompt, aiResponse: response.text });
  // }
}
