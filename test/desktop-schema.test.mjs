/**
 * Drift check: src/tools.ts against a snapshot of the tools Desktop V6 advertises.
 *
 * The snapshot is the desktop's own MCP `tools/list` result, saved as
 * test/fixtures/desktop-tools.json:
 *
 *   { "tools": [ { "name": "ai_chat_read", "inputSchema": { "type": "object",
 *       "properties": { "since": { "type": ["number", "string"] } }, "required": ["sessionId"] } } ] }
 *
 * A bare array of tools is accepted too. Rootz generates the file from the
 * desktop; it is never written by hand here. Until it is present this test is
 * skipped and says so, rather than comparing against a guess.
 *
 * For every SDK tool in toolNameMap it checks:
 *   - the desktop advertises the mapped MCP tool;
 *   - every SDK parameter is one the desktop declares (an extra one is silently dropped);
 *   - each parameter's type matches the desktop's;
 *   - the SDK requires every parameter the desktop requires, and nothing the desktop lacks.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { rootzTools, toolNameMap } from '../dist/tools.js';

const SNAPSHOT = fileURLToPath(new URL('./fixtures/desktop-tools.json', import.meta.url));
const present = existsSync(SNAPSHOT);
const opts = { skip: present ? false : 'test/fixtures/desktop-tools.json not present yet (Rootz will supply the desktop tools/list snapshot)' };

function loadDesktopTools() {
  const raw = JSON.parse(readFileSync(SNAPSHOT, 'utf8'));
  const list = Array.isArray(raw) ? raw : raw.tools;
  assert.ok(Array.isArray(list) && list.length > 0, 'snapshot must hold a non-empty tools array');
  return new Map(list.map((t) => [t.name, t.inputSchema ?? t.input_schema ?? { properties: {} }]));
}

/** Normalise a JSON Schema type to a sorted array, so 'number' and ['number'] compare equal. */
function typeSet(type) {
  return [...new Set(Array.isArray(type) ? type : [type])].sort();
}

describe('SDK tool schemas match the Desktop V6 snapshot', opts, () => {
  const desktop = present ? loadDesktopTools() : new Map();

  for (const tool of rootzTools) {
    const sdkName = tool.function.name;
    const mcpName = toolNameMap[sdkName];

    it(`${sdkName} -> ${mcpName}`, () => {
      assert.ok(mcpName, `${sdkName} has no toolNameMap entry`);
      const schema = desktop.get(mcpName);
      assert.ok(schema, `desktop does not advertise ${mcpName}`);

      const deskProps = schema.properties ?? {};
      const sdkProps = tool.function.parameters.properties ?? {};

      for (const [param, def] of Object.entries(sdkProps)) {
        assert.ok(param in deskProps, `${sdkName}.${param} is not a ${mcpName} parameter; the desktop would drop it`);
        if (deskProps[param].type !== undefined) {
          assert.deepEqual(typeSet(def.type), typeSet(deskProps[param].type), `${sdkName}.${param} type differs from the desktop`);
        }
      }

      const sdkRequired = [...(tool.function.parameters.required ?? [])].sort();
      const deskRequired = [...(schema.required ?? [])].sort();
      assert.deepEqual(sdkRequired, deskRequired, `${sdkName} required parameters differ from ${mcpName}`);
    });
  }
});
