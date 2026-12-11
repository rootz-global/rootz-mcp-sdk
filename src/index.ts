/**
 * @rootz/mcp-sdk
 *
 * SDK for integrating with Rootz MCP Server.
 * Provides sovereign AI archive, cross-model memory, and attestation.
 *
 * Quick start:
 *   import { RootzMcpClient, rootzTools, toolNameMap } from '@rootz/mcp-sdk';
 *
 *   // 1. Create client
 *   const client = new RootzMcpClient({ wallet: '0x...' });
 *   await client.authenticate(signFn);
 *
 *   // 2. Call tools directly
 *   const results = await client.semanticSearch({ query: 'auth system' });
 *
 *   // 3. Or add tools to your AI model
 *   import { rootzTools, toolNameMap } from '@rootz/mcp-sdk/tools';
 *   // When AI calls rootz_semantic_search → map to MCP tool name:
 *   const mcpName = toolNameMap['rootz_semantic_search']; // → 'semantic_search'
 */

export { RootzMcpClient, RootzToolError, assertMillisecondsSince, MIN_SINCE_MS } from './client.js';
export type { RootzMcpClientOptions, SignFunction } from './client.js';
export { rootzTools, phase1Tools, phase2Tools, phase3Tools, toolNameMap } from './tools.js';
export type { ToolDefinition, ToolParameterProperty } from './tools.js';
export type * from './types.js';
