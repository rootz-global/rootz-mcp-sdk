import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  rootzTools,
  phase1Tools,
  phase2Tools,
  phase3Tools,
  toolNameMap,
} from '../dist/tools.js';

describe('rootzTools definitions', () => {
  it('combines phase tools without duplicates and matches toolNameMap 1:1', () => {
    const combined = [...phase1Tools, ...phase2Tools, ...phase3Tools];
    assert.equal(rootzTools.length, combined.length);

    const toolNames = rootzTools.map((t) => t.function.name);
    assert.equal(new Set(toolNames).size, toolNames.length, 'Tool names must be unique');

    const mapKeys = Object.keys(toolNameMap);
    assert.deepEqual(new Set(toolNames), new Set(mapKeys));
  });

  it('uses numeric and array JSON Schema types aligned with TypeScript types', () => {
    const byName = new Map(rootzTools.map((t) => [t.function.name, t.function.parameters.properties]));

    assert.equal(byName.get('rootz_create_archive').tags.type, 'array');
    assert.deepEqual(byName.get('rootz_create_archive').tags.items, { type: 'string' });
    assert.equal(byName.get('rootz_semantic_search').limit.type, 'number');
    assert.equal(byName.get('rootz_search_archives').limit.type, 'number');
    assert.equal(byName.get('rootz_get_decisions').limit.type, 'number');
    assert.equal(byName.get('rootz_search_conversations').limit.type, 'number');
    assert.equal(byName.get('rootz_list_sessions').limit.type, 'number');
    assert.equal(byName.get('rootz_get_session').sessionNumber.type, 'number');
    assert.deepEqual(byName.get('rootz_chat_read').since.type, ['number', 'string']);
    assert.match(byName.get('rootz_chat_read').since.description, /MILLISECONDS/);
    assert.equal(byName.get('rootz_chat_read').limit.type, 'number');
  });
});
