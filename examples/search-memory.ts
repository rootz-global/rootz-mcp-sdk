/**
 * Cross-model memory search
 *
 * THE KILLER FEATURE: GPT can search your past Claude conversations.
 * Claude can search your past Gemini conversations.
 * Every model gets your full AI interaction history.
 */

import { RootzMcpClient } from '../src/index.js';

async function main() {
  const client = new RootzMcpClient({
    wallet: '0xUSER_WALLET_ADDRESS',
    apiKey: 'rootz_yourapp_APIKEY',
  });

  // Semantic search — finds by meaning, not just keywords
  // "authentication flow" will also find "login process", "user signin", "OAuth setup"
  const semantic = await client.semanticSearch({
    query: 'authentication flow',
    limit: 5,
  });
  console.log('Semantic results:', semantic);

  // Keyword search
  const keyword = await client.searchArchives({
    query: 'JWT refresh token',
    limit: 10,
  });
  console.log('Keyword results:', keyword);

  // Recall structured facts
  const facts = await client.recallFacts({
    subject: 'auth',
    factType: 'decision',
  });
  console.log('Decisions about auth:', facts);

  // Get all architectural decisions
  const decisions = await client.getDecisions({ limit: 20 });
  console.log('All decisions:', decisions);
}

main().catch(console.error);
