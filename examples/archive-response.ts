/**
 * Basic example: Archive an AI response to Rootz
 *
 * This is the simplest integration — after your AI generates a response,
 * archive it to the user's sovereign vault.
 */

import { RootzMcpClient } from '../src/index.js';

async function main() {
  // Connect with API key (simplest auth for server-to-server)
  const client = new RootzMcpClient({
    wallet: '0xUSER_WALLET_ADDRESS',
    apiKey: 'rootz_yourapp_APIKEY',
  });

  // Archive an AI response
  const result = await client.createArchive({
    title: 'GPT-4 — Database migration plan',
    content: '## User\nHow should I migrate from MySQL to Postgres?\n\n## GPT-4\nHere is a step-by-step plan...',
    tags: ['gpt-4', 'database', 'migration'],
    templateType: 'AI_RESPONSE',
  });

  console.log('Archived:', result);
}

main().catch(console.error);
